import {
  publicationProgress,
  publicationScheduledFor,
} from '@gitroom/nestjs-libraries/integrations/publication.progress';
import type { ProviderPublicationStage } from '@gitroom/nestjs-libraries/dtos/posts/post.status.timeline.dto';

type Channel = { id: string; organizationId: string };

const observedStages = new Map<string, ProviderPublicationStage>([
  ['PROCESSING_UPLOAD', 'uploading'],
  ['PROCESSING_DOWNLOAD', 'downloading'],
  ['SEND_TO_USER_INBOX', 'inbox_delivered'],
  ['PUBLISH_COMPLETE', 'published'],
  ['FAILED', 'refused'],
]);

// Keep telemetry outside the provider's publish and status critical paths.
function recordObservation(record: () => Promise<void>) {
  void Promise.resolve()
    .then(record)
    .catch(() => undefined);
}

export function recordTikTokPublicationSubmission(
  channel: Channel,
  postId: string,
  publishId: unknown,
  startedAt: number
) {
  const scheduledFor = publicationScheduledFor(postId);
  if (scheduledFor !== undefined) {
    recordObservation(() =>
      publicationProgress().submitted(
        channel,
        postId,
        publishId,
        startedAt,
        scheduledFor
      )
    );
  }
}

export function recordTikTokPublishStatus(
  channel: Channel,
  publishId: unknown,
  status: unknown,
  publicPostId?: string
) {
  if (typeof status !== 'string') {
    return;
  }

  const stage =
    status === 'PUBLISH_COMPLETE' && publicPostId
      ? 'publicly_available'
      : observedStages.get(status);
  if (stage) {
    recordObservation(() =>
      publicationProgress().observed(channel, publishId, stage)
    );
  }
}
