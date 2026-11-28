import {
  continueAsNew,
  isCancellation,
  proxyActivities,
  sleep,
} from '@temporalio/workflow';
import type { TrialOnboardingActivity } from '@gitroom/orchestrator/activities/trial.onboarding.activity';

const { sendActivationEmailsV1 } = proxyActivities<TrialOnboardingActivity>({
  taskQueue: 'main',
  startToCloseTimeout: '30 minutes',
  retry: {
    initialInterval: '1 minute',
    backoffCoefficient: 2,
    maximumInterval: '10 minutes',
    maximumAttempts: 3,
  },
});

const HOUR = 60 * 60 * 1000;

// Every hour, a quarter past it, sends the activation emails: connect a first
// channel a day after signing up, schedule a first post a day after the first
// channel. One day per run, then a fresh history.
export async function activationEmailsWorkflowV1(): Promise<void> {
  for (let i = 0; i < 24; i++) {
    try {
      await sendActivationEmailsV1();
    } catch (error) {
      if (isCancellation(error)) throw error;
    }
    await sleep(HOUR - (Date.now() % HOUR) + 15 * 60 * 1000);
  }
  return continueAsNew<typeof activationEmailsWorkflowV1>();
}
