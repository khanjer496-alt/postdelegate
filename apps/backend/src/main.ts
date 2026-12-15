import { initializeSentry } from '@gitroom/nestjs-libraries/sentry/initialize.sentry';
initializeSentry('backend', true);
import compression from 'compression';

import {
  loadSwagger,
  swaggerEnabled,
} from '@gitroom/helpers/swagger/load.swagger';
import { json } from 'express';
import { Runtime } from '@temporalio/worker';
Runtime.install({ shutdownSignals: [] });

process.env.TZ = 'UTC';

import cookieParser from 'cookie-parser';
import { Logger, ValidationPipe } from '@nestjs/common';
import type {
  CorsOptions,
  CorsOptionsDelegate,
} from '@nestjs/common/interfaces/external/cors-options.interface';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

import { SubscriptionExceptionFilter } from '@gitroom/backend/services/auth/permissions/subscription.exception';
import { PostValidationExceptionFilter } from '@gitroom/backend/api/routes/posts.validation.exception';
import { HttpExceptionFilter } from '@gitroom/nestjs-libraries/services/exception.filter';
import { ConfigurationChecker } from '@gitroom/helpers/configuration/configuration.checker';
import { ANDROID_TWA_HEADER } from '@gitroom/helpers/utils/android.twa';
import { startMcp } from '@gitroom/nestjs-libraries/chat/start.mcp';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import {
  MESSAGES_WEBHOOK_PATH,
  messagesWebhookBody,
} from '@gitroom/backend/api/routes/public.messages.webhook.controller';

async function start() {
  const appCors: CorsOptions = {
    ...(!process.env.NOT_SECURED ? { credentials: true } : {}),
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'auth',
      'showorg',
      'impersonate',
      'x-postiz-org',
      'x-postiz-include-deleted',
      'x-copilotkit-runtime-client-gql-version',
      'x-measurement-event',
      ANDROID_TWA_HEADER,
    ],
    exposedHeaders: [
      'reload',
      'onboarding',
      'activate',
      'x-copilotkit-runtime-client-gql-version',
      ...(process.env.NOT_SECURED ? ['auth', 'showorg', 'impersonate'] : []),
    ],
    origin: [
      process.env.FRONTEND_URL,
      'http://localhost:6274',
      ...(process.env.MAIN_URL ? [process.env.MAIN_URL] : []),
      // Optional: the Canva app calls the public API from its iframe origin
      // (browsers send it lowercase, e.g. https://app-aabbcc.canva-apps.com)
      ...(process.env.CANVA_APP_ORIGIN
        ? [
            process.env.CANVA_APP_ORIGIN.trim()
              .replace(/\/+$/, '')
              .toLowerCase(),
          ]
        : []),
    ],
  };

  // The public waitlist form is posted from the marketing site, which is on
  // another origin. It gets its own CORS answer with no cookies, so adding
  // the site here never lets it make signed-in calls to the rest of the API.
  // WAITLIST_ORIGINS is comma separated, e.g. "https://postdelegate.com"
  const waitlistCors: CorsOptions = {
    credentials: false,
    methods: ['POST'],
    allowedHeaders: ['Content-Type'],
    maxAge: 86400,
    origin: [
      process.env.FRONTEND_URL,
      process.env.MAIN_URL,
      ...(process.env.WAITLIST_ORIGINS || '').split(','),
    ]
      .map((origin) => (origin || '').trim().replace(/\/+$/, '').toLowerCase())
      .filter(Boolean),
  };
  const isWaitlist = (url?: string) => /^\/public\/waitlist\/?(\?|$)/.test(url || '');

  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    cors: ((req, callback) =>
      callback(
        null,
        isWaitlist(req.url) ? waitlistCors : appCors
      )) as CorsOptionsDelegate<{ url?: string }>,
  });

  await startMcp(app);

  // agent saves that a restart or a deploy interrupted would keep their
  // workspace locked; this single backend process owns every admission
  await app
    .get(PostsService, { strict: false })
    .releaseAbandonedAgentAdmissions()
    .catch((err) =>
      Logger.warn(`Could not release interrupted agent saves: ${err?.message}`)
    );

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
    })
  );

  app.use(['/copilot/{*splat}', '/posts'], (req: any, res: any, next: any) => {
    json({ limit: '50mb' })(req, res, next);
  });

  // 50 videos with their captions and settings
  app.use('/posts-bulk-videos', (req: any, res: any, next: any) => {
    json({ limit: '4mb' })(req, res, next);
  });

  // a CSV import and a public API post carry up to 1 MB of content (what the
  // docs and the DTOs promise), with room for the JSON around it
  app.use(
    ['/posts-import', '/public/v1/posts'],
    (req: any, res: any, next: any) => {
      json({ limit: '2mb' })(req, res, next);
    }
  );

  // a messaging webhook (WhatsApp): its signature is checked over the raw body
  app.use(MESSAGES_WEBHOOK_PATH, messagesWebhookBody);

  app.use(cookieParser());
  app.use(compression());
  app.useGlobalFilters(new SubscriptionExceptionFilter());
  app.useGlobalFilters(new PostValidationExceptionFilter());
  app.useGlobalFilters(new HttpExceptionFilter());

  // off unless ENABLE_SWAGGER=true, /docs exposes every internal route
  if (swaggerEnabled()) {
    loadSwagger(app);
  }

  const port = process.env.PORT || 3000;

  try {
    await app.listen(port);

    // Keep idle connections open longer than the load balancer does (AWS ALB
    // idle timeout is 900s). Node's default of 5s lets the backend close a
    // connection the ALB is about to reuse, which the ALB returns as a 502.
    const server = app.getHttpServer();
    server.keepAliveTimeout = 905_000;
    server.headersTimeout = 906_000;

    console.log('Backend started successfully on port ' + port);

    checkConfiguration(); // Do this last, so that users will see obvious issues at the end of the startup log without having to scroll up.

    Logger.log(`🚀 Backend is running on: http://localhost:${port}`);
  } catch (e) {
    Logger.error(`Backend failed to start on port ${port}`, e);
  }
}

function checkConfiguration() {
  const checker = new ConfigurationChecker();
  checker.readEnvFromProcess();
  checker.check();

  if (checker.hasIssues()) {
    for (const issue of checker.getIssues()) {
      Logger.warn(issue, 'Configuration issue');
    }

    Logger.warn('Configuration issues found: ' + checker.getIssuesCount());
  } else {
    Logger.log('Configuration check completed without any issues');
  }
}

start();
