package com.postdelegate.app

import android.net.Uri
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

internal data class PostDetailAttachment(
    val label: String,
    val type: String,
    val preview: String?,
)

internal data class PostDetailEntry(val caption: String, val attachments: List<PostDetailAttachment>)

private data class PostDetails(
    val channelName: String,
    val provider: String,
    val channelPicture: String?,
    val date: String?,
    val status: String,
    val entries: List<PostDetailEntry>,
    val siblingChannels: List<String>,
    val saved: ExistingPost?,
    val zone: ZoneId,
    // the network has it: its statistics can be read
    val published: Boolean,
)

// What the server lets the app do with a saved post. A published post, or one
// going out now, is never sent again from here, and a post an approver is
// reviewing stays as it is until they decide.
internal data class PostActions(
    val edit: Boolean,
    val reschedule: Boolean,
    val postNow: Boolean,
    val duplicate: Boolean,
    val delete: Boolean,
    val note: String?,
)

internal fun postActions(
    post: ExistingPost?,
    now: Instant,
    margin: Duration = Duration.ZERO,
    // the server's name for this post's published state, when it has one
    publishedLabel: String? = null,
): PostActions {
    if (post == null) {
        return PostActions(false, false, false, false, false, "Open this post in PostDelegate on the web to change it.")
    }
    val published = post.published(now, margin)
    val inReview = post.approval == "IN_REVIEW"
    val reviewFlow = post.approval in setOf("IN_REVIEW", "CHANGES_REQUESTED", "REJECTED")
    return PostActions(
        edit = !inReview,
        reschedule = !published && !reviewFlow,
        postNow = !published && !reviewFlow,
        duplicate = true,
        delete = true,
        note = when {
            inReview -> "This post is waiting for approval. An approver reviews it in PostDelegate."
            post.state == "PUBLISHED" && publishedLabel != null ->
                "$publishedLabel. You can update its details here; it isn't sent again."
            post.state == "PUBLISHED" -> "This post was published. You can update its details here; it isn't published again."
            published -> "This post is being published now. You can update its details; its time can't change."
            else -> null
        },
    )
}

// a queued post this close to its time may already be going out
internal val PUBLISHING_MARGIN: Duration = Duration.ofMinutes(1)

// The post as the server has it right before Post now or Reschedule acts on
// it: it may have been edited, sent for review or published since the details
// opened, and what is sent must be the current post, not the screen's copy
internal fun currentPost(
    response: JSONObject,
    channelId: String,
    now: Instant,
    allowed: (PostActions) -> Boolean,
): ExistingPost {
    val post = ExistingPost.parse(response)?.takeIf { it.channelId == channelId }
        ?: throw ApiException(409, "This post changed. Open it again from the calendar.")
    val actions = postActions(post, now, PUBLISHING_MARGIN)
    if (!allowed(actions)) {
        throw ApiException(409, actions.note ?: "This post changed and can't be changed this way now. Open it again from the calendar.")
    }
    return post
}

internal fun JSONObject.valueOrNull(key: String): String? =
    optString(key).takeUnless { it.isBlank() || it == "null" }

internal fun JSONArray?.objects(): List<JSONObject> =
    if (this == null) emptyList() else (0 until length()).mapNotNull(::optJSONObject)

private fun JSONObject.rootPostId(): String? =
    optJSONArray("posts")?.optJSONObject(0)?.valueOrNull("id")

private suspend fun loadPlannerPostDetails(
    api: PostDelegateApi,
    postId: String,
    group: String,
    publishedLabel: String?,
): PostDetails {
    val grouped = if (group.isBlank()) null else try {
        api.get("/posts/group/${Uri.encode(group)}")
    } catch (error: ApiException) {
        if (error.status == 404) null else throw error
    }
    val result = grouped?.takeIf { it.rootPostId() == postId }
        ?: api.get("/posts/${Uri.encode(postId)}")
    if (result.rootPostId() != postId) throw ApiException(404, "This post is no longer available.")

    val zone = try {
        val settings = api.get("/user/self")
        runCatching { ZoneId.of(settings.optString("timezoneName")) }.getOrDefault(ZoneId.systemDefault())
    } catch (error: ApiException) {
        if (error.status == 401) throw error
        ZoneId.systemDefault()
    }

    return withContext(Dispatchers.Default) {
        val rows = result.getJSONArray("posts").objects()
        val root = rows.first()
        val channel = root.optJSONObject("integration")
        val provider = channel?.valueOrNull("providerIdentifier").orEmpty()
        val status = postStatusText(root.optString("state"), root.optString("approvalStatus"), publishedLabel)
        val date = root.valueOrNull("publishDate")?.let {
            runCatching {
                Instant.parse(it).atZone(zone).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT))
            }.getOrNull()
        }
        val entries = postDetailEntries(rows)
        val siblings = result.optJSONArray("siblings")?.objects().orEmpty().mapNotNull { sibling ->
            sibling.optJSONArray("posts")?.optJSONObject(0)?.optJSONObject("integration")?.valueOrNull("name")
        }.distinct()
        PostDetails(
            channelName = channel?.valueOrNull("name") ?: providerTitle(provider),
            provider = provider,
            channelPicture = channel?.valueOrNull("picture") ?: result.valueOrNull("integrationPicture"),
            date = date,
            status = status,
            entries = entries,
            siblingChannels = siblings,
            saved = ExistingPost.parse(result),
            zone = zone,
            published = root.optString("state") == "PUBLISHED",
        )
    }
}

// The post and the replies of its thread, with what each one attaches
internal fun postDetailEntries(rows: List<JSONObject>): List<PostDetailEntry> = rows.map { post ->
    val caption = captionText(post.optString("content")).trim()
    val files = post.optJSONArray("image")?.objects().orEmpty().map { media ->
        val path = media.valueOrNull("path")
        val type = when (path.orEmpty().substringBefore('?').substringAfterLast('.').lowercase()) {
            "mp4", "mov", "webm" -> "Video"
            "jpg", "jpeg", "png", "webp", "gif", "avif" -> "Image"
            else -> "Attachment"
        }
        PostDetailAttachment(
            media.valueOrNull("originalName") ?: media.valueOrNull("alt") ?: type,
            type,
            media.valueOrNull("thumbnail") ?: path?.takeIf { type == "Image" },
        )
    }
    PostDetailEntry(caption, files)
}

@Composable
internal fun PlannerPostDetails(
    api: PostDelegateApi,
    postId: String,
    group: String,
    // the calendar's name for the post's published state, from the server
    publishedLabel: String?,
    onSignIn: () -> Unit,
    onDismiss: () -> Unit,
    onOpenComposer: (ComposerSource) -> Unit,
    onChanged: () -> Unit,
    // opens the post in the review details, for an approver
    onReview: (() -> Unit)? = null,
) {
    var details by remember(postId, group) { mutableStateOf<PostDetails?>(null) }
    var error by remember(postId, group) { mutableStateOf<String?>(null) }
    var retry by remember(postId, group) { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var busy by remember(postId, group) { mutableStateOf(false) }
    var actionError by remember(postId, group) { mutableStateOf<String?>(null) }
    var confirming by remember(postId, group) { mutableStateOf<PostConfirmation?>(null) }
    var showActions by remember(postId, group) { mutableStateOf(false) }
    var done by remember(postId, group) { mutableStateOf<String?>(null) }
    var statistics by remember(postId, group) { mutableStateOf(false) }

    LaunchedEffect(api, postId, group, retry) {
        error = null
        try {
            details = loadPlannerPostDetails(api, postId, group, publishedLabel)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: ApiException) {
            if (failure.status == 401) onSignIn()
            else error = if (failure.status == 404) "This post is no longer available." else "Couldn’t load the post."
        } catch (_: Exception) {
            error = "Couldn’t load the post."
        }
    }

    // one change at a time; the server's refusal is shown as it explains it
    fun change(fallback: String, call: suspend () -> String) {
        if (busy) return
        busy = true
        actionError = null
        scope.launch {
            try {
                done = call()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                if (failure is ApiException && failure.status == 401) onSignIn()
                else actionError = requestMessage(failure, fallback)
            } finally {
                busy = false
            }
        }
    }

    fun confirmed(action: PostConfirmation, saved: ExistingPost) {
        confirming = null
        when (action) {
            PostConfirmation.Delete -> change("Couldn’t delete the post. Try again.") {
                val deleted = api.delete("/posts/${Uri.encode(saved.group)}")
                if (deleted.optBoolean("error")) throw ApiException(404, "This post is no longer available.")
                "Post deleted."
            }
            PostConfirmation.PostNow -> change("Couldn’t publish the post. Check your calendar before retrying.") {
                val current = currentPost(
                    api.get("/posts/group/${Uri.encode(saved.group)}"), saved.channelId, Instant.now(),
                ) { it.postNow }
                val accepted = api.postArray("/posts", current.request("now", Instant.now())).objects()
                when {
                    accepted.none { it.optString("integration") == current.channelId } ->
                        "The server did not confirm the post. Check your calendar before retrying."
                    accepted.any { it.optString("approvalStatus") == "IN_REVIEW" } ->
                        "Sent for review. It publishes once an approver approves it."
                    else -> "Publishing now."
                }
            }
        }
    }

    fun reschedule(saved: ExistingPost, zone: ZoneId) {
        showPublishTimePicker(context, zone, saved.publishDate?.takeIf { it.isAfter(Instant.now()) }) { picked ->
            if (!picked.isAfter(Instant.now())) {
                actionError = "Choose a future date and time."
                return@showPublishTimePicker
            }
            change("Couldn’t move the post. Try again.") {
                val current = currentPost(
                    api.get("/posts/group/${Uri.encode(saved.group)}"), saved.channelId, Instant.now(),
                ) { it.reschedule }
                api.put(
                    "/posts/${Uri.encode(current.entries.first().getString("id"))}/date",
                    JSONObject().put("date", picked.toString()).put("action", "schedule"),
                )
                "Post rescheduled."
            }
        }
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                val loaded = details
                val actions = postActions(loaded?.saved, Instant.now(), publishedLabel = publishedLabel)
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = onDismiss, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back to calendar")
                    }
                    Text(
                        "Post details",
                        Modifier.weight(1f).semantics { heading() },
                        style = MaterialTheme.typography.titleLarge,
                    )
                    val saved = loaded?.saved
                    if (saved != null && (actions.reschedule || actions.postNow || actions.delete)) {
                        Box {
                            IconButton(onClick = { showActions = true }, enabled = !busy, modifier = Modifier.size(48.dp)) {
                                Icon(Icons.Filled.MoreVert, "Post actions")
                            }
                            DropdownMenu(expanded = showActions, onDismissRequest = { showActions = false }) {
                                if (actions.reschedule) {
                                    DropdownMenuItem(
                                        text = { Text("Reschedule") },
                                        onClick = { showActions = false; reschedule(saved, loaded.zone) },
                                    )
                                }
                                if (actions.postNow) {
                                    DropdownMenuItem(
                                        text = { Text("Post now") },
                                        onClick = { showActions = false; confirming = PostConfirmation.PostNow },
                                    )
                                }
                                if (actions.delete) {
                                    DropdownMenuItem(
                                        text = { Text("Delete post", color = MaterialTheme.colorScheme.error) },
                                        onClick = { showActions = false; confirming = PostConfirmation.Delete },
                                    )
                                }
                            }
                        }
                    }
                }
                when {
                    error != null -> Column(
                        Modifier.fillMaxWidth().padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(error.orEmpty())
                        Button(onClick = { retry++ }) { Text("Try again") }
                    }
                    loaded == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                    else -> LazyColumn(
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
                                ChannelAvatar(
                                    identifier = loaded.provider,
                                    name = loaded.channelName,
                                    picture = loaded.channelPicture,
                                    size = 36.dp,
                                )
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(loaded.channelName, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    loaded.date?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                                }
                                Text(loaded.status, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                            }
                        }
                        itemsIndexed(loaded.entries) { index, entry -> PostEntryCard(index, entry) }
                        if (loaded.siblingChannels.isNotEmpty()) {
                            item {
                                Text("Other channels", style = MaterialTheme.typography.labelLarge)
                                Text(loaded.siblingChannels.joinToString(", "), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
                val saved = loaded?.saved
                if (loaded != null && error == null) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Surface(color = MaterialTheme.colorScheme.surfaceContainer, modifier = Modifier.fillMaxWidth()) {
                        Column(
                            modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            if (onReview != null) {
                                Text(
                                    "This post is waiting for review. You can approve it, ask for changes or reject it.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Button(
                                    onClick = onReview,
                                    enabled = !busy,
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                ) { Text("Review post") }
                            } else actions.note?.let {
                                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            actionError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                            if (loaded.published) {
                                OutlinedButton(
                                    onClick = { statistics = true },
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                ) { Text("Statistics") }
                            }
                            if (saved != null && (actions.duplicate || actions.edit)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (actions.duplicate) {
                                        OutlinedButton(
                                            onClick = { onOpenComposer(ComposerSource(saved.group, duplicate = true)) },
                                            enabled = !busy,
                                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                        ) { Text("Duplicate") }
                                    }
                                    if (actions.edit) {
                                        Button(
                                            onClick = { onOpenComposer(ComposerSource(saved.group, duplicate = false)) },
                                            enabled = !busy,
                                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                        ) { Text("Edit post") }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    val saved = details?.saved
    if (saved != null) {
        confirming?.let { action ->
            AlertDialog(
                onDismissRequest = { confirming = null },
                title = { Text(if (action == PostConfirmation.Delete) "Delete this post?" else "Publish this post now?") },
                text = {
                    Text(
                        if (action == PostConfirmation.Delete) {
                            "It's removed from PostDelegate for ${details?.channelName}, with the replies of its thread. " +
                                "A post that was already published stays on the network."
                        } else {
                            "PostDelegate publishes it to ${details?.channelName} right away instead of at its scheduled time."
                        },
                    )
                },
                confirmButton = {
                    TextButton(onClick = { confirmed(action, saved) }) {
                        if (action == PostConfirmation.Delete) Text("Delete post", color = MaterialTheme.colorScheme.error)
                        else Text("Post now")
                    }
                },
                dismissButton = { TextButton(onClick = { confirming = null }) { Text("Cancel") } },
            )
        }
    }
    if (statistics) {
        PostStatisticsPage(api, postId, onSignIn) { statistics = false }
    }
    done?.let { message ->
        AlertDialog(
            onDismissRequest = onChanged,
            title = { Text(message) },
            confirmButton = { Button(onClick = onChanged) { Text("Done") } },
        )
    }
}

// One part of a post: the post itself or a reply of its thread
@Composable
internal fun PostEntryCard(index: Int, entry: PostDetailEntry) {
    OutlinedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (index > 0) Text("Reply $index", style = MaterialTheme.typography.labelLarge)
            if (entry.caption.isNotBlank()) Text(entry.caption, style = MaterialTheme.typography.bodyLarge)
            if (entry.attachments.isNotEmpty()) {
                Text("Attachments", style = MaterialTheme.typography.labelLarge)
                for (attachment in entry.attachments) {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        LibraryImage(
                            source = attachment.preview,
                            description = null,
                            modifier = Modifier.size(72.dp).clip(RoundedCornerShape(8.dp)),
                            scale = ContentScale.Crop,
                            placeholder = attachment.type,
                            desiredSize = 160,
                        )
                        Text(
                            attachment.label,
                            style = MaterialTheme.typography.bodyMedium,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            if (entry.caption.isBlank() && entry.attachments.isEmpty()) {
                Text("No caption or attachments.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

private enum class PostConfirmation { Delete, PostNow }
