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
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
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
}

private data class LibraryPage(val items: List<LibraryAsset>, val pages: Int)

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
                            415 -> "This file type is not supported."
                            else -> "Upload could not finish. Check your connection and try again."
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

    LazyVerticalGrid(
        columns = GridCells.Adaptive(minSize = 132.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "Media",
                        modifier = Modifier.weight(1f).semantics { heading() },
                        style = MaterialTheme.typography.headlineMedium,
                    )
                    Button(
                        enabled = !uploading,
                        onClick = { picker.launch(arrayOf("image/*", "video/mp4")) },
                    ) { Text(if (uploading) "Uploading…" else "Upload") }
                }
                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it.take(200) },
                    label = { Text("Search by file name") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                )
                notice?.let {
                    Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
                }
                uploadError?.let {
                    Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        val current = result
        when {
            failed -> item(span = { GridItemSpan(maxLineSpan) }) {
                OutlinedCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp)) {
                        Text("Media could not load", style = MaterialTheme.typography.titleMedium)
                        TextButton(onClick = { refresh++ }) { Text("Try again") }
                    }
                }
            }
            current == null -> item(span = { GridItemSpan(maxLineSpan) }) {
                Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
            }
            current.items.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                OutlinedCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            if (query.isBlank()) "Your library is empty" else "No matching files",
                            style = MaterialTheme.typography.titleMedium,
                        )
                        Text(
                            if (query.isBlank()) "Upload photos or MP4 videos to reuse them in posts."
                            else "Try a different file name.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            else -> {
                items(current.items, key = LibraryAsset::id) { item ->
                    MediaTile(item) { selected = item }
                }
                if (loadedPage < current.pages) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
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
                            ) { Text(if (loadingMore) "Loading…" else "Load more") }
                        }
                    }
                }
            }
        }
    }
    selected?.let { item ->
        LibraryPreview(
            asset = item,
            onReport = { selected = null; report = item },
            onDismiss = { selected = null },
        )
    }
    report?.let { item ->
        NativeContentReportDialog(api, "MEDIA", item.id, onSignIn) { report = null }
    }
}

@Composable
private fun MediaTile(asset: LibraryAsset, onClick: () -> Unit) {
    OutlinedCard(Modifier.fillMaxWidth().clickable(onClickLabel = "Preview media", onClick = onClick)) {
        Column {
            LibraryImage(
                source = asset.thumbnail ?: asset.path.takeUnless { asset.isVideo },
                description = asset.alt,
                modifier = Modifier.fillMaxWidth().aspectRatio(1f),
                scale = ContentScale.Crop,
                placeholder = if (asset.isVideo) "Video" else "Image",
                desiredSize = 420,
            )
            Text(
                asset.name,
                modifier = Modifier.fillMaxWidth().padding(10.dp),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.bodyMedium,
            )
        }
    }
}

@Composable
private fun LibraryPreview(asset: LibraryAsset, onReport: () -> Unit, onDismiss: () -> Unit) {
    var videoError by remember(asset.id) { mutableStateOf(false) }
    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
            Column(
                Modifier.verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(asset.name, style = MaterialTheme.typography.titleMedium)
                val video = if (asset.isVideo) safeMediaUrl(asset.path) else null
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
                            modifier = Modifier.fillMaxWidth().heightIn(min = 180.dp, max = 300.dp),
                            onReset = null,
                            onRelease = VideoView::stopPlayback,
                            update = {},
                        )
                    }
                    asset.isVideo -> Text("Video preview unavailable", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    else -> LibraryImage(
                        source = asset.path,
                        description = asset.alt ?: asset.name,
                        modifier = Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(10.dp)),
                        scale = ContentScale.Fit,
                        placeholder = "Preview unavailable",
                        desiredSize = 1080,
                    )
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = onReport) { Text("Report media") }
                    TextButton(onClick = onDismiss) { Text("Close") }
                }
            }
        }
    }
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

private suspend fun loadMediaBitmap(url: String, desiredSize: Int): Bitmap? =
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
private fun LibraryImage(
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
