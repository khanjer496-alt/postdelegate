import {
  AuthTokenDetails,
  PostDetails,
  PostResponse,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
  SocialAbstract,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import dayjs from 'dayjs';
import { Integration } from '@prisma/client';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { DevToSettingsDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/dev.to.settings.dto';
import { Tool } from '@gitroom/nestjs-libraries/integrations/tool.decorator';

export class DevToProvider extends SocialAbstract implements SocialProvider {
  override maxConcurrentJob = 3; // Dev.to has moderate publishing limits
  identifier = 'devto';
  name = 'Dev.to';
  isBetweenSteps = false;
  editor = 'markdown' as const;
  scopes = [] as string[];

  // dev.to articles are always created published, on dev.to itself
  isPublicReleaseURL(releaseURL: string) {
    return /^https:\/\/dev\.to\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/.test(
      releaseURL
    );
  }

  maxLength() {
    return 100000;
  }
  dto = DevToSettingsDto;

  async generateAuthUrl() {
    const state = makeSecureId(6);
    return {
      url: state,
      codeVerifier: makeSecureId(10),
      state,
    };
  }

  override handleErrors(body: string) {
    if (body.indexOf('Canonical url has already been taken') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Canonical URL already exists',
      };
    }

    return undefined;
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

  async customFields() {
    return [
      {
        key: 'apiKey',
        label: 'API key',
        validation: `/^.{3,}$/`,
        type: 'password' as const,
      },
    ];
  }

  async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    const body = JSON.parse(Buffer.from(params.code, 'base64').toString());
    try {
      const { name, id, profile_image, username } = await (
        await fetch('https://dev.to/api/users/me', {
          headers: {
            'api-key': body.apiKey,
          },
        })
      ).json();

      return {
        refreshToken: '',
        expiresIn: dayjs().add(100, 'years').unix() - dayjs().unix(),
        accessToken: body.apiKey,
        id,
        name,
        picture: profile_image || '',
        username,
      };
    } catch (err) {
      return 'Invalid credentials';
    }
  }

  @Tool({ description: 'Tag list', dataSchema: [] })
  async tags(token: string) {
    const tags = await (
      await fetch('https://dev.to/api/tags?per_page=1000&page=1', {
        headers: {
          'api-key': token,
        },
      })
    ).json();

    return tags.map((p: any) => ({ value: p.id, label: p.name }));
  }

  @Tool({ description: 'Organization list', dataSchema: [] })
  async organizations(token: string) {
    const orgs = await (
      await fetch('https://dev.to/api/articles/me/all?per_page=1000', {
        headers: {
          'api-key': token,
        },
      })
    ).json();

    const allOrgs: string[] = [
      ...new Set(
        orgs
          .flatMap((org: any) => org?.organization?.username)
          .filter((f: string) => f)
      ),
    ] as string[];
    const fullDetails = await Promise.all(
      allOrgs.map(async (org: string) => {
        return (
          await fetch(`https://dev.to/api/organizations/${org}`, {
            headers: {
              'api-key': token,
            },
          })
        ).json();
      })
    );

    return fullDetails.map((org: any) => ({
      id: org.id,
      name: org.name,
      username: org.username,
    }));
  }

  // dev.to's API can't delete an article, only unpublish it: PUT with
  // published: false and the API key it already uses (PD_FF_ENGAGEMENT).
  // The article is hidden from readers and kept as a draft, never called
  // deleted. It counts only when the public read no longer finds it.
  deleteOnPlatformLabel = 'Also unpublish it on dev.to';
  deleteOnPlatformVerb = 'unpublished';
  deleteOnPlatformHint =
    "dev.to can't delete articles through its API, so the article is unpublished there: hidden from readers and kept as a draft in your dev.to dashboard.";
  async deletePublishedPost(id: string, accessToken: string, postId: string) {
    const article = `https://dev.to/api/articles/${encodeURIComponent(postId)}`;
    const call = (url: string, init: RequestInit = {}) =>
      fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
    const response = await call(article, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'api-key': accessToken },
      body: JSON.stringify({ article: { published: false } }),
    });
    const text = await response.text().catch(() => '');
    if (response.status === 401) {
      throw new RefreshToken(this.identifier, text, '{}', 'dev.to API key no longer works');
    }
    if (response.status === 403) {
      throw new MissingPermission(
        'dev.to did not let this API key unpublish the article. Reconnect dev.to with a key of the article author, then try again.'
      );
    }
    if (response.status === 429) {
      throw new PlatformLimit(
        'dev.to is limiting requests right now. Try again in a minute, or delete it only in PostDelegate.'
      );
    }
    if (!response.ok && response.status !== 404) {
      throw new BadBody(
        this.identifier,
        text,
        '{}',
        'dev.to did not unpublish the article. Try again in a moment.'
      );
    }
    // proof: it is among the account's unpublished articles, or readers no
    // longer find it while the account still reads fine
    const unpublished = await call(
      'https://dev.to/api/articles/me/unpublished?per_page=1000',
      { headers: { 'api-key': accessToken } }
    )
      .then(async (r) => (r.ok ? ((await r.json()) as { id: number }[]) : []))
      .catch(() => []);
    if (response.ok && unpublished.some((a) => String(a?.id) === String(postId))) {
      return "Unpublished on dev.to: it's hidden from readers and kept as a draft in your dev.to dashboard.";
    }
    const read = await call(article).catch(() => undefined);
    const me = await call('https://dev.to/api/users/me', {
      headers: { 'api-key': accessToken },
    }).catch(() => undefined);
    if (read?.status !== 404 || !me?.ok) {
      throw new BadBody(
        this.identifier,
        text,
        '{}',
        read?.ok
          ? 'dev.to did not unpublish the article, readers can still see it. Try again later, or delete it only in PostDelegate.'
          : 'dev.to could not confirm the article was unpublished. Try again in a moment.'
      );
    }
    return response.ok
      ? "Unpublished on dev.to: it's hidden from readers and kept as a draft in your dev.to dashboard."
      : 'The article is no longer on dev.to.';
  }

  async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const { settings } = postDetails?.[0] || { settings: {} };
    const { id: postId, url } = await (
      await this.fetch(`https://dev.to/api/articles`, {
        method: 'POST',
        body: JSON.stringify({
          article: {
            title: settings.title,
            body_markdown: postDetails?.[0].message,
            published: true,
            ...(settings?.main_image?.path
              ? { main_image: settings?.main_image?.path }
              : {}),
            tags: settings?.tags?.map((t: any) => t.label),
            organization_id: settings.organization,
            ...(settings.canonical
              ? { canonical_url: settings.canonical }
              : {}),
          },
        }),
        headers: {
          'Content-Type': 'application/json',
          'api-key': accessToken,
        },
      })
    ).json();

    return [
      {
        id: postDetails?.[0].id,
        status: 'completed',
        postId: String(postId),
        releaseURL: url,
      },
    ];
  }
}
