import { TwitterApi, UserV2Result } from 'twitter-api-v2';
import { XProvider } from '@gitroom/nestjs-libraries/integrations/social/x.provider';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';

// No colon or space: the four values are stored joined by colons in the token.
// Spaces around a pasted value are fine, authenticate trims them.
const keyValidation = `/^\\s*[^:\\s]+\\s*$/`;

// What X answers when the customer's developer account cannot pay for a call
// or the app has no API access: shown on connect and on failed posts.
const OUT_OF_CREDITS =
  'X refused the request because your X developer account has no API credits or its plan does not include this. Add credits or change the plan in console.x.com, then try again';
const NOT_ENROLLED =
  'X refused the request because your X app has no API access. In console.x.com check that the app is set up for the X API (and attached to a Project if X asks for one), then try again';
const USAGE_CAPPED =
  'X stopped the request because your X developer account reached a usage cap or the spending limit you set. Check your usage and limits in console.x.com, then try again';
const NO_WRITE =
  'Your X app can only read. Set App permissions to Read and write in console.x.com, generate the Access Token and Secret again, and reconnect the channel with the new ones';

// X through the customer's own developer app: they bring the app's keys and
// the account's OAuth 1.0a access token, and X bills their developer account.
// Posting, media and analytics are XProvider's, only the app differs, so the
// channel's token carries all four values:
// accessToken:accessSecret:appKey:appSecret
export class XOwnKeyProvider extends XProvider {
  override identifier = 'x-own-key';
  override name = 'X\n(Own app)';
  override toolTip =
    'Posts through your own X developer app. X charges your X developer account for the API use, PostDelegate does not, and your plan does not cap these X posts.';

  // X bills the customer's developer account for every read, so the daily
  // analytics history never reads this channel in the background; analytics
  // the customer opens still load on demand.
  analyticsHistory = false;

  // deleting on X is billed to the customer's own app (PD_FF_ENGAGEMENT)
  override get deletePublishedAvailable() {
    return true;
  }

  protected override appCredentials(accessToken = '') {
    const [, , appKey, appSecret] = accessToken.split(':');
    return { appKey, appSecret };
  }

  // The customer's developer account pays for every call, so its billing and
  // access errors get their own words; everything else is XProvider's.
  override handleErrors(body: string, status?: number) {
    // X's docs say requests fail while the balance is out of credits but name
    // no error code, so the 402 and the credit wordings are all matched
    if (
      status === 402 ||
      // twitter-api-v2 errors arrive stringified, with X's status as "code"
      /"code":\s*402\b/.test(body) ||
      body.includes('problems/credits') ||
      body.includes('CreditsDepleted') ||
      /(out of|insufficient|no) credits/i.test(body)
    ) {
      return { type: 'bad-body' as const, value: OUT_OF_CREDITS };
    }
    if (body.includes('usage-capped') || body.includes('UsageCapExceeded')) {
      return { type: 'bad-body' as const, value: USAGE_CAPPED };
    }
    if (/client-not-enrolled|problems\/client-forbidden/.test(body)) {
      return { type: 'bad-body' as const, value: NOT_ENROLLED };
    }
    if (
      body.includes('oauth1-permissions') ||
      body.includes('appropriate oauth1 app permissions')
    ) {
      return { type: 'refresh-token' as const, value: NO_WRITE };
    }
    return super.handleErrors(body);
  }

  async customFields() {
    return [
      {
        key: 'apiKey',
        label: 'API Key',
        validation: keyValidation,
        type: 'text' as const,
        hint: 'In console.x.com open your App, set App permissions to Read and write, then copy the API Key from Keys and tokens.',
      },
      {
        key: 'apiKeySecret',
        label: 'API Key Secret',
        validation: keyValidation,
        type: 'password' as const,
      },
      {
        key: 'accessToken',
        label: 'Access Token',
        validation: keyValidation,
        type: 'text' as const,
        hint: 'Generate the Access Token and Secret in Keys and tokens after setting Read and write. If you generated them before, or change the permissions later, generate them again.',
      },
      {
        key: 'accessTokenSecret',
        label: 'Access Token Secret',
        validation: keyValidation,
        type: 'password' as const,
        hint: 'X charges your own developer account for the posts and reads made with these keys.',
      },
    ];
  }

  override async generateAuthUrl() {
    const state = makeSecureId(6);
    return {
      url: state,
      codeVerifier: makeSecureId(10),
      state,
    };
  }

  override async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    let body: Record<string, string>;
    try {
      body = JSON.parse(Buffer.from(params.code, 'base64').toString());
    } catch (err) {
      return 'Invalid credentials';
    }

    const fields = [
      body?.accessToken,
      body?.accessTokenSecret,
      body?.apiKey,
      body?.apiKeySecret,
    ].map((value) => String(value || '').trim());

    if (fields.some((value) => !value || /[:\s]/.test(value))) {
      return 'Fill in the API Key, API Key Secret, Access Token and Access Token Secret of your X app';
    }

    const token = fields.join(':');
    const client = new TwitterApi({
      ...this.appCredentials(token),
      accessToken: fields[0],
      accessSecret: fields[1],
    });

    try {
      const { data, headers } = await client.v2.get<UserV2Result>(
        'users/me',
        { 'user.fields': 'username,verified,profile_image_url,name' },
        { fullResponse: true }
      );

      // X tells which permission the access token was issued with
      if (headers['x-access-level'] === 'read') {
        return 'These keys can only read. Set App permissions to Read and write in your X app, then generate the Access Token and Secret again and connect with the new ones';
      }

      const { username, verified, profile_image_url, name, id } = data.data;

      return {
        id: String(id),
        accessToken: token,
        name,
        refreshToken: '',
        expiresIn: 999999999,
        picture: profile_image_url || '',
        username,
        additionalSettings: [
          {
            title: 'Verified',
            description: 'Is this a verified user? (Premium)',
            type: 'checkbox' as const,
            value: !!verified,
          },
        ],
      };
    } catch (err: any) {
      // the error holds the signed request, so only the status is kept
      if (err?.code === 401) {
        return 'X did not accept these keys. Check that the API Key, API Key Secret, Access Token and Access Token Secret are copied in full and come from the same X app';
      }
      if (err?.code === 402) {
        return OUT_OF_CREDITS;
      }
      if (err?.code === 403) {
        return /client-not-enrolled|problems\/client-forbidden/.test(
          JSON.stringify(err?.data || {})
        )
          ? NOT_ENROLLED
          : 'X refused these keys. Check that your developer account has API access and that the keys come from an app in console.x.com';
      }
      if (err?.code === 429) {
        return 'X is rate limiting these keys, please try again in a few minutes';
      }
      return 'Could not check these keys with X, please try again';
    }
  }
}
