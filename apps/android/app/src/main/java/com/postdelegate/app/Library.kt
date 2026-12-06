package com.postdelegate.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.LruCache
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

private data class LibraryAsset(
    val id: String,
    val name: String,
    val path: String,
    val thumbnail: String?,
    val alt: String?,
) {
    val isVideo: Boolean
        get() = path.substringBefore('?').lowercase(Locale.ROOT).endsWith(".mp4")

    val formatLabel: String
        get() {
            val extension = path.substringBefore('?').substringAfterLast('.', "")
                .takeIf { it.matches(Regex("[a-zA-Z0-9]{1,5}")) }
            val kind = if (isVideo) "video" else "image"
            return extension?.let { "${it.uppercase(Locale.ROOT)} $kind" }
                ?: kind.replaceFirstChar(Char::uppercaseChar)
        }
}

private data class LibraryPage(val items: List<LibraryAsset>, val pages: Int)

internal fun mediaPath(id: String) = "/media/${encoded(id)}"

// The body of POST /media/information: only the alt text, so the thumbnail
// a video was given on the web stays as it is
internal fun mediaInformationRequest(id: String, alt: String): JSONObject =
    JSONObject().put("id", id).put("alt", alt.trim())

internal const val MAX_ALT_TEXT = 1000

private fun JSONObject.stringOrNull(key: String): String? =
    if (isNull(key)) null else optString(key).takeIf(String::isNotBlank)

private suspend fun libraryPage(api: PostDelegateApi, page: Int, query: String): LibraryPage {
    val suffix = if (query.isBlank()) "" else "&search=${Uri.encode(query)}"
    val response = api.get("/media?page=$page$suffix")
    val results = response.getJSONArray("results")
    val items = buildList {
        for (index in 0 until results.length()) {
            val row = results.getJSONObject(index)
            val id = row.getString("id")
            require(id.isNotBlank())
            add(
                LibraryAsset(
                    id = id,
                    name = row.stringOrNull("originalName") ?: row.stringOrNull("name") ?: "Media file",
                    path = row.stringOrNull("path").orEmpty(),
                    thumbnail = row.stringOrNull("thumbnail"),
                    alt = row.stringOrNull("alt"),
                )
            )
        }
    }
    return LibraryPage(items, response.getInt("pages"))
}

@Composable
internal fun LibraryScreen(
    api: PostDelegateApi,
    onSignIn: () -> Unit,
) {
    var search by rememberSaveable { mutableStateOf("") }
    var refresh by remember { mutableIntStateOf(0) }
    var uploading by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    var uploadError by remember { mutableStateOf<String?>(null) }
    var selected by remember { mutableStateOf<LibraryAsset?>(null) }
    var report by remember { mutableStateOf<LibraryAsset?>(null) }
    var editingAlt by remember { mutableStateOf<LibraryAsset?>(null) }
    var deleting by remember { mutableStateOf<LibraryAsset?>(null) }
    var changing by remember { mutableStateOf(false) }
    var changeError by remember { mutableStateOf<String?>(null) }
    val query = search.trim()
    var result by remember(api, query, refresh) { mutableStateOf<LibraryPage?>(null) }
    var loadedPage by remember(api, query, refresh) { mutableIntStateOf(1) }
    var loadingMore by remember(api, query, refresh) { mutableStateOf(false) }
    var failed by remember(api, query, refresh) { mutableStateOf(false) }
    var pageError by remember(api, query, refresh) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(api, query, refresh) {
        if (query.isNotBlank()) delay(250)
        try {
            result = libraryPage(api, 1, query)
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiException) {
            if (error.status == 401) onSignIn() else failed = true
        } catch (_: Exception) {
            failed = true
        }
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && !uploading) {
            uploading = true
            uploadError = null
            notice = null
            scope.launch {
                try {
                    val response = api.upload(uri)
                    notice = if (response.optString("status") == "processing") {
                        "Upload complete. The library will show your file after processing."
                    } else {
                        "Media uploaded."
                    }
                    search = ""
                    refresh++
                } catch (error: CancellationException) {
                    throw error
                } catch (error: ApiException) {
                    if (error.status == 401) {
                        onSignIn()
                    } else {
                        uploadError = when (error.status) {
                            413 -> "This file is too large to upload."
                            415 -> requestMessage(error, "This file type is not supported.")
                            else -> requestMessage(error, "Upload could not finish. Check your connection and try again.")
                        }
                    }
                } catch (_: Exception) {
                    uploadError = "Upload could not finish. Check your connection and try again."
                } finally {
                    uploading = false
                }
            }
        }
    }

    // only the types a post can attach: anything else would sit in the library unused
    val chooseMedia = { picker.launch(attachableTypes) }
    LazyVerticalGrid(
        columns = GridCells.Adaptive(minSize = 136.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 24.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            LibraryToolbar(
                search = search,
                onQuery = { search = it.take(200) },
                uploading = uploading,
                onUpload = chooseMedia,
                notice = notice,
                uploadError = uploadError,
            )
        }

        val current = result
        when {
            failed -> item(span = { GridItemSpan(maxLineSpan) }) {
                LibraryStatusCard(
                    title = "Media could not load",
                    description = "Check your connection and try again.",
                    actionLabel = "Try again",
                    onAction = { refresh++ },
                )
            }
            current == null -> item(span = { GridItemSpan(maxLineSpan) }) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 20.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(20.dp),
                        color = MaterialTheme.colorScheme.secondary,
                        strokeWidth = 2.dp,
                    )
                    Text("Loading media…", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            current.items.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                if (query.isBlank()) {
                    LibraryStatusCard(
                        title = "Your library is empty",
                        description = "Upload photos or MP4 videos to reuse them in posts.",
                        actionLabel = "Choose a file",
                        onAction = chooseMedia,
                        actionEnabled = !uploading,
                    )
                } else {
                    LibraryStatusCard(
                        title = "No matching files",
                        description = "Try a different file name.",
                        actionLabel = "Clear search",
                        onAction = { search = "" },
                    )
                }
            }
            else -> {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    LibraryFileSection(
                        query = query,
                        count = current.items.size,
                        moreAvailable = loadedPage < current.pages,
                    )
                }
                items(current.items, key = LibraryAsset::id) { item ->
                    MediaTile(item) { selected = item }
                }
                if (loadedPage < current.pages) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            if (pageError) {
                                Text(
                                    "Could not load more media.",
                                    color = MaterialTheme.colorScheme.error,
                                    style = MaterialTheme.typography.bodySmall,
                                )
                            }
                            TextButton(
                                enabled = !loadingMore,
                                onClick = {
                                    loadingMore = true
                                    pageError = false
                                    scope.launch {
                                        try {
                                            val next = libraryPage(api, loadedPage + 1, query)
                                            result = LibraryPage(
                                                (current.items + next.items).distinctBy(LibraryAsset::id),
                                                next.pages,
                                            )
                                            loadedPage++
                                        } catch (error: CancellationException) {
                                            throw error
                                        } catch (error: ApiException) {
                                            if (error.status == 401) onSignIn() else pageError = true
                                        } catch (_: Exception) {
                                            pageError = true
                                        } finally {
                                            loadingMore = false
                                        }
                                    }
                                },
                            ) {
                                Text(
                                    if (loadingMore) "Loading…" else "Load more",
                                    color = if (loadingMore) MaterialTheme.colorScheme.onSurfaceVariant
                                    else MaterialTheme.colorScheme.secondary,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
    // one change at a time; the dialog stays open with the server's reason when it fails
    fun change(fallback: String, call: suspend () -> Unit) {
        if (changing) return
        changing = true
        changeError = null
        scope.launch {
            try {
                call()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (error is ApiException && error.status == 401) onSignIn()
                else changeError = requestMessage(error, fallback)
            } finally {
                changing = false
            }
        }
    }

    selected?.let { item ->
        LibraryPreview(
            asset = item,
            onReport = { selected = null; report = item },
            onEditAlt = { changeError = null; editingAlt = item },
            onDelete = { changeError = null; deleting = item },
            onDismiss = { selected = null },
        )
    }
    editingAlt?.let { item ->
        MediaAltTextDialog(item, changing, changeError, onDismiss = { if (!changing) editingAlt = null }) { alt ->
            change("Couldn’t save the alt text. Try again.") {
                val saved = api.post("/media/information", mediaInformationRequest(item.id, alt))
                val updated = item.copy(alt = saved.stringOrNull("alt"))
                result = result?.let { page -> page.copy(items = page.items.map { if (it.id == item.id) updated else it }) }
                if (selected?.id == item.id) selected = updated
                editingAlt = null
            }
        }
    }
    deleting?.let { item ->
        AlertDialog(
            onDismissRequest = { if (!changing) deleting = null },
            title = { Text("Delete this file?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "${item.name} is removed from your media library. Published posts keep it. " +
                            "A scheduled post that uses it may not publish, so check your calendar first.",
                    )
                    if (changing) LinearProgressIndicator(Modifier.fillMaxWidth())
                    changeError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !changing,
                    onClick = {
                        change("Couldn’t delete the file. Try again.") {
                            api.delete(mediaPath(item.id))
                            deleting = null
                            selected = null
                            uploadError = null
                            notice = "Media deleted."
                            refresh++
                        }
                    },
                ) { Text("Delete", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { deleting = null }, enabled = !changing) { Text("Cancel") } },
        )
    }
    report?.let { item ->
        NativeContentReportDialog(api, "MEDIA", item.id, onSignIn) { report = null }
    }
}

@Composable
private fun LibraryToolbar(
    search: String,
    onQuery: (String) -> Unit,
    uploading: Boolean,
    onUpload: () -> Unit,
    notice: String?,
    uploadError: String?,
) {
    val colors = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "Media",
                modifier = Modifier.weight(1f).semantics { heading() },
                style = MaterialTheme.typography.headlineMedium,
            )
            Button(
                enabled = !uploading,
                onClick = onUpload,
                modifier = Modifier.heightIn(min = 48.dp),
                shape = RoundedCornerShape(14.dp),
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Text(if (uploading) "Uploading…" else "Upload")
                }
            }
        }
        OutlinedTextField(
            value = search,
            onValueChange = onQuery,
            label = { Text("Search by file name") },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            trailingIcon = {
                if (search.isNotEmpty()) {
                    IconButton(onClick = { onQuery("") }) {
                        Icon(Icons.Filled.Close, contentDescription = "Clear search")
                    }
                }
            },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = colors.secondary,
                unfocusedBorderColor = colors.outlineVariant,
                focusedContainerColor = colors.surfaceContainerLow,
                unfocusedContainerColor = colors.surfaceContainerLow,
                focusedLabelColor = colors.secondary,
                cursorColor = colors.secondary,
            ),
        )
        (uploadError ?: notice)?.let { message ->
            Surface(
                modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
                color = colors.surfaceContainer,
                shape = RoundedCornerShape(12.dp),
            ) {
                Text(
                    message,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                    color = if (uploadError != null) colors.error else colors.onSurfaceVariant,
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }
    }
}

@Composable
private fun LibraryFileSection(query: String, count: Int, moreAvailable: Boolean) {
    val description = when {
        moreAvailable -> "$count shown"
        count == 1 -> "1 file"
        else -> "$count files"
    }
    Row(
        modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            if (query.isBlank()) "Workspace files" else "Search results",
            modifier = Modifier.weight(1f).semantics { heading() },
            style = MaterialTheme.typography.titleSmall,
        )
        Text(
            description,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun LibraryStatusCard(
    title: String,
    description: String,
    actionLabel: String,
    onAction: () -> Unit,
    actionEnabled: Boolean = true,
) {
    val colors = MaterialTheme.colorScheme
    OutlinedCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.outlinedCardColors(containerColor = colors.surfaceContainerLow),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Surface(shape = RoundedCornerShape(12.dp), color = colors.secondaryContainer) {
                Icon(
                    painter = painterResource(R.drawable.ic_media),
                    contentDescription = null,
                    tint = colors.onSecondaryContainer,
                    modifier = Modifier.padding(10.dp).size(24.dp),
                )
            }
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(description, color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
            TextButton(onClick = onAction, enabled = actionEnabled) {
                Text(actionLabel, color = if (actionEnabled) colors.secondary else colors.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun MediaTile(asset: LibraryAsset, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    OutlinedCard(
        modifier = Modifier.fillMaxWidth().clickable(onClickLabel = "Preview media", onClick = onClick),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.outlinedCardColors(containerColor = colors.surfaceContainerLow),
    ) {
        Column {
            Box(
                Modifier.fillMaxWidth().aspectRatio(1.22f)
                    .background(colors.surfaceContainerLowest),
            ) {
                LibraryImage(
                    source = asset.thumbnail ?: asset.path.takeUnless { asset.isVideo },
                    description = asset.alt,
                    modifier = Modifier.fillMaxSize(),
                    scale = ContentScale.Fit,
                    placeholder = if (asset.isVideo) "Video" else "Image",
                    desiredSize = 420,
                )
                if (asset.isVideo) {
                    Surface(
                        modifier = Modifier.align(Alignment.TopEnd).padding(8.dp),
                        shape = RoundedCornerShape(8.dp),
                        color = colors.secondaryContainer,
                        contentColor = colors.onSecondaryContainer,
                    ) {
                        Icon(
                            Icons.Filled.PlayArrow,
                            contentDescription = null,
                            modifier = Modifier.padding(4.dp).size(16.dp),
                        )
                    }
                }
            }
            Column(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Text(
                    asset.name,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodyMedium,
                )
                Text(
                    asset.formatLabel,
                    color = colors.onSurfaceVariant,
                    style = MaterialTheme.typography.labelMedium,
                )
            }
        }
    }
}

@Composable
private fun LibraryPreview(
    asset: LibraryAsset,
    onReport: () -> Unit,
    onEditAlt: () -> Unit,
    onDelete: () -> Unit,
    onDismiss: () -> Unit,
) {
    var videoError by remember(asset.id) { mutableStateOf(false) }
    val colors = MaterialTheme.colorScheme
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        BoxWithConstraints(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            contentAlignment = Alignment.Center,
        ) {
            val previewHeight = (maxHeight * 0.48f).coerceIn(128.dp, 360.dp)
            Surface(
                modifier = Modifier.widthIn(max = 520.dp).fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                color = colors.surfaceContainer,
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.Top,
                    ) {
                        Column(
                            modifier = Modifier.weight(1f).padding(top = 4.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                asset.name,
                                modifier = Modifier.semantics { heading() },
                                style = MaterialTheme.typography.titleMedium,
                            )
                            Text(
                                asset.formatLabel,
                                color = colors.onSurfaceVariant,
                                style = MaterialTheme.typography.labelMedium,
                            )
                        }
                        IconButton(onClick = onDismiss) {
                            Icon(Icons.Filled.Close, contentDescription = "Close preview")
                        }
                    }
                    val video = if (asset.isVideo) safeMediaUrl(asset.path) else null
                    val frame = Modifier.fillMaxWidth().height(previewHeight)
                        .clip(RoundedCornerShape(14.dp)).background(colors.surfaceContainerLowest)
                    when {
                        video != null && !videoError -> {
                            AndroidView(
                                factory = { context ->
                                    VideoView(context).apply {
                                        setMediaController(MediaController(context).also { it.setAnchorView(this) })
                                        setOnPreparedListener { seekTo(1) }
                                        setOnErrorListener { _, _, _ -> videoError = true; true }
                                        setVideoURI(Uri.parse(video), mapOf("android-allow-cross-domain-redirect" to "0"))
                                    }
                                },
                                modifier = frame,
                                onReset = null,
                                onRelease = VideoView::stopPlayback,
                                update = {},
                            )
                        }
                        asset.isVideo -> Box(frame, contentAlignment = Alignment.Center) {
                            Text("Video preview unavailable", color = colors.onSurfaceVariant)
                        }
                        else -> LibraryImage(
                            source = asset.path,
                            description = asset.alt ?: asset.name,
                            modifier = frame,
                            scale = ContentScale.Fit,
                            placeholder = "Preview unavailable",
                            desiredSize = 1080,
                        )
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Alt text", style = MaterialTheme.typography.labelLarge)
                        Text(
                            asset.alt ?: "None. Alt text describes the file for people who use screen readers.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (asset.alt == null) colors.onSurfaceVariant else colors.onSurface,
                        )
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = onEditAlt, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
                            Text(if (asset.alt == null) "Add alt text" else "Edit alt text")
                        }
                        OutlinedButton(onClick = onDelete, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
                            Text("Delete", color = colors.error)
                        }
                    }
                    TextButton(onClick = onReport, modifier = Modifier.align(Alignment.Start)) {
                        Text("Report media", color = colors.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

@Composable
private fun MediaAltTextDialog(
    asset: LibraryAsset,
    saving: Boolean,
    error: String?,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
) {
    var alt by rememberSaveable(asset.id) { mutableStateOf(asset.alt.orEmpty()) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Alt text") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = alt,
                    onValueChange = { alt = it.take(MAX_ALT_TEXT) },
                    label = { Text("Describe the image or video") },
                    minLines = 3,
                    enabled = !saving,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "New posts that attach this file use it. Posts that already use the file keep the alt text they have.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (saving) LinearProgressIndicator(Modifier.fillMaxWidth())
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton(onClick = { onSave(alt) }, enabled = !saving && alt.trim() != asset.alt.orEmpty()) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !saving) { Text("Cancel") } },
    )
}

private val mediaCache = object : LruCache<String, Bitmap>(20 * 1024) {
    override fun sizeOf(key: String, value: Bitmap): Int =
        (value.allocationByteCount / 1024).coerceAtLeast(1)
}

private fun safeMediaUrl(value: String?): String? {
    val input = value?.trim()?.takeIf(String::isNotEmpty) ?: return null
    val url = if (input.startsWith("/uploads/")) "https://app.postdelegate.com$input" else input
    val uri = Uri.parse(url)
    return url.takeIf {
        uri.scheme == "https" &&
            uri.host in setOf("media.postdelegate.com", "app.postdelegate.com") &&
            uri.userInfo == null &&
            (uri.port == -1 || uri.port == 443)
    }
}

internal suspend fun loadMediaBitmap(url: String, desiredSize: Int): Bitmap? =
    withContext(Dispatchers.IO) {
        val key = "$desiredSize:$url"
        mediaCache.get(key)?.let { return@withContext it }
        val result = runCatching {
            val connection = URL(url).openConnection() as HttpURLConnection
            try {
                connection.connectTimeout = 8_000
                connection.readTimeout = 12_000
                connection.instanceFollowRedirects = false
                if (connection.responseCode !in 200..299) return@runCatching null
                val bytes = connection.inputStream.use { stream ->
                    val buffer = ByteArray(8 * 1024)
                    val output = ByteArrayOutputStream()
                    var count = stream.read(buffer)
                    while (count != -1) {
                        if (output.size() + count > 12 * 1024 * 1024) return@runCatching null
                        if (count > 0) output.write(buffer, 0, count)
                        count = stream.read(buffer)
                    }
                    output.toByteArray()
                }
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching null
                var sampleSize = 1
                while (maxOf(bounds.outWidth, bounds.outHeight) / sampleSize > desiredSize * 2) {
                    sampleSize *= 2
                }
                BitmapFactory.decodeByteArray(
                    bytes, 0, bytes.size,
                    BitmapFactory.Options().apply { inSampleSize = sampleSize },
                )
            } finally {
                connection.disconnect()
            }
        }.getOrNull()
        result?.also { mediaCache.put(key, it) }
    }

@Composable
internal fun LibraryImage(
    source: String?,
    description: String?,
    modifier: Modifier,
    scale: ContentScale,
    placeholder: String,
    desiredSize: Int,
) {
    val url = safeMediaUrl(source)
    val bitmap by produceState<Bitmap?>(initialValue = null, key1 = url, key2 = desiredSize) {
        value = null
        if (url != null) value = loadMediaBitmap(url, desiredSize)
    }
    val image = bitmap
    if (image != null) {
        Image(bitmap = image.asImageBitmap(), contentDescription = description, modifier = modifier, contentScale = scale)
    } else {
        Surface(modifier = modifier, color = MaterialTheme.colorScheme.surfaceVariant) {
            Box(contentAlignment = Alignment.Center) {
                Text(
                    placeholder,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}
