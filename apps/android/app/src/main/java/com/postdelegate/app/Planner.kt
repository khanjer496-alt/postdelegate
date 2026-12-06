package com.postdelegate.app

import android.net.Uri
import android.text.Html
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import org.json.JSONArray
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import java.util.Locale

private enum class PlannerPeriod(val label: String) {
    DAY("Day"),
    WEEK("Week"),
    MONTH("Month");

    fun start(date: LocalDate): LocalDate = when (this) {
        DAY -> date
        WEEK -> date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        MONTH -> date.withDayOfMonth(1)
    }

    fun nextStart(start: LocalDate): LocalDate = when (this) {
        DAY -> start.plusDays(1)
        WEEK -> start.plusWeeks(1)
        MONTH -> start.plusMonths(1)
    }

    fun move(date: LocalDate, amount: Long): LocalDate = when (this) {
        DAY -> date.plusDays(amount)
        WEEK -> date.plusWeeks(amount)
        MONTH -> date.plusMonths(amount)
    }
}

internal data class PlannerMedia(val path: String?, val thumbnail: String?, val video: Boolean)

internal data class PlannerPost(
    val id: String,
    val group: String,
    val time: Instant,
    val text: String,
    val channel: String,
    val platform: String,
    val picture: String?,
    val media: PlannerMedia?,
    val state: String,
    val approval: String,
    val publishedLabel: String?,
)

// What a post's status reads: its review step, else its state. A provider can
// name the published state (media only sent to an inbox, for one), and the
// server sends that name
internal fun postStatusText(state: String, approval: String, publishedLabel: String? = null): String = when {
    approval == "IN_REVIEW" -> "In review"
    approval == "CHANGES_REQUESTED" -> "Needs changes"
    approval == "REJECTED" -> "Rejected"
    else -> when (state) {
        "DRAFT" -> "Draft"
        "QUEUE" -> "Scheduled"
        "PUBLISHED" -> publishedLabel ?: "Published"
        "ERROR" -> "Failed"
        else -> "Post"
    }
}

// the server's name for a calendar post's published state (minified "pl"), when it has one
internal fun publishedLabel(row: JSONObject): String? = cleanString(row.optString("pl", row.optString("publishedLabel")))

private fun cleanString(value: String?): String? = value?.takeUnless { it.isBlank() || it == "null" }

internal fun parsePlannerMedia(value: Any?): PlannerMedia? {
    val list = when (value) {
        is JSONArray -> value
        is String -> cleanString(value)?.let { runCatching { JSONArray(it) }.getOrNull() }
        else -> null
    }
    val first = list?.optJSONObject(0) ?: return null
    val path = cleanString(first.optString("path"))
    val thumbnail = cleanString(first.optString("thumbnail"))
    if (path == null && thumbnail == null) return null
    val extension = path?.substringBefore('?')?.substringAfterLast('.')?.lowercase(Locale.ROOT)
    return PlannerMedia(path, thumbnail, extension in setOf("mp4", "mov", "webm", "m4v", "3gp"))
}

private fun parsePlannerPosts(response: JSONObject): List<PlannerPost> {
    val rows = response.optJSONArray("p") ?: response.getJSONArray("posts")
    return buildList {
        for (index in 0 until rows.length()) {
            val row = rows.optJSONObject(index) ?: continue
            val channel = row.optJSONObject("n") ?: row.optJSONObject("integration")
            val content = row.optString("c", row.optString("content"))
            val id = row.optString("i", row.optString("id"))
            if (id.isBlank()) continue
            val time = runCatching { Instant.parse(row.optString("d", row.optString("publishDate"))) }
                .getOrNull() ?: continue
            add(
                PlannerPost(
                    id = id,
                    group = row.optString("g", row.optString("group")).let(::cleanString).orEmpty(),
                    time = time,
                    text = Html.fromHtml(content, Html.FROM_HTML_MODE_COMPACT).toString().trim(),
                    channel = cleanString(channel?.optString("n", channel.optString("name"))).orEmpty(),
                    platform = channel?.let { it.optString("pi", it.optString("providerIdentifier")) }.orEmpty(),
                    picture = cleanString(channel?.optString("p", channel.optString("picture"))),
                    media = parsePlannerMedia(row.opt("im") ?: row.opt("image")),
                    state = row.optString("s", row.optString("state")),
                    approval = row.optString("as", row.optString("approvalStatus")),
                    publishedLabel = publishedLabel(row),
                )
            )
        }
    }.sortedWith(compareBy(PlannerPost::time, PlannerPost::id))
}

private enum class PlannerFilter(val label: String) {
    ALL("All posts"),
    DRAFTS("Drafts"),
    SCHEDULED("Scheduled"),
    APPROVAL("In review"),
    PUBLISHED("Published"),
    FAILED("Failed");

    fun contains(post: PlannerPost): Boolean = when (this) {
        ALL -> true
        DRAFTS -> post.state == "DRAFT" && post.approval !in setOf("IN_REVIEW", "CHANGES_REQUESTED", "REJECTED")
        SCHEDULED -> post.state == "QUEUE" && post.approval != "IN_REVIEW"
        APPROVAL -> post.approval in setOf("IN_REVIEW", "CHANGES_REQUESTED", "REJECTED")
        PUBLISHED -> post.state == "PUBLISHED"
        FAILED -> post.state == "ERROR"
    }
}

@Composable
internal fun PlannerScreen(
    api: PostDelegateApi,
    reloadKey: Int,
    onCompose: (LocalDate) -> Unit,
    onOpenComposer: (ComposerSource) -> Unit,
    onSignIn: () -> Unit,
    // an approver opens waiting posts in the review details
    canReview: Boolean = false,
    onOpenReview: () -> Unit = {},
    onReviewed: () -> Unit = {},
) {
    var workspaceZone by remember(api) { mutableStateOf<ZoneId?>(null) }
    var dateKey by rememberSaveable { mutableStateOf(LocalDate.now().toEpochDay()) }
    var periodName by rememberSaveable { mutableStateOf(PlannerPeriod.WEEK.name) }
    var filterName by rememberSaveable { mutableStateOf(PlannerFilter.ALL.name) }
    var retryKey by remember { mutableIntStateOf(0) }
    var report by remember { mutableStateOf<PlannerPost?>(null) }
    var openedPost by remember { mutableStateOf<PlannerPost?>(null) }
    var reviewing by remember { mutableStateOf<PlannerPost?>(null) }
    val zone = workspaceZone ?: ZoneId.systemDefault()
    val date = LocalDate.ofEpochDay(dateKey)
    val period = PlannerPeriod.valueOf(periodName)
    val filter = PlannerFilter.valueOf(filterName)
    val start = period.start(date)
    val after = period.nextStart(start)

    LaunchedEffect(api) {
        val fallback = ZoneId.systemDefault()
        val selectedZone = try {
            val workspace = api.get("/user/self")
            val timezone = workspace.optString("timezoneName")
            runCatching { ZoneId.of(timezone) }.getOrDefault(fallback)
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiException) {
            if (error.status == 401) {
                onSignIn()
                return@LaunchedEffect
            }
            fallback
        } catch (_: Exception) {
            fallback
        }
        if (dateKey == LocalDate.now(fallback).toEpochDay()) {
            dateKey = LocalDate.now(selectedZone).toEpochDay()
        }
        workspaceZone = selectedZone
    }

    var posts by remember(api, workspaceZone, start, after, reloadKey, retryKey) {
        mutableStateOf<List<PlannerPost>?>(null)
    }
    var failed by remember(api, workspaceZone, start, after, reloadKey, retryKey) {
        mutableStateOf(false)
    }
    LaunchedEffect(api, workspaceZone, start, after, reloadKey, retryKey) {
        if (workspaceZone == null) return@LaunchedEffect
        val from = start.atStartOfDay(zone).toInstant()
        val until = after.atStartOfDay(zone).toInstant().minusMillis(1)
        try {
            posts = parsePlannerPosts(
                api.get("/posts?startDate=${Uri.encode(from.toString())}&endDate=${Uri.encode(until.toString())}")
            )
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiException) {
            if (error.status == 401) onSignIn() else failed = true
        } catch (_: Exception) {
            failed = true
        }
    }

    val shortDayFormatter = DateTimeFormatter.ofPattern("MMM d")
    val monthFormatter = DateTimeFormatter.ofPattern("MMMM yyyy")
    val label = when (period) {
        PlannerPeriod.DAY -> start.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM))
        PlannerPeriod.WEEK -> "${start.format(shortDayFormatter)} – ${after.minusDays(1).format(shortDayFormatter)}"
        PlannerPeriod.MONTH -> start.format(monthFormatter)
    }
    val groups = remember(posts, zone, filter) {
        posts.orEmpty().filter(filter::contains).groupBy { it.time.atZone(zone).toLocalDate() }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "Calendar",
                    modifier = Modifier.weight(1f).semantics { heading() },
                    style = MaterialTheme.typography.headlineMedium,
                )
                Button(
                    onClick = { onCompose(date) },
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                ) {
                    Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.size(4.dp))
                    Text("New post")
                }
            }
        }
        item {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(label, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, maxLines = 2)
                IconButton(onClick = { dateKey = period.move(date, -1).toEpochDay() }) {
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, "Previous ${period.label.lowercase(Locale.ROOT)}")
                }
                TextButton(onClick = { dateKey = LocalDate.now(zone).toEpochDay() }) { Text("Today") }
                IconButton(onClick = { dateKey = period.move(date, 1).toEpochDay() }) {
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, "Next ${period.label.lowercase(Locale.ROOT)}")
                }
            }
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                    .background(MaterialTheme.colorScheme.surfaceContainerLow).padding(3.dp),
                horizontalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                PlannerPeriod.entries.forEach { view ->
                    val selectedView = period == view
                    Surface(
                        modifier = Modifier.weight(1f).heightIn(min = 44.dp)
                            .semantics { selected = selectedView },
                        shape = RoundedCornerShape(9.dp),
                        color = if (selectedView) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent,
                        contentColor = if (selectedView) MaterialTheme.colorScheme.onSecondaryContainer
                        else MaterialTheme.colorScheme.onSurfaceVariant,
                        onClick = { periodName = view.name },
                    ) {
                        Box(Modifier.padding(horizontal = 4.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
                            Text(view.label, style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }
            }
        }
        if (period != PlannerPeriod.DAY) {
            item {
                PlannerGrid(start, after, date, groups, zone, showProviders = period == PlannerPeriod.WEEK) { day ->
                    dateKey = day.toEpochDay()
                    periodName = PlannerPeriod.DAY.name
                }
            }
        }
        item {
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                PlannerFilter.entries.forEach { option ->
                    FilterChip(
                        selected = option == filter,
                        onClick = { filterName = option.name },
                        label = { Text(option.label) },
                    )
                }
            }
        }
        if (filter == PlannerFilter.APPROVAL && canReview) {
            item {
                OutlinedCard(Modifier.fillMaxWidth()) {
                    Row(
                        Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 6.dp, bottom = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "Every post waiting for an approver, on any date, is in Review.",
                            Modifier.weight(1f),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        TextButton(onClick = onOpenReview) { Text("Open Review") }
                    }
                }
            }
        }
        when {
            failed -> item {
                OutlinedCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp)) {
                        Text("Calendar could not load", style = MaterialTheme.typography.titleMedium)
                        TextButton(onClick = { retryKey++ }) { Text("Try again") }
                    }
                }
            }
            posts == null -> item {
                Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
            }
            groups.isEmpty() -> item {
                Card(Modifier.fillMaxWidth()) {
                    Column(
                        Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            if (filter == PlannerFilter.ALL) "No posts in this period" else "No matching posts",
                            style = MaterialTheme.typography.titleMedium,
                        )
                        Text(
                            if (filter == PlannerFilter.ALL) "Choose another date or start a post."
                            else "Choose another filter or date.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            else -> groups.forEach { (day, entries) ->
                item(key = "day-$day") {
                    Text(
                        day.format(DateTimeFormatter.ofPattern("EEEE, MMM d")),
                        modifier = Modifier.padding(top = 4.dp).semantics { heading() },
                        style = MaterialTheme.typography.titleMedium,
                    )
                }
                items(entries, key = { "${it.id}-${it.time}" }) { post ->
                    PlannerPostCard(post, zone, onOpen = { openedPost = post }, onReport = { report = post })
                }
            }
        }
    }
    report?.let { post ->
        NativeContentReportDialog(api, "POST", post.id, onSignIn) { report = null }
    }
    openedPost?.let { post ->
        PlannerPostDetails(
            api, post.id, post.group, post.publishedLabel,
            onSignIn = onSignIn,
            onDismiss = { openedPost = null },
            onOpenComposer = onOpenComposer,
            onChanged = {
                openedPost = null
                retryKey++
            },
            onReview = if (canReview && post.approval in REVIEW_QUEUE) {
                {
                    openedPost = null
                    reviewing = post
                }
            } else null,
        )
    }
    reviewing?.let { post ->
        ReviewPostDetails(
            api, post.id, zone, canApprove = canReview,
            onSignIn = onSignIn,
            onDismiss = { reviewing = null },
            onOpenComposer = onOpenComposer,
            onReviewed = {
                reviewing = null
                retryKey++
                onReviewed()
            },
        )
    }
}

@Composable
private fun PlannerGrid(
    start: LocalDate,
    after: LocalDate,
    focusedDay: LocalDate,
    groups: Map<LocalDate, List<PlannerPost>>,
    zone: ZoneId,
    showProviders: Boolean,
    onDay: (LocalDate) -> Unit,
) {
    val leadingDays = start.dayOfWeek.value - 1
    val totalDays = ChronoUnit.DAYS.between(start, after).toInt()
    val rows = (leadingDays + totalDays + 6) / 7
    val today = LocalDate.now(zone)
    val fullDate = DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL)
    val cellHeight = if (showProviders) 60.dp else 48.dp
    OutlinedCard(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.outlinedCardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 8.dp)) {
            Row(Modifier.fillMaxWidth()) {
                DayOfWeek.values().forEach { day ->
                    Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                        Text(
                            day.getDisplayName(TextStyle.NARROW, Locale.getDefault()),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            repeat(rows) { row ->
                Row(Modifier.fillMaxWidth()) {
                    repeat(7) { column ->
                        val index = row * 7 + column - leadingDays
                        if (index !in 0 until totalDays) {
                            Spacer(Modifier.weight(1f).height(cellHeight))
                        } else {
                            val day = start.plusDays(index.toLong())
                            val emphasized = day == focusedDay || day == today
                            val dayPosts = groups[day].orEmpty()
                            val providers = dayPosts.map { it.platform }.filter { it.isNotBlank() }.distinct()
                            Box(
                                modifier = Modifier.weight(1f).height(cellHeight)
                                    .semantics(mergeDescendants = true) {
                                        contentDescription = day.format(fullDate) +
                                            if (dayPosts.isEmpty()) "" else if (dayPosts.size == 1) ", 1 post"
                                            else ", ${dayPosts.size} posts"
                                        selected = day == focusedDay
                                    }
                                    .clickable(onClickLabel = "Show posts") { onDay(day) },
                                contentAlignment = Alignment.Center,
                            ) {
                                Surface(
                                    modifier = Modifier.align(Alignment.TopCenter).padding(top = 4.dp).size(34.dp),
                                    shape = CircleShape,
                                    color = if (emphasized) MaterialTheme.colorScheme.secondaryContainer
                                    else Color.Transparent,
                                    contentColor = if (emphasized) MaterialTheme.colorScheme.onSecondaryContainer
                                    else MaterialTheme.colorScheme.onSurface,
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Text(day.dayOfMonth.toString(), style = MaterialTheme.typography.labelLarge)
                                    }
                                }
                                if (showProviders && providers.isNotEmpty()) {
                                    Row(
                                        Modifier.align(Alignment.BottomCenter).padding(bottom = 4.dp),
                                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                                    ) {
                                        providers.take(2).forEach { provider ->
                                            ProviderLogo(provider, size = 14.dp)
                                        }
                                    }
                                } else if (dayPosts.isNotEmpty()) {
                                    Surface(
                                        modifier = Modifier.align(Alignment.BottomCenter)
                                            .padding(bottom = 4.dp).size(4.dp),
                                        shape = CircleShape,
                                        color = MaterialTheme.colorScheme.secondary,
                                    ) {}
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun PlannerPostCard(post: PlannerPost, zone: ZoneId, onOpen: () -> Unit, onReport: () -> Unit) {
    var showActions by remember { mutableStateOf(false) }
    val platform = if (post.platform.isNotBlank()) providerTitle(post.platform).substringBefore(" (") else ""
    val channel = post.channel.ifBlank { platform.ifBlank { "Post" } }
    val time = post.time.atZone(zone).format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT))
    val subtitle = if (platform.isNotBlank() && platform != channel) "$time · $platform" else time
    OutlinedCard(
        onClick = onOpen,
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.outlinedCardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        shape = RoundedCornerShape(14.dp),
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp)) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ChannelAvatar(post.platform, channel, post.picture)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        channel, style = MaterialTheme.typography.titleSmall,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        subtitle, style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
                PlannerPostStatus(post)
                Box {
                    IconButton(onClick = { showActions = true }, modifier = Modifier.size(44.dp)) {
                        Icon(Icons.Filled.MoreVert, "Post actions", modifier = Modifier.size(20.dp))
                    }
                    DropdownMenu(expanded = showActions, onDismissRequest = { showActions = false }) {
                        DropdownMenuItem(
                            text = { Text("View post") },
                            onClick = { showActions = false; onOpen() },
                        )
                        DropdownMenuItem(
                            text = { Text("Report post") },
                            onClick = { showActions = false; onReport() },
                        )
                    }
                }
            }
            Row(
                Modifier.fillMaxWidth().padding(top = 7.dp, bottom = 3.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    post.text.replace(Regex("\\s+"), " ").ifBlank { "Media post" },
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                post.media?.let { PostMediaThumbnail(it) }
            }
        }
    }
}

// The first image or video of a post, as the calendar and the review list show it
@Composable
internal fun PostMediaThumbnail(media: PlannerMedia) {
    Box(Modifier.size(width = 72.dp, height = 54.dp).clip(RoundedCornerShape(8.dp))) {
        LibraryImage(
            source = media.thumbnail ?: media.path?.takeUnless { media.video },
            description = if (media.video) "Attached video" else "Attached image",
            modifier = Modifier.fillMaxSize(),
            scale = ContentScale.Crop,
            placeholder = if (media.video) "" else "Image",
            desiredSize = 240,
        )
        if (media.video) {
            Surface(
                Modifier.align(Alignment.Center).size(26.dp),
                shape = CircleShape,
                color = MaterialTheme.colorScheme.surface.copy(alpha = 0.82f),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.PlayArrow, null, modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}

@Composable
private fun PlannerPostStatus(post: PlannerPost) = PostStatusBadge(post.state, post.approval, post.publishedLabel)

@Composable
internal fun PostStatusBadge(state: String, approval: String, publishedLabel: String? = null) {
    val (status, tint) = when {
        approval == "IN_REVIEW" -> "In review" to Color(0xFFF9CA71)
        approval == "CHANGES_REQUESTED" -> "Needs changes" to Color(0xFFF9CA71)
        approval == "REJECTED" -> "Rejected" to Color(0xFFFF9B9E)
        state == "QUEUE" -> "Scheduled" to MaterialTheme.colorScheme.secondary
        state == "PUBLISHED" -> (publishedLabel ?: "Published") to Color(0xFF82E2B1)
        state == "ERROR" -> "Failed" to Color(0xFFFF9B9E)
        state == "DRAFT" -> "Draft" to MaterialTheme.colorScheme.onSurfaceVariant
        else -> "Post" to MaterialTheme.colorScheme.onSurfaceVariant
    }
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = tint.copy(alpha = 0.12f),
        contentColor = tint,
    ) {
        Text(
            text = status,
            modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
            style = MaterialTheme.typography.labelSmall,
            maxLines = 2,
        )
    }
}
