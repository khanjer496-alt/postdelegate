import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import {
  IntegrationManager,
  socialIntegrationList,
} from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { getValidationSchemas } from '@gitroom/nestjs-libraries/chat/validation.schemas.helper';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';

@Injectable()
export class IntegrationValidationTool implements AgentToolInterface {
  constructor(private _integrationManager: IntegrationManager) {}
  name = 'integrationSchema';

  run() {
    return createTool({
      id: 'integrationSchema',
      description: `
Returns the posting requirements of one social platform: its rules, the maximum length of a post or comment, the schema of the settings a post on that platform takes (the socialPost[].settings of integrationSchedulePostTool), and the platform's helper functions ("tools"). Each helper has a description, a methodName and a dataSchema, and runs through triggerTool to look up values that some settings need, such as channel, board or category ids, or the mention format used to tag people or pages in the content.
An unknown platform returns empty settings and tools.
`,
      mcp: {
        annotations: {
          title: 'Get Integration Schema',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      inputSchema: z.object({
        isPremium: z
          .boolean()
          .describe(
            'Whether the account has a premium subscription on the platform, which raises the maximum length on X; false when unknown'
          ),
        platform: z
          .string()
          .describe(
            `Platform identifier, as in the platform field of integrationList (${socialIntegrationList
              .map((p) => p.identifier)
              .join(', ')})`
          ),
      }),
      outputSchema: z.object({
        output: z.object({
          rules: z.string(),
          maxLength: z
            .number()
            .describe('The maximum length of a post / comment'),
          settings: z
            .any()
            .describe('Schema of the settings a post on this platform takes'),
          tools: z
            .array(
              z.object({
                description: z.string().describe('Description of the tool'),
                methodName: z
                  .string()
                  .describe('The helper name, the methodName input of triggerTool'),
                dataSchema: z
                  .array(
                    z.object({
                      key: z
                        .string()
                        .describe('Name of an input key of the helper'),
                      description: z
                        .string()
                        .describe('Description of the input key'),
                      type: z.string(),
                    })
                  )
                  .describe(
                    'The input keys of the helper, passed as the dataSchema input of triggerTool'
                  ),
              })
            )
            .describe(
              'Helper functions of the platform that look up values some settings need (ids, tags, mention formats); each runs through triggerTool'
            ),
        }),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const integration = socialIntegrationList.find(
          (p) => p.identifier === inputData.platform
        )!;

        if (!integration) {
          return {
            output: {
              rules:
                'Unknown platform. The platform value comes from integrationList.',
              maxLength: 0,
              settings: {},
              tools: [],
            },
          };
        }

        const maxLength = integration.maxLength(inputData.isPremium);
        const schemas = !integration.dto
          ? false
          : getValidationSchemas()[integration.dto.name];
        const tools = this._integrationManager.getAllTools();
        const rules = this._integrationManager.getAllRulesDescription();

        return {
          output: {
            rules: rules[integration.identifier],
            maxLength,
            settings: !schemas ? 'No additional settings required' : schemas,
            tools: tools[integration.identifier],
          },
        };
      },
    });
  }
}
