package com.postdelegate.app

import android.net.Uri
import android.text.format.DateUtils
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

// the statuses that keep a post in the review queue, as the server lists them
internal val REVIEW_QUEUE = setOf("IN_REVIEW", "CHANGES_REQUESTED")

// the server takes a comment of up to this many characters
internal const val REVIEW_COMMENT_LIMIT = 2000

// What the signed-in member can do in Review. Like the web, every member sees
// the posts waiting for review; only workspace admins and the approvers they
// pick approve, ask for changes or reject (canApprove of GET /approvals/settings).
internal data class ReviewAccess(val canApprove: Boolean) {
    companion object {
        fun parse(settings: JSONObject?) = ReviewAccess(settings?.opt("canApprove") == true)
    }
}

// The decisions an approver can make on a post in this status, as the web
// offers them: changes are asked for on a post in review only
internal data class ReviewActions(val approve: Boolean, val requestChanges: Boolean, val reject: Boolean)

internal fun reviewActions(canApprove: Boolean, approval: String): ReviewActions {
    if (!canApprove || approval !in REVIEW_QUEUE) return ReviewActions(false, false, false)
    return ReviewActions(approve = true, requestChanges = approval == "IN_REVIEW", reject = true)
}

internal data class ReviewChanges(val by: String?, val comment: String?)

// A post of GET /approvals/review, one channel's post
internal data class ReviewItem(
    val id: String,
    val group: String,
    val content: String,
    val media: PlannerMedia?,
    val publishDate: Instant,
    val approval: String,
    val agentSource: String?,
    val submittedBy: String?,
    val submittedAt: Instant?,
    val updatedAt: Instant?,
    val channelName: String,
    val provider: String,
    val picture: String?,
    val changesRequested: ReviewChanges?,
    // published thread whose unpublished replies wait for review
    val remainingThreadReview: Boolean,
) {
    // who sent it, as the web inbox says it
    val sender: String
        get() = when {
            agentSource != null -> "From $agentSource"
            submittedBy != null -> "Submitted by $submittedBy"
            else -> "Sent for review"
        }
}

private fun JSONObject.instantOrNull(key: String): Instant? =
    valueOrNull(key)?.let { runCatching { Instant.parse(it) }.getOrNull() }

internal fun parseReviewQueue(rows: JSONArray): List<ReviewItem> = rows.objects().mapNotNull { row ->
    val id = row.valueOrNull("id") ?: return@mapNotNull null
    val group = row.valueOrNull("group") ?: return@mapNotNull null
    val publishDate = row.instantOrNull("publishDate") ?: return@mapNotNull null
    val channel = row.optJSONObject("integration")
    val provider = channel?.valueOrNull("providerIdentifier").orEmpty()
    ReviewItem(
        id = id,
        group = group,
        content = row.optString("content"),
        media = parsePlannerMedia(row.opt("image")),
        publishDate = publishDate,
        approval = row.optString("approvalStatus"),
        agentSource = row.valueOrNull("agentSource"),
        submittedBy = row.valueOrNull("submittedBy"),
        submittedAt = row.instantOrNull("submittedAt"),
        updatedAt = row.instantOrNull("updatedAt"),
        channelName = channel?.valueOrNull("name") ?: providerTitle(provider),
        provider = provider,
        picture = channel?.valueOrNull("picture"),
        changesRequested = row.optJSONObject("changesRequested")?.let {
            ReviewChanges(it.valueOrNull("by"), it.valueOrNull("comment"))
        },
        remainingThreadReview = row.optBoolean("remainingThreadReview"),
    )
}

// The post as the server has it now, from GET /posts/group/:group: what the
// screen shows and the version an approval names. Null when the group's root
// is not this post, so a decision never lands on another one.
internal data class ReviewVersion(
    val state: String,
    val approval: String,
    val publishDate: Instant?,
    val updatedAt: Instant?,
    val rows: List<JSONObject>,
)

internal fun reviewVersion(postId: String, group: JSONObject): ReviewVersion? {
    val rows = group.optJSONArray("posts").objects()
    val root = rows.firstOrNull()?.takeIf { it.valueOrNull("id") == postId } ?: return null
    return ReviewVersion(
        state = root.optString("state"),
        approval = root.valueOrNull("approvalStatus").orEmpty(),
        publishDate = root.instantOrNull("publishDate"),
        updatedAt = root.instantOrNull("updatedAt"),
        rows = rows,
    )
}

// POST /approvals/posts/:id/approve approves the version that was shown: one
// edited since is refused (409) instead of approved unseen
internal fun approveRequest(updatedAt: Instant?): JSONObject =
    JSONObject().apply { updatedAt?.let { put("expectedUpdatedAt", it.toString()) } }

// POST /approvals/posts/:id/request-changes needs what to change
internal fun requestChangesRequest(comment: String): JSONObject {
    val text = comment.trim()
    require(text.isNotEmpty() && text.length <= REVIEW_COMMENT_LIMIT)
    return JSONObject().put("comment", text)
}

// POST /approvals/posts/:id/reject, the reason is optional
internal fun rejectRequest(comment: String): JSONObject {
    val text = comment.trim().take(REVIEW_COMMENT_LIMIT)
    return JSONObject().apply { if (text.isNotEmpty()) put("comment", text) }
}

internal fun approvedMessage(result: JSONObject): String =
    if (result.optBoolean("publishedNow")) "Approved, publishing now." else "Approved and scheduled."

internal data class ReviewHistoryEntry(
    val action: String,
    val actorType: String,
    val actorName: String?,
    val actorEmail: String?,
    val comment: String?,
    val at: Instant?,
) {
    // the line the web's post history shows
    val sentence: String
        get() {
            val actor = when (actorType) {
                "CLIENT" -> listOfNotNull(actorName ?: "A client", actorEmail?.let { "($it)" }).joinToString(" ")
                "AGENT" -> actorName ?: "An AI agent"
                "SYSTEM" -> "PostDelegate"
                else -> actorName ?: "A teammate"
            }
            return when (action) {
                "CREATED" -> "$actor created the post"
                "SUBMITTED" -> "$actor sent it for review"
                "APPROVED" -> "$actor approved it"
                "CHANGES_REQUESTED" -> "$actor asked for changes"
                "REJECTED" -> "$actor rejected it"
                "PUBLISHED" -> "The post was published"
                "LINK_CREATED" -> "$actor shared it with a client for approval"
                "LINK_REVOKED" -> "$actor turned off a client approval link"
                "LINK_VIEWED" -> "A client opened the approval link"
                "GUARDRAIL_BLOCKED" -> "$actor was stopped by a guardrail"
                "SETTINGS_CHANGED" -> "$actor changed the approval settings"
                else -> actor
            }
        }
}

// GET /approvals/posts/:id/history, newest first
internal fun parseReviewHistory(page: JSONObject): List<ReviewHistoryEntry> =
    page.optJSONArray("items").objects().mapNotNull { item ->
        ReviewHistoryEntry(
            action = item.valueOrNull("action") ?: return@mapNotNull null,
            actorType = item.optString("actorType"),
            actorName = item.valueOrNull("actorName"),
            actorEmail = item.valueOrNull("actorEmail"),
            comment = item.valueOrNull("comment"),
            at = item.instantOrNull("createdAt"),
        )
    }

private enum class ReviewSource(val value: String, val label: String) {
    ALL("all", "All"),
    AGENT("agent", "From AI agents"),
}

// the planned time in the user's zone, and what approving a post whose time passed does
private fun plannedFor(publishDate: Instant, zone: ZoneId, waiting: Boolean = true): String {
    val date = publishDate.atZone(zone).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT))
    return if (waiting && publishDate.isBefore(Instant.now())) {
        "Planned for $date, that time has passed. Approving publishes it right away."
    } else "Planned for $date"
}

private fun ago(time: Instant?): String? = time?.let {
    DateUtils.getRelativeTimeSpanString(it.toEpochMilli(), System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString()
}

private val PASSED_TINT = Color(0xFFF9CA71)

@Composable
internal fun ReviewScreen(
    api: PostDelegateApi,
    zone: ZoneId,
    // null until the approval settings are read
    canApprove: Boolean?,
    reloadKey: Int,
    onSignIn: () -> Unit,
    onReviewed: () -> Unit,
    onOpenComposer: (ComposerSource) -> Unit,
) {
    var sourceName by rememberSaveable { mutableStateOf(ReviewSource.ALL.name) }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    val source = ReviewSource.valueOf(sourceName)
    var posts by remember(source, reloadKey, refresh) { mutableStateOf<List<ReviewItem>?>(null) }
    var failed by remember(source, reloadKey, refresh) { mutableStateOf(false) }

    LaunchedEffect(source, reloadKey, refresh) {
        try {
            posts = parseReviewQueue(api.getArray("/approvals/review?source=${source.value}"))
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiException) {
            if (error.status == 401) onSignIn() else failed = true
        } catch (_: Exception) {
            failed = true
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Review", Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium)
                Text(
                    "Posts from AI agents and teammates that need a yes before they go out. " +
                        "Nothing in this list publishes until it's approved.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        item {
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                ReviewSource.entries.forEach { option ->
                    FilterChip(
                        selected = option == source,
                        onClick = { sourceName = option.name },
                        label = { Text(option.label) },
                    )
                }
            }
        }
        if (canApprove == false) {
            item {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    Text(
                        "You can see these posts, but only workspace admins and the approvers they pick can approve them.",
                        Modifier.padding(14.dp),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        val list = posts
        when {
            failed -> item {
                OutlinedCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp)) {
                        Text("Could not load the posts to review", style = MaterialTheme.typography.titleMedium)
                        TextButton(onClick = { refresh++ }) { Text("Try again") }
                    }
                }
            }
            list == null -> item {
                Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
            }
            list.isEmpty() -> item {
                OutlinedCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Nothing to review", style = MaterialTheme.typography.titleMedium)
                        Text(
                            if (source == ReviewSource.AGENT) {
                                "When your workspace requires approval for AI posts, anything Claude, ChatGPT or " +
                                    "another connected agent creates waits here for you."
                            } else "When an AI agent or a teammate sends a post for review, it shows up here.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            else -> items(list, key = { it.id }) { post ->
                ReviewCard(post, zone) { opened = post.id }
            }
        }
    }

    opened?.let { postId ->
        ReviewPostDetails(
            api, postId, zone, canApprove,
            queued = posts?.firstOrNull { it.id == postId },
            onSignIn = onSignIn,
            onDismiss = { opened = null },
            onOpenComposer = onOpenComposer,
            onReviewed = {
                opened = null
                refresh++
                onReviewed()
            },
        )
    }
}

@Composable
private fun ReviewCard(post: ReviewItem, zone: ZoneId, onOpen: () -> Unit) {
    val text = remember(post.content) { captionText(post.content).replace(Regex("\\s+"), " ").trim() }
    val passed = post.publishDate.isBefore(Instant.now())
    OutlinedCard(
        onClick = onOpen,
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.outlinedCardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        shape = RoundedCornerShape(14.dp),
    ) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ChannelAvatar(post.provider, post.channelName, post.picture)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        post.channelName, style = MaterialTheme.typography.titleSmall,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        listOfNotNull(post.sender, ago(post.submittedAt)).joinToString(" · "),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
                PostStatusBadge("DRAFT", post.approval)
            }
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text.ifBlank { "Media post" },
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 5,
                    overflow = TextOverflow.Ellipsis,
                )
                post.media?.let { PostMediaThumbnail(it) }
            }
            Text(
                plannedFor(post.publishDate, zone),
                style = MaterialTheme.typography.labelMedium,
                color = if (passed) PASSED_TINT else MaterialTheme.colorScheme.onSurfaceVariant,
            )
            post.changesRequested?.let { ChangesRequested(it, maxLines = 3) }
        }
    }
}

@Composable
private fun ChangesRequested(changes: ReviewChanges, maxLines: Int = Int.MAX_VALUE) {
    Text(
        "${changes.by ?: "A teammate"} asked for changes: ${changes.comment.orEmpty()}".trim(),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        maxLines = maxLines,
        overflow = TextOverflow.Ellipsis,
    )
}

private data class ReviewDetails(
    val version: ReviewVersion,
    // the queue's entry: who sent it and the changes asked for; null when the
    // post is no longer waiting
    val item: ReviewItem?,
    val channelName: String,
    val provider: String,
    val picture: String?,
    val entries: List<PostDetailEntry>,
    val saved: ExistingPost?,
    // null when it could not load
    val history: List<ReviewHistoryEntry>?,
)

private suspend fun loadReviewDetails(api: PostDelegateApi, postId: String, queued: ReviewItem?): ReviewDetails {
    val item = queued?.takeIf { it.id == postId }
        ?: parseReviewQueue(api.getArray("/approvals/review?source=all")).firstOrNull { it.id == postId }
    // past the queue's first 200 posts, or no longer waiting: its group from the post itself
    val group = item?.group ?: api.get("/posts/${Uri.encode(postId)}").let {
        it.valueOrNull("group") ?: it.optJSONArray("posts")?.optJSONObject(0)?.valueOrNull("group")
    } ?: throw ApiException(404, "This post is no longer available.")
    val response = api.get("/posts/group/${Uri.encode(group)}")
    val version = reviewVersion(postId, response) ?: throw ApiException(404, "This post is no longer available.")
    val history = try {
        parseReviewHistory(api.get("/approvals/posts/${Uri.encode(postId)}/history"))
    } catch (error: ApiException) {
        if (error.status == 401) throw error
        null
    }
    val channel = version.rows.first().optJSONObject("integration")
    val provider = channel?.valueOrNull("providerIdentifier").orEmpty()
    return ReviewDetails(
        version = version,
        item = item,
        channelName = channel?.valueOrNull("name") ?: providerTitle(provider),
        provider = provider,
        picture = channel?.valueOrNull("picture") ?: response.valueOrNull("integrationPicture"),
        entries = postDetailEntries(version.rows),
        saved = ExistingPost.parse(response),
        history = history,
    )
}

private enum class ReviewDecision { Approve, RequestChanges, Reject }

// One post waiting for review: the post as it is now, its history, and the
// approver's decisions. Each decision names this post, and an approval the
// version shown here.
@Composable
internal fun ReviewPostDetails(
    api: PostDelegateApi,
    postId: String,
    zone: ZoneId,
    // null until the approval settings are read: no decisions and no read-only note yet
    canApprove: Boolean?,
    onSignIn: () -> Unit,
    onDismiss: () -> Unit,
    onOpenComposer: (ComposerSource) -> Unit,
    onReviewed: () -> Unit,
    // the list's copy, for who sent it; the post itself is always read again
    queued: ReviewItem? = null,
) {
    var details by remember(postId) { mutableStateOf<ReviewDetails?>(null) }
    var error by remember(postId) { mutableStateOf<String?>(null) }
    var retry by remember(postId) { mutableIntStateOf(0) }
    var busy by remember(postId) { mutableStateOf(false) }
    var actionError by remember(postId) { mutableStateOf<String?>(null) }
    var deciding by remember(postId) { mutableStateOf<ReviewDecision?>(null) }
    var comment by remember(postId) { mutableStateOf("") }
    // the dialog the comment was typed in, so a reason is never sent with another decision
    var commentFor by remember(postId) { mutableStateOf<ReviewDecision?>(null) }
    // a decision was sent: leaving refreshes the list and the badge, it may have changed the post
    var attempted by remember(postId) { mutableStateOf(false) }
    var done by remember(postId) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(api, postId, retry) {
        error = null
        details = null
        try {
            details = loadReviewDetails(api, postId, queued.takeIf { retry == 0 })
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: ApiException) {
            if (failure.status == 401) onSignIn()
            else error = if (failure.status == 404) "This post is no longer available." else "Couldn’t load the post."
        } catch (_: Exception) {
            error = "Couldn’t load the post."
        }
    }

    // one decision at a time; a refusal is shown as the server explains it,
    // and the post is read again so the screen shows what is current
    fun decide(fallback: String, call: suspend () -> String) {
        if (busy) return
        busy = true
        attempted = true
        actionError = null
        scope.launch {
            try {
                done = call()
                deciding = null
                comment = ""
                commentFor = null
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                if (failure is ApiException && failure.status == 401) onSignIn()
                else {
                    actionError = requestMessage(failure, fallback)
                    deciding = null
                    if (failure is ApiException && failure.status in setOf(400, 404, 409)) retry++
                }
            } finally {
                busy = false
            }
        }
    }

    // no leaving while a decision is on its way: it may already be applied
    fun leave() {
        if (busy) return
        if (attempted) onReviewed() else onDismiss()
    }

    fun ask(decision: ReviewDecision) {
        if (commentFor != decision) comment = ""
        commentFor = decision
        deciding = decision
    }

    fun path(action: String) = "/approvals/posts/${Uri.encode(postId)}/$action"

    fun approve(version: ReviewVersion) = decide("Couldn’t approve the post. Try again.") {
        approvedMessage(api.post(path("approve"), approveRequest(version.updatedAt)))
    }

    Dialog(onDismissRequest = ::leave, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = ::leave, enabled = !busy, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                    Text(
                        "Review post",
                        Modifier.weight(1f).semantics { heading() },
                        style = MaterialTheme.typography.titleLarge,
                    )
                }
                val loaded = details
                when {
                    error != null -> Column(
                        Modifier.fillMaxWidth().padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(error.orEmpty())
                        actionError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                        Button(onClick = { retry++ }) { Text("Try again") }
                    }
                    loaded == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                    else -> {
                        val version = loaded.version
                        val waiting = version.approval in REVIEW_QUEUE
                        val remaining = loaded.item?.remainingThreadReview == true || version.state == "PUBLISHED"
                        LazyColumn(
                            modifier = Modifier.weight(1f).fillMaxWidth(),
                            contentPadding = PaddingValues(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            item {
                                Row(
                                    Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    ChannelAvatar(loaded.provider, loaded.channelName, loaded.picture, size = 36.dp)
                                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(
                                            loaded.channelName, style = MaterialTheme.typography.titleMedium,
                                            maxLines = 2, overflow = TextOverflow.Ellipsis,
                                        )
                                        loaded.item?.let { queued ->
                                            Text(
                                                listOfNotNull(queued.sender, ago(queued.submittedAt)).joinToString(" · "),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                    }
                                    PostStatusBadge(version.state, version.approval)
                                }
                            }
                            version.publishDate?.let { date ->
                                item {
                                    Text(
                                        plannedFor(date, zone, waiting && !remaining),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = if (waiting && !remaining && date.isBefore(Instant.now())) PASSED_TINT
                                        else MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                            if (!waiting) {
                                item {
                                    Text(
                                        "This post is no longer waiting for review.",
                                        style = MaterialTheme.typography.bodyMedium,
                                    )
                                }
                            } else if (remaining) {
                                item {
                                    Text(
                                        "Review the unpublished remainder. Published segments stay live.",
                                        style = MaterialTheme.typography.bodyMedium,
                                    )
                                }
                            }
                            if (version.approval == "CHANGES_REQUESTED") {
                                loaded.item?.changesRequested?.let { item { ChangesRequested(it) } }
                            }
                            itemsIndexed(loaded.entries) { index, entry -> PostEntryCard(index, entry) }
                            item {
                                Text(
                                    "Post history",
                                    Modifier.padding(top = 4.dp).semantics { heading() },
                                    style = MaterialTheme.typography.titleMedium,
                                )
                            }
                            val history = loaded.history
                            when {
                                history == null -> item {
                                    Text("The history couldn’t load.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                history.isEmpty() -> item {
                                    Text(
                                        "No history yet. Reviews, approvals and publishing will show here.",
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                else -> items(history) { entry -> ReviewHistoryRow(entry, zone) }
                            }
                        }
                        val actions = reviewActions(canApprove == true, version.approval)
                        val edit = loaded.saved?.takeIf { postActions(it, Instant.now()).edit && waiting }
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Surface(color = MaterialTheme.colorScheme.surfaceContainer, modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                if (waiting && canApprove == false) {
                                    Text(
                                        if (version.approval == "IN_REVIEW") {
                                            "Waiting for an approver. It will publish once it is approved."
                                        } else "Make the requested changes, then send it for review again.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                actionError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                                // an approval always names the version shown
                                if (actions.approve && version.updatedAt != null) {
                                    Button(
                                        onClick = {
                                            val passed = version.publishDate?.isBefore(Instant.now()) == true
                                            if (passed && !remaining) deciding = ReviewDecision.Approve else approve(version)
                                        },
                                        enabled = !busy,
                                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                    ) { Text(if (remaining) "Approve remaining segments" else "Approve") }
                                }
                                if (actions.requestChanges || actions.reject || edit != null) {
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        if (edit != null) {
                                            OutlinedButton(
                                                onClick = { onOpenComposer(ComposerSource(edit.group, duplicate = false)) },
                                                enabled = !busy,
                                                modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                            ) { Text("Edit post") }
                                        }
                                        if (actions.requestChanges) {
                                            OutlinedButton(
                                                onClick = { ask(ReviewDecision.RequestChanges) },
                                                enabled = !busy,
                                                modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                            ) { Text("Request changes", maxLines = 1, overflow = TextOverflow.Ellipsis) }
                                        }
                                        if (actions.reject) {
                                            OutlinedButton(
                                                onClick = { ask(ReviewDecision.Reject) },
                                                enabled = !busy,
                                                modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                            ) { Text("Reject", color = MaterialTheme.colorScheme.error) }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    val version = details?.version
    if (version != null) {
        when (deciding) {
            ReviewDecision.Approve -> AlertDialog(
                onDismissRequest = { if (!busy) deciding = null },
                title = { Text("Publish now?") },
                text = { Text("The planned time has passed. Approving will publish it right away.") },
                confirmButton = {
                    TextButton(onClick = { approve(version) }, enabled = !busy) { Text("Approve and publish now") }
                },
                dismissButton = { TextButton(onClick = { deciding = null }, enabled = !busy) { Text("Cancel") } },
            )
            ReviewDecision.RequestChanges, ReviewDecision.Reject -> {
                val reject = deciding == ReviewDecision.Reject
                AlertDialog(
                    onDismissRequest = { if (!busy) deciding = null },
                    title = { Text(if (reject) "Reject this post?" else "Request changes") },
                    text = {
                        Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                            Text(
                                if (reject) {
                                    "Rejected posts won't publish. They stay as a draft you can delete or send for review again."
                                } else "The post won't publish until it's sent for review again and approved.",
                            )
                            OutlinedTextField(
                                value = comment,
                                onValueChange = { comment = it.take(REVIEW_COMMENT_LIMIT) },
                                label = { Text(if (reject) "Reason (optional)" else "What should change?") },
                                enabled = !busy,
                                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                                minLines = 3,
                                maxLines = 6,
                            )
                        }
                    },
                    confirmButton = {
                        TextButton(
                            enabled = !busy && (reject || comment.isNotBlank()),
                            onClick = {
                                if (reject) {
                                    decide("Couldn’t reject the post. Try again.") {
                                        api.post(path("reject"), rejectRequest(comment))
                                        "Post rejected."
                                    }
                                } else {
                                    decide("Couldn’t send the feedback. Try again.") {
                                        api.post(path("request-changes"), requestChangesRequest(comment))
                                        "Feedback sent to the author."
                                    }
                                }
                            },
                        ) {
                            if (reject) Text("Reject post", color = MaterialTheme.colorScheme.error)
                            else Text("Send feedback")
                        }
                    },
                    dismissButton = { TextButton(onClick = { deciding = null }, enabled = !busy) { Text("Cancel") } },
                )
            }
            null -> Unit
        }
    }
    done?.let { message ->
        AlertDialog(
            onDismissRequest = onReviewed,
            title = { Text(message) },
            confirmButton = { Button(onClick = onReviewed) { Text("Done") } },
        )
    }
}

@Composable
private fun ReviewHistoryRow(entry: ReviewHistoryEntry, zone: ZoneId) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(entry.sentence, style = MaterialTheme.typography.bodyMedium)
        entry.comment?.let {
            Text("“$it”", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        entry.at?.let {
            Text(
                it.atZone(zone).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
