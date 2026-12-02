package com.postdelegate.app

import android.net.Uri
import android.text.Html
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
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

private data class PlannerPost(
    val id: String,
    val time: Instant,
    val text: String,
    val channel: String,
    val platform: String,
    val state: String,
    val approval: String,
    val publishedLabel: String?,
)

private fun parsePlannerPosts(response: JSONObject): List<PlannerPost> {
    val rows = response.optJSONArray("p") ?: response.getJSONArray("posts")
    return buildList {
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val channel = row.optJSONObject("n") ?: row.optJSONObject("integration")
            val content = row.optString("c", row.optString("content"))
            val id = row.optString("i", row.optString("id"))
            val time = Instant.parse(row.optString("d", row.optString("publishDate")))
            require(id.isNotBlank())
            add(
                PlannerPost(
                    id = id,
                    time = time,
                    text = Html.fromHtml(content, Html.FROM_HTML_MODE_COMPACT).toString().trim(),
                    channel = channel?.let { it.optString("n", it.optString("name")) }.orEmpty(),
                    platform = channel?.let { it.optString("pi", it.optString("providerIdentifier")) }.orEmpty(),
                    state = row.optString("s", row.optString("state")),
                    approval = row.optString("as", row.optString("approvalStatus")),
                    publishedLabel = row.optString("pl", row.optString("publishedLabel"))
                        .takeUnless { it.isBlank() || it == "null" },
                )
            )
        }
    }.sortedWith(compareBy(PlannerPost::time, PlannerPost::id))
}

@Composable
internal fun PlannerScreen(
    api: PostDelegateApi,
    reloadKey: Int,
    onCompose: () -> Unit,
    onSignIn: () -> Unit,
) {
    var workspaceZone by remember(api) { mutableStateOf<ZoneId?>(null) }
    var dateKey by rememberSaveable { mutableStateOf(LocalDate.now().toEpochDay()) }
    var periodName by rememberSaveable { mutableStateOf(PlannerPeriod.WEEK.name) }
    var retryKey by remember { mutableIntStateOf(0) }
    var report by remember { mutableStateOf<PlannerPost?>(null) }
    val zone = workspaceZone ?: ZoneId.systemDefault()
    val date = LocalDate.ofEpochDay(dateKey)
    val period = PlannerPeriod.valueOf(periodName)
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

    val dayFormatter = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)
    val monthFormatter = DateTimeFormatter.ofPattern("MMMM yyyy")
    val label = when (period) {
        PlannerPeriod.DAY -> start.format(dayFormatter)
        PlannerPeriod.WEEK -> "${start.format(dayFormatter)} to ${after.minusDays(1).format(dayFormatter)}"
        PlannerPeriod.MONTH -> start.format(monthFormatter)
    }
    val groups = remember(posts, zone) {
        posts.orEmpty().groupBy { it.time.atZone(zone).toLocalDate() }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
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
                Button(onClick = onCompose) { Text("New post") }
            }
        }
        item {
            OutlinedCard(Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(label, style = MaterialTheme.typography.titleLarge)
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        TextButton(onClick = { dateKey = period.move(date, -1).toEpochDay() }) {
                            Text("Previous")
                        }
                        TextButton(onClick = { dateKey = LocalDate.now(zone).toEpochDay() }) {
                            Text("Today")
                        }
                        TextButton(onClick = { dateKey = period.move(date, 1).toEpochDay() }) {
                            Text("Next")
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        PlannerPeriod.entries.forEach { view ->
                            FilterChip(
                                selected = period == view,
                                onClick = { periodName = view.name },
                                label = { Text(view.label) },
                            )
                        }
                    }
                }
            }
        }
        if (period != PlannerPeriod.DAY) {
            item {
                PlannerGrid(start, after, date, groups.keys, zone) { day ->
                    dateKey = day.toEpochDay()
                    periodName = PlannerPeriod.DAY.name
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
                        Text("No posts in this period", style = MaterialTheme.typography.titleMedium)
                        Text(
                            "Choose another date or start a post to plan what goes out next.",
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
                    PlannerPostCard(post, zone) { report = post }
                }
            }
        }
    }
    report?.let { post ->
        NativeContentReportDialog(api, "POST", post.id, onSignIn) { report = null }
    }
}

@Composable
private fun PlannerGrid(
    start: LocalDate,
    after: LocalDate,
    focusedDay: LocalDate,
    daysWithPosts: Set<LocalDate>,
    zone: ZoneId,
    onDay: (LocalDate) -> Unit,
) {
    val leadingDays = start.dayOfWeek.value - 1
    val totalDays = ChronoUnit.DAYS.between(start, after).toInt()
    val rows = (leadingDays + totalDays + 6) / 7
    val today = LocalDate.now(zone)
    val fullDate = DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL)
    OutlinedCard(Modifier.fillMaxWidth()) {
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
                            Spacer(Modifier.weight(1f).height(48.dp))
                        } else {
                            val day = start.plusDays(index.toLong())
                            val emphasized = day == focusedDay || day == today
                            Box(
                                modifier = Modifier.weight(1f).height(48.dp)
                                    .semantics(mergeDescendants = true) {
                                        contentDescription = day.format(fullDate)
                                        selected = day == focusedDay
                                    }
                                    .clickable(onClickLabel = "Show posts") { onDay(day) },
                                contentAlignment = Alignment.Center,
                            ) {
                                Surface(
                                    modifier = Modifier.size(36.dp),
                                    shape = CircleShape,
                                    color = if (emphasized) MaterialTheme.colorScheme.primaryContainer
                                    else MaterialTheme.colorScheme.surface,
                                    contentColor = if (emphasized) MaterialTheme.colorScheme.onPrimaryContainer
                                    else MaterialTheme.colorScheme.onSurface,
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Text(day.dayOfMonth.toString(), style = MaterialTheme.typography.labelLarge)
                                    }
                                }
                                if (day in daysWithPosts) {
                                    Surface(
                                        modifier = Modifier.align(Alignment.BottomCenter)
                                            .padding(bottom = 4.dp).size(4.dp),
                                        shape = CircleShape,
                                        color = MaterialTheme.colorScheme.primary,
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
private fun PlannerPostCard(post: PlannerPost, zone: ZoneId, onReport: () -> Unit) {
    val status = when {
        post.approval == "IN_REVIEW" -> "In review"
        post.approval == "CHANGES_REQUESTED" -> "Needs changes"
        post.approval == "REJECTED" -> "Rejected"
        post.state == "QUEUE" -> "Scheduled"
        post.state == "PUBLISHED" -> post.publishedLabel ?: "Published"
        post.state == "ERROR" -> "Failed"
        post.state == "DRAFT" -> "Draft"
        else -> post.state.ifBlank { "Post" }
    }
    val platform = post.channel.ifBlank {
        post.platform.replace('-', ' ').replaceFirstChar { it.uppercaseChar() }.ifBlank { "Post" }
    }
    val time = post.time.atZone(zone).format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT))
    OutlinedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(platform, modifier = Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                Text(status, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
            }
            Text(time, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelMedium)
            Text(post.text.ifBlank { "Media post" }, style = MaterialTheme.typography.bodyMedium)
            TextButton(onClick = onReport, modifier = Modifier.align(Alignment.End)) {
                Text("Report post")
            }
        }
    }
}
