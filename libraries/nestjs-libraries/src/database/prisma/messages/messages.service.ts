import {
  BadRequestException,
  forwardRef,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import dayjs from 'dayjs';
import { Integration } from '@prisma/client';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { isChannelReady } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import { MessagingFailed } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import {
  ConversationMessage,
  MessageConversation,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

export const messagesEnabled = () =>
  ['on', 'optin'].includes((process.env.PD_FF_MESSAGES || '').trim().toLowerCase());

export const CONVERSATIONS_LIMIT = 25;
// the longest message any inbox platform takes, in characters (code points);
// each platform's own limit is checked when sending
export const MESSAGE_MAX_CHARS = 2000;
// platform ids of a conversation: letters, digits, _ - = (they go in a URL path)
const CONVERSATION_ID = /^[A-Za-z0-9_=-]{1,512}$/;

// A thread is only read or answered for one of the channel's own
// conversations. Ids the channel listed are kept for a day (each listing adds
// to them, so a thread that leaves the newest page stays readable), up to
// KNOWN_PER_CHANNEL a channel, oldest dropped first. An id the listing does
// not have is refused for a minute without listing again, so polling an
// unknown id does not list on every poll. Meta does not document that a
// token is refused another account's conversation ids, so the check stays.
const KNOWN_CONVERSATIONS = new Map<string, Map<string, number>>();
const KNOWN_CONVERSATIONS_MS = 24 * 60 * 60 * 1000;
const KNOWN_PER_CHANNEL = 500;
const UNKNOWN_CONVERSATIONS = new Map<string, number>();
const UNKNOWN_CONVERSATIONS_MS = 60 * 1000;
// The token each channel's last permission refusal was seen with (a
// fingerprint). A refusal with a newer token, after a reconnect, is not
// fixed by reconnecting again, when the platform can't say whether the
// token holds the permission
const REFUSED_TOKENS = new Map<string, string>();
const fingerprint = (token: string) =>
  createHash('sha256').update(token || '').digest('hex');

const BLOCKED =
  "The platform has not allowed this app to message for it yet, or your profile's role on the account can't manage its messages (on a Facebook Page: a role or task with Messages access).";

const UNCONFIRMED =
  "We couldn't confirm it was sent. Check the conversation before sending again.";

// Whether the channel may still reply in a thread: within `windowHours` of
// the other person's newest message (Meta's standard messaging window).
// `unknown`: none of the messages the platform shows is theirs (it shows only
// the newest few), so the window can't be checked here and the platform
// decides when the reply is sent.
export const replyWindow = (
  messages: ConversationMessage[],
  windowHours?: number,
  now = Date.now()
): { canReply: boolean; closesAt?: string; unknown?: true } => {
  if (!windowHours) return { canReply: true };
  const last = Math.max(
    ...messages
      .filter((message) => !message.own)
      .map((message) => new Date(message.createdAt).getTime())
      .filter((time) => !isNaN(time)),
    -Infinity
  );
  if (!isFinite(last)) return { canReply: true, unknown: true };
  const closesAt = last + windowHours * 60 * 60 * 1000;
  return { canReply: now < closesAt, closesAt: new Date(closesAt).toISOString() };
};

type Channel = { integration: Integration; provider: SocialProvider };

// The Messages inbox (PD_FF_MESSAGES): reading and answering the direct
// messages of a channel. The platform calls go through the channel's provider
// (listConversations, conversationMessages, sendConversationMessage), so any provider that
// implements them and requests the permission gets the inbox. Nothing is
// stored: every view is read live from the platform.
@Injectable()
export class MessagesService {
  constructor(
    @Inject(forwardRef(() => IntegrationService))
    private _integrationService: IntegrationService,
    private _integrationManager: IntegrationManager,
    @Inject(forwardRef(() => RefreshIntegrationService))
    private _refreshIntegrationService: RefreshIntegrationService
  ) {}

  private provider(integration: Integration) {
    if (integration.type !== 'social') return undefined;
    const provider = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );
    return provider?.listConversations &&
      provider?.conversationMessages &&
      provider?.sendConversationMessage &&
      provider.messagesAvailable === true
      ? provider
      : undefined;
  }

  // the channel, its provider and a current token; a token that can't be
  // refreshed leaves the channel as it is, the inbox only asks for a reconnect
  private async channel(orgId: string, integrationId: string): Promise<Channel> {
    const integration = await this._integrationService.getIntegrationById(
      orgId,
      integrationId
    );
    const provider =
      integration && isChannelReady(integration)
        ? this.provider(integration)
        : undefined;
    if (!integration || !provider) {
      throw new NotFoundException('Channel not found');
    }
    if (dayjs(integration.tokenExpiration).isBefore(dayjs())) {
      const data = await this._refreshIntegrationService.refresh(
        integration,
        '',
        true
      );
      if (!data || !data.accessToken) {
        throw new MessagingFailed('reconnect');
      }
      integration.token = data.accessToken;
    }
    return { integration, provider };
  }

  // A refused permission: missing from the token (reconnecting fixes it), or
  // held by the token while the platform still refuses (the app or the
  // account does not allow messages yet, so a reconnect would only loop).
  // The provider says which when it can; its hint names what the account
  // owner can change.
  private async access(channel?: Channel) {
    const granted = channel
      ? await channel.provider
          .messagingPermissionGranted?.(
            channel.integration.internalId,
            channel.integration.token
          )
          .catch((): undefined => undefined)
      : false;
    const hint = channel?.provider.messagingAccessHint;
    const blocked =
      granted === true ||
      (granted === undefined && !!channel && this.refusedAgain(channel.integration));
    return {
      access: blocked ? ('blocked' as const) : ('missing' as const),
      ...(hint && granted !== false ? { hint } : {}),
    };
  }

  // a refusal with another token than the channel's previous refusal: the
  // channel was reconnected and is still refused
  private refusedAgain(integration: Integration) {
    const token = fingerprint(integration.token);
    const before = REFUSED_TOKENS.get(integration.id);
    if (REFUSED_TOKENS.size > 1000) REFUSED_TOKENS.clear();
    REFUSED_TOKENS.set(integration.id, token);
    return !!before && before !== token;
  }

  // a provider failure as the answer the inbox shows
  private async failure(
    err: unknown,
    channel?: Channel,
    windowHours?: number
  ): Promise<never> {
    if (err instanceof HttpException) throw err;
    const reason = err instanceof MessagingFailed ? err.reason : 'unavailable';
    if (!(err instanceof MessagingFailed)) {
      console.error('messages: provider call failed', (err as Error)?.name);
    }
    if (reason === 'reconnect') {
      throw new HttpException(
        'Reconnect the channel to allow messages',
        HttpStatus.CONFLICT
      );
    }
    if (reason === 'permission') {
      const { access, hint } = await this.access(channel);
      throw new HttpException(
        access === 'blocked'
          ? `Messages aren't available for this account yet.${
              hint ? ` ${hint}` : ` ${BLOCKED}`
            }`
          : `Reconnect the channel to allow messages.${hint ? ` ${hint}` : ''}`,
        HttpStatus.CONFLICT
      );
    }
    if (reason === 'window') {
      throw new HttpException(
        `${
          windowHours
            ? `More than ${windowHours} hours have passed since their last message`
            : 'This conversation is outside the reply window'
        }, so the platform no longer accepts a reply. They need to message you first.`,
        HttpStatus.CONFLICT
      );
    }
    // the send may have gone out: never offered as a plain retry
    if (reason === 'unconfirmed') {
      throw new HttpException(UNCONFIRMED, HttpStatus.GATEWAY_TIMEOUT);
    }
    throw new HttpException(
      'The messages could not be reached right now. Try again shortly.',
      HttpStatus.BAD_GATEWAY
    );
  }

  private conversationId(conversationId: string) {
    if (!CONVERSATION_ID.test(conversationId || '')) {
      throw new BadRequestException('Conversation not found');
    }
    return conversationId;
  }

  private remember(integrationId: string, conversations: MessageConversation[]) {
    if (!KNOWN_CONVERSATIONS.has(integrationId) && KNOWN_CONVERSATIONS.size >= 1000) {
      KNOWN_CONVERSATIONS.clear();
    }
    const ids = KNOWN_CONVERSATIONS.get(integrationId) || new Map<string, number>();
    const until = Date.now() + KNOWN_CONVERSATIONS_MS;
    for (const { id } of conversations) {
      ids.delete(id);
      ids.set(id, until);
    }
    // oldest first: drop past the cap
    for (const id of ids.keys()) {
      if (ids.size <= KNOWN_PER_CHANNEL) break;
      ids.delete(id);
    }
    KNOWN_CONVERSATIONS.set(integrationId, ids);
  }

  // the conversation is one the channel listed; the list is read again when
  // it is not known yet (a new conversation)
  private async known({ integration, provider }: Channel, conversationId: string) {
    const until = KNOWN_CONVERSATIONS.get(integration.id)?.get(conversationId);
    if (until && until > Date.now()) return;
    const miss = `${integration.id}|${conversationId}`;
    if ((UNKNOWN_CONVERSATIONS.get(miss) || 0) > Date.now()) {
      throw new NotFoundException('Conversation not found');
    }
    const conversations = await provider.listConversations!(
      integration.internalId,
      integration.token,
      CONVERSATIONS_LIMIT
    );
    this.remember(integration.id, conversations);
    if (!conversations.some((conversation) => conversation.id === conversationId)) {
      if (UNKNOWN_CONVERSATIONS.size > 1000) UNKNOWN_CONVERSATIONS.clear();
      UNKNOWN_CONVERSATIONS.set(miss, Date.now() + UNKNOWN_CONVERSATIONS_MS);
      throw new NotFoundException('Conversation not found');
    }
  }

  async channels(orgId: string) {
    const list = await this._integrationService.getIntegrationsList(orgId);
    return list
      .filter((integration) => isChannelReady(integration))
      .map((integration) => ({ integration, provider: this.provider(integration) }))
      .filter(({ provider }) => !!provider)
      .map(({ integration, provider }) => ({
        id: integration.id,
        name: integration.name,
        picture: integration.picture,
        identifier: integration.providerIdentifier,
        windowHours: provider!.messageReplyWindowHours || null,
        maxBytes: provider!.messageMaxBytes || null,
        maxChars: provider!.messageMaxChars || null,
      }));
  }

  // The channel's latest threads. A token without the messaging permission
  // (connected before it was requested, or declined on the consent screen)
  // or one that expired answers `missing`, shown as a reconnect hint; a
  // permission the token holds while the platform still refuses answers
  // `blocked`
  async conversations(orgId: string, integrationId: string) {
    let channel: Channel | undefined;
    try {
      channel = await this.channel(orgId, integrationId);
      const conversations = await channel.provider.listConversations!(
        channel.integration.internalId,
        channel.integration.token,
        CONVERSATIONS_LIMIT
      );
      this.remember(channel.integration.id, conversations);
      return { access: 'granted' as const, conversations };
    } catch (err) {
      if (err instanceof MessagingFailed && err.reason === 'reconnect') {
        return { access: 'missing' as const, conversations: [] };
      }
      if (err instanceof MessagingFailed && err.reason === 'permission') {
        return { ...(await this.access(channel)), conversations: [] };
      }
      return this.failure(err, channel);
    }
  }

  async messages(orgId: string, integrationId: string, conversationId: string) {
    const id = this.conversationId(conversationId);
    let channel: Channel | undefined;
    try {
      channel = await this.channel(orgId, integrationId);
      await this.known(channel, id);
      const { integration, provider } = channel;
      const thread = await provider.conversationMessages!(
        integration.internalId,
        integration.token,
        id
      );
      return {
        ...thread,
        ...replyWindow(thread.messages, provider.messageReplyWindowHours),
        windowHours: provider.messageReplyWindowHours || null,
      };
    } catch (err) {
      return this.failure(err, channel);
    }
  }

  // reads the thread first: the reply goes to the person in it, and only
  // while the platform's reply window is open (or can't be checked here)
  async send(
    orgId: string,
    integrationId: string,
    conversationId: string,
    message: string
  ) {
    const id = this.conversationId(conversationId);
    const text = (message || '').trim();
    if (!text) throw new BadRequestException('Write a message first');
    let channel: Channel | undefined;
    try {
      channel = await this.channel(orgId, integrationId);
      const { integration, provider } = channel;
      if (
        (provider.messageMaxBytes &&
          Buffer.byteLength(text, 'utf8') > provider.messageMaxBytes) ||
        (provider.messageMaxChars && [...text].length > provider.messageMaxChars)
      ) {
        throw new BadRequestException('This message is too long for the platform');
      }
      await this.known(channel, id);
      const thread = await provider.conversationMessages!(
        integration.internalId,
        integration.token,
        id
      );
      if (!thread.participant.id) {
        throw new MessagingFailed('unavailable');
      }
      if (!replyWindow(thread.messages, provider.messageReplyWindowHours).canReply) {
        throw new MessagingFailed('window');
      }
      const sent = await provider.sendConversationMessage!(
        integration.internalId,
        integration.token,
        thread.participant.id,
        text
      );
      return {
        id: sent.id,
        text,
        createdAt: new Date(Date.now()).toISOString(),
        own: true,
      } as ConversationMessage;
    } catch (err) {
      return this.failure(err, channel, channel?.provider.messageReplyWindowHours);
    }
  }
}
