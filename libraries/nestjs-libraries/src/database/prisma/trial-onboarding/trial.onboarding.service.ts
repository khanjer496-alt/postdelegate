import { Injectable, Logger } from '@nestjs/common';
import { escape } from 'lodash';
import { PublishingChannelCatalog } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import { TrialOnboardingRepository } from '@gitroom/nestjs-libraries/database/prisma/trial-onboarding/trial.onboarding.repository';
import {
  EmailService,
  emailButton,
  emailCard,
} from '@gitroom/nestjs-libraries/services/email.service';

const HOUR = 60 * 60 * 1000;
const PAGE = 200;
// emails sent per hourly run, the next run picks up the rest
const RUN_LIMIT = 500;
// Trials that started before the series shipped never get it: without this a
// workspace a few days into its trial would get a "day 1" email on deploy day
export const TRIAL_ONBOARDING_FROM = new Date('2026-11-02T00:00:00.000Z');
const DOCS = 'https://postdelegate.com/docs';
const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// Each step is sent from `after` hours into the trial. A step that wasn't sent
// within a day of that (the orchestrator was down) is skipped, not sent late.
// The trial ending reminder is not a step: Stripe's trial_will_end sends it.
// The day 1 step (connect a channel or schedule a first post) was replaced by
// the activation emails below, sent from activationEmailsWorkflowV1.
export const TRIAL_ONBOARDING_STEPS = [{ step: 'day_3', after: 72 }] as const;

export type TrialOnboardingStep =
  (typeof TRIAL_ONBOARDING_STEPS)[number]['step'];

export type TrialOnboardingEmail = {
  step: 'day_3';
  channels: number;
  agentApproval: boolean;
};

// The activation emails, each sent once per workspace a day after the moment
// it is about: signing up without connecting a channel, and connecting the
// first channel without scheduling a post. Stored as TrialOnboardingEmail
// steps; a workspace that got the retired day 1 email isn't asked again.
export const ACTIVATION_CHANNEL_STEP = 'activation_channel';
export const ACTIVATION_POST_STEP = 'activation_post';
const RETIRED_DAY_1_STEP = 'day_1';
const ACTIVATION_AFTER_HOURS = 24;
// replies to the activation emails, which ask what got in the way
export const ACTIVATION_REPLY_TO = 'support@postdelegate.com';

export type ActivationEmail =
  | { kind: 'connect_channel'; trialStarted: boolean }
  | { kind: 'first_post' };

const paragraph = (html: string) => `<p style="margin:0 0 16px">${html}</p>`;

const heading = (text: string) =>
  `<h2 class="pd-text" style="margin:28px 0 12px;font-family:${FONT};font-size:16px;font-weight:700;line-height:1.35;color:#0d0d0d">${escape(
    text
  )}</h2>`;

const muted = (html: string) =>
  `<p class="pd-muted" style="margin:16px 0 0;font-family:${FONT};font-size:13px;line-height:1.6;color:#7a7a88">${html}</p>`;

const link = (href: string, label: string) =>
  `<a href="${escape(href)}" target="_blank">${escape(label)}</a>`;

const list = (items: string[], ordered = false) => {
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag} style="margin:0 0 16px;padding-left:22px">${items
    .map((item) => `<li style="margin:0 0 6px">${item}</li>`)
    .join('')}</${tag}>`;
};

const quote = (text: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pd-item" style="margin:0 0 16px;background:#f7f6fb;border:1px solid #e7e5ef;border-radius:14px;border-collapse:separate"><tr><td class="pd-text" style="padding:14px 16px;font-family:${FONT};font-size:14px;line-height:1.55;font-style:italic;color:#2b2b33">${escape(
    text
  )}</td></tr></table>`;

// The getting started emails of a trial. Pure, so it is easy to test.
export const trialOnboardingEmail = (
  email: TrialOnboardingEmail,
  workspace: string,
  app = process.env.FRONTEND_URL || ''
) => {
  return {
    subject: 'Let Claude or ChatGPT draft a week of posts',
    html: [
      ...(email.channels
        ? []
        : [
            paragraph(
              `First, ${link(
                `${app}/launches?onboarding=true`,
                'connect a channel'
              )}. An assistant can only draft posts for channels you've connected.`
            ),
          ]),
      paragraph(
        'If you already use Claude or ChatGPT, you can connect it to PostDelegate and hand it the planning. Ask for something like:'
      ),
      quote(
        'Draft five posts for next week about our new feature, one a day at 9am, for my channels.'
      ),
      paragraph(
        "It looks up your channels, follows each network's rules and adds the posts to your calendar. You sign in with your PostDelegate account, so there is no key to copy."
      ),
      emailCard({
        tone: 'info',
        status: 'Custom connector',
        title: 'Claude',
        message: 'Add PostDelegate under Settings, then Connectors in Claude.',
        link: { href: `${DOCS}/mcp/claude`, label: 'Connect Claude' },
      }),
      emailCard({
        tone: 'info',
        status: 'Custom connector',
        title: 'ChatGPT',
        message:
          'Add PostDelegate under Settings, then Connectors in ChatGPT, on ChatGPT plans that support custom connectors.',
        link: { href: `${DOCS}/mcp/chatgpt`, label: 'Connect ChatGPT' },
      }),
      ...(email.agentApproval
        ? [
            heading('Nothing goes out without you'),
            paragraph(
              `Posts that Claude or ChatGPT create wait in your Approvals inbox until you approve them, so you can read, edit or reject each one first. You can change this in Settings &gt; Approvals. ${link(
                `${DOCS}/approvals`,
                'How approvals work'
              )}`
            ),
          ]
        : [
            heading('Review before anything goes out'),
            paragraph(
              `Ask for drafts and check them on the calendar before you schedule. To hold every post from an AI assistant until someone approves it, turn on Require approval for AI-created posts in Settings &gt; Approvals. ${link(
                `${DOCS}/approvals`,
                'How approvals work'
              )}`
            ),
          ]),
      heading('Prefer to write inside PostDelegate?'),
      paragraph(
        'Add your own OpenAI API key in Settings &gt; AI to turn on AI writing and the Agent for the whole workspace. You pay OpenAI directly for what you use. PostDelegate never charges for AI.'
      ),
      emailButton(`${app}/settings?tab=ai`, 'Open Settings > AI'),
    ].join(''),
  };
};

const signature = () => paragraph('Naser, PostDelegate');

// The activation emails, written by the founder in the first person and sent
// with replies going to support. Pure, so it is easy to test.
export const activationEmail = (
  email: ActivationEmail,
  workspace: string,
  app = process.env.FRONTEND_URL || ''
) => {
  const name = workspace
    ? `<strong>${escape(workspace)}</strong>`
    : 'your workspace';
  if (email.kind === 'first_post') {
    return {
      subject: 'Schedule your first post',
      html: [
        paragraph('Hi,'),
        paragraph(
          `It's Naser from PostDelegate. You connected your first channel to ${name} yesterday. Nice. Nothing is scheduled yet, so here is your first post in three steps:`
        ),
        list(
          [
            'Open the calendar and click Create Post.',
            'Pick your channels and write the post. You can change the text for each channel.',
            'Choose a date and time, then click Add to Calendar.',
          ],
          true
        ),
        paragraph(
          "PostDelegate publishes it at that time, even when you're offline. Not ready to post anything real? Schedule it a week out and move it later."
        ),
        emailButton(`${app}/launches`, 'Create your first post'),
        paragraph("Stuck on something? Reply to this email and I'll help."),
        signature(),
      ].join(''),
    };
  }

  return {
    subject: 'Connect your first channel',
    html: [
      paragraph('Hi,'),
      paragraph(
        `I'm Naser, and I build PostDelegate. You set up ${name} yesterday, but no channel is connected yet, so there is nothing to post to.`
      ),
      paragraph(
        'Connecting one is the first step. Pick an account, page or site and sign in. Most take a minute or two.'
      ),
      ...(email.trialStarted
        ? []
        : [
            paragraph(
              'The app asks you to pick a plan first. That starts your free trial, and no card is needed.'
            ),
          ]),
      emailButton(`${app}/launches?onboarding=true`, 'Connect a channel'),
      paragraph(
        'Did something stop you? Reply to this email and tell me what got in the way. I read every reply.'
      ),
      signature(),
    ].join(''),
  };
};

@Injectable()
export class TrialOnboardingService {
  private readonly _logger = new Logger(TrialOnboardingService.name);
  constructor(
    private _trialOnboardingRepository: TrialOnboardingRepository,
    private _emailService: EmailService,
    private _integrationManager: PublishingChannelCatalog
  ) {}

  // Only destinations that can take posts belong in publishing guidance.
  private countPostingChannels(orgId: string) {
    return this._trialOnboardingRepository.countChannels(
      orgId,
      this._integrationManager.getMessagingOnlyIntegrations()
    );
  }

  // what the email of the step says for the workspace now
  private async pickEmail(
    step: TrialOnboardingStep,
    orgId: string
  ): Promise<TrialOnboardingEmail> {
    const channels = await this.countPostingChannels(orgId);
    const settings = await this._trialOnboardingRepository.getAgentApproval(
      orgId
    );
    return {
      step,
      channels,
      agentApproval: !!settings?.requireAgentApproval,
    };
  }

  // Run every hour by trialOnboardingWorkflowV1: sends each step to the
  // workspaces that reached it in the last day and didn't get it yet
  async sendDueEmails(now = new Date()) {
    if (
      process.env.TRIAL_ONBOARDING_EMAILS_DISABLED === 'true' ||
      !this._emailService.hasProvider()
    ) {
      return { checked: 0, sent: 0 };
    }

    let checked = 0;
    let sent = 0;
    let claimed = 0;
    for (const { step, after } of TRIAL_ONBOARDING_STEPS) {
      const to = new Date(now.getTime() - after * HOUR);
      const from = new Date(
        Math.max(to.getTime() - 24 * HOUR, TRIAL_ONBOARDING_FROM.getTime())
      );
      if (from >= to) {
        continue;
      }

      let cursor: string | undefined;
      while (claimed < RUN_LIMIT) {
        const page = await this._trialOnboardingRepository.getTrials(
          step,
          from,
          to,
          cursor,
          PAGE
        );
        if (!page.length) {
          break;
        }
        cursor = page[page.length - 1].id;
        checked += page.length;

        for (const trial of page) {
          if (claimed >= RUN_LIMIT) {
            break;
          }
          try {
            const email = await this.pickEmail(step, trial.organizationId);
            const recipients = [
              ...new Set(
                (
                  await this._trialOnboardingRepository.getRecipients(
                    trial.organizationId
                  )
                ).map((member) => member.user.email)
              ),
            ];
            if (!recipients.length) {
              continue;
            }
            if (
              !(await this._trialOnboardingRepository.claimSend(
                trial.organizationId,
                step
              ))
            ) {
              continue;
            }
            claimed++;
            const { subject, html } = trialOnboardingEmail(
              email,
              trial.organization.name
            );
            for (const address of recipients) {
              await this._emailService.sendEmail(
                address,
                subject,
                html,
                'bottom'
              );
            }
            sent++;
          } catch (err) {
            this._logger.warn(
              `Could not send a trial onboarding email. org=${
                trial.organizationId
              } step=${step} code=${
                (err as { code?: string })?.code ||
                (err as Error)?.name ||
                'unknown'
              }`
            );
          }
        }

        if (page.length < PAGE) {
          break;
        }
      }
    }

    return { checked, sent };
  }

  // Sends one activation email to the admins of a workspace, once: false when
  // the workspace is internal, nobody wants the email or it was sent already
  private async sendActivation(
    orgId: string,
    step: string,
    email: ActivationEmail,
    workspace: string,
    onClaim: () => void
  ) {
    if (await this._trialOnboardingRepository.isInternal(orgId)) {
      return false;
    }
    const recipients = [
      ...new Set(
        (await this._trialOnboardingRepository.getRecipients(orgId)).map(
          (member) => member.user.email
        )
      ),
    ];
    if (
      !recipients.length ||
      !(await this._trialOnboardingRepository.claimSend(orgId, step))
    ) {
      return false;
    }
    onClaim();
    const { subject, html } = activationEmail(email, workspace);
    for (const address of recipients) {
      await this._emailService.sendEmail(
        address,
        subject,
        html,
        'bottom',
        ACTIVATION_REPLY_TO
      );
    }
    return true;
  }

  private logFailure(orgId: string, step: string, err: unknown) {
    this._logger.warn(
      `Could not send an activation email. org=${orgId} step=${step} code=${
        (err as { code?: string })?.code || (err as Error)?.name || 'unknown'
      }`
    );
  }

  // Run every hour by activationEmailsWorkflowV1. A day after signing up, a
  // workspace with no channel is asked to connect one; a day after its first
  // channel, a workspace with no post is shown how to schedule one. A moment
  // that wasn't handled within a day (the orchestrator was down) is skipped.
  async sendActivationEmails(now = new Date()) {
    if (
      process.env.ACTIVATION_EMAILS_DISABLED === 'true' ||
      process.env.TRIAL_ONBOARDING_EMAILS_DISABLED === 'true' ||
      // every workspace of an internal-only deployment (staging) is ours
      process.env.MEASUREMENT_INTERNAL_ONLY === 'true' ||
      !this._emailService.hasProvider()
    ) {
      return { checked: 0, sent: 0 };
    }

    const to = new Date(now.getTime() - ACTIVATION_AFTER_HOURS * HOUR);
    const from = new Date(to.getTime() - 24 * HOUR);
    let checked = 0;
    let sent = 0;
    // emails claimed this run, the next run picks up the rest
    let claimed = 0;
    const claim = () => {
      claimed++;
    };

    let cursor: string | undefined;
    while (claimed < RUN_LIMIT) {
      const page = await this._trialOnboardingRepository.getSignups(
        [ACTIVATION_CHANNEL_STEP, RETIRED_DAY_1_STEP],
        from,
        to,
        cursor,
        PAGE
      );
      if (!page.length) {
        break;
      }
      cursor = page[page.length - 1].id;
      checked += page.length;

      for (const org of page) {
        if (claimed >= RUN_LIMIT) {
          break;
        }
        try {
          if (await this.countPostingChannels(org.id)) {
            continue;
          }
          if (
            await this.sendActivation(
              org.id,
              ACTIVATION_CHANNEL_STEP,
              { kind: 'connect_channel', trialStarted: !!org.subscription },
              org.name,
              claim
            )
          ) {
            sent++;
          }
        } catch (err) {
          this.logFailure(org.id, ACTIVATION_CHANNEL_STEP, err);
        }
      }

      if (page.length < PAGE) {
        break;
      }
    }

    cursor = undefined;
    while (claimed < RUN_LIMIT) {
      const page = await this._trialOnboardingRepository.getFirstChannels(
        [ACTIVATION_POST_STEP],
        from,
        to,
        cursor,
        PAGE,
        this._integrationManager.getMessagingOnlyIntegrations()
      );
      if (!page.length) {
        break;
      }
      cursor = page[page.length - 1].organizationId;
      checked += page.length;

      for (const row of page) {
        if (claimed >= RUN_LIMIT) {
          break;
        }
        const orgId = row.organizationId;
        try {
          if (await this._trialOnboardingRepository.countPosts(orgId)) {
            continue;
          }
          // a retired day 1 email sent after the first channel was the
          // "schedule your first post" one already
          const day1 = await this._trialOnboardingRepository.getSent(
            orgId,
            RETIRED_DAY_1_STEP
          );
          if (
            day1 &&
            row._min.createdAt &&
            day1.createdAt >= row._min.createdAt
          ) {
            continue;
          }
          const org = await this._trialOnboardingRepository.getOrganizationName(
            orgId
          );
          if (
            await this.sendActivation(
              orgId,
              ACTIVATION_POST_STEP,
              { kind: 'first_post' },
              org?.name || '',
              claim
            )
          ) {
            sent++;
          }
        } catch (err) {
          this.logFailure(orgId, ACTIVATION_POST_STEP, err);
        }
      }

      if (page.length < PAGE) {
        break;
      }
    }

    return { checked, sent };
  }
}
