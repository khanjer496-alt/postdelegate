import { BadRequestException } from '@nestjs/common';
import { RequestContext } from '@mastra/core/request-context';
import { ProductBriefFromLinkTool } from './product.brief.from.link.tool';

jest.mock('@gitroom/nestjs-libraries/openai/extract.content.service', () => ({
  ExtractContentService: class {},
}));

describe('ProductBriefFromLinkTool', () => {
  const url = 'https://apps.apple.com/us/app/example/id123456789';
  const extractProductBrief = jest.fn();
  const tool = new ProductBriefFromLinkTool({ extractProductBrief } as any).run();

  const context = new RequestContext();
  context.set('organization', JSON.stringify({ id: 'org-1' }));

  beforeEach(() => extractProductBrief.mockReset());

  it('returns text from the same protected extractor the composer uses', async () => {
    extractProductBrief.mockResolvedValue('Example\n\nA shared calendar for creative teams.');
    await expect(
      tool.execute!({ url }, { requestContext: context } as any)
    ).resolves.toEqual({
      description: 'Example\n\nA shared calendar for creative teams.',
    });
    expect(extractProductBrief).toHaveBeenCalledWith(url);
  });

  it('does not fetch without a workspace', async () => {
    await expect(
      tool.execute!({ url }, { requestContext: new RequestContext() } as any)
    ).resolves.toEqual({ error: 'Connect a PostDelegate workspace first.' });
    expect(extractProductBrief).not.toHaveBeenCalled();
  });

  it('shows the brief extractor fallback without creating a draft', async () => {
    extractProductBrief.mockRejectedValue(new BadRequestException('Use a public product link.'));
    await expect(
      tool.execute!({ url }, { requestContext: context } as any)
    ).resolves.toEqual({ error: 'Use a public product link.' });
  });
});
