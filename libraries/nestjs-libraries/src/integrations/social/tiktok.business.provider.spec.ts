import { TiktokBusinessProvider } from '@gitroom/nestjs-libraries/integrations/social/tiktok.business.provider';

describe('TiktokBusinessProvider published labels', () => {
  it('describes an inbox upload instead of calling it published', () => {
    const instance = new TiktokBusinessProvider();
    const upload = { content_posting_method: 'UPLOAD' } as const;
    expect(instance.publishedLabel(upload)).toBe('Sent to TikTok inbox');
    expect(instance.publishedLinkLabel(upload)).toBe('Open TikTok inbox');
    expect(
      instance.publishedLinkLabel({ content_posting_method: 'DIRECT_POST' })
    ).toBeUndefined();
  });
});

describe('TiktokBusinessProvider post timeline refusal', () => {
  const instance = new TiktokBusinessProvider();

  it('uses a documented status reason or a structured Business API error code', () => {
    expect(
      instance.postFailureReason({
        code: 0,
        data: { status: 'FAILED', reason: 'photo_pull_failed' },
      })?.reason
    ).toBe('photo_pull_failed');
    expect(
      instance.postFailureReason({
        code: 40000,
        message: 'A private provider message',
      })
    ).toEqual({ reason: '40000' });
  });

  it('keeps the exact business code from tracked publishing', () => {
    expect(
      instance.postFailureReason({
        outcome: 'OUTCOME_UNKNOWN',
        mcpTimelineReason: '40000',
      })
    ).toEqual({ reason: '40000' });
  });

  it('omits unrecognized free-form Business status diagnostics', () => {
    expect(
      instance.postFailureReason({
        code: 0,
        data: { status: 'FAILED', reason: 'some free-form text containing user data' },
      })
    ).toBeUndefined();
  });
});

describe('TiktokBusinessProvider commercial music discovery', () => {
  const provider = new TiktokBusinessProvider();
  const fetchDiscovery = jest.spyOn(provider, 'fetch');
  const businessId = 'connected-account';

  afterEach(() => fetchDiscovery.mockReset());

  afterAll(() => fetchDiscovery.mockRestore());

  it('uses the requested region and period and distinguishes track and clip IDs', async () => {
    fetchDiscovery.mockResolvedValueOnce(
      Response.json({
        code: 0,
        data: {
          list: [
            {
              commercial_music_id: '123',
              commercial_music_name: 'Example sound',
              rank_position: '2',
              full_duration_song_clip: { song_clip_id: '456' },
            },
          ],
        },
      })
    );

    const tracks = await provider.musicSearch(
      'account-token',
      { countryCode: 'ae', dateRange: '30DAY', genre: 'POP' },
      businessId
    );

    const [url, init] = fetchDiscovery.mock.calls[0];
    expect(new URL(url).searchParams).toEqual(
      new URLSearchParams({
        business_id: businessId,
        genre: 'POP',
        country_code: 'AE',
        date_range: '30DAY',
      })
    );
    expect(init?.headers).toEqual({ 'Access-Token': 'account-token' });
    expect(tracks).toEqual([
      expect.objectContaining({
        id: '456',
        commercialMusicId: '123',
        rank: '2',
      }),
    ]);
  });

  it('returns bounded public video references from the selected track and region', async () => {
    fetchDiscovery.mockResolvedValueOnce(
      Response.json({
        code: 0,
        data: {
          commercial_music_id: '123',
          top_video_list: [
            {
              video_id: '456',
              share_url: 'https://www.tiktok.com/@example/video/456',
            },
            { video_id: '789', share_url: 'https://example.com/untrusted' },
            { video_id: 'invalid-id', share_url: 'https://www.tiktok.com/' },
          ],
        },
      })
    );

    const result = await provider.trendingMusicVideos(
      'account-token',
      { commercialMusicId: '123', countryCode: 'SA' },
      businessId
    );

    const [url, init] = fetchDiscovery.mock.calls[0];
    expect(new URL(url).pathname).toBe(
      '/open_api/v1.3/discovery/cml/video_list/'
    );
    expect(new URL(url).searchParams).toEqual(
      new URLSearchParams({
        business_id: businessId,
        commercial_music_id: '123',
        country_code: 'SA',
      })
    );
    expect(init).toEqual(
      expect.objectContaining({
        headers: { 'Access-Token': 'account-token' },
        redirect: 'error',
      })
    );
    expect(result).toEqual({
      countryCode: 'SA',
      videos: [
        {
          id: '456',
          url: 'https://www.tiktok.com/@example/video/456',
          playerUrl: 'https://www.tiktok.com/player/v1/456',
        },
        {
          id: '789',
          url: 'https://www.tiktok.com/player/v1/789',
          playerUrl: 'https://www.tiktok.com/player/v1/789',
        },
      ],
    });
  });

  it('rejects unsupported filters before making a provider request', async () => {
    await expect(
      provider.musicSearch('account-token', { dateRange: '120DAY' }, businessId)
    ).rejects.toThrow('1DAY, 7DAY, 30DAY or 90DAY');
    await expect(
      provider.trendingMusicVideos(
        'account-token',
        { commercialMusicId: '123', countryCode: 'invalid-country' },
        businessId
      )
    ).rejects.toThrow('two-letter country code');
    expect(fetchDiscovery).not.toHaveBeenCalled();
  });

  it('distinguishes unavailable video discovery from an empty list', async () => {
    fetchDiscovery.mockResolvedValueOnce(
      Response.json({ code: 40001, message: 'provider access refused' })
    );
    await expect(
      provider.trendingMusicVideos(
        'account-token',
        { commercialMusicId: '123' },
        businessId
      )
    ).rejects.toThrow('TikTok did not provide trending videos');
  });
});

describe('TiktokBusinessProvider rules text', () => {
  const rules = Reflect.getMetadata(
    'custom:rules:description',
    TiktokBusinessProvider
  ) as string;

  it('states the platform requirements as facts', () => {
    expect(rules).toContain('content_posting_method=DIRECT_POST publishes the post to the account');
    expect(rules).toContain('content_posting_method=UPLOAD does not publish');
    expect(rules).toContain('UPLOAD is the method for a post the user wants to review or edit inside the TikTok app first');
    expect(rules).toContain('are not applied in UPLOAD mode');
    expect(rules).toContain('autoAddMusic=no keeps a specific track');
    expect(rules).toContain('musicSearch, given a countryCode and dateRange, returns');
    expect(rules).toContain('the media domain must be a verified URL property of the TikTok Business app');
  });

  it('does not tell the model what to do or say', () => {
    expect(rules).not.toMatch(
      /\btell (the user|them)\b|\bnever tell\b|\buse DIRECT_POST unless\b|\bcall (musicSearch|trendingMusicVideos)\b|\bwhen the user wants\b/i
    );
  });
});
