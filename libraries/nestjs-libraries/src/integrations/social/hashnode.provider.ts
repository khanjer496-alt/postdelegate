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
import { tags } from '@gitroom/nestjs-libraries/integrations/social/hashnode.tags';
import { jsonToGraphQLQuery } from 'json-to-graphql-query';
import { HashnodeSettingsDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/hashnode.settings.dto';
import dayjs from 'dayjs';
import { Integration } from '@prisma/client';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { Tool } from '@gitroom/nestjs-libraries/integrations/tool.decorator';
import { DashboardFunction } from '@gitroom/nestjs-libraries/integrations/dashboard.function.decorator';

export class HashnodeProvider extends SocialAbstract implements SocialProvider {
  override maxConcurrentJob = 3; // Hashnode has lenient publishing limits
  identifier = 'hashnode';
  name = 'Hashnode';
  isBetweenSteps = false;
  scopes = [] as string[];
  editor = 'markdown' as const;

  // a post on a hashnode.dev subdomain is public. A publication on a domain of
  // its own gets no link: the host then comes back from the API and we cannot
  // vouch that it is a public site
  isPublicReleaseURL(releaseURL: string) {
    return /^https:\/\/[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.hashnode\.dev\/[A-Za-z0-9._-]+$/.test(
      releaseURL
    );
  }

  maxLength() {
    return 10000;
  }
  dto = HashnodeSettingsDto;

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
      const {
        data: {
          me: { name, id, profilePicture, username },
        },
      } = await (
        await fetch('https://gql-beta.hashnode.com', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `${body.apiKey}`,
          },
          body: JSON.stringify({
            query: `
                    query {
                      me {
                        name,
                        id,
                        profilePicture
                        username
                      }
                    }
                `,
          }),
        })
      ).json();

      return {
        refreshToken: '',
        expiresIn: dayjs().add(100, 'years').unix() - dayjs().unix(),
        accessToken: body.apiKey,
        id,
        name,
        picture: profilePicture || '',
        username,
      };
    } catch (err) {
      return 'Invalid credentials';
    }
  }

  @DashboardFunction()
  async tags() {
    return tags.map((tag) => ({ value: tag.objectID, label: tag.name }));
  }

  @Tool({ description: 'Tags', dataSchema: [] })
  tagsList() {
    return tags;
  }

  @Tool({ description: 'Publications', dataSchema: [] })
  async publications(accessToken: string) {
    const {
      data: {
        me: {
          publications: { edges },
        },
      },
    } = await (
      await fetch('https://gql-beta.hashnode.com', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `${accessToken}`,
        },
        body: JSON.stringify({
          query: `
            query {
              me {
                publications (first: 50) {
                  edges{
                    node {
                      id
                      title
                    }
                  }
                }
              }
            }
                `,
        }),
      })
    ).json();

    return edges.map(
      ({ node: { id, title } }: { node: { id: string; title: string } }) => ({
        id,
        name: title,
      })
    );
  }

  // removePost with the Personal Access Token it already uses
  // (PD_FF_ENGAGEMENT). A post Hashnode can't find counts as deleted only
  // when reading it back finds nothing too.
  async deletePublishedPost(id: string, accessToken: string, postId: string) {
    const call = async (query: string) => {
      const response = await fetch('https://gql-beta.hashnode.com', {
        method: 'POST',
        signal: AbortSignal.timeout(30_000),
        headers: { 'Content-Type': 'application/json', Authorization: `${accessToken}` },
        body: JSON.stringify({ query, variables: { id: postId } }),
      });
      if (response.status === 429) {
        throw new PlatformLimit(
          'Hashnode is limiting requests right now. Try again later, or delete it only in PostDelegate.'
        );
      }
      return { status: response.status, ...(await response.json().catch(() => ({}))) };
    };
    const removed = await call(
      'mutation ($id: ID!) { removePost(input: { id: $id }) { post { id } } }'
    );
    if (removed?.data?.removePost?.post?.id) {
      return;
    }
    const code = removed?.errors?.[0]?.extensions?.code;
    if (code === 'UNAUTHENTICATED' || removed.status === 401) {
      throw new RefreshToken(this.identifier, JSON.stringify(removed), '{}', 'Hashnode access expired');
    }
    if (code === 'FORBIDDEN') {
      throw new MissingPermission(
        'Hashnode did not let this token delete the post. Connect Hashnode with a token of the post author, then try again.'
      );
    }
    if (code === 'NOT_FOUND') {
      const read = await call('query ($id: ID!) { post(id: $id) { id } }');
      if (read?.data && read.data.post === null) {
        return;
      }
    }
    throw new BadBody(
      this.identifier,
      JSON.stringify(removed),
      '{}',
      'Hashnode did not delete the post. Try again in a moment.'
    );
  }

  async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const { settings } = postDetails?.[0] || { settings: {} };
    const query = jsonToGraphQLQuery(
      {
        mutation: {
          publishPost: {
            __args: {
              input: {
                title: settings.title,
                publicationId: settings.publication,
                ...(settings.canonical
                  ? { originalArticleURL: settings.canonical }
                  : {}),
                contentMarkdown: postDetails?.[0].message,
                tags: settings.tags.map((tag: any) => ({
                  slug: tags.find((t) => t.objectID === tag.value)?.slug,
                })),
                ...(settings.subtitle ? { subtitle: settings.subtitle } : {}),
                ...(settings.main_image
                  ? {
                      coverImage: `${
                        settings?.main_image?.path?.indexOf('http') === -1
                          ? `${process.env.NEXT_PUBLIC_BACKEND_URL}/${process.env.NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY}`
                          : ``
                      }${settings?.main_image?.path}`,
                    }
                  : {}),
              },
            },
            post: {
              id: true,
              url: true,
            },
          },
        },
      },
      { pretty: true }
    );

    const { data, errors } = await (
      await this.fetch('https://gql-beta.hashnode.com', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `${accessToken}`,
        },
        body: JSON.stringify({
          query,
        }),
      })
    ).json();

    if (errors?.length || !data?.publishPost?.post) {
      throw new BadBody(
        this.identifier,
        JSON.stringify(errors || data || {}),
        '{}',
        errors?.[0]?.message || 'Hashnode could not publish the post'
      );
    }

    const {
      publishPost: {
        post: { id: postId, url },
      },
    } = data;

    return [
      {
        id: postDetails?.[0].id,
        status: 'completed',
        postId: postId,
        releaseURL: url,
      },
    ];
  }
}
