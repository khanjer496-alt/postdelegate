import type { State } from '@prisma/client';

export const PROVIDER_PUBLICATION_STAGES = [
  'submitted',
  'uploading',
  'downloading',
  'inbox_delivered',
  'published',
  'publicly_available',
  'refused',
] as const;

export type ProviderPublicationStage =
  (typeof PROVIDER_PUBLICATION_STAGES)[number];

export type PostStatusEvent =
  | { kind: 'created' | 'completed'; at: string }
  | { kind: 'progress'; at: string; stage: ProviderPublicationStage }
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
  liveProgressAvailable?: true;
  events: PostStatusEvent[];
}
