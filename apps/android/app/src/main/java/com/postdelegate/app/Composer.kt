package com.postdelegate.app

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.net.Uri
import android.text.Html
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.ChronoUnit
import java.util.Locale
import java.util.UUID

private val attachableExtensions = setOf("png", "jpg", "jpeg", "webp", "gif", "mp4")
private val selectedChannelSaver = listSaver<List<String>, String>(
    save = { it },
    restore = { it.toList() },
)
private val attachmentSaver = listSaver<List<Attachment>, String>(
    save = { files -> files.map { it.json().put("originalName", it.name).put("status", it.status).toString() } },
    restore = { saved -> saved.map { JSONObject(it).attachment() } },
)
// a text per channel: its own caption
private val channelTextSaver = listSaver<Map<String, String>, String>(
    save = { texts -> texts.flatMap { (channel, text) -> listOf(channel, text) } },
    restore = { saved -> saved.chunked(2).associate { (channel, text) -> channel to text } },
)
private val followUpSaver = listSaver<List<FollowUp>, String>(
    save = { entries -> entries.map { JSONObject().put("text", it.text).put("delay", it.delay).toString() } },
    restore = { saved -> saved.map { JSONObject(it).let { entry -> FollowUp(entry.getString("text"), entry.getInt("delay")) } } },
)

// The delays the web composer offers before a follow-up goes out, in minutes
private val followUpDelays = listOf(0 to "No delay", 1 to "1m", 2 to "2m", 5 to "5m", 10 to "10m", 15 to "15m",
    30 to "30m", 60 to "1h", 120 to "2h")

// An entry after the post: a reply of its thread, or a comment under it
internal data class FollowUp(val text: String = "", val delay: Int = 0)

internal data class Attachment(
    val id: String,
    val path: String,
    val name: String,
    val status: String,
    val thumbnail: String?,
    val alt: String? = null,
    val thumbnailTimestamp: Long? = null,
) {
    private val extension get() = Uri.parse(path).path.orEmpty().substringAfterLast('.', "").lowercase(Locale.ROOT)
    val attachable: Boolean get() = status == "ready" && extension in attachableExtensions
    val isVideo: Boolean get() = extension == "mp4"
    val preview: String? get() = thumbnail ?: path.takeUnless { isVideo }

    // the media of a post entry, like the web composer sends it
    fun json(): JSONObject = JSONObject().put("id", id).put("path", path).apply {
        alt?.let { put("alt", it) }
        thumbnail?.let { put("thumbnail", it) }
        thumbnailTimestamp?.let { put("thumbnailTimestamp", it) }
    }
}

internal fun JSONObject.attachment() = Attachment(
    id = getString("id"),
    path = getString("path"),
    name = valueOrNull("originalName") ?: optString("name").ifBlank { "Media file" },
    status = optString("status", "ready"),
    thumbnail = valueOrNull("thumbnail"),
    alt = valueOrNull("alt"),
    thumbnailTimestamp = if (has("thumbnailTimestamp") && !isNull("thumbnailTimestamp")) optLong("thumbnailTimestamp") else null,
)

internal fun contentHtml(text: String): String = text.trim().takeIf { it.isNotEmpty() }
    ?.lineSequence()?.joinToString("") { "<p>${htmlEncode(it)}</p>" }.orEmpty()

// the escaping of android.text.TextUtils.htmlEncode, which the JVM tests can run
private fun htmlEncode(text: String): String = buildString {
    text.forEach { character ->
        append(when (character) {
            '<' -> "&lt;"
            '>' -> "&gt;"
            '&' -> "&amp;"
            '\'' -> "&#39;"
            '"' -> "&quot;"
            else -> character
        })
    }
}

// One entry of a post: the post itself or a reply of its thread. An entry with
// an id updates the stored one.
internal fun postEntry(id: String?, html: String, images: List<Attachment>, delay: Int = 0): JSONObject =
    JSONObject().apply { id?.let { put("id", it) } }
        .put("content", html)
        .put("delay", delay)
        .put("image", JSONArray().apply { images.forEach { put(it.json()) } })

// The post of one channel: its settings, and its entries (the post and the replies of its thread)
internal data class ChannelPost(val channel: String, val settings: JSONObject, val entries: JSONArray)

// The entries of a new post on a channel: its caption, then the follow-ups
// when the channel takes them
internal fun newEntries(html: String, images: List<Attachment>, followUps: List<FollowUp>): JSONArray =
    JSONArray().put(postEntry(null, html, images)).apply {
        followUps.forEach { put(postEntry(null, contentHtml(it.text), emptyList(), it.delay)) }
    }

// The body of POST /posts: one post per channel, each with its settings and entries
internal fun postRequest(
    type: String,
    date: Instant,
    group: String,
    channels: List<ChannelPost>,
    tags: JSONArray = JSONArray(),
    repeatDays: Int? = null,
): JSONObject = JSONObject()
    .put("type", type)
    .put("date", date.toString())
    .put("shortLink", false)
    .put("tags", tags)
    .apply { repeatDays?.let { put("inter", it) } }
    .put("posts", JSONArray().apply {
        channels.forEach { post ->
            put(JSONObject()
                .put("integration", JSONObject().put("id", post.channel))
                .put("group", group)
                .put("settings", post.settings)
                .put("value", post.entries))
        }
    })

// A saved post of one channel as GET /posts/group/:group returns it
internal data class ExistingPost(
    val group: String,
    val channelId: String,
    val provider: String,
    val state: String,
    val approval: String,
    val publishDate: Instant?,
    val settings: JSONObject,
    val media: List<Attachment>,
    val entries: List<JSONObject>,
    // saved again with every edit: a save without them clears them
    val tags: JSONArray,
    val repeatDays: Int?,
) {
    val content: String get() = entries.first().optString("content")

    // formatting the app's caption field can't keep (bold, links, lists, mentions)
    val formatted: Boolean get() = isHtml(content) && FORMATTING.containsMatchIn(content)

    // published, or its time came and it is going out: saving it again would
    // publish it twice. A post due within the margin counts as going out.
    fun published(now: Instant, margin: Duration = Duration.ZERO): Boolean =
        state == "PUBLISHED" || (state == "QUEUE" && publishDate?.isAfter(now.plus(margin)) != true)

    // The entries to save: the first one as edited, the replies as they are.
    // A copy drops the ids, so the server creates new entries.
    fun entries(first: JSONObject = entries.first(), copy: Boolean = false): JSONArray = JSONArray().apply {
        (listOf(first) + entries.drop(1)).forEach { entry ->
            put(if (copy) JSONObject(entry.toString()).apply { remove("id") } else entry)
        }
    }

    fun request(type: String, date: Instant): JSONObject =
        postRequest(type, date, group, listOf(ChannelPost(channelId, settings, entries())), tags, repeatDays)

    companion object {
        private val FORMATTING = Regex("<(?!/?(p|br)\\b)[a-zA-Z/]", RegexOption.IGNORE_CASE)

        // null when a part can't be read: saving it back would drop that part.
        // The rows must be one channel's post and its thread, each reply under
        // the one before: an edit saves them back as such and drops the others.
        fun parse(response: JSONObject): ExistingPost? = runCatching {
            val rows = response.optJSONArray("posts").objects()
            val root = rows.first()
            val channel = root.valueOrNull("integrationId")!!
            val thread = rows.withIndex().all { (index, row) ->
                row.valueOrNull("integrationId") == channel &&
                    row.valueOrNull("parentPostId") == rows.getOrNull(index - 1)?.valueOrNull("id")
            }
            if (!thread) return null
            val images = rows.map { row -> row.optJSONArray("image").objects().map { it.attachment() } }
            ExistingPost(
                group = response.valueOrNull("group") ?: root.valueOrNull("group")!!,
                channelId = channel,
                provider = root.optJSONObject("integration")?.valueOrNull("providerIdentifier").orEmpty(),
                state = root.optString("state"),
                approval = root.valueOrNull("approvalStatus").orEmpty(),
                publishDate = root.valueOrNull("publishDate")?.let(Instant::parse),
                settings = response.optJSONObject("settings")
                    ?: root.valueOrNull("settings")?.let(::JSONObject) ?: JSONObject(),
                media = images.first(),
                entries = rows.mapIndexed { index, row ->
                    postEntry(row.valueOrNull("id")!!, row.optString("content"), images[index], row.optInt("delay"))
                },
                tags = JSONArray().apply {
                    root.optJSONArray("tags").objects().forEach { tagged ->
                        val name = tagged.optJSONObject("tag")!!.valueOrNull("name")!!
                        put(JSONObject().put("label", name).put("value", name))
                    }
                },
                repeatDays = root.optInt("intervalInDays").takeIf { it > 0 },
            )
        }.getOrNull()
    }
}

private val HTML_TAG = Regex("</?[a-zA-Z][a-zA-Z0-9]*(\\s[^<>]*)?/?>")

// Captions saved by the editors are HTML; ones from the API, CSV imports or
// agents can be plain text, whose line breaks HTML parsing would drop
internal fun isHtml(content: String): Boolean = HTML_TAG.containsMatchIn(content)

internal fun captionText(content: String): String =
    if (isHtml(content)) Html.fromHtml(content, Html.FROM_HTML_MODE_COMPACT).toString().trim() else content

// A post group opened in the composer: edited in place, or copied into a new post
internal data class ComposerSource(val group: String, val duplicate: Boolean)

@Composable
internal fun ComposerScreen(
    api: PostDelegateApi,
    onBack: () -> Unit,
    onSaved: () -> Unit,
    onSignIn: () -> Unit,
    onChannels: () -> Unit,
    initialDate: LocalDate? = null,
    source: ComposerSource? = null,
    zone: ZoneId = ZoneId.systemDefault(),
    // what another app shared: its text is the caption, its files are uploaded and attached
    shared: SharedContent? = null,
    // counts the connects the browser handed back, and the last one's result
    channelsReload: Int = 0,
    connectReturn: ConnectReturn? = null,
    onReturnShown: () -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var text by rememberSaveable { mutableStateOf("") }
    var selectedIds by rememberSaveable(stateSaver = selectedChannelSaver) {
        mutableStateOf(emptyList<String>())
    }
    var publishAtMillis by rememberSaveable(initialDate?.toString()) {
        mutableStateOf(suggestedPublishTime(initialDate, ZonedDateTime.now(zone))?.toEpochMilli())
    }
    val newGroup = rememberSaveable { UUID.randomUUID().toString() }
    // per channel: its settings form once edited, as typed, and its own caption
    var forms by rememberSaveable { mutableStateOf(emptyMap<String, ProviderForm>()) }
    var captions by rememberSaveable(stateSaver = channelTextSaver) { mutableStateOf(emptyMap<String, String>()) }
    var followUps by rememberSaveable(stateSaver = followUpSaver) { mutableStateOf(emptyList<FollowUp>()) }
    var connected by remember(api) { mutableStateOf<List<ConnectedChannel>?>(null) }
    var loadingChannels by remember(api) { mutableStateOf(true) }
    var channelFailure by remember(api) { mutableStateOf(false) }
    var generation by remember(api) { mutableIntStateOf(0) }
    // a channel to reconnect from here, keeping the post; the channels are
    // read again when the browser hands back
    var reconnecting by remember(api) { mutableStateOf<ConnectRequest?>(null) }
    var findingReconnect by remember(api) { mutableStateOf(false) }
    var reconnectInBrowser by remember(api) { mutableStateOf(false) }
    // how the connect the browser handed back went, shown with the channels
    var connectNotice by remember(api) { mutableStateOf<ConnectReturn?>(null) }
    var attachments by rememberSaveable(stateSaver = attachmentSaver) { mutableStateOf(emptyList<Attachment>()) }
    var pickingLibrary by remember { mutableStateOf(false) }
    var uploading by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var result by rememberSaveable { mutableStateOf<String?>(null) }
    // the saved post this composer edits or copies; the form fills in once,
    // the channel settings follow the saved ones until they are edited
    var existing by remember(source) { mutableStateOf<ExistingPost?>(null) }
    var existingFailure by remember(source) { mutableStateOf<String?>(null) }
    var existingText by remember(source) { mutableStateOf("") }
    var prefilled by rememberSaveable(source?.group) { mutableStateOf(false) }
    val editing = source != null && !source.duplicate
    val group = if (editing) existing?.group ?: source!!.group else newGroup
    // an edit stays on the post's channel, also while it is off
    val channels = if (editing) connected?.filter { it.id == existing?.channelId }
    else connected?.filter(ConnectedChannel::usableInDraft)

    LaunchedEffect(api, generation, channelsReload) {
        loadingChannels = true
        channelFailure = false
        try {
            connected = api.connectedChannels()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            if (failure is ApiException && failure.status == 401) onSignIn() else channelFailure = true
        } finally {
            loadingChannels = false
        }
    }

    LaunchedEffect(api, source, generation) {
        if (source == null || existing != null) return@LaunchedEffect
        existingFailure = null
        try {
            val loaded = ExistingPost.parse(api.get("/posts/group/${Uri.encode(source.group)}"))
            if (loaded == null) {
                existingFailure = "This post can't be opened in the app. Change it in PostDelegate on the web."
                return@LaunchedEffect
            }
            val plain = captionText(loaded.content)
            existingText = plain
            if (!prefilled) {
                text = plain
                attachments = loaded.media
                selectedIds = listOf(loaded.channelId)
                if (editing) publishAtMillis = loaded.publishDate?.toEpochMilli()
                prefilled = true
            }
            existing = loaded
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            if (failure is ApiException && failure.status == 401) onSignIn() else {
                existingFailure = if (failure is ApiException && failure.status == 404) "This post is no longer available."
                else "Couldn't load the post."
            }
        }
    }

    LaunchedEffect(connectReturn) {
        connectNotice = connectReturn ?: return@LaunchedEffect
        onReturnShown()
    }

    LifecycleResumeEffect(api) {
        if (reconnectInBrowser) {
            reconnectInBrowser = false
            generation++
        }
        onPauseOrDispose { }
    }

    fun reconnect(channel: ConnectedChannel) {
        findingReconnect = true
        connectNotice = null
        scope.launch {
            // the network list only says how the channel's network connects
            val networks = try {
                ConnectableNetwork.list(api.get("/integrations/available"))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                if (failure is ApiException && failure.status == 401) {
                    findingReconnect = false
                    return@launch onSignIn()
                }
                emptyList()
            }
            findingReconnect = false
            reconnecting = ConnectRequest(ConnectableNetwork.forChannel(channel, networks), channel)
        }
    }

    // One file uploaded and attached once it is ready; why it wasn't, otherwise
    suspend fun uploadAndAttach(uri: Uri): String? {
        withContext(Dispatchers.IO) {
            sharedFileProblem(context.contentResolver.getType(uri), runCatching { api.displayName(uri) }.getOrNull())
        }?.let { return it }
        val uploaded = api.upload(uri).attachment()
        val latest = processed(uploaded) { api.get("/media/${Uri.encode(uploaded.id)}/status").attachment() }
        if (latest.attachable) {
            attachments = (attachments + latest).distinctBy(Attachment::id)
            return null
        }
        return when (latest.status) {
            "processing" -> "The file is still processing. It shows in the Media Library when it is ready; attach it from there."
            "ready" -> "This file can't be attached to a post. Choose a PNG, JPEG, GIF, WebP, or MP4."
            else -> "The file couldn't be processed. Upload it again, or choose a PNG, JPEG, GIF, WebP, or MP4."
        }
    }

    // The files one after the other; one that fails doesn't stop the next
    fun attach(files: List<Uri>, skipped: Int = 0) {
        if (uploading || saving) return
        val problems = mutableListOf<String>()
        if (skipped > 0) {
            problems += if (skipped == 1) "1 shared item couldn't be added." else "$skipped shared items couldn't be added."
        }
        error = problems.firstOrNull()
        if (files.isEmpty()) return
        uploading = true
        scope.launch {
            try {
                for (uri in files) {
                    val problem = try {
                        uploadAndAttach(uri)
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (failure: Exception) {
                        if (failure is ApiException && failure.status == 401) throw failure
                        requestMessage(failure, "Couldn't upload the file. Check the Media Library before retrying.")
                    }
                    problem?.let(problems::add)
                    error = problems.distinct().joinToString("\n").ifEmpty { null }
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: ApiException) {
                onSignIn()
            } finally {
                uploading = false
            }
        }
    }

    val chooseFile = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) attach(listOf(uri))
    }

    // a share is taken in once, also when the composer comes back after a rotation
    var sharedTaken by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(shared) {
        if (shared == null || sharedTaken) return@LaunchedEffect
        sharedTaken = true
        if (text.isBlank()) text = shared.text
        attach(shared.files.map(Uri::parse), shared.skipped)
    }

    val selected = channels.orEmpty().filter { it.id in selectedIds }
    val canSave = !saving && !uploading && !loadingChannels && !channelFailure && selected.isNotEmpty() &&
        (source == null || existing != null) && (text.isNotBlank() || attachments.isNotEmpty())
    val publishAt = publishAtMillis?.let(Instant::ofEpochMilli)
    // a published post, or one going out now, is only updated: its time stays
    val publishedPost = editing && existing?.published(Instant.now()) == true
    val savedSettingsOf = { channel: ConnectedChannel -> existing?.takeIf { it.channelId == channel.id }?.settings }
    // a channel's form: as edited, or as its saved settings (the defaults on a new post)
    val formOf = { channel: ConnectedChannel ->
        forms[channel.id] ?: network(channel.provider).form(savedSettingsOf(channel) ?: JSONObject())
    }
    val takesFollowUps = { channel: ConnectedChannel ->
        network(channel.provider).replies && channel.repliesAvailable && formOf(channel).takesFollowUps
    }
    // the server checks the rest of each channel's settings before saving
    val settingsReady = selected.all { formOf(it).missing() == null }
    val readyToSchedule = settingsReady && selected.all(ConnectedChannel::ready)
    // follow-ups go with a new post; a saved one keeps its thread as it is
    val followUpsShown = source == null && selected.any(takesFollowUps)

    fun submit(type: String) {
        if (saving || !canSave) return
        val requiresFuture = type == "schedule" || (type == "update" && existing?.state == "QUEUE" && !publishedPost)
        val date = when {
            publishedPost -> existing?.publishDate
            type == "draft" -> publishAt ?: Instant.now()
            else -> publishAt
        }
        if (date == null || (requiresFuture && !date.isAfter(Instant.now()))) {
            error = "Choose a future date and time to schedule this post."
            return
        }
        if (type == "schedule" && !readyToSchedule) return
        if (type == "update" && !settingsReady) return
        if (followUpsShown && followUps.any { it.text.isBlank() }) {
            error = "Write each follow-up or remove it."
            return
        }
        // an unchanged caption keeps the formatting it was saved with
        val html = existing?.takeIf { text == existingText }?.content ?: contentHtml(text)
        val savedFirst = existing?.entries?.first()
        val entriesOf = { channel: ConnectedChannel ->
            val caption = captions[channel.id]?.let(::contentHtml) ?: html
            if (existing == null) newEntries(caption, attachments, if (takesFollowUps(channel)) followUps else emptyList())
            else existing!!.entries(
                postEntry(
                    id = if (editing) savedFirst?.optString("id") else null,
                    html = caption,
                    images = attachments,
                    delay = savedFirst?.optInt("delay") ?: 0,
                ),
                copy = !editing,
            ).let { entries ->
                // a copy's thread goes only to the channels that take one
                if (editing || takesFollowUps(channel)) entries else JSONArray().put(entries.get(0))
            }
        }
        val request = postRequest(
            type = type,
            date = date,
            group = group,
            channels = selected.map { channel ->
                ChannelPost(channel.id, formOf(channel).settings(savedSettingsOf(channel)), entriesOf(channel))
            },
            tags = existing?.takeIf { editing }?.tags ?: JSONArray(),
            repeatDays = existing?.takeIf { editing }?.repeatDays,
        )

        saving = true
        error = null
        scope.launch {
            var writeStarted = false
            try {
                val validated = api.postArray("/posts/valid", request)
                val byId = (0 until validated.length()).map { validated.getJSONObject(it) }
                    .associateBy { it.getString("id") }
                for (channel in selected) {
                    val problem = validationProblem(byId[channel.id], type, formOf(channel))
                    if (problem != null) {
                        error = "${channel.name}: $problem"
                        return@launch
                    }
                }
                if (requiresFuture && !date.isAfter(Instant.now())) {
                    error = "The selected time has passed. Choose a new time."
                    return@launch
                }
                writeStarted = true
                val saved = api.postArray("/posts", request)
                val accepted = (0 until saved.length()).map { saved.getJSONObject(it) }.filter {
                    !it.isNull("postId") && it.optString("postId").isNotBlank()
                }
                if (!accepted.map { it.optString("integration") }.containsAll(selected.map(ConnectedChannel::id))) {
                    error = "The server did not confirm every channel. Check your calendar before retrying."
                    return@launch
                }
                result = when {
                    accepted.any { it.optString("approvalStatus") == "IN_REVIEW" } -> "Saved. Posts that need approval are waiting for review."
                    type == "update" -> "Post updated."
                    type == "schedule" -> "Post scheduled."
                    else -> "Draft saved."
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                if (failure is ApiException && failure.status == 401) onSignIn() else {
                    error = requestMessage(failure, if (writeStarted) {
                        "Couldn't confirm the save. Check your calendar before retrying."
                    } else "Couldn't validate the post. Try again.")
                }
            } finally {
                saving = false
            }
        }
    }

    Column(Modifier.fillMaxSize().imePadding()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 20.dp, top = 4.dp, bottom = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack, enabled = !saving) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
            }
            Text(
                when {
                    editing -> "Edit post"
                    source != null -> "Duplicate post"
                    else -> "Create post"
                },
                style = MaterialTheme.typography.headlineMedium,
            )
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

        Column(
            modifier = Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            if (source != null && existing == null) {
                val failure = existingFailure
                if (failure == null) LinearProgressIndicator(Modifier.fillMaxWidth()) else {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(failure, color = MaterialTheme.colorScheme.error)
                        TextButton(onClick = { generation++ }) { Text("Try again") }
                    }
                }
            } else {
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    label = { Text("Caption") },
                    placeholder = { Text("Write your post…") },
                    minLines = 4,
                    enabled = !saving,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (existing?.formatted == true) {
                    Text(
                        if (text == existingText) "The caption keeps its formatting while you leave it as it is."
                        else "Saving the changed caption removes its formatting, such as bold text and links.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text("Channels", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                        if (selected.isNotEmpty()) {
                            Text("${selected.size} selected", style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.primary)
                        }
                    }
                    if (loadingChannels) LinearProgressIndicator(Modifier.fillMaxWidth())
                    connectNotice?.let {
                        Text(it.message, color = if (it.isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
                    }
                    if (channelFailure) {
                        Text("Couldn't load channels.", color = MaterialTheme.colorScheme.error)
                        TextButton(onClick = { generation++ }) { Text("Retry") }
                    }
                    if (channels?.isEmpty() == true && !channelFailure && !loadingChannels) {
                        Text(
                            if (editing) "This post's channel is no longer connected. Edit the post in PostDelegate on the web."
                            else "Connect a channel to save a post.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        OutlinedButton(onClick = onChannels) { Text("View channels") }
                    }
                    channels?.takeIf { it.isNotEmpty() }?.let { available ->
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(16.dp),
                            color = MaterialTheme.colorScheme.surfaceContainer,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        ) {
                            Column {
                                available.forEachIndexed { index, channel ->
                                    if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                    val checked = channel.id in selectedIds
                                    ComposerChannelRow(channel, checked, enabled = !saving && !editing) { checkedNow ->
                                        selectedIds = if (checkedNow) selectedIds + channel.id else selectedIds - channel.id
                                    }
                                }
                            }
                        }
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Media", style = MaterialTheme.typography.titleMedium)
                    if (uploading) LinearProgressIndicator(Modifier.fillMaxWidth())
                    attachments.forEach { attachment ->
                        Row(
                            Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            AttachmentThumbnail(attachment)
                            Text(attachment.name, Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
                            TextButton(
                                onClick = { attachments = attachments.filterNot { it.id == attachment.id } },
                                enabled = !saving,
                            ) { Text("Remove") }
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { pickingLibrary = true },
                            enabled = !saving && !uploading,
                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                        ) { Text("Media Library") }
                        OutlinedButton(
                            onClick = { chooseFile.launch(attachableTypes) },
                            enabled = !saving && !uploading,
                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                        ) { Text("Upload file") }
                    }
                }

                // a caption per channel once several are picked, or one was written
                val ownCaptions = selected.size > 1 || selected.any { it.id in captions }
                selected.filter { !it.ready || formOf(it) != NoSettings || ownCaptions }.forEach { channel -> key(channel.id) {
                    val form = formOf(channel)
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ProviderLogo(channel.provider, size = 24.dp)
                            Column(Modifier.weight(1f)) {
                                Text("${providerTitle(channel.provider)} settings", style = MaterialTheme.typography.titleMedium)
                                Text(channel.name, style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        if (!channel.ready) {
                            Text("Reconnect ${channel.name} to schedule. You can save a draft.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (channel.state == "reconnect") {
                                OutlinedButton(onClick = { reconnect(channel) }, enabled = !saving && !findingReconnect) {
                                    Text("Reconnect ${channel.name}")
                                }
                            }
                        }
                        ProviderSettingsForm(
                            api = api,
                            channel = channel,
                            form = form,
                            saved = savedSettingsOf(channel),
                            enabled = !saving,
                            onSignIn = onSignIn,
                            onChange = { forms = forms + (channel.id to it) },
                        )
                        if (ownCaptions) {
                            val own = captions[channel.id]
                            CheckOption("Use a different caption for ${channel.name}", own != null, !saving) { on ->
                                captions = if (on) captions + (channel.id to text) else captions - channel.id
                            }
                            if (own != null) {
                                OutlinedTextField(
                                    value = own,
                                    onValueChange = { captions = captions + (channel.id to it) },
                                    label = { Text("Caption for ${channel.name}") },
                                    minLines = 3,
                                    enabled = !saving,
                                    shape = RoundedCornerShape(16.dp),
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                        }
                    }
                } }

                if (followUpsShown) {
                    FollowUpsSection(
                        followUps = followUps,
                        onChange = { followUps = it },
                        to = selected.filter(takesFollowUps),
                        notTo = selected.filterNot(takesFollowUps),
                        enabled = !saving,
                    )
                }

                existing?.entries?.size?.minus(1)?.takeIf { it > 0 }?.let { replies ->
                    val count = if (replies == 1) "1 reply" else "$replies replies"
                    Text(
                        if (editing) "This post has $count in its thread. They stay as they are; edit them in PostDelegate on the web."
                        else "The $count in its thread are copied to the channels that take replies.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Publish time", style = MaterialTheme.typography.titleMedium)
                    val formatter = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withZone(zone)
                    OutlinedButton(
                        onClick = { showPublishTimePicker(context, zone, publishAt) { publishAtMillis = it.toEpochMilli() } },
                        enabled = !saving && !publishedPost,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Filled.DateRange, contentDescription = null, modifier = Modifier.size(18.dp))
                            Text(publishAt?.let(formatter::format) ?: "Choose date and time")
                        }
                    }
                    Text(
                        if (publishedPost) "This post is published or publishing now. Saving updates it in PostDelegate and doesn't publish it again."
                        else "Times use ${zone.id}.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        Surface(color = MaterialTheme.colorScheme.surfaceContainer, modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                error?.let {
                    Text(it, Modifier.heightIn(max = 112.dp).verticalScroll(rememberScrollState()),
                        color = MaterialTheme.colorScheme.error)
                }
                if (saving) LinearProgressIndicator(Modifier.fillMaxWidth())
                // an edit keeps the post's state: a draft saves as a draft or is
                // scheduled, any other post is updated in place, a failed one can
                // also be scheduled again
                val savedState = if (editing) existing?.state else null
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (savedState == null || savedState == "DRAFT") {
                        OutlinedButton(
                            onClick = { submit("draft") },
                            enabled = canSave,
                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                        ) { Text("Save as draft") }
                    } else {
                        val canUpdate = canSave && settingsReady && (publishedPost || publishAt != null)
                        if (savedState == "ERROR") {
                            OutlinedButton(
                                onClick = { submit("update") },
                                enabled = canUpdate,
                                modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                            ) { Text("Save changes") }
                        } else {
                            Button(
                                onClick = { submit("update") },
                                enabled = canUpdate,
                                modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                            ) { Text("Save changes") }
                        }
                    }
                    if (savedState == null || savedState == "DRAFT" || savedState == "ERROR") {
                        Button(
                            onClick = { submit("schedule") },
                            enabled = canSave && readyToSchedule && publishAt != null,
                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                        ) { Text("Schedule post") }
                    }
                }
            }
        }
    }

    if (pickingLibrary) {
        MediaLibraryPicker(api, attachments.map(Attachment::id).toSet(), onSignIn, { pickingLibrary = false }) {
            attachments = (attachments + it).distinctBy(Attachment::id)
            pickingLibrary = false
        }
    }
    reconnecting?.let { request ->
        ChannelConnectDialog(
            api = api,
            request = request,
            zone = zone,
            onDismiss = { reconnecting = null },
            onBrowserOpened = {
                reconnecting = null
                reconnectInBrowser = true
            },
            onConnected = {
                reconnecting = null
                generation++
            },
            onSignIn = onSignIn,
        )
    }
    result?.let { message ->
        AlertDialog(
            onDismissRequest = onSaved,
            title = { Text(message) },
            confirmButton = { Button(onClick = onSaved) { Text("Done") } },
        )
    }
}

@Composable
private fun ComposerChannelRow(
    channel: ConnectedChannel,
    checked: Boolean,
    enabled: Boolean,
    onChange: (Boolean) -> Unit,
) {
    Surface(
        color = if (checked) MaterialTheme.colorScheme.primary.copy(alpha = 0.08f)
        else MaterialTheme.colorScheme.surfaceContainer,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().toggleable(checked, enabled, Role.Checkbox, onValueChange = onChange)
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            ChannelAvatar(channel.provider, channel.name, channel.picture, size = 36.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(channel.name, style = MaterialTheme.typography.titleSmall,
                    maxLines = 2, overflow = TextOverflow.Ellipsis)
                val platform = providerTitle(channel.provider)
                val subtitle = if (channel.ready) platform else "$platform · ${channel.stateLabel}"
                if (!channel.name.equals(subtitle, ignoreCase = true)) {
                    Text(subtitle, style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Checkbox(checked = checked, onCheckedChange = null, enabled = enabled)
        }
    }
}

@Composable
private fun AttachmentThumbnail(attachment: Attachment) {
    LibraryImage(
        source = attachment.preview,
        description = null,
        modifier = Modifier.size(44.dp).clip(RoundedCornerShape(8.dp)),
        scale = ContentScale.Crop,
        placeholder = if (attachment.isVideo) "Video" else "Image",
        desiredSize = 96,
    )
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun FollowUpsSection(
    followUps: List<FollowUp>,
    onChange: (List<FollowUp>) -> Unit,
    to: List<ConnectedChannel>,
    notTo: List<ConnectedChannel>,
    enabled: Boolean,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Thread and comments", style = MaterialTheme.typography.titleMedium)
        Text(
            "Follow-ups publish after the post, as thread replies or comments, on ${to.joinToString { it.name }}." +
                if (notTo.isEmpty()) "" else " ${notTo.joinToString { it.name }} get the post only.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        followUps.forEachIndexed { index, followUp ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surfaceContainer,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            ) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = followUp.text,
                        onValueChange = { text -> onChange(followUps.mapIndexed { i, it -> if (i == index) it.copy(text = text) else it }) },
                        label = { Text("Follow-up ${index + 1}") },
                        minLines = 2,
                        enabled = enabled,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text("Wait before posting it")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        followUpDelays.forEach { (minutes, name) ->
                            FilterChip(
                                selected = followUp.delay == minutes,
                                enabled = enabled,
                                onClick = { onChange(followUps.mapIndexed { i, it -> if (i == index) it.copy(delay = minutes) else it }) },
                                label = { Text(name) },
                            )
                        }
                    }
                    TextButton(onClick = { onChange(followUps.filterIndexed { i, _ -> i != index }) }, enabled = enabled) {
                        Text("Remove")
                    }
                }
            }
        }
        OutlinedButton(
            onClick = { onChange(followUps + FollowUp()) },
            enabled = enabled,
            modifier = Modifier.heightIn(min = 48.dp),
        ) { Text("Add a follow-up") }
    }
}

@Composable
private fun MediaLibraryPicker(
    api: PostDelegateApi,
    selected: Set<String>,
    onSignIn: () -> Unit,
    close: () -> Unit,
    choose: (Attachment) -> Unit,
) {
    // the page to read from, the page shown, and the pages shown before it
    var from by remember { mutableIntStateOf(1) }
    var page by remember { mutableIntStateOf(1) }
    var trail by remember { mutableStateOf(emptyList<Int>()) }
    var pages by remember { mutableIntStateOf(1) }
    var attachments by remember { mutableStateOf(emptyList<Attachment>()) }
    var loading by remember { mutableStateOf(true) }
    var failed by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    LaunchedEffect(api, from, retry) {
        loading = true
        failed = false
        try {
            val found = firstPageWithFiles(from) { number ->
                val response = api.get("/media?page=$number")
                val list = response.getJSONArray("results")
                response.optInt("pages", 1) to
                    (0 until list.length()).map { list.getJSONObject(it).attachment() }.filter(Attachment::attachable)
            }
            page = found.page
            pages = found.pages
            attachments = found.files
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            if (failure is ApiException && failure.status == 401) onSignIn() else failed = true
        } finally {
            loading = false
        }
    }
    AlertDialog(
        onDismissRequest = close,
        title = { Text("Media Library") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
                else if (failed) {
                    Text("Couldn't load the library.", color = MaterialTheme.colorScheme.error)
                    TextButton(onClick = { retry++ }) { Text("Retry") }
                } else if (attachments.isEmpty()) {
                    Text(if (trail.isEmpty()) "No files are ready to attach." else "No more files are ready to attach.")
                } else {
                    attachments.forEach { file ->
                        TextButton(
                            onClick = { choose(file) },
                            enabled = file.id !in selected,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                AttachmentThumbnail(file)
                                Text(file.name, Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
                if (trail.isNotEmpty() || page < pages) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton(
                            onClick = {
                                from = trail.last()
                                trail = trail.dropLast(1)
                            },
                            enabled = !loading && trail.isNotEmpty(),
                        ) { Text("Previous") }
                        TextButton(
                            onClick = {
                                trail = trail + page
                                from = page + 1
                            },
                            enabled = !loading && page < pages,
                        ) { Text("Next") }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = close) { Text("Close") } },
    )
}

internal data class PickerPage<T>(val page: Int, val pages: Int, val files: List<T>)

// The library filters what a post can attach after reading a page, so a page
// can hold none: the pages after it are read until one has files or none are left
internal suspend fun <T> firstPageWithFiles(
    from: Int,
    limit: Int = 10,
    load: suspend (page: Int) -> Pair<Int, List<T>>,
): PickerPage<T> {
    var page = from
    while (true) {
        val (pages, files) = load(page)
        // after `limit` pages the picker shows the last one read, Next goes on
        if (files.isNotEmpty() || page >= pages || page - from + 1 >= limit) return PickerPage(page, pages, files)
        page++
    }
}

// An upload the server is still converting: its status is read again until it
// is done or the time runs out
internal suspend fun processed(
    uploaded: Attachment,
    attempts: Int = 30,
    pause: Long = 2_000,
    read: suspend () -> Attachment,
): Attachment {
    var latest = uploaded
    repeat(attempts) {
        if (latest.status != "processing") return latest
        delay(pause)
        latest = read()
    }
    return latest
}

internal fun showPublishTimePicker(context: Context, zone: ZoneId, current: Instant?, save: (Instant) -> Unit) {
    val initial = (current ?: Instant.now().plusSeconds(3600)).atZone(zone)
    DatePickerDialog(context, { _, year, month, day ->
        TimePickerDialog(context, { _, hour, minute ->
            save(java.time.LocalDateTime.of(year, month + 1, day, hour, minute).atZone(zone).toInstant())
        }, initial.hour, initial.minute, android.text.format.DateFormat.is24HourFormat(context)).show()
    }, initial.year, initial.monthValue - 1, initial.dayOfMonth).apply {
        datePicker.minDate = System.currentTimeMillis() - 24 * 60 * 60 * 1000L
    }.show()
}

private fun suggestedPublishTime(date: LocalDate?, now: ZonedDateTime): Instant? {
    val today = now.toLocalDate()
    if (date == null || date.isBefore(today)) return null
    if (date.isAfter(today)) return date.atTime(9, 0).atZone(now.zone).toInstant()
    val nextHour = now.plusHours(1).truncatedTo(ChronoUnit.MINUTES)
    val candidate = if (nextHour.toLocalDate() == today) nextHour
    else now.plusMinutes(1).truncatedTo(ChronoUnit.MINUTES)
    return candidate.takeIf { it.toLocalDate() == today && it.isAfter(now) }?.toInstant()
}

internal fun requestMessage(failure: Exception, fallback: String): String {
    val apiFailure = failure as? ApiException ?: return fallback
    return apiFailure.message?.takeIf { it.isNotBlank() && apiFailure.status in 400..499 }?.take(250) ?: fallback
}
