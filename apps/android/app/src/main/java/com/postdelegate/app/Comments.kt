package com.postdelegate.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeFormatterBuilder
import java.time.format.FormatStyle

// A post of a channel in the comments view (GET /comments/:channel/posts)
internal data class CommentPost(val id: String, val caption: String, val createdAt: Instant?, val comments: Int)

// A comment as the network returns it; own: written by the channel itself
internal data class PostComment(
    val id: String,
    val text: String,
    val username: String,
    val createdAt: Instant?,
    val hidden: Boolean,
    val own: Boolean,
    val replies: List<PostComment>,
)

// GET /comments/:channel/posts/:post: newest first, with what the auto-replies did
internal data class PostComments(val comments: List<PostComment>, val autoReplies: Map<String, String>)

// Instagram writes its offsets without a colon (2026-12-01T09:00:00+0000)
private val COMPACT_OFFSET = DateTimeFormatterBuilder().append(DateTimeFormatter.ISO_LOCAL_DATE_TIME)
    .appendOffset("+HHMM", "Z").toFormatter()

private fun instant(value: String?): Instant? = value?.let { text ->
    runCatching { OffsetDateTime.parse(text, DateTimeFormatter.ISO_OFFSET_DATE_TIME).toInstant() }
        .recoverCatching { OffsetDateTime.parse(text, COMPACT_OFFSET).toInstant() }
        .getOrNull()
}

internal fun parseCommentChannels(value: Any?): List<AnalyticsChannelRef> =
    (value as? JSONArray).objects().mapNotNull { it.analyticsChannel() }.distinctBy { it.id }

internal fun parseCommentPosts(value: Any?): List<CommentPost> = (value as? JSONArray).objects().mapNotNull { row ->
    CommentPost(
        id = row.valueOrNull("id") ?: return@mapNotNull null,
        caption = row.valueOrNull("caption")?.let(::captionText)?.trim().orEmpty(),
        createdAt = instant(row.valueOrNull("createdAt")),
        comments = row.optInt("comments").coerceAtLeast(0),
    )
}.distinctBy { it.id }

private fun JSONObject.comment(depth: Int): PostComment? {
    val id = valueOrNull("id") ?: return null
    return PostComment(
        id = id,
        text = optString("text").takeUnless { it == "null" }.orEmpty(),
        username = valueOrNull("username").orEmpty(),
        createdAt = instant(valueOrNull("createdAt")),
        hidden = optBoolean("hidden"),
        own = optBoolean("own"),
        // the networks thread one level deep; deeper levels are not read
        replies = if (depth > 0) emptyList() else optJSONArray("replies").objects().mapNotNull { it.comment(depth + 1) },
    )
}

internal fun parsePostComments(json: JSONObject): PostComments {
    val auto = json.optJSONObject("autoReplies")
    return PostComments(
        comments = json.optJSONArray("comments").objects().mapNotNull { it.comment(0) }.distinctBy { it.id },
        autoReplies = auto?.keys()?.asSequence()?.associateWith { auto.optString(it) }.orEmpty(),
    )
}

internal fun commentPostsPath(channelId: String) = "/comments/${encoded(channelId)}/posts"
internal fun postCommentsPath(channelId: String, postId: String) = "/comments/${encoded(channelId)}/posts/${encoded(postId)}"

// The longest reply the server takes
internal const val MAX_COMMENT_REPLY = 2200

// The comment a reply answers, fixed when the user chose it: the request goes
// to this channel and comment whatever the screen shows by the time it is sent
internal data class ReplyDraft(
    val channelId: String,
    val channelName: String,
    val commentId: String,
    val username: String,
    val comment: String,
) {
    val path: String get() = "/comments/${encoded(channelId)}/comments/${encoded(commentId)}/reply"
    fun body(message: String): JSONObject = JSONObject().put("message", message.trim())
}

private fun commentTime(value: Instant?): String? = value?.let {
    DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withZone(ZoneId.systemDefault()).format(it)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CommentsScreen(api: PostDelegateApi, onBack: () -> Unit, onSignIn: () -> Unit) {
    val scope = rememberCoroutineScope()
    val colors = MaterialTheme.colorScheme
    var picked by rememberSaveable { mutableStateOf<String?>(null) }
    var openPost by rememberSaveable { mutableStateOf<String?>(null) }
    // the channels and their posts, and the open post's comments, are read again on their own
    var listRefresh by remember { mutableIntStateOf(0) }
    var threadRefresh by remember { mutableIntStateOf(0) }
    var openItem by remember { mutableStateOf<CommentPost?>(null) }
    var draft by remember { mutableStateOf<ReplyDraft?>(null) }
    var reply by rememberSaveable { mutableStateOf("") }
    var confirming by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    var replyError by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }

    // null: the comments view isn't turned on for this workspace
    val channels = rememberLoad(listRefresh, onSignIn) {
        try {
            parseCommentChannels(api.getValue("/comments/channels"))
        } catch (error: ApiException) {
            if (error.status == 404) null else throw error
        }
    }
    val available = (channels.first as? Load.Ready)?.value
    val channel = available?.let { list -> list.firstOrNull { it.id == picked } ?: list.firstOrNull() }
    val posts = rememberLoad(listOf(channel?.id, listRefresh), onSignIn) {
        channel?.let { parseCommentPosts(api.getValue(commentPostsPath(it.id))) }.orEmpty()
    }
    val post = openPost?.let { id ->
        openItem?.takeIf { it.id == id } ?: (posts.first as? Load.Ready)?.value?.firstOrNull { it.id == id }
    }
    val thread = rememberLoad(listOf(channel?.id, post?.id, threadRefresh), onSignIn) {
        if (channel == null || post == null) null else parsePostComments(api.get(postCommentsPath(channel.id, post.id)))
    }

    BackHandler(enabled = openPost != null) { openPost = null; notice = null }

    fun send(target: ReplyDraft, message: String) {
        if (sending || message.isBlank()) return
        sending = true
        replyError = null
        scope.launch {
            try {
                api.post(target.path, target.body(message))
                draft = null
                confirming = false
                reply = ""
                notice = "Reply sent to @${target.username}."
                threadRefresh++
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                confirming = false
                if (failure is ApiException && failure.status == 401) {
                    draft = null
                    onSignIn()
                } else {
                    // the network may have posted it before the answer was lost: a
                    // second send could post it twice, so the user checks first
                    val unknown = failure !is ApiException || failure.status == 0 || failure.status >= 500
                    replyError = if (unknown) {
                        "Couldn’t confirm the reply was posted. Refresh the comments and check before sending it again."
                    } else requestMessage(failure, "Couldn’t send the reply.")
                }
            } finally {
                sending = false
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 6.dp, bottom = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(7.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = { if (openPost != null) { openPost = null; notice = null } else onBack() }) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
            }
            Text(
                if (post != null) "Post comments" else "Comments",
                Modifier.weight(1f).semantics { heading() },
                style = MaterialTheme.typography.headlineMedium,
            )
            IconButton(onClick = { notice = null; if (post != null) threadRefresh++ else listRefresh++ }) {
                Icon(Icons.Filled.Refresh, contentDescription = "Refresh")
            }
        }
        LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            notice?.let { message ->
                item {
                    Surface(
                        modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
                        color = colors.surfaceContainer,
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Text(message, Modifier.padding(horizontal = 12.dp, vertical = 10.dp), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            when (val state = channels.first) {
                is Load.Ready -> if (state.value == null) {
                    item {
                        ActivityState(
                            Icons.Filled.Email,
                            "Comments aren’t available",
                            "Reading and answering comments isn’t turned on for your workspace yet.",
                        )
                    }
                } else if (state.value.isEmpty()) {
                    item {
                        ActivityState(
                            Icons.Filled.Email,
                            "No channels with comments",
                            "Connect a channel whose network lets PostDelegate read comments, such as Instagram or Facebook.",
                        )
                    }
                }
                else -> item { LoadSection(channels, "comments") {} }
            }
            if (channel != null && post == null) {
                val options = available.orEmpty()
                if (options.size > 1) {
                    item {
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            options.forEach { option ->
                                FilterChip(
                                    selected = option.id == channel.id,
                                    onClick = { picked = option.id; openPost = null; notice = null },
                                    label = { Text(option.name, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                    leadingIcon = { ChannelAvatar(option.identifier, option.name, option.picture, size = 20.dp) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = colors.secondaryContainer,
                                        selectedLabelColor = colors.onSecondaryContainer,
                                    ),
                                )
                            }
                        }
                    }
                }
                item { SectionTitle("Recent posts on ${channel.name}") }
                when (val state = posts.first) {
                    is Load.Ready -> if (state.value.isEmpty()) {
                        item { ActivityState(Icons.Filled.Email, "No posts yet", "Posts on ${channel.name} show here with their comments.") }
                    } else {
                        items(state.value, key = { "post-${it.id}" }) { item ->
                            CommentPostRow(item) {
                                openItem = item
                                openPost = item.id
                                notice = null
                            }
                        }
                    }
                    else -> item { LoadSection(posts, "posts") {} }
                }
            }
            if (channel != null && post != null) {
                item {
                    ActivitySurface {
                        Text(post.caption.ifBlank { "Post without a caption" }, style = MaterialTheme.typography.bodyMedium, maxLines = 4, overflow = TextOverflow.Ellipsis)
                        commentTime(post.createdAt)?.let {
                            Text("${channel.name} · $it", style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                        }
                    }
                }
                when (val state = thread.first) {
                    is Load.Ready -> {
                        val comments = state.value?.comments.orEmpty()
                        if (comments.isEmpty()) {
                            item { ActivityState(Icons.Filled.Email, "No comments yet", "Comments on this post show here.") }
                        }
                        items(comments, key = { "comment-${it.id}" }) { comment ->
                            CommentThread(comment, state.value?.autoReplies.orEmpty()) {
                                replyError = null
                                // text written for another comment never carries over
                                if (draft?.commentId != comment.id) reply = ""
                                draft = ReplyDraft(channel.id, channel.name, comment.id, comment.username, comment.text)
                            }
                        }
                    }
                    else -> item { LoadSection(thread, "comments") {} }
                }
            }
        }
    }

    draft?.let { target ->
        if (!confirming) {
            AlertDialog(
                onDismissRequest = { if (!sending) draft = null },
                title = { Text("Reply to @${target.username.ifBlank { "comment" }}") },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(
                            target.comment, maxLines = 4, overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant,
                        )
                        OutlinedTextField(
                            value = reply,
                            onValueChange = { reply = it.take(MAX_COMMENT_REPLY) },
                            label = { Text("Your reply") },
                            minLines = 3,
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Text(
                            "${reply.length} / $MAX_COMMENT_REPLY",
                            style = MaterialTheme.typography.labelSmall,
                            color = colors.onSurfaceVariant,
                        )
                        replyError?.let { Text(it, color = colors.error) }
                    }
                },
                confirmButton = {
                    Button(onClick = { replyError = null; confirming = true }, enabled = reply.isNotBlank()) { Text("Review") }
                },
                dismissButton = { TextButton(onClick = { draft = null }) { Text("Cancel") } },
            )
        } else {
            AlertDialog(
                onDismissRequest = { if (!sending) confirming = false },
                title = { Text("Send this reply?") },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("${target.channelName} answers @${target.username.ifBlank { "this comment" }} publicly:")
                        Surface(
                            color = colors.surfaceContainerHigh,
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, colors.outlineVariant),
                        ) {
                            Text(reply.trim(), Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium)
                        }
                        Text(
                            "Delete it on the network if you change your mind.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.onSurfaceVariant,
                        )
                        if (sending) LinearProgressIndicator(Modifier.fillMaxWidth())
                    }
                },
                confirmButton = {
                    Button(onClick = { send(target, reply) }, enabled = !sending) { Text("Send reply") }
                },
                dismissButton = { TextButton(onClick = { confirming = false }, enabled = !sending) { Text("Edit") } },
            )
        }
    }
}

@Composable
private fun CommentPostRow(post: CommentPost, onOpen: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    ActivitySurface(modifier = Modifier.clickable(onClickLabel = "Open comments", onClick = onOpen)) {
        Text(
            post.caption.ifBlank { "Post without a caption" },
            style = MaterialTheme.typography.bodyLarge,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            commentTime(post.createdAt)?.let {
                Text(it, Modifier.weight(1f), style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
            }
            Text(
                if (post.comments == 1) "1 comment" else "${post.comments} comments",
                style = MaterialTheme.typography.labelMedium,
                color = colors.secondary,
            )
        }
    }
}

// A comment and the replies under it; only a comment, not a reply, is answered, like on the web
@Composable
private fun CommentThread(comment: PostComment, autoReplies: Map<String, String>, onReply: () -> Unit) {
    ActivitySurface {
        CommentBody(comment, autoReplies[comment.id])
        if (comment.replies.isNotEmpty()) {
            Column(Modifier.padding(start = 14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                comment.replies.forEach { CommentBody(it, autoReplies[it.id]) }
            }
        }
        TextButton(onClick = onReply) {
            Text("Reply", color = MaterialTheme.colorScheme.secondary)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CommentBody(comment: PostComment, autoReply: String?) {
    val colors = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("@${comment.username.ifBlank { "…" }}", style = MaterialTheme.typography.labelLarge)
            commentTime(comment.createdAt)?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant) }
            if (comment.own) Text("you", style = MaterialTheme.typography.labelMedium, color = colors.secondary)
            if (comment.hidden) Text("hidden", style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
            when (autoReply) {
                "replied" -> Text("auto-replied", style = MaterialTheme.typography.labelMedium, color = colors.primary)
                "failed" -> Text("auto-reply failed", style = MaterialTheme.typography.labelMedium, color = colors.error)
            }
        }
        Text(
            comment.text,
            style = MaterialTheme.typography.bodyMedium,
            color = if (comment.hidden) colors.onSurfaceVariant else colors.onSurface,
        )
    }
}
