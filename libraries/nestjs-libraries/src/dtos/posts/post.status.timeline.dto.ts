import type { State } from '@prisma/client';

export type PostStatusEvent =
  | { kind: 'created' | 'completed'; at: string }
  | {
      kind: 'failed';
      at: string | null;
      message: string | null;
      providerReason?: string;
    };

export interface PostStatusTimelineDto {
  state: State;
  scheduledFor: string | null;
  completionLabel: string | null;
  events: PostStatusEvent[];
}
