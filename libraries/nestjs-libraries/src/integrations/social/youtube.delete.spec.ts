const mockVideos = { delete: jest.fn(), list: jest.fn() };
jest.mock('googleapis', () => ({
  google: {
    auth: { OAuth2: class { setCredentials = jest.fn(); } },
    youtube: () => ({ videos: mockVideos }),
    youtubeAnalytics: () => ({}),
    oauth2: () => ({}),
  },
}));
import 'reflect-metadata';
import { YoutubeProvider } from '@gitroom/nestjs-libraries/integrations/social/youtube.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

const FORCE_SSL = 'https://www.googleapis.com/auth/youtube.force-ssl';
const original = process.env.YOUTUBE_OPTIONAL_SCOPES;
afterEach(() => {
  jest.clearAllMocks();
  if (original === undefined) delete process.env.YOUTUBE_OPTIONAL_SCOPES;
  else process.env.YOUTUBE_OPTIONAL_SCOPES = original;
});
const googleError = (status: number, reason?: string, message = 'error') =>
  Object.assign(new Error(message), {
    response: {
      status,
      data: { error: { message, errors: reason ? [{ reason }] : [] } },
    },
  });

describe('YouTube delete scope', () => {
  it('keeps the verified default scopes and never offers the delete by default', () => {
    delete process.env.YOUTUBE_OPTIONAL_SCOPES;
    const provider = new YoutubeProvider();
    expect(provider.scopes).toEqual([
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/youtube.upload',
    ]);
    expect(provider.deletePublishedAvailable).toBe(false);
  });

  it('requests youtube.force-ssl only when YOUTUBE_OPTIONAL_SCOPES lists its full URL', () => {
    process.env.YOUTUBE_OPTIONAL_SCOPES = 'youtube.force-ssl';
    expect(new YoutubeProvider().deletePublishedAvailable).toBe(false);

    process.env.YOUTUBE_OPTIONAL_SCOPES = ` ${FORCE_SSL} `;
    const provider = new YoutubeProvider();
    expect(provider.scopes).toContain(FORCE_SSL);
    expect(provider.deletePublishedAvailable).toBe(true);
    // a person who did not grant it still connects
    expect(
      provider.checkScopes(provider.scopes, provider.scopes.filter((s) => s !== FORCE_SSL))
    ).toBe(true);
    expect(
      (provider as any).hasAuthorizationScopes(
        provider.scopes.filter((s) => s !== FORCE_SSL)
      )
    ).toBe(true);
  });
});

describe('YoutubeProvider.deletePublishedPost', () => {
  it('deletes the video by id', async () => {
    mockVideos.delete.mockResolvedValue({ status: 204 });
    await new YoutubeProvider().deletePublishedPost('channel', 'token', 'vid-1');
    expect(mockVideos.delete).toHaveBeenCalledWith({ id: 'vid-1' }, { timeout: 30_000 });
    expect(mockVideos.list).not.toHaveBeenCalled();
  });

  it('counts a 404 as deleted only when the channel can no longer find it', async () => {
    mockVideos.delete.mockRejectedValue(googleError(404, 'videoNotFound'));
    mockVideos.list.mockResolvedValueOnce({ data: { items: [] } });
    await expect(
      new YoutubeProvider().deletePublishedPost('channel', 'token', 'vid-1')
    ).resolves.toBeUndefined();

    mockVideos.list.mockResolvedValueOnce({ data: { items: [{ id: 'vid-1' }] } });
    await expect(
      new YoutubeProvider().deletePublishedPost('channel', 'token', 'vid-1')
    ).rejects.toThrow('YouTube did not delete the video, it is still there.');

    mockVideos.list.mockRejectedValueOnce(googleError(500));
    await expect(
      new YoutubeProvider().deletePublishedPost('channel', 'token', 'vid-1')
    ).rejects.toThrow('YouTube could not confirm the video was deleted.');
  });

  it.each([
    [googleError(403, 'insufficientPermissions', 'Request had insufficient authentication scopes.'), MissingPermission],
    [googleError(403, 'quotaExceeded'), PlatformLimit],
    [googleError(429, 'rateLimitExceeded'), PlatformLimit],
    [googleError(401, 'authError'), RefreshToken],
    [googleError(403, 'forbidden', 'The video can not be deleted'), BadBody],
  ])('maps %s', async (error, type) => {
    mockVideos.delete.mockRejectedValue(error);
    await expect(
      new YoutubeProvider().deletePublishedPost('channel', 'token', 'vid-1')
    ).rejects.toBeInstanceOf(type);
    expect(mockVideos.list).not.toHaveBeenCalled();
  });
});
