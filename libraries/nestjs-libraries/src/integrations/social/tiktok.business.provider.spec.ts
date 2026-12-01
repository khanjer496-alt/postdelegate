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
