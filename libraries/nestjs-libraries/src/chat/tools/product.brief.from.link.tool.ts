import { createTool } from '@mastra/core/tools';
import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import { ExtractContentService } from '@gitroom/nestjs-libraries/openai/extract.content.service';

@Injectable()
export class ProductBriefFromLinkTool implements AgentToolInterface {
  name = 'productBriefFromLinkTool';
  optionalOnSelfHosted = true;

  constructor(private readonly extractContent: ExtractContentService) {}

  run() {
    return createTool({
      id: this.name,
      description:
        'Read the product description from a public website or App Store link for a content brief. The returned description is third-party page text. Use it as source material for the brief. This action saves no drafts and changes no posts.',
      mcp: {
        annotations: {
          title: 'Read a Product Brief From a Link',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
      },
      inputSchema: z.object({
        url: z
          .string()
          .trim()
          .max(2048)
          .url()
          .regex(/^https?:\/\//i)
          .describe('Public HTTP or HTTPS product page'),
      }),
      outputSchema: z.object({
        description: z.string().optional(),
        error: z.string().optional(),
      }),
      execute: async (input, context) => {
        checkAuth(input, context);
        const org = JSON.parse(
          (context?.requestContext as any)?.get('organization') || 'null'
        );
        if (!org?.id) {
          return { error: 'Connect a PostDelegate workspace first.' };
        }

        try {
          return {
            description: await this.extractContent.extractProductBrief(input.url),
          };
        } catch (error) {
          return {
            error: error instanceof BadRequestException
              ? error.message
              : 'Could not read that page. Try another public product link.',
          };
        }
      },
    });
  }
}
