// the activity module pulls in temporal and the database
jest.mock('nestjs-temporal-core', () => ({
  Activity: () => () => undefined,
  ActivityMethod: () => () => undefined,
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/messages/messages.service', () => ({
  MessagesService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/temporal/temporal.heartbeat', () => ({
  setHeartbeatDetails: jest.fn(),
  withHeartbeat: (fn: () => Promise<unknown>) => fn(),
}));
const heartbeat = jest.fn();
jest.mock('@temporalio/activity', () => ({
  Context: { current: () => ({ heartbeat }) },
}));

import { MessagesActivity } from './messages.activity';

describe('MessagesActivity retention', () => {
  const original = process.env;
  afterEach(() => {
    process.env = original;
    heartbeat.mockClear();
  });
  const make = () => {
    const service = {
      deleteExpiredMessages: jest.fn(async (beat: (details: string) => void) => {
        beat('messages retention: 5000 deleted');
        beat('messages retention: 5004 deleted');
        return { deleted: 5004 };
      }),
    };
    return { activity: new MessagesActivity(service as any), service };
  };

  it('deletes the stored messages older than a year, with a heartbeat per page', async () => {
    const { activity, service } = make();
    expect(await activity.deleteExpiredMessagesV1({})).toEqual({ enabled: true, deleted: 5004 });
    expect(service.deleteExpiredMessages).toHaveBeenCalledTimes(1);
    expect(heartbeat).toHaveBeenCalledTimes(2);
  });

  it('does nothing, and ends the workflow, when switched off', async () => {
    process.env = { ...original, MESSAGES_RETENTION_DISABLED: 'true' };
    const { activity, service } = make();
    expect(await activity.deleteExpiredMessagesV1({})).toEqual({ enabled: false, deleted: 0 });
    expect(service.deleteExpiredMessages).not.toHaveBeenCalled();
  });
});
