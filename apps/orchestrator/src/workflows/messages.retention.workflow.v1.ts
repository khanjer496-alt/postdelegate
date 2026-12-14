import {
  continueAsNew,
  isCancellation,
  proxyActivities,
  sleep,
} from '@temporalio/workflow';
import type { MessagesActivity } from '@gitroom/orchestrator/activities/messages.activity';

const { deleteExpiredMessagesV1 } = proxyActivities<MessagesActivity>({
  taskQueue: 'main',
  startToCloseTimeout: '30 minutes',
  heartbeatTimeout: '2 minutes',
  retry: {
    initialInterval: '1 minute',
    backoffCoefficient: 2,
    maximumInterval: '30 minutes',
    maximumAttempts: 3,
  },
});

// Once a day: deletes the stored direct messages (Messages inbox) older than
// a year. Ends when the retention is switched off. A failed run waits for the
// next day; what it missed is still there then
export async function messagesRetentionWorkflowV1(): Promise<void> {
  try {
    const result = await deleteExpiredMessagesV1({});
    if (!result.enabled) return;
  } catch (error) {
    if (isCancellation(error)) throw error;
  }
  await sleep('24 hours');
  return continueAsNew<typeof messagesRetentionWorkflowV1>();
}
