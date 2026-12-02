package com.postdelegate.app

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.net.Uri
import android.text.TextUtils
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.ChronoUnit
import java.util.Locale
import java.util.UUID

private val noSettingsProviders = setOf("bluesky", "kick", "mastodon", "nostr", "telegram", "threads", "vk")
private val attachableExtensions = setOf("png", "jpg", "jpeg", "webp", "gif", "mp4")
private val selectedChannelSaver = listSaver<List<String>, String>(
    save = { it },
    restore = { it.toList() },
)

private data class ProviderSettings(
    val title: String = "",
    val visibility: String = "",
    val madeForKids: String? = null,
    val syntheticMedia: String? = null,
    val carousel: Boolean = false,
    val carouselName: String = "",
    val story: Boolean = false,
) {
    fun json(provider: String): JSONObject = when (provider) {
        "youtube" -> JSONObject().put("title", title.trim()).apply {
            if (visibility.isNotEmpty()) put("type", visibility)
            madeForKids?.let { put("selfDeclaredMadeForKids", it) }
            syntheticMedia?.let { put("containsSyntheticMedia", it) }
        }
        "linkedin", "linkedin-page" -> JSONObject().put("post_as_images_carousel", carousel).apply {
            if (carousel && carouselName.isNotBlank()) put("carousel_name", carouselName.trim())
        }
        "facebook" -> JSONObject().put("post_type", if (story) "story" else "post")
        else -> JSONObject()
    }

    fun canSchedule(provider: String): Boolean = when (provider) {
        "youtube" -> title.trim().length in 2..100 && visibility in setOf("public", "private", "unlisted")
        "linkedin", "linkedin-page", "facebook" -> true
        else -> provider in noSettingsProviders
    }
}

private data class Attachment(
    val id: String,
    val path: String,
    val name: String,
    val status: String,
    val thumbnail: String?,
) {
    private val extension get() = Uri.parse(path).path.orEmpty().substringAfterLast('.', "").lowercase(Locale.ROOT)
    val attachable: Boolean get() = status == "ready" && extension in attachableExtensions
    val isVideo: Boolean get() = extension == "mp4"
    val preview: String? get() = thumbnail ?: path.takeUnless { isVideo }
}

private fun JSONObject.attachment() = Attachment(
    id = getString("id"),
    path = getString("path"),
    name = optString("originalName").takeUnless { it.isBlank() || it == "null" }
        ?: optString("name").ifBlank { "Media file" },
    status = optString("status", "ready"),
    thumbnail = optString("thumbnail").takeUnless { it.isBlank() || it == "null" },
)

private fun contentHtml(text: String): String = text.trim().takeIf { it.isNotEmpty() }
    ?.lineSequence()?.joinToString("") { "<p>${TextUtils.htmlEncode(it)}</p>" }.orEmpty()

@Composable
internal fun ComposerScreen(
    api: PostDelegateApi,
    onBack: () -> Unit,
    onSaved: () -> Unit,
    onSignIn: () -> Unit,
    onChannels: () -> Unit,
    initialDate: LocalDate? = null,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val zone = remember { ZoneId.systemDefault() }
    var text by rememberSaveable { mutableStateOf("") }
    var selectedIds by rememberSaveable(stateSaver = selectedChannelSaver) {
        mutableStateOf(emptyList<String>())
    }
    var publishAtMillis by rememberSaveable(initialDate?.toString()) {
        mutableStateOf(suggestedPublishTime(initialDate, ZonedDateTime.now(zone))?.toEpochMilli())
    }
    val group = rememberSaveable { UUID.randomUUID().toString() }
    val settings = remember { mutableStateMapOf<String, ProviderSettings>() }
    var channels by remember(api) { mutableStateOf<List<ConnectedChannel>?>(null) }
    var loadingChannels by remember(api) { mutableStateOf(true) }
    var channelFailure by remember(api) { mutableStateOf(false) }
    var generation by remember(api) { mutableIntStateOf(0) }
    var attachments by remember { mutableStateOf(emptyList<Attachment>()) }
    var pickingLibrary by remember { mutableStateOf(false) }
    var uploading by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var result by rememberSaveable { mutableStateOf<String?>(null) }

    LaunchedEffect(api, generation) {
        loadingChannels = true
        channelFailure = false
        try {
            channels = api.connectedChannels().filter(ConnectedChannel::usableInDraft)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            if (failure is ApiException && failure.status == 401) onSignIn() else channelFailure = true
        } finally {
            loadingChannels = false
        }
    }

    val chooseFile = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null || uploading || saving) return@rememberLauncherForActivityResult
        uploading = true
        error = null
        scope.launch {
            try {
                val uploaded = api.upload(uri).attachment()
                val latest = if (uploaded.status == "ready") uploaded else {
                    api.get("/media/${Uri.encode(uploaded.id)}/status").attachment()
                }
                if (latest.attachable) {
                    attachments = (attachments + latest).distinctBy(Attachment::id)
                } else {
                    error = if (latest.status == "processing") {
                        "The file uploaded and is still processing. Attach it from the Media Library when it is ready."
                    } else {
                        "This file can't be attached to a post. Choose a PNG, JPEG, GIF, WebP, or MP4."
                    }
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                if (failure is ApiException && failure.status == 401) onSignIn() else {
                    error = requestMessage(failure, "Couldn't upload the file. Check the Media Library before retrying.")
                }
            } finally {
                uploading = false
            }
        }
    }

    val selected = channels.orEmpty().filter { it.id in selectedIds }
    val canSave = !saving && !uploading && !loadingChannels && !channelFailure && selected.isNotEmpty() &&
        (text.isNotBlank() || attachments.isNotEmpty())
    val publishAt = publishAtMillis?.let(Instant::ofEpochMilli)
    val readyToSchedule = selected.all { it.ready && (settings[it.id] ?: ProviderSettings()).canSchedule(it.provider) }

    fun submit(type: String) {
        if (saving || !canSave) return
        val isSchedule = type == "schedule"
        val date = if (isSchedule) publishAt else publishAt ?: Instant.now()
        if (date == null || (isSchedule && !date.isAfter(Instant.now()))) {
            error = "Choose a future date and time to schedule this post."
            return
        }
        if (isSchedule && !readyToSchedule) return
        val html = contentHtml(text)
        val images = JSONArray().apply {
            attachments.forEach { put(JSONObject().put("id", it.id).put("path", it.path)) }
        }
        val posts = JSONArray().apply {
            selected.forEach { channel ->
                put(JSONObject()
                    .put("integration", JSONObject().put("id", channel.id))
                    .put("group", group)
                    .put("settings", (settings[channel.id] ?: ProviderSettings()).json(channel.provider))
                    .put("value", JSONArray().put(JSONObject().put("content", html).put("delay", 0).put("image", images))))
            }
        }
        val request = JSONObject()
            .put("type", type)
            .put("date", date.toString())
            .put("shortLink", false)
            .put("tags", JSONArray())
            .put("posts", posts)

        saving = true
        error = null
        scope.launch {
            var writeStarted = false
            try {
                val validated = api.postArray("/posts/valid", request)
                val byId = (0 until validated.length()).map { validated.getJSONObject(it) }
                    .associateBy { it.getString("id") }
                for (channel in selected) {
                    val check = byId[channel.id]
                    val problem = when {
                        check == null -> "The server couldn't validate this channel."
                        check.optBoolean("emptyContent") -> "Add a caption or an attachment."
                        !isSchedule -> null
                        check.optBoolean("disabled") -> "This channel is off or unavailable."
                        !check.optBoolean("valid") -> check.optString("settingsError").ifBlank { "Review the channel settings." }
                        check.opt("errors") != true -> check.optString("errors").ifBlank { "The attached media doesn't meet this channel's requirements." }
                        check.optBoolean("tooLong") -> "The caption is too long for this channel."
                        else -> null
                    }
                    if (problem != null) {
                        error = "${channel.name}: $problem"
                        return@launch
                    }
                }
                if (isSchedule && !date.isAfter(Instant.now())) {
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
                    isSchedule -> "Post scheduled."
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
            Text("Create post", style = MaterialTheme.typography.headlineMedium)
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

        Column(
            modifier = Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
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

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("Channels", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    if (selected.isNotEmpty()) {
                        Text("${selected.size} selected", style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.primary)
                    }
                }
                if (loadingChannels) LinearProgressIndicator(Modifier.fillMaxWidth())
                if (channelFailure) {
                    Text("Couldn't load channels.", color = MaterialTheme.colorScheme.error)
                    TextButton(onClick = { generation++ }) { Text("Retry") }
                }
                if (channels?.isEmpty() == true && !channelFailure) {
                    Text("Connect a channel to save a post.", color = MaterialTheme.colorScheme.onSurfaceVariant)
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
                                ComposerChannelRow(channel, checked, enabled = !saving) { checkedNow ->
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
                        onClick = { chooseFile.launch(arrayOf("image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4")) },
                        enabled = !saving && !uploading,
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) { Text("Upload file") }
                }
            }

            selected.filter { !it.ready || it.provider !in noSettingsProviders }.forEach { channel ->
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        ProviderLogo(channel.provider, size = 24.dp)
                        Text(
                            "${providerTitle(channel.provider)} settings",
                            style = MaterialTheme.typography.titleMedium,
                        )
                    }
                    ChannelComposerSettings(
                        channel = channel,
                        settings = settings[channel.id] ?: ProviderSettings(),
                        onChange = { settings[channel.id] = it },
                        enabled = !saving,
                    )
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Publish time", style = MaterialTheme.typography.titleMedium)
                val formatter = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withZone(zone)
                OutlinedButton(
                    onClick = { showPublishTimePicker(context, zone, publishAt) { publishAtMillis = it.toEpochMilli() } },
                    enabled = !saving,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Filled.DateRange, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text(publishAt?.let(formatter::format) ?: "Choose date and time")
                    }
                }
                Text("Times use ${zone.id}.", style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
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
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = { submit("draft") },
                        enabled = canSave,
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) { Text("Save as draft") }
                    Button(
                        onClick = { submit("schedule") },
                        enabled = canSave && readyToSchedule && publishAt != null,
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) { Text("Schedule post") }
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
private fun ChannelComposerSettings(
    channel: ConnectedChannel,
    settings: ProviderSettings,
    onChange: (ProviderSettings) -> Unit,
    enabled: Boolean,
) {
    if (!channel.ready) {
        Text("Reconnect ${channel.name} to schedule. You can save a draft.", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    when (channel.provider) {
        "youtube" -> {
            Text(channel.name, style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedTextField(
                value = settings.title,
                onValueChange = { if (it.length <= 100) onChange(settings.copy(title = it)) },
                label = { Text("Video title") },
                singleLine = true,
                enabled = enabled,
                modifier = Modifier.fillMaxWidth(),
            )
            Text("Visibility")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("public", "private", "unlisted").forEach { value ->
                    FilterChip(selected = settings.visibility == value, enabled = enabled,
                        onClick = { onChange(settings.copy(visibility = value)) },
                        label = { Text(value.replaceFirstChar { it.uppercase() }) })
                }
            }
            ChoiceToggle("Made for kids", settings.madeForKids, enabled) { onChange(settings.copy(madeForKids = it)) }
            ChoiceToggle("Realistic altered or synthetic content", settings.syntheticMedia, enabled) { onChange(settings.copy(syntheticMedia = it)) }
        }
        "linkedin", "linkedin-page" -> {
            CheckOption("Publish as an image carousel on ${channel.name}", settings.carousel, enabled) {
                onChange(settings.copy(carousel = it))
            }
            if (settings.carousel) {
                OutlinedTextField(settings.carouselName, { onChange(settings.copy(carouselName = it)) },
                    label = { Text("Carousel name (optional)") }, singleLine = true,
                    enabled = enabled, modifier = Modifier.fillMaxWidth())
            }
        }
        "facebook" -> CheckOption("Publish as a Facebook story on ${channel.name}", settings.story, enabled) {
            onChange(settings.copy(story = it))
        }
        else -> if (channel.provider !in noSettingsProviders) {
            Text("You can save a draft for ${channel.name}. Its scheduling settings aren't available in this app yet.",
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun CheckOption(label: String, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().toggleable(checked, enabled, Role.Checkbox, onValueChange = onChange).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Checkbox(checked, onCheckedChange = null, enabled = enabled)
        Text(label)
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun ChoiceToggle(label: String, value: String?, enabled: Boolean, onChange: (String?) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(null to "Unspecified", "yes" to "Yes", "no" to "No").forEach { (choice, name) ->
                FilterChip(selected = value == choice, onClick = { onChange(choice) }, enabled = enabled,
                    label = { Text(name) })
            }
        }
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
    var page by remember { mutableIntStateOf(1) }
    var pages by remember { mutableIntStateOf(1) }
    var attachments by remember { mutableStateOf(emptyList<Attachment>()) }
    var loading by remember { mutableStateOf(true) }
    var failed by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    LaunchedEffect(api, page, retry) {
        loading = true
        failed = false
        try {
            val response = api.get("/media?page=$page")
            pages = response.optInt("pages", 1)
            val list = response.getJSONArray("results")
            attachments = (0 until list.length()).map { list.getJSONObject(it).attachment() }.filter(Attachment::attachable)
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
                    Text("No files ready to attach on this page.")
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
                if (page > 1 || pages > 1) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton(onClick = { page-- }, enabled = !loading && page > 1) { Text("Previous") }
                        TextButton(onClick = { page++ }, enabled = !loading && page < pages) { Text("Next") }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = close) { Text("Close") } },
    )
}

private fun showPublishTimePicker(context: Context, zone: ZoneId, current: Instant?, save: (Instant) -> Unit) {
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

private fun requestMessage(failure: Exception, fallback: String): String {
    val apiFailure = failure as? ApiException ?: return fallback
    return apiFailure.message?.takeIf { it.isNotBlank() && apiFailure.status in 400..499 }?.take(250) ?: fallback
}
