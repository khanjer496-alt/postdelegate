// Only the structured response stored by an application failure may supply a
// provider reason. Its request body and all other diagnostic fields are private.
export const storedPostFailureResponse = (error: string): unknown => {
  try {
    const { cause } = JSON.parse(error);
    if (!['bad_body', 'refresh_token', 'disconnect'].includes(cause?.type)) {
      return undefined;
    }
    const response = cause.details?.[0]?.json;
    return typeof response === 'string' ? JSON.parse(response) : undefined;
  } catch {
    return undefined;
  }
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
