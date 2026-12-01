// TikTok Content Posting API uses enum strings for fail_reason and error.code.
// Keep the allowlist explicit so an upstream message that echoes a caption,
// access token or signed media URL is never copied into a workspace timeline.
const safeReasons = new Set([
  'access_token_invalid',
  'app_version_check_failed',
  'auth_removed',
  'duration_check_failed',
  'file_format_check_failed',
  'frame_rate_check_failed',
  'internal',
  'internal_error',
  'invalid_file_upload',
  'invalid_param',
  'invalid_publish_id',
  'photo_pull_failed',
  'picture_size_check_failed',
  'privacy_level_option_mismatch',
  'publish_cancelled',
  'rate_limit_exceeded',
  'reached_active_user_cap',
  'scope_not_authorized',
  'scope_permission_missed',
  'spam_risk',
  'spam_risk_text',
  'spam_risk_too_many_pending_share',
  'spam_risk_too_many_posts',
  'spam_risk_user_banned_from_posting',
  'token_not_authorized_for_specified_publish_id',
  'unaudited_client_can_only_post_to_private_accounts',
  'url_ownership_unverified',
  'video_pull_failed',
]);

export function tikTokPostFailureReason(response: unknown, isBusiness = false) {
  if (typeof response !== 'object' || response === null) {
    return undefined;
  }
  const { data, error, code, outcome, mcpTimelineReason } = response as {
    data?: { status?: unknown; fail_reason?: unknown; reason?: unknown };
    error?: { code?: unknown };
    code?: unknown;
    outcome?: unknown;
    mcpTimelineReason?: unknown;
  };
  const carriedReason =
    outcome === 'FAILED' || outcome === 'OUTCOME_UNKNOWN'
      ? mcpTimelineReason
      : undefined;
  const reason =
    carriedReason ??
    (data?.status === 'FAILED'
      ? isBusiness
        ? data.reason
        : data.fail_reason
      : error?.code);
  if (typeof reason === 'string' && safeReasons.has(reason)) {
    return reason;
  }
  // Business API request errors use a numeric code. The tracked publishing
  // activity only carries the already-validated code as a string.
  const businessCode =
    typeof carriedReason === 'string' && /^[1-9]\d{0,5}$/.test(carriedReason)
      ? Number(carriedReason)
      : code;
  if (
    isBusiness &&
    typeof businessCode === 'number' &&
    Number.isInteger(businessCode) &&
    businessCode > 0 &&
    businessCode <= 999999
  ) {
    return String(businessCode);
  }
  return undefined;
}
