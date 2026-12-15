import {
  BadRequestException,
  forwardRef,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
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
  ConversationThread,
  MessageConversation,
  NewMessageTemplate,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { MessageOwner, MessagesRepository } from '@gitroom/nestjs-libraries/database/prisma/messages/messages.repository';

export const messagesEnabled = () =>
  ['on', 'optin'].includes((process.env.PD_FF_MESSAGES || '').trim().toLowerCase());

export const CONVERSATIONS_LIMIT = 25;
// the longest message any inbox platform takes, in characters (code points);
// each platform's own limit is checked when sending
export const MESSAGE_MAX_CHARS = 4096;
// stored messages (other people's words and numbers) are kept a year
export const STORED_MESSAGES_RETENTION_DAYS = 365;
const RETENTION_PAGE = 5000;
// messages of a stored conversation shown at once
const STORED_THREAD_MESSAGES = 50;
// platform ids of a conversation: letters, digits, _ - = . (they go in a URL
// path, so never `.` or `..` alone; WhatsApp's business-scoped user ids
// carry a dot)
const CONVERSATION_ID = /^(?!\.+$)[A-Za-z0-9_=.-]{1,512}$/;
// a template name as Meta allows it
const TEMPLATE_NAME = /^[a-z0-9_]{1,512}$/;
const TEMPLATE_LANGUAGE = /^[A-Za-z]{2,3}(_[A-Za-z0-9]{2,4})?$/;
// a phone number in international format, digits only
const PHONE_NUMBER = /^\d{7,15}$/;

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
// `complete`: the messages are the whole conversation (a stored inbox), so
// none of theirs means the window never opened.
export const replyWindow = (
  messages: Pick<ConversationMessage, 'own' | 'createdAt'>[],
  windowHours?: number,
  now = Date.now(),
  complete = false
): { canReply: boolean; closesAt?: string; unknown?: true } => {
  if (!windowHours) return { canReply: true };
  const last = Math.max(
    ...messages
      .filter((message) => !message.own)
      .map((message) => new Date(message.createdAt).getTime())
      .filter((time) => !isNaN(time)),
    -Infinity
  );
  if (!isFinite(last)) {
    return complete ? { canReply: false } : { canReply: true, unknown: true };
  }
  const closesAt = last + windowHours * 60 * 60 * 1000;
  return { canReply: now < closesAt, closesAt: new Date(closesAt).toISOString() };
};

type Channel = { integration: Integration; provider: SocialProvider };

type StoredMessage = Awaited<ReturnType<MessagesRepository['thread']>>[number];

const storedMessage = (row: StoredMessage): ConversationMessage => ({
  id: row.platformMessageId,
  text: row.text,
  createdAt: row.sentAt.toISOString(),
  own: row.own,
  ...(row.own && row.status ? { status: row.status } : {}),
  ...(row.own && row.error ? { error: row.error } : {}),
});

// The Messages inbox (PD_FF_MESSAGES): reading and answering the direct
// messages of a channel. The platform calls go through the channel's provider
// (listConversations, conversationMessages, sendConversationMessage), so any
// provider that implements them and requests the permission gets the inbox.
// Most inboxes are read live from the platform. A provider whose platform
// only delivers messages by webhook (messagesByWebhook, WhatsApp) has them
// stored as they arrive and read from the database instead.
@Injectable()
export class MessagesService {
  constructor(
    @Inject(forwardRef(() => IntegrationService))
    private _integrationService: IntegrationService,
    private _integrationManager: IntegrationManager,
    @Inject(forwardRef(() => RefreshIntegrationService))
    private _refreshIntegrationService: RefreshIntegrationService,
    private _messagesRepository: MessagesRepository
  ) {}

  private provider(integration: Integration) {
    if (integration.type !== 'social') return undefined;
    const provider = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );
    return provider?.sendConversationMessage &&
      (provider.messagesByWebhook ||
        (provider.listConversations && provider.conversationMessages)) &&
      provider.messagesAvailable === true &&
      provider.featureEnabled?.() !== false
      ? provider
      : undefined;
  }

  // the channel, its provider and a current token; a token that can't be
  // refreshed leaves the channel as it is, the inbox only asks for a reconnect.
  // `stored`: only the stored messages are read, which needs no token
  private async channel(
    orgId: string,
    integrationId: string,
    stored = false
  ): Promise<Channel> {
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
    if (
      !(stored && provider.messagesByWebhook) &&
      dayjs(integration.tokenExpiration).isBefore(dayjs())
    ) {
      // A stored inbox is the only place its channel is refreshed, so its
      // refresh is a full one: a token the platform rejects asks for a
      // reconnect (and notifies), a check that could not reach the platform
      // leaves the channel ready and the current token is used
      const data = await this._refreshIntegrationService.refresh(
        integration,
        '',
        !provider.messagesByWebhook
      );
      if (data && data.accessToken) {
        integration.token = data.accessToken;
      } else {
        const after = provider.messagesByWebhook
          ? await this._integrationService.getIntegrationById(orgId, integrationId)
          : undefined;
        if (!after || !isChannelReady(after) || after.token !== integration.token) {
          throw new MessagingFailed('reconnect');
        }
      }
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
    const detail = err instanceof MessagingFailed ? err.detail : undefined;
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
        detail ||
          `${
            windowHours
              ? `More than ${windowHours} hours have passed since their last message`
              : 'This conversation is outside the reply window'
          }, so the platform no longer accepts a reply. They need to message you first.`,
        HttpStatus.CONFLICT
      );
    }
    // the customer's own platform account could not be charged: said as is.
    // Not 402, which the app keeps for PostDelegate's own plan limits
    if (reason === 'billing') {
      throw new HttpException(
        detail || 'The platform could not charge your account for this message.',
        HttpStatus.UNPROCESSABLE_ENTITY
      );
    }
    // the send may have gone out: never offered as a plain retry
    if (reason === 'unconfirmed') {
      throw new HttpException(detail || UNCONFIRMED, HttpStatus.GATEWAY_TIMEOUT);
    }
    throw new HttpException(
      detail || 'The messages could not be reached right now. Try again shortly.',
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
  // it is not known yet (a new conversation). A stored inbox checks its own
  // stored conversations and never lists the platform
  private async known({ integration, provider }: Channel, conversationId: string) {
    if (provider.messagesByWebhook) {
      if (
        !(await this._messagesRepository.hasConversation(
          integration.organizationId,
          integration.id,
          conversationId
        ))
      ) {
        throw new NotFoundException('Conversation not found');
      }
      return;
    }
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
        templates: !!provider!.messageTemplates,
        notice: provider!.messagingNotice || null,
        templateNotice: provider!.templateNotice || null,
      }));
  }

  // the stored conversations of a webhook inbox, newest first
  private async storedConversations(
    orgId: string,
    integrationId: string
  ): Promise<MessageConversation[]> {
    const rows = await this._messagesRepository.conversations(
      orgId,
      integrationId,
      CONVERSATIONS_LIMIT
    );
    // two messages of a conversation at the same second: the first one
    const newest = new Map<string, StoredMessage>();
    for (const row of rows) {
      if (!newest.has(row.conversationId)) newest.set(row.conversationId, row);
    }
    return [...newest.values()].map((row) => ({
      id: row.conversationId,
      participant: { id: row.conversationId, name: row.participantName || row.conversationId },
      snippet: row.text,
      updatedAt: row.sentAt.toISOString(),
    }));
  }

  private async storedThread(
    orgId: string,
    integrationId: string,
    conversationId: string
  ): Promise<ConversationThread> {
    const rows = await this._messagesRepository.thread(
      orgId,
      integrationId,
      conversationId,
      STORED_THREAD_MESSAGES
    );
    const name = rows.find((row) => row.participantName)?.participantName;
    return {
      participant: { id: conversationId, name: name || conversationId },
      messages: rows.map(storedMessage).reverse(),
    };
  }

  private thread(
    integration: Integration,
    provider: SocialProvider,
    conversationId: string
  ) {
    return provider.messagesByWebhook
      ? this.storedThread(integration.organizationId, integration.id, conversationId)
      : provider.conversationMessages!(
          integration.internalId,
          integration.token,
          conversationId
        );
  }

  // The channel's latest threads. A token without the messaging permission
  // (connected before it was requested, or declined on the consent screen)
  // or one that expired answers `missing`, shown as a reconnect hint; a
  // permission the token holds while the platform still refuses answers
  // `blocked`
  async conversations(orgId: string, integrationId: string) {
    let channel: Channel | undefined;
    try {
      channel = await this.channel(orgId, integrationId, true);
      const { integration, provider } = channel;
      if (provider.messagesByWebhook) {
        return {
          access: 'granted' as const,
          conversations: await this.storedConversations(orgId, integration.id),
        };
      }
      const conversations = await provider.listConversations!(
        integration.internalId,
        integration.token,
        CONVERSATIONS_LIMIT
      );
      this.remember(integration.id, conversations);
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

  // The displayed page is bounded. The reply window must include a
  // customer's latest message even after fifty outgoing messages.
  private async window(channel: Channel, id: string, thread: ConversationThread) {
    const { integration, provider } = channel;
    if (!provider.messagesByWebhook) {
      return replyWindow(thread.messages, provider.messageReplyWindowHours);
    }
    const last = await this._messagesRepository.latestInbound(
      integration.organizationId, integration.id, id
    );
    return replyWindow(
      last ? [{ own: false, createdAt: last.sentAt.toISOString() }] : [],
      provider.messageReplyWindowHours,
      Date.now(),
      true
    );
  }

  async messages(orgId: string, integrationId: string, conversationId: string) {
    const id = this.conversationId(conversationId);
    let channel: Channel | undefined;
    try {
      channel = await this.channel(orgId, integrationId, true);
      await this.known(channel, id);
      const { integration, provider } = channel;
      const thread = await this.thread(integration, provider, id);
      return {
        ...thread,
        ...(await this.window(channel, id, thread)),
        windowHours: provider.messageReplyWindowHours || null,
      };
    } catch (err) {
      return this.failure(err, channel);
    }
  }

  // Template and history reads may have taken place before the owner
  // disconnected. Recheck immediately before a non-idempotent send.
  private async checkSender(integration: Integration, provider: SocialProvider) {
    if (!provider.messagesByWebhook) return;
    const current = await this._integrationService.getIntegrationById(
      integration.organizationId, integration.id
    );
    if (!current || !isChannelReady(current) || !integration.messagingGeneration ||
        !integration.messagingConnectedAt || !integration.rootInternalId ||
        current.messagingGeneration !== integration.messagingGeneration ||
        current.rootInternalId !== integration.rootInternalId ||
        current.internalId !== integration.internalId ||
        current.providerIdentifier !== integration.providerIdentifier) {
      throw new MessagingFailed('reconnect');
    }
  }

  // a message the channel sent from a stored inbox, so it shows in the thread
  // and its delivery status can be followed
  private async storeSent(
    integration: Integration,
    provider: SocialProvider,
    conversationId: string,
    participantName: string,
    message: ConversationMessage
  ) {
    if (!provider.messagesByWebhook || !message.id) return;
    try {
      const { id, organizationId, providerIdentifier, internalId, rootInternalId,
        messagingConnectedAt, messagingGeneration } = integration;
      await this._messagesRepository.saveSent({
        owner: { id, organizationId, providerIdentifier, internalId, rootInternalId,
          messagingConnectedAt, messagingGeneration },
        organizationId: integration.organizationId,
        integrationId: integration.id,
        conversationId,
        participantName,
        platformMessageId: message.id,
        text: message.text,
        sentAt: new Date(message.createdAt),
      });
    } catch (err) {
      // it went out: a failed write only costs the copy in the inbox
      console.error('messages: could not store a sent message', integration.id);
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
      const thread = await this.thread(integration, provider, id);
      if (!thread.participant.id) {
        throw new MessagingFailed('unavailable');
      }
      if (!(await this.window(channel, id, thread)).canReply) {
        throw new MessagingFailed('window');
      }
      await this.checkSender(integration, provider);
      const sent = await provider.sendConversationMessage!(
        integration.internalId,
        integration.token,
        thread.participant.id,
        text
      );
      if (typeof sent?.id !== 'string' || !sent.id.trim()) {
        throw new MessagingFailed('unconfirmed');
      }
      const result: ConversationMessage = {
        id: sent.id,
        text,
        createdAt: new Date(Date.now()).toISOString(),
        own: true,
      };
      await this.storeSent(
        integration,
        provider,
        id,
        thread.participant.name !== id ? thread.participant.name : '',
        result
      );
      return result;
    } catch (err) {
      return this.failure(err, channel, channel?.provider.messageReplyWindowHours);
    }
  }

  // the channel's provider, when it has message templates
  private async templateChannel(orgId: string, integrationId: string) {
    const channel = await this.channel(orgId, integrationId);
    if (
      !channel.provider.messageTemplates ||
      !channel.provider.createMessageTemplate ||
      !channel.provider.sendMessageTemplate
    ) {
      throw new NotFoundException('This channel has no message templates');
    }
    return channel;
  }

  async templates(orgId: string, integrationId: string) {
    try {
      const { integration, provider } = await this.templateChannel(orgId, integrationId);
      return await provider.messageTemplates!(integration.internalId, integration.token);
    } catch (err) {
      return this.failure(err);
    }
  }

  // a text-only template without variables, sent to the platform for review
  async createTemplate(orgId: string, integrationId: string, template: NewMessageTemplate) {
    const name = (template.name || '').trim().toLowerCase();
    const body = (template.body || '').trim();
    if (!TEMPLATE_NAME.test(name)) {
      throw new BadRequestException(
        'A template name uses lowercase letters, digits and underscores only'
      );
    }
    if (!TEMPLATE_LANGUAGE.test(template.language || '')) {
      throw new BadRequestException('Pick the template language');
    }
    if (!body || /\{\{/.test(body)) {
      throw new BadRequestException(
        'Write the message text, without {{variables}}'
      );
    }
    try {
      const { integration, provider } = await this.templateChannel(orgId, integrationId);
      return await provider.createMessageTemplate!(
        integration.internalId,
        integration.token,
        { name, language: template.language, category: template.category, body }
      );
    } catch (err) {
      return this.failure(err);
    }
  }

  // One approved template to one person: someone in a conversation (also
  // outside the reply window) or a phone number that opted in to hear from
  // the business. Never more than one recipient per call.
  async sendTemplate(
    orgId: string,
    integrationId: string,
    body: { to: string; name: string; language: string }
  ) {
    const typed = (body.to || '').trim();
    const number = typed.replace(/[\s+().-]/g, '');
    try {
      const { integration, provider } = await this.templateChannel(orgId, integrationId);
      // a phone number, or someone the channel already has a conversation with
      const known =
        provider.messagesByWebhook && CONVERSATION_ID.test(typed)
          ? await this.storedThread(orgId, integration.id, typed)
          : undefined;
      const to = known?.messages.length ? typed : number;
      if (!known?.messages.length && !PHONE_NUMBER.test(number)) {
        throw new BadRequestException('Enter the phone number with its country code');
      }
      const templates = await provider.messageTemplates!(
        integration.internalId,
        integration.token
      );
      const template = templates.find(
        (item) => item.name === body.name && item.language === body.language
      );
      if (!template || template.status !== 'APPROVED') {
        throw new BadRequestException('Pick a template Meta approved');
      }
      if (template.variables) {
        throw new BadRequestException(
          'Templates with variables cannot be sent from the inbox yet'
        );
      }
      await this.checkSender(integration, provider);
      const sent = await provider.sendMessageTemplate!(
        integration.internalId,
        integration.token,
        to,
        { name: template.name, language: template.language }
      );
      if (typeof sent?.id !== 'string' || !sent.id.trim()) {
        throw new MessagingFailed('unconfirmed');
      }
      const result: ConversationMessage = {
        id: sent.id,
        text: template.body,
        createdAt: new Date(Date.now()).toISOString(),
        own: true,
      };
      // the platform's id of the person, which can differ from the number
      // typed (country prefixes), so their reply lands in the same thread
      const conversationId =
        sent.conversationId && CONVERSATION_ID.test(sent.conversationId)
          ? sent.conversationId
          : to;
      await this.storeSent(
        integration,
        provider,
        conversationId,
        known?.participant.name !== to ? known?.participant.name || '' : '',
        result
      );
      return { ...result, conversationId };
    } catch (err) {
      return this.failure(err);
    }
  }

  // a provider that takes messages by webhook, while the inbox and its own
  // flag are on: nothing is stored that no inbox would show
  private webhookProvider(identifier: string) {
    const provider = this._integrationManager.getSocialIntegration(identifier);
    return messagesEnabled() &&
      provider?.messagesByWebhook &&
      provider.featureEnabled?.() !== false
      ? provider
      : undefined;
  }

  // GET of a platform verifying the webhook URL: the challenge, or a 404
  webhookChallenge(identifier: string, query: Record<string, string | undefined>) {
    const provider = this.webhookProvider(identifier);
    const challenge = provider?.messagesWebhookChallenge?.(query);
    if (!challenge) throw new NotFoundException();
    return challenge;
  }

  // Resolve one unambiguous owner and reject messages outside the
  // connection's lifetime. A storage failure answers 503 for a safe retry.
  async webhook(
    identifier: string,
    rawBody: Buffer | undefined,
    headers: Record<string, string | string[] | undefined>
  ) {
    const provider = this.webhookProvider(identifier);
    if (!provider?.parseMessagesWebhook) {
      throw new NotFoundException();
    }
    if (!provider.messagesWebhookValid?.(rawBody, headers)) {
      throw new UnauthorizedException();
    }
    let body: any;
    try {
      body = JSON.parse((rawBody || Buffer.from('')).toString('utf8'));
    } catch (err) {
      throw new BadRequestException();
    }
    const events = provider.parseMessagesWebhook(body);
    try {
      const owners = new Map<string, MessageOwner | null>();
      const ownerAt = async (channelId: string, accountId: string | undefined, sentAt: Date) => {
        const time = sentAt.getTime();
        if (!channelId || !accountId || !Number.isFinite(time) || time > Date.now() ||
            time < Date.now() - STORED_MESSAGES_RETENTION_DAYS * 86400000) return;
        const key = JSON.stringify([accountId, channelId]);
        if (!owners.has(key)) {
          const matches = await this._integrationService.getMessagingChannelsByInternalId(
            identifier, channelId, accountId
          );
          owners.set(key, matches.length === 1 ? matches[0] : null);
        }
        const owner = owners.get(key);
        if (!owner?.messagingGeneration || !owner.messagingConnectedAt ||
            owner.providerIdentifier !== identifier || owner.internalId !== channelId ||
            owner.rootInternalId !== accountId) return;
        // Webhook timestamps have only second precision. A delivery in the
        // boundary second may belong to either owner, so drop that second.
        if (Math.floor(time / 1000) <= Math.floor(owner.messagingConnectedAt.getTime() / 1000)) return;
        return owner;
      };
      const rows = [];
      for (const event of events) {
        if (event.type !== 'message') continue;
        const sentAt = new Date(event.message.createdAt);
        const owner = await ownerAt(event.channelId, event.accountId, sentAt);
        if (!owner) continue;
        rows.push({
          owner,
          organizationId: owner.organizationId,
          integrationId: owner.id,
          conversationId: event.conversationId,
          participantName: event.participantName,
          platformMessageId: event.message.id,
          own: false,
          text: event.message.text,
          sentAt,
        });
      }
      if (rows.length) await this._messagesRepository.saveMessages(rows);
      for (const event of events) {
        if (event.type !== 'status' || !event.sentAt) continue;
        const sentAt = new Date(event.sentAt);
        const owner = await ownerAt(event.channelId, event.accountId, sentAt);
        if (!owner) continue;
        await this._messagesRepository.updateStatus(
          owner, event.messageId, event.status, sentAt, event.error
        );
      }
    } catch (err) {
      console.error('messages: could not store a webhook delivery', identifier);
      throw new HttpException(
        'The delivery could not be stored, please retry',
        HttpStatus.SERVICE_UNAVAILABLE
      );
    }
    return { received: events.length };
  }

  // the daily retention: stored messages older than a year are deleted
  // a page at a time, so no single delete runs long; heartbeat after each
  async deleteExpiredMessages(heartbeat: (details: string) => void = () => undefined) {
    const before = dayjs().subtract(STORED_MESSAGES_RETENTION_DAYS, 'day').toDate();
    let deleted = 0;
    for (;;) {
      const { found, count } = await this._messagesRepository.deleteOlderThan(
        before,
        RETENTION_PAGE
      );
      deleted += count;
      heartbeat(`messages retention: ${deleted} deleted`);
      if (found < RETENTION_PAGE) break;
    }
    return { deleted };
  }
}
