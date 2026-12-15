import { createHmac, timingSafeEqual } from 'crypto';
import dayjs from 'dayjs';
import {
  AuthTokenDetails,
  MessageTemplate,
  MessagingWebhookEvent,
  NewMessageTemplate,
  PostResponse,
  ProviderAuthorizationCredentials,
  ProviderAuthorizationRevocation,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import {
  BadBody,
  MessagingFailed,
  MessagingFailure,
  RefreshTransient,
  SocialAbstract,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { META_GRAPH_API_VERSION } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';

// WhatsApp Business (PD_FF_WHATSAPP): a customer's own WhatsApp Business
// number, connected through Meta's Embedded Signup as a Tech Provider. It is
// only used by the Messages inbox: nothing is ever posted to it, and there are
// no broadcasts or scheduled sends.
// Only `on`: the backend has no per-person opt-in, so `optin` stays off.
export const whatsappEnabled = () =>
  (process.env.PD_FF_WHATSAPP || '').trim().toLowerCase() === 'on';

const BILLING_HUB = 'https://business.facebook.com/latest/billing_hub/';
const MESSAGING_ONLY =
  'WhatsApp channels are for the Messages inbox: posts are never published to WhatsApp.';

// the app that runs Embedded Signup: the Facebook app unless WhatsApp has
// its own
const appId = () => process.env.WHATSAPP_APP_ID || process.env.FACEBOOK_APP_ID || '';
const appSecret = () =>
  process.env.WHATSAPP_APP_SECRET || process.env.FACEBOOK_APP_SECRET || '';
// the business token does not expire: it is checked again every week
const TOKEN_CHECK_DAYS = 7;
const graph = (path: string) =>
  `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${path}`;

// Meta error codes the inbox explains in its own words. Anything else is
// `unavailable` (or `reconnect` for token and permission errors)
const WHATSAPP_ERRORS: Record<number, [MessagingFailure, string]> = {
  131047: [
    'window',
    'More than 24 hours have passed since their last message, so WhatsApp only accepts an approved template now.',
  ],
  131042: [
    'billing',
    `Meta could not charge your WhatsApp Business Account. Add or fix its payment method in Meta Billing Hub: ${BILLING_HUB}`,
  ],
  131026: ['unavailable', 'WhatsApp could not deliver this message to that number.'],
  131030: [
    'unavailable',
    'This number is not on the allowed list of your test number. Add it in WhatsApp Manager, or use a production number.',
  ],
  131049: [
    'unavailable',
    'Meta did not deliver this template to keep people from getting too many marketing messages. Try again later.',
  ],
  131031: ['unavailable', 'Meta has locked this WhatsApp Business Account. Check it in WhatsApp Manager.'],
  131048: ['unavailable', 'WhatsApp limited this number because of spam reports. Check its quality in WhatsApp Manager.'],
  131051: ['unavailable', 'WhatsApp does not support this message type.'],
  131056: ['unavailable', 'Too many messages to this person in a short time. Wait a moment and try again.'],
  130429: ['unavailable', 'WhatsApp is sending too many messages from this number right now. Try again shortly.'],
  132000: ['unavailable', 'This template needs variables, which the inbox cannot fill in yet.'],
  132001: ['unavailable', 'This template does not exist in that language or is not approved yet.'],
  132007: ['unavailable', 'Meta refused this template for its content policy.'],
  132015: ['unavailable', 'Meta paused this template because of low quality.'],
  132016: ['unavailable', 'Meta disabled this template.'],
  133010: ['unavailable', 'This phone number is not registered with the WhatsApp Cloud API yet. Add the channel again with a 6-digit PIN, or register it in WhatsApp Manager.'],
};

export const whatsappFailure = (code?: number, subcode?: number): MessagingFailed => {
  const known = typeof code === 'number' ? WHATSAPP_ERRORS[code] : undefined;
  if (known) return new MessagingFailed(known[0], known[1]);
  if (code === 190 || code === 0 || code === 102) {
    return new MessagingFailed('reconnect');
  }
  if (code === 10 || (typeof code === 'number' && code >= 200 && code <= 299)) {
    return new MessagingFailed('permission');
  }
  return new MessagingFailed('unavailable');
};

// A webhook timestamp is evidence of which connection received the
// event. Missing or invalid timestamps cannot be replaced by arrival time.
const webhookTime = (timestamp: unknown) => {
  if (typeof timestamp !== 'string' && typeof timestamp !== 'number') return;
  if (!/^[1-9]\d{0,10}$/.test(String(timestamp))) return;
  const time = Number(timestamp) * 1000;
  return time <= Date.now() ? new Date(time).toISOString() : undefined;
};

const sentMessageId = (result: any): string => {
  const id = result?.messages?.[0]?.id;
  if (!Array.isArray(result?.messages) || result.messages.length !== 1 ||
      typeof id !== 'string' || !/^wamid\.[^\s]+$/.test(id)) {
    throw new MessagingFailed('unconfirmed');
  }
  return id;
};

const NUMERIC_ID = /^\d{1,32}$/;

// What the Embedded Signup window hands over (see the frontend launcher):
// the code of FB.login, the account and number the customer finished the
// signup with (Meta's session info), and a PIN they chose for a number that
// still has to be registered
type SignupResult = {
  code: string;
  wabaId?: string;
  phoneNumberId?: string;
  pin?: string;
};

const readSignup = (code: string): SignupResult | undefined => {
  try {
    const parsed = JSON.parse(Buffer.from(code, 'base64').toString('utf8'));
    if (typeof parsed?.code !== 'string' || !parsed.code) return undefined;
    const id = (value: unknown) =>
      typeof value === 'string' && NUMERIC_ID.test(value) ? value : undefined;
    return {
      code: parsed.code,
      wabaId: id(parsed.wabaId),
      phoneNumberId: id(parsed.phoneNumberId),
      pin: typeof parsed.pin === 'string' && /^\d{6}$/.test(parsed.pin) ? parsed.pin : undefined,
    };
  } catch (err) {
    return undefined;
  }
};

// pages of 100 templates read at most (a WhatsApp Business Account holds up
// to 250 by default)
const TEMPLATE_PAGES = 5;

// {{1}}, {{2}}… in a template body
const templateVariables = (body: string) =>
  new Set(body.match(/\{\{\s*[\w]+\s*\}\}/g) || []).size;

// the text of an inbound message: its body, the button or list choice, or
// empty for media, stickers, reactions and locations (shown as an attachment)
const inboundText = (message: any): string =>
  message?.text?.body ||
  message?.button?.text ||
  message?.interactive?.button_reply?.title ||
  message?.interactive?.list_reply?.title ||
  '';

export class WhatsappProvider extends SocialAbstract implements SocialProvider {
  identifier = 'whatsapp';
  name = 'WhatsApp Business';
  isBetweenSteps = false;
  // Embedded Signup runs in the app (Meta's JS SDK and its session info), not
  // through a redirect, so the account and number are the ones the customer
  // finished the signup with
  isWeb3 = true;
  // Embedded Signup asks for what its configuration lists (WHATSAPP_CONFIG_ID);
  // these are what the channel needs from it
  scopes = ['whatsapp_business_management', 'whatsapp_business_messaging'];
  editor = 'none' as const;
  // shown on the tile before connecting: the account stays the customer's,
  // and so do Meta's charges
  toolTip =
    'Answer WhatsApp messages in the Messages inbox. Meta may charge your business account for messages.';
  autoPostUnsupported = true;
  messagingOnly = true;
  messagesByWebhook = true;
  // Meta sends a number's webhooks to the app once, so a number is live in
  // one workspace only
  exclusiveChannel = true;
  // the token is checked every week (TOKEN_CHECK_DAYS) by the refresh
  // workflow, also while nobody opens the inbox
  refreshCron = true;
  // channels of one WhatsApp Business Account (rootInternalId) share the
  // app's webhook subscription
  authorizationGrantGroup = 'whatsapp-business-account';
  // the customer service window: free-form replies for 24 hours after their
  // last message, approved templates only after that
  messageReplyWindowHours = 24;
  messageMaxChars = 4096;
  messagingNotice = {
    text: 'Meta may charge your business account for WhatsApp messages. Review your billing settings before sending.',
    url: BILLING_HUB,
    urlLabel: 'Open Meta Billing Hub',
  };
  templateNotice =
    'Meta may charge your business account for template messages. Check Meta Billing Hub before sending.';

  featureEnabled() {
    return whatsappEnabled() &&
      ['on', 'optin'].includes((process.env.PD_FF_MESSAGES || '').trim().toLowerCase()) &&
      !!appId().trim() && !!appSecret().trim() &&
      !!process.env.WHATSAPP_CONFIG_ID?.trim() &&
      !!process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
  }
  override get messagesAvailable() {
    return true;
  }
  override get analyticsAvailable() {
    return false;
  }
  override get plugsAvailable() {
    return false;
  }
  override get commentsAvailable() {
    return false;
  }

  maxLength() {
    return 4096;
  }

  override async checkValidity(): Promise<string | true> {
    return MESSAGING_ONLY;
  }

  settingsOutsideComposer() {
    return { error: MESSAGING_ONLY };
  }

  composerNotice() {
    return MESSAGING_ONLY;
  }

  async post(): Promise<PostResponse[]> {
    throw new BadBody(this.identifier, '{}', '{}', MESSAGING_ONLY);
  }

  // One Graph call, never retried (a message is not idempotent). A failure
  // becomes MessagingFailed without the response, the URL or the token; a
  // send without an answer is `unconfirmed`, it may have gone out.
  private async request(url: string, token: string, init: RequestInit = {}) {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers: {
          ...(init.headers || {}),
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      throw new MessagingFailed(init.method === 'POST' ? 'unconfirmed' : 'unavailable');
    }
    const body: any = await response.json().catch(() => ({}));
    if (response.ok && !body?.error) return body;
    console.error('whatsapp: Graph call failed', body?.error?.code, body?.error?.error_subcode);
    // a Meta server error on a send: it may have gone out
    if (init.method === 'POST' && response.status >= 500) {
      throw new MessagingFailed('unconfirmed');
    }
    throw whatsappFailure(body?.error?.code, body?.error?.error_subcode);
  }

  // the stored token carries the WhatsApp Business Account id after '___'
  private split(accessToken: string) {
    const [token, wabaId] = accessToken.split('___');
    return { token, wabaId };
  }

  // Embedded Signup runs in the app with Meta's JS SDK: the launcher gets
  // the app, the configuration (WHATSAPP_CONFIG_ID) and the connect state
  async generateAuthUrl() {
    const state = makeSecureId(17);
    return {
      url: JSON.stringify({
        state,
        appId: appId(),
        configId: process.env.WHATSAPP_CONFIG_ID || '',
        version: META_GRAPH_API_VERSION,
      }),
      codeVerifier: makeSecureId(10),
      state,
    };
  }

  private async debugToken(token: string) {
    const response = await fetch(
      graph(`debug_token?input_token=${token}&access_token=${appId()}|${appSecret()}`),
      { signal: AbortSignal.timeout(30_000) }
    );
    if (!response.ok && response.status >= 500) throw new RefreshTransient();
    const { data } = await response.json();
    return data;
  }

  // the WhatsApp Business Accounts the token was granted
  private async sharedAccounts(token: string): Promise<string[]> {
    const data = await this.debugToken(token).catch(() => undefined);
    if (!data?.is_valid) return [];
    const scope = (data.granular_scopes || []).find(
      (item: any) => item.scope === 'whatsapp_business_management'
    );
    return (scope?.target_ids || []).map(String);
  }

  // The Tech Provider onboarding after Embedded Signup: exchange the code for
  // the business token, take the account and number the customer finished
  // the signup with (checked against what the token was granted) and defer
  // registration until the workspace is allowed to connect that number.
  // Anything ambiguous is refused rather than guessed. The
  // account stays the customer's own, billed to their own payment method.
  async authenticate(params: { code: string; codeVerifier: string; refresh?: string }) {
    // A reconnect may have started before a flag or credential changed.
    if (!this.featureEnabled()) return 'WhatsApp setup is unavailable. Try connecting again later.';
    const signup = readSignup(params.code);
    if (!signup) {
      return 'WhatsApp did not finish the signup. Try connecting again.';
    }
    // FB.login's code: exchanged without a redirect URI
    const exchange = await (
      await fetch(
        graph(
          `oauth/access_token?client_id=${appId()}&client_secret=${appSecret()}` +
            `&code=${encodeURIComponent(signup.code)}`
        )
      )
    ).json();
    if (!exchange?.access_token) {
      return 'WhatsApp did not finish the signup. Try connecting again.';
    }
    const token: string = exchange.access_token;
    const accounts = await this.sharedAccounts(token);
    const wabaId =
      signup.wabaId || (accounts.length === 1 ? accounts[0] : undefined);
    if (!accounts.length) {
      return 'No WhatsApp Business Account was shared. Connect again and pick an account and a phone number.';
    }
    if (!wabaId) {
      return 'Several WhatsApp Business Accounts were shared and the signup did not say which one you picked. Connect again and finish the signup with one account and one phone number.';
    }
    if (!accounts.includes(wabaId)) {
      return 'The WhatsApp Business Account you picked was not shared with PostDelegate. Connect again and allow access to it.';
    }
    const { data: numbers = [] } = await (
      await fetch(
        graph(
          `${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,platform_type,status&limit=100`
        ),
        { headers: { Authorization: `Bearer ${token}` } }
      )
    ).json();
    const number = signup.phoneNumberId
      ? numbers.find((item: any) => String(item?.id) === signup.phoneNumberId)
      : numbers.length === 1
      ? numbers[0]
      : undefined;
    if (!numbers.length) {
      return 'The WhatsApp Business Account has no phone number yet. Add one in the signup and connect again.';
    }
    if (!number?.id) {
      return signup.phoneNumberId
        ? 'The phone number you picked is not in that WhatsApp Business Account. Connect again.'
        : 'The WhatsApp Business Account has several phone numbers and the signup did not say which one you picked. Connect again and finish the signup with one phone number.';
    }
    // a number on Meta's On-Premises API never reaches this app's webhook
    if (number.platform_type === 'ON_PREMISE') {
      return 'This number uses the WhatsApp On-Premises API. Move it to the Cloud API in WhatsApp Manager, then connect again.';
    }

    // Subscribe only through ensureGrantSubscription once the workspace
    // actually owns the number. Registration, plan or channel checks may
    // still reject this request before the local transaction commits.
    const register = number.platform_type === 'NOT_APPLICABLE';
    // The phone_numbers request includes status. A Cloud API number
    // without a confirmed connected state cannot be used as a ready inbox.
    if (!register && (number.platform_type !== 'CLOUD_API' || number.status !== 'CONNECTED')) {
      return 'This number is not connected to the WhatsApp Cloud API. Finish setup in WhatsApp Manager and connect again.';
    }
    if (register && !signup.pin) {
      return 'This number is not registered yet. Connect again and enter its 6-digit PIN, or register it in WhatsApp Manager.';
    }
    const pin = signup.pin;
    const phoneId = String(number.id);
    return {
      ...(register && pin
        ? { beforeConnect: () => this.registerNumber(phoneId, token, pin) }
        : {}),
      scopeWarnings: [`${this.messagingNotice.text} ${BILLING_HUB}`],
      id: phoneId,
      name: number.verified_name || number.display_phone_number || 'WhatsApp',
      accessToken: `${token}___${wabaId}`,
      refreshToken: `${token}___${wabaId}`,
      expiresIn: dayjs().add(TOKEN_CHECK_DAYS, 'days').unix() - dayjs().unix(),
      picture: '',
      username: number.display_phone_number || '',
      rootInternalId: wabaId,
    };
  }

  private async registerNumber(phoneId: string, token: string, pin: string) {
    const registration = await this.request(graph(`${phoneId}/register`), token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
    }).catch(() => undefined);
    if (registration?.success !== true) {
      return 'The phone number could not be registered for the WhatsApp Cloud API. Check its PIN in WhatsApp Manager and connect again.';
    }
    return undefined;
  }

  // The business token does not expire: a refresh checks every week that it
  // still works. Only Meta saying it is no longer valid asks for a
  // reconnect; a check that can't reach Meta tries again later
  async refreshToken(refreshToken: string): Promise<AuthTokenDetails> {
    const { token } = this.split(refreshToken);
    let data: any;
    try {
      data = await this.debugToken(token);
    } catch (err) {
      throw new RefreshTransient();
    }
    if (data?.is_valid === false) {
      throw new Error('The WhatsApp business token is no longer valid');
    }
    if (data?.is_valid !== true) {
      throw new RefreshTransient();
    }
    return {
      id: '',
      name: '',
      picture: '',
      username: '',
      accessToken: refreshToken,
      refreshToken,
      expiresIn: dayjs().add(TOKEN_CHECK_DAYS, 'days').unix() - dayjs().unix(),
    };
  }

  private async subscribe(account: string, token: string) {
    const result = await this.request(graph(`${account}/subscribed_apps`), token, {
      method: 'POST',
    }).catch(() => undefined);
    return result?.success === true;
  }

  async ensureGrantSubscription(credentials: ProviderAuthorizationCredentials) {
    const { token, wabaId } = this.split(credentials.accessToken);
    if (!token || !wabaId || wabaId !== credentials.rootInternalId || !NUMERIC_ID.test(wabaId)) {
      return false;
    }
    return this.subscribe(wabaId, token);
  }

  // A removed channel stops this app's webhooks for its WhatsApp Business
  // Account; the removal keeps them while another live channel uses the
  // account (authorizationGrantGroup)
  async revokeAuthorization(
    credentials: ProviderAuthorizationCredentials
  ): Promise<ProviderAuthorizationRevocation> {
    const { token, wabaId } = this.split(credentials.accessToken);
    const account = wabaId || credentials.rootInternalId || '';
    if (!token || !NUMERIC_ID.test(account)) return { status: 'unknown' };
    const body = await fetch(graph(`${account}/subscribed_apps`), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    })
      .then((response) => response.json())
      .catch(() => undefined);
    return body?.success ? { status: 'revoked' } : { status: 'unknown' };
  }

  // a phone number (wa_id) goes in `to`; a person without a visible number
  // is reached by their business-scoped user id
  private recipient(recipientId: string) {
    return /^\d+$/.test(recipientId) ? { to: recipientId } : { recipient: recipientId };
  }

  async sendConversationMessage(
    id: string,
    accessToken: string,
    recipientId: string,
    message: string
  ) {
    const { token } = this.split(accessToken);
    const sent = await this.request(graph(`${id}/messages`), token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        ...this.recipient(recipientId),
        type: 'text',
        text: { body: message, preview_url: false },
      }),
    });
    return { id: sentMessageId(sent) };
  }

  private toTemplate(template: any): MessageTemplate {
    const body =
      (template.components || []).find((part: any) => part.type === 'BODY')?.text || '';
    return {
      id: template.id,
      name: template.name,
      language: template.language,
      category: template.category,
      status: template.status,
      body,
      variables: templateVariables(body),
      ...(template.rejected_reason && template.rejected_reason !== 'NONE'
        ? { rejectedReason: template.rejected_reason }
        : {}),
    };
  }

  async messageTemplates(id: string, accessToken: string) {
    const { token, wabaId } = this.split(accessToken);
    const templates: MessageTemplate[] = [];
    let after = '';
    // up to TEMPLATE_PAGES pages of 100, following Meta's cursor
    for (let page = 0; page < TEMPLATE_PAGES; page++) {
      const { data = [], paging } = await this.request(
        graph(
          `${wabaId}/message_templates?fields=id,name,status,category,language,components,rejected_reason&limit=100${
            after ? `&after=${encodeURIComponent(after)}` : ''
          }`
        ),
        token
      );
      templates.push(...data.map((template: any) => this.toTemplate(template)));
      after = paging?.next ? paging?.cursors?.after || '' : '';
      if (!after) break;
    }
    return templates;
  }

  // a text-only body without variables, which Meta reviews before it can be
  // sent
  async createMessageTemplate(
    id: string,
    accessToken: string,
    template: NewMessageTemplate
  ) {
    const { token, wabaId } = this.split(accessToken);
    const created = await this.request(graph(`${wabaId}/message_templates`), token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: template.name,
        language: template.language,
        category: template.category,
        components: [{ type: 'BODY', text: template.body }],
      }),
    });
    return {
      id: created?.id || '',
      name: template.name,
      language: template.language,
      category: created?.category || template.category,
      status: created?.status || 'PENDING',
      body: template.body,
      variables: templateVariables(template.body),
    };
  }

  async sendMessageTemplate(
    id: string,
    accessToken: string,
    recipientId: string,
    template: { name: string; language: string }
  ) {
    const { token } = this.split(accessToken);
    const sent = await this.request(graph(`${id}/messages`), token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        ...this.recipient(recipientId),
        type: 'template',
        template: { name: template.name, language: { code: template.language } },
      }),
    });
    return {
      id: sentMessageId(sent),
      // the WhatsApp id of the person, which can differ from the number typed
      ...(sent?.contacts?.[0]?.wa_id ? { conversationId: sent.contacts[0].wa_id as string } : {}),
    };
  }

  // Meta verifies the callback URL with the token set in the App Dashboard
  messagesWebhookChallenge(query: Record<string, string | undefined>) {
    const expected = Buffer.from(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '');
    const got = Buffer.from(query['hub.verify_token'] || '');
    return query['hub.mode'] === 'subscribe' &&
      expected.length > 0 &&
      got.length === expected.length &&
      timingSafeEqual(got, expected)
      ? query['hub.challenge']
      : undefined;
  }

  // X-Hub-Signature-256: sha256=<HMAC of the raw body with the app secret>
  messagesWebhookValid(
    rawBody: Buffer | undefined,
    headers: Record<string, string | string[] | undefined>
  ) {
    const secret = appSecret();
    const header = headers['x-hub-signature-256'];
    const signature = Array.isArray(header) ? header[0] : header;
    if (!secret || !rawBody || !signature?.startsWith('sha256=')) return false;
    const expected = Buffer.from(
      `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`
    );
    const got = Buffer.from(signature);
    return got.length === expected.length && timingSafeEqual(got, expected);
  }

  // messages someone sent to a number, and the delivery status of the ones
  // the number sent (a failed one carries the reason in the inbox's words)
  parseMessagesWebhook(body: any): MessagingWebhookEvent[] {
    if (body?.object !== 'whatsapp_business_account') return [];
    const events: MessagingWebhookEvent[] = [];
    for (const entry of body.entry || []) {
      for (const change of entry?.changes || []) {
        if (change?.field !== 'messages') continue;
        const value = change.value || {};
        const channelId = value.metadata?.phone_number_id;
        if (!channelId) continue;
        // the WhatsApp Business Account the number belongs to
        const accountId = entry?.id ? String(entry.id) : undefined;
        if (!accountId) continue;
        const contacts: any[] = value.contacts || [];
        for (const message of value.messages || []) {
          const person = message?.from || message?.from_user_id;
          const createdAt = webhookTime(message?.timestamp);
          if (!message?.id || !person || !createdAt) continue;
          const contact = contacts.find(
            (item) => item.wa_id === person || item.user_id === person
          );
          events.push({
            type: 'message',
            channelId,
            accountId,
            conversationId: person,
            participantName: contact?.profile?.name || contact?.profile?.username || '',
            message: {
              id: message.id,
              text: inboundText(message),
              createdAt,
            },
          });
        }
        for (const status of value.statuses || []) {
          const sentAt = webhookTime(status?.timestamp);
          if (!status?.id || !status?.status || !sentAt) continue;
          const code = status.errors?.[0]?.code;
          events.push({
            type: 'status',
            channelId,
            accountId,
            messageId: status.id,
            status: status.status,
            ...(status.recipient_id ? { conversationId: String(status.recipient_id) } : {}),
            sentAt,
            ...(status.status === 'failed'
              ? {
                  error:
                    whatsappFailure(code).detail ||
                    'WhatsApp could not deliver this message.',
                }
              : {}),
          });
        }
      }
    }
    return events;
  }
}
