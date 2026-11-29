// Only the structured response supplied by an application failure may supply
// a provider reason. Its request body and other diagnostic fields are private.
export const applicationPostFailureResponse = (failure: unknown): unknown => {
  const cause = failure as {
    type?: string;
    details?: { json?: unknown }[];
  } | null;
  try {
    if (!['bad_body', 'refresh_token', 'disconnect'].includes(cause?.type)) {
      return undefined;
    }
    const response = cause?.details?.[0]?.json;
    return typeof response === 'string' ? JSON.parse(response) : undefined;
  } catch {
    return undefined;
  }
};

export const storedPostFailureResponse = (error: string): unknown => {
  try {
    return applicationPostFailureResponse(JSON.parse(error)?.cause);
  } catch {
    return undefined;
  }
};

// runMcpSegment writes this marker only after the provider allows the reason.
export const mcpPostFailureDetails = (response: unknown) => {
  const { outcome, mcpTimelineReason } = (response ?? {}) as {
    outcome?: unknown;
    mcpTimelineReason?: unknown;
  };
  if (
    (outcome === 'FAILED' || outcome === 'OUTCOME_UNKNOWN') &&
    typeof mcpTimelineReason === 'string' &&
    /^[a-z0-9_]{1,64}$/.test(mcpTimelineReason)
  ) {
    return { outcome, mcpTimelineReason };
  }
  return undefined;
};

// Post.error persists the raw serialized workflow failure; only curated
// provider messages are surfaced to a customer (the calendar, the public API
// and the weekly summary email). bad_body failures whose message came from a
// provider handleErrors mapping or a hand-written provider throw are kept
// (unmapped API responses carry the 'Unknown Error' placeholder instead).
// Internal debug strings (e.g. 'Refresh channel needed') and unmapped
// failures come out as null, because they can carry stack traces, decrypted
// channel credentials or anything else the runtime put in the message.

// A workflow also writes a few plain strings into the column ('No Post',
// 'Already posted', 'Refresh channel needed', 'Channel disabled'). They are
// ours and they come out null too: each already has a better message
// elsewhere - the workflow sends a translated in-app notification for a
// disabled channel, and a channel needing a reconnect is in the "needs
// attention" list - and the calendar has a translated fallback for a post that
// failed with no reason to show.
// One string of ours is shown on purpose: a failed tracked MCP segment stores
// its reconciliation note in the bad_body shape (see failMcpSegment).
export const curatedPostError = (error?: string | null): string | null => {
  if (!error) {
    return null;
  }
  try {
    const parsed = JSON.parse(error);
    const [type, message] = parsed?.cause?.failure?.message
      ? [parsed?.cause?.type, parsed?.cause?.failure?.message]
      : [
          parsed?.failure?.cause?.applicationFailureInfo?.type,
          parsed?.failure?.cause?.message,
        ];
    return type === 'bad_body' && message && message !== 'Unknown Error'
      ? message
      : null;
  } catch (err) {
    return null;
  }
};
