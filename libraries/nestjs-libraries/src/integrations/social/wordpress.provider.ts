import {
  AuthTokenDetails,
  PostDetails,
  PostResponse,
  PublishedPost,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  SocialAbstract,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import dayjs from 'dayjs';
import { Integration } from '@prisma/client';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { WordpressDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/wordpress.dto';
import slugify from 'slugify';
// import FormData from 'form-data';
import { Tool } from '@gitroom/nestjs-libraries/integrations/tool.decorator';
import { Rules } from '@gitroom/nestjs-libraries/chat/rules.description.decorator';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { string } from 'yup';

const WORDPRESS_USER_AGENT = 'PostDelegate/1.0 (+https://postdelegate.com)';

@Rules(
  'WordPress publishes the content as an article: pictures go inside the content as <img src="..."> where they should appear, the src must be a picture from the media library (a picture uploaded with uploadFromUrlTool), attachments are not published, the cover picture is the main_image setting'
)
export class WordpressProvider
  extends SocialAbstract
  implements SocialProvider
{
  identifier = 'wordpress';
  name = 'WordPress';
  isBetweenSteps = false;
  editor = 'html' as const;
  scopes = [] as string[];
  override maxConcurrentJob = 8; // WordPress sites are the customer's own servers
  dto = WordpressDto;
  maxLength() {
    return 100000;
  }

  inlineImages() {
    return true;
  }

  async generateAuthUrl() {
    const state = makeSecureId(6);
    return {
      url: state,
      codeVerifier: makeSecureId(10),
      state,
    };
  }

  async refreshToken(refreshToken: string): Promise<AuthTokenDetails> {
    return {
      refreshToken: '',
      expiresIn: 0,
      accessToken: '',
      id: '',
      name: '',
      picture: '',
      username: '',
    };
  }
  override handleErrors(
    body: string
  ):
    | { type: 'refresh-token' | 'bad-body' | 'retry'; value: string }
    | undefined {
    if (body.indexOf('rest_cannot_create') > -1) {
      return {
        type: 'bad-body',
        value: 'The connect user has insufficient permissions to create posts',
      };
    }
    return undefined;
  }

  async customFields() {
    return [
      {
        key: 'domain',
        label: 'Domain URL',
        validation: `/^https?:\\/\\/(?:www\\.)?[\\w\\-]+(\\.[\\w\\-]+)+([\\/?#][^\\s]*)?$/`,
        type: 'text' as const,
      },
      {
        key: 'username',
        label: 'Username',
        validation: `/.+/`,
        type: 'text' as const,
      },
      {
        key: 'password',
        label: 'Password',
        validation: `/.+/`,
        type: 'password' as const,
        hint: 'Application password, create in User->Profile',
      },
    ];
  }

  async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    const body = JSON.parse(Buffer.from(params.code, 'base64').toString()) as {
      domain: string;
      username: string;
      password: string;
    };

    // Normalize the domain - users often paste it with surrounding whitespace
    // or a trailing slash, which would otherwise build `https://site.com//wp-json/...`.
    const domain = body.domain.trim().replace(/\/+$/, '');

    const auth = Buffer.from(`${body.username}:${body.password}`).toString(
      'base64'
    );

    // Direct fetch (not `this.fetch`) so we can branch on the HTTP status and
    // return a specific message instead of throwing a generic error.
    let response: Response;
    try {
      response = await fetch(`${domain}/wp-json/wp/v2/users/me`, {
        headers: {
          Authorization: `Basic ${auth}`,
          'User-Agent': WORDPRESS_USER_AGENT,
        },
        // @ts-ignore - undici-only option; blocks SSRF to internal IPs
        dispatcher: getSsrfSafeDispatcher(),
      });
    } catch (err) {
      // DNS failure, connection refused, TLS error, site unreachable, etc.
      console.log(err);
      return 'Could not reach your WordPress site. Check the Domain URL and that the site is publicly accessible.';
    }

    // A security plugin (e.g. Wordfence), a WAF, or the server config commonly
    // strips the Authorization header or locks down the REST API. We don't try
    // to work around that - surface a distinct, actionable message instead.
    if (!response.ok) {
      // Log what WordPress actually returned (REST errors carry a `code` and
      // `message`) so failures can be diagnosed without guessing.
      const errorBody = await response.text().catch(() => '');
      let wpCode = '';
      let wpMessage = '';
      try {
        const parsed = JSON.parse(errorBody);
        wpCode = parsed?.code || '';
        wpMessage = parsed?.message || '';
      } catch (err) {
        // Non-JSON error body (e.g. an HTML page from a security plugin).
      }
      console.log(
        `WordPress auth failed for ${domain} (HTTP ${response.status})`,
        JSON.stringify({
          code: wpCode,
          message: wpMessage,
          ...(wpCode ? {} : { body: errorBody.slice(0, 500) }),
        })
      );

      if (response.status === 401 || response.status === 403) {
        return 'WordPress rejected the login. A security plugin or server setting may be blocking the REST API or stripping the Authorization header, or the username / Application Password is incorrect.';
      }

      return `WordPress returned an unexpected error (HTTP ${response.status}). Make sure the REST API is enabled and Application Passwords are available.`;
    }

    // Even on a 200, a security plugin / maintenance page can return HTML
    // instead of JSON, which would otherwise throw on `.json()`.
    let data: any;
    try {
      data = await response.json();
    } catch (err) {
      console.log(err);
      return 'WordPress did not return a valid response. The REST API may be disabled or blocked by a security plugin.';
    }

    const { id, name, avatar_urls, code } = data || {};

    if (code) {
      return 'Invalid credentials';
    }

    const biggestImage = Object.entries(avatar_urls || {}).reduce(
      (all, current) => {
        if (all > Number(current[0])) {
          return all;
        }
        return Number(current[0]);
      },
      0
    );

    return {
      refreshToken: '',
      expiresIn: dayjs().add(100, 'years').unix() - dayjs().unix(),
      accessToken: params.code,
      id: body.domain + '_' + id,
      name,
      picture: avatar_urls?.[String(biggestImage)] || '',
      username: body.username,
    };
  }

  // Custom provider functions below are invoked from the backend HTTP endpoint
  // (`/integrations/function`) - which is NOT a Temporal activity - so they must
  // use a plain `fetch` (with the SSRF guard) rather than `this.fetch`, which
  // calls `Context.current()` and throws outside an activity. This mirrors how
  // `authenticate` issues its request.
  private async wpGet(token: string, path: string) {
    const body = JSON.parse(Buffer.from(token, 'base64').toString()) as {
      domain: string;
      username: string;
      password: string;
    };

    const auth = Buffer.from(`${body.username}:${body.password}`).toString(
      'base64'
    );

    const response = await fetch(`${body.domain}${path}`, {
      headers: {
        Authorization: `Basic ${auth}`,
        'User-Agent': WORDPRESS_USER_AGENT,
      },
      // @ts-ignore - undici-only option; blocks SSRF to internal IPs
      dispatcher: getSsrfSafeDispatcher(),
    });

    return response.json();
  }

  @Tool({
    description: 'Get list of post types',
    dataSchema: [],
  })
  async postTypes(token: string) {
    const postTypes = await this.wpGet(token, '/wp-json/wp/v2/types');

    return Object.entries<any>(postTypes).reduce((all, [key, value]) => {
      if (
        key.indexOf('wp_') > -1 ||
        key.indexOf('nav_') > -1 ||
        key === 'attachment'
      ) {
        return all;
      }

      all.push({
        id: value.rest_base,
        name: value.name,
      });

      return all;
    }, []);
  }

  @Tool({
    description: 'Get list of categories',
    dataSchema: [],
  })
  async categoriesList(token: string) {
    const categories = await this.wpGet(
      token,
      '/wp-json/wp/v2/categories?per_page=100'
    );

    return (Array.isArray(categories) ? categories : []).map(
      (category: any) => ({
        id: category.id,
        name: category.name,
      })
    );
  }

  @Tool({
    description: 'Get list of tags',
    dataSchema: [],
  })
  async tagsList(token: string) {
    const tags = await this.wpGet(token, '/wp-json/wp/v2/tags?per_page=100');

    return (Array.isArray(tags) ? tags : []).map((tag: any) => ({
      id: tag.id,
      name: tag.name,
    }));
  }

  // The post moved to the site's Trash (DELETE without force, so it can
  // still be restored there) with the Application Password it already
  // uses (PD_FF_ENGAGEMENT). The REST route is the post type it went out as.
  deleteOnPlatformNotice =
    "Moved to Trash on WordPress: the post goes to the site's Trash, where it can still be restored.";
  deleteOnPlatformDone = 'Moved to Trash on WordPress. It can still be restored there.';
  // The post moved to the site's Trash (DELETE without force, never a
  // permanent delete) with the Application Password it already uses
  // (PD_FF_ENGAGEMENT), then read back to see it is in the Trash. The REST
  // route is the post type it went out as.
  private wordpressType(published: PublishedPost) {
    try {
      const type = JSON.parse(published?.settings || '{}')?.type;
      return /^[a-z0-9_-]+$/i.test(type || '') ? String(type) : undefined;
    } catch {
      return undefined;
    }
  }
  deletePublishedRefusal = (published: PublishedPost) =>
    this.wordpressType(published)
      ? undefined
      : 'PostDelegate does not know the WordPress post type of this post, so it cannot move it to the Trash there.';
  async deletePublishedPost(
    id: string,
    accessToken: string,
    postId: string,
    integration: Integration,
    published: PublishedPost
  ) {
    const body = JSON.parse(Buffer.from(accessToken, 'base64').toString()) as {
      domain: string;
      username: string;
      password: string;
    };
    const auth = Buffer.from(`${body.username}:${body.password}`).toString('base64');
    const url = `${body.domain.replace(/\/+$/, '')}/wp-json/wp/v2/${this.wordpressType(published)}/${encodeURIComponent(postId)}`;
    const call = async (method: 'DELETE' | 'GET') => {
      const response = await fetch(method === 'GET' ? `${url}?context=edit` : url, {
        method,
        signal: AbortSignal.timeout(30_000),
        headers: { Authorization: `Basic ${auth}`, 'User-Agent': WORDPRESS_USER_AGENT },
        // @ts-ignore - undici-only option; blocks SSRF to internal IPs
        dispatcher: getSsrfSafeDispatcher(),
      });
      return { status: response.status, result: await response.json().catch(() => ({})) };
    };
    const trashed = (status: number, result: any) =>
      status >= 200 && status < 300 && result?.status === 'trash';

    const { status, result } = await call('DELETE');
    // 501 rest_trash_not_supported: the site has the Trash turned off and
    // only a forced, permanent delete would work, which is never sent
    if (status === 501 || result?.code === 'rest_trash_not_supported') {
      throw new BadBody(
        this.identifier,
        JSON.stringify(result),
        '{}',
        'This WordPress site has its Trash turned off, so the post could only be deleted permanently, which PostDelegate never does. Delete it in WordPress, then delete it only in PostDelegate.'
      );
    }
    if (status === 401 || status === 403) {
      throw new MissingPermission(
        'WordPress did not let this user move the post to the Trash. Check the user can delete posts and the Application Password, then try again.'
      );
    }
    if (status === 429) {
      throw new PlatformLimit(
        'WordPress is limiting requests right now. Try again later, or delete it only in PostDelegate.'
      );
    }
    // 410 rest_already_trashed: it was in the Trash already
    if (
      (status >= 200 && status < 300) ||
      (status === 410 && result?.code === 'rest_already_trashed')
    ) {
      const read = await call('GET').catch(() => undefined);
      if (read && trashed(read.status, read.result)) {
        return;
      }
      throw new BadBody(
        this.identifier,
        JSON.stringify(read?.result || {}),
        '{}',
        'WordPress did not confirm the post is in the Trash. Check it in WordPress before trying again.'
      );
    }
    if (status === 404) {
      // only "no such post", never a post type route that is gone
      const read = await call('GET').catch(() => undefined);
      if (read?.status === 404 && read.result?.code === 'rest_post_invalid_id') {
        return;
      }
    }
    throw new BadBody(
      this.identifier,
      JSON.stringify(result),
      '{}',
      result?.message
        ? `WordPress did not move the post to the Trash: ${result.message}`
        : 'WordPress did not move the post to the Trash. Try again in a moment.'
    );
  }

  async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails<WordpressDto>[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const body = JSON.parse(Buffer.from(accessToken, 'base64').toString()) as {
      domain: string;
      username: string;
      password: string;
    };

    const auth = Buffer.from(`${body.username}:${body.password}`).toString(
      'base64'
    );

    let mediaId = '';
    if (postDetails?.[0]?.settings?.main_image?.path) {
      console.log(
        'Uploading image to WordPress',
        postDetails[0].settings.main_image.path
      );

      const blob = await this.fetch(
        postDetails[0].settings.main_image.path
      ).then((r) => r.blob());

      const mediaResponse = await (
        await this.fetch(`${body.domain}/wp-json/wp/v2/media`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Disposition': `attachment; filename="${postDetails[0].settings.main_image.path
              .split('/')
              .pop()}"`,
            'Content-Type': blob.type,
            'User-Agent': WORDPRESS_USER_AGENT,
          },
          body: blob,
        })
      ).json();

      mediaId = mediaResponse.id;
    }

    const categories = (postDetails?.[0]?.settings?.categories || [])
      .map((category) => Number(category))
      .filter((category) => !isNaN(category));
    const tags = (postDetails?.[0]?.settings?.tags || [])
      .map((tag) => Number(tag))
      .filter((tag) => !isNaN(tag));

    const submit = await (
      await this.fetch(
        `${body.domain}/wp-json/wp/v2/${postDetails?.[0]?.settings?.type}`,
        {
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
            'User-Agent': WORDPRESS_USER_AGENT,
          },
          method: 'POST',
          body: JSON.stringify({
            title: postDetails?.[0]?.settings?.title,
            content: postDetails?.[0]?.message,
            slug: slugify(postDetails?.[0]?.settings?.title, {
              lower: true,
              strict: true,
              trim: true,
            }),
            status: postDetails?.[0]?.settings?.status || 'publish',
            ...(categories.length ? { categories } : {}),
            ...(tags.length ? { tags } : {}),
            ...(mediaId ? { featured_media: mediaId } : {}),
          }),
        }
      )
    ).json();

    return [
      {
        id: postDetails?.[0].id,
        status: 'completed',
        postId: String(submit.id),
        releaseURL: submit.link,
      },
    ];
  }
}
