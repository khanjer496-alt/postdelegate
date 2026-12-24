import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import {
  IntegrationManager,
  socialIntegrationList,
} from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { RefreshToken } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { timer } from '@gitroom/helpers/utils/timer';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';

@Injectable()
export class IntegrationTriggerTool implements AgentToolInterface {
  constructor(
    private _integrationManager: IntegrationManager,
    private _integrationService: IntegrationService,
    private _refreshIntegrationService: RefreshIntegrationService
  ) {}
  name = 'triggerTool';

  run() {
    return createTool({
      id: 'triggerTool',
      description: `
Runs one of a platform's helper functions on a connected channel and returns the provider's answer, for example a list of ids, pages or search results used for post settings or mentions.
Input: integrationId (a channel id from integrationList), methodName (a helper methodName from the tools that integrationSchema returns for the channel's platform) and dataSchema (the helper's input as key/value pairs, [] when it takes none).
Calls the social network's API. When the channel's access token has expired, the stored token is refreshed; when that refresh fails, the channel is marked as needing to be reconnected and the workspace is notified. Returns an error when the channel, its platform or the method is not found, or when the provider call fails.
`,
      mcp: {
        annotations: {
          title: 'Trigger Integration Tool',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: true,
        },
      },
      inputSchema: z.object({
        integrationId: z.string().describe('The channel id, as returned by integrationList'),
        methodName: z
          .string()
          .describe(
            "A helper methodName from the tools that integrationSchema returns for the channel's platform"
          ),
        dataSchema: z
          .array(
            z.object({
              key: z.string().describe('Name of an input key of the helper'),
              value: z.string().describe('Value of the key'),
            })
          )
          .describe(
            'Inputs of the helper as key and value pairs; an empty list when it takes none'
          ),
      }),
      outputSchema: z.object({
        output: z.union([
          z.array(z.record(z.string(), z.any())),
          z.record(z.string(), z.any()),
          z.string(),
        ]),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const organizationId = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        ).id;

        const getIntegration =
          await this._integrationService.getIntegrationById(
            organizationId,
            inputData.integrationId
          );

        if (!getIntegration) {
          throw new Error(
            'Integration not found, use integrationList to get a valid integration id'
          );
        }

        const integrationProvider = socialIntegrationList.find(
          (p) => p.identifier === getIntegration.providerIdentifier
        )!;

        if (!integrationProvider) {
          throw new Error(
            'Integration provider not found, use integrationList to get a valid integration id'
          );
        }

        const tools = this._integrationManager.getAllTools();
        if (
          // @ts-ignore
          !tools[integrationProvider.identifier].some(
            (p) => p.methodName === inputData.methodName
          ) ||
          // @ts-ignore
          !integrationProvider[inputData.methodName]
        ) {
          throw new Error(
            `Method "${inputData.methodName}" not found for this integration, use integrationSchema to get the callable tools`
          );
        }

        let refreshed = false;
        while (true) {
          try {
            // @ts-ignore
            const load = await integrationProvider[inputData.methodName](
              getIntegration.token,
              inputData.dataSchema.reduce(
                (all: Record<string, string>, current: { key: string; value: string }) => ({
                  ...all,
                  [current.key]: current.value,
                }),
                {} as Record<string, string>
              ),
              getIntegration.internalId,
              getIntegration
            );

            return { output: load };
          } catch (err) {
            if (err instanceof RefreshToken && !refreshed) {
              refreshed = true;
              const data = await this._refreshIntegrationService.refresh(
                getIntegration
              );

              if (!data) {
                // a refused refresh has flagged the channel by now; without a
                // flag the network could not be asked, the channel is kept
                const after = await this._integrationService.getIntegrationById(
                  organizationId,
                  inputData.integrationId
                );
                throw new Error(
                  after?.refreshNeeded
                    ? 'The channel was disconnected because its token expired, the user needs to reconnect it in PostDelegate'
                    : 'The token of the channel could not be refreshed right now, try again later'
                );
              }

              const { accessToken } = data;

              if (accessToken) {
                getIntegration.token = accessToken;

                if (integrationProvider.refreshWait) {
                  await timer(10000);
                }

                continue;
              }
            }

            if (err instanceof RefreshToken) {
              throw new Error(
                'The provider rejected the credentials even after refreshing the token, the user needs to reconnect the channel in PostDelegate'
              );
            }

            throw new Error(
              `Provider call failed: ${
                err instanceof Error && err.message
                  ? err.message
                  : 'unexpected error'
              }`
            );
          }
        }
      },
    });
  }
}
