import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { Context } from '@temporalio/activity';
import {
  setHeartbeatDetails,
  withHeartbeat,
} from '@gitroom/nestjs-libraries/temporal/temporal.heartbeat';
import { MessagesService } from '@gitroom/nestjs-libraries/database/prisma/messages/messages.service';

// An activity can never change its parameters, so it takes a single object:
// a field can be added to it without a new activity
@Injectable()
@Activity()
export class MessagesActivity {
  constructor(private _messagesService: MessagesService) {}

  // The daily retention of messagesRetentionWorkflowV1: stored messages
  // older than a year. MESSAGES_RETENTION_DISABLED=true switches it off, and
  // the workflow then ends
  @ActivityMethod()
  async deleteExpiredMessagesV1(_args: Record<string, never> = {}) {
    if (process.env.MESSAGES_RETENTION_DISABLED === 'true') {
      return { enabled: false, deleted: 0 };
    }
    const context = Context.current();
    const removed = await withHeartbeat(() =>
      this._messagesService.deleteExpiredMessages((details) => {
        setHeartbeatDetails(`deleteExpiredMessagesV1: ${details}`);
        context.heartbeat(details);
      })
    );
    return { enabled: true, ...removed };
  }
}
