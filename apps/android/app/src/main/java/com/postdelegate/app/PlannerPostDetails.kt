package com.postdelegate.app

import android.net.Uri
import android.text.Html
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
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

private data class PostDetailAttachment(
    val label: String,
    val type: String,
    val preview: String?,
)

private data class PostDetailEntry(val caption: String, val attachments: List<PostDetailAttachment>)

private data class PostDetails(
    val channelName: String,
    val provider: String,
    val channelPicture: String?,
    val date: String?,
    val status: String,
    val entries: List<PostDetailEntry>,
    val siblingChannels: List<String>,
)

private fun JSONObject.valueOrNull(key: String): String? =
    optString(key).takeUnless { it.isBlank() || it == "null" }

private fun JSONArray.objects(): List<JSONObject> =
    (0 until length()).mapNotNull(::optJSONObject)

private fun JSONObject.rootPostId(): String? =
    optJSONArray("posts")?.optJSONObject(0)?.valueOrNull("id")

private suspend fun loadPlannerPostDetails(
    api: PostDelegateApi,
    postId: String,
    group: String,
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
        val status = when (root.optString("approvalStatus")) {
            "IN_REVIEW" -> "In review"
            "CHANGES_REQUESTED" -> "Needs changes"
            "REJECTED" -> "Rejected"
            else -> when (root.optString("state")) {
                "DRAFT" -> "Draft"
                "QUEUE" -> "Scheduled"
                "PUBLISHED" -> "Published"
                "ERROR" -> "Failed"
                else -> "Post"
            }
        }
        val date = root.valueOrNull("publishDate")?.let {
            runCatching {
                Instant.parse(it).atZone(zone).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT))
            }.getOrNull()
        }
        val entries = rows.map { post ->
            val caption = Html.fromHtml(post.optString("content"), Html.FROM_HTML_MODE_COMPACT).toString().trim()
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
        )
    }
}

@Composable
internal fun PlannerPostDetails(
    api: PostDelegateApi,
    postId: String,
    group: String,
    onSignIn: () -> Unit,
    onDismiss: () -> Unit,
) {
    var details by remember(postId, group) { mutableStateOf<PostDetails?>(null) }
    var error by remember(postId, group) { mutableStateOf<String?>(null) }
    var retry by remember(postId, group) { mutableIntStateOf(0) }

    LaunchedEffect(api, postId, group, retry) {
        error = null
        try {
            details = loadPlannerPostDetails(api, postId, group)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: ApiException) {
            if (failure.status == 401) onSignIn()
            else error = if (failure.status == 404) "This post is no longer available." else "Couldn’t load the post."
        } catch (_: Exception) {
            error = "Couldn’t load the post."
        }
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = onDismiss, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back to calendar")
                    }
                    Text("Post details", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge)
                }
                val loaded = details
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
                        modifier = Modifier.fillMaxSize(),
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
                        itemsIndexed(loaded.entries) { index, entry ->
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
                        if (loaded.siblingChannels.isNotEmpty()) {
                            item {
                                Text("Other channels", style = MaterialTheme.typography.labelLarge)
                                Text(loaded.siblingChannels.joinToString(", "), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }
}
