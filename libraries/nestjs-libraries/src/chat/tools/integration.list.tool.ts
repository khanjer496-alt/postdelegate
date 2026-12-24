import {
  AgentToolInterface,
} from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import z from 'zod';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';

@Injectable()
export class IntegrationListTool implements AgentToolInterface {
  constructor(
    private _integrationService: IntegrationService,
    private _integrationManager: IntegrationManager
  ) {}
  name = 'integrationList';

  run() {
    return createTool({
      id: 'integrationList',
      description: `
Lists the channels (integrations) connected to the workspace that take posts. A channel that was turned off in PostDelegate is still listed: a draft can be saved on it, but nothing publishes on it until it is turned on again. Optional input group, a group (customer) id as returned by groupList, limits the list to that group's channels.
Returns, per channel, its id, name, picture and platform identifier.
`,
      inputSchema: z.object({
        group: z
          .string()
          .optional()
          .describe(
            'Optional group (customer) id from the groupList tool to filter the integrations'
          ),
      }),
      mcp: {
        annotations: {
          title: 'List Integrations',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      outputSchema: z.object({
        output: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            picture: z.string(),
            platform: z.string(),
          })
        ),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const organizationId = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        ).id;

        return {
          output: (
            await this._integrationService.getIntegrationsList(organizationId)
          )
            .filter((p) => !inputData.group || p.customer?.id === inputData.group)
            // a channel only the Messages inbox uses (messagingOnly) takes no
            // posts, it is not listed
            .filter(
              (p) =>
                !this._integrationManager.getSocialIntegration(
                  p.providerIdentifier
                )?.messagingOnly
            )
            .map((p) => ({
              name: p.customName || p.name,
              id: p.id,
              disabled: p.disabled,
              // why it is off: 'USER', 'PLAN_LIMIT' or null
              disabledReason: p.disabledReason,
              picture: p.picture || '/no-picture.jpg',
              platform: p.providerIdentifier,
              display: p.profile,
              type: p.type,
              customer: p.customer
                ? {
                    id: p.customer.id,
                    name: p.customer.name,
                  }
                : undefined,
            })),
        };
      },
    });
  }
}
