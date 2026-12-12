package com.postdelegate.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.text.NumberFormat
import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

// The ranges the web analytics offers, in days
internal val ANALYTICS_RANGES = listOf(7, 30, 90)

// One path segment or query value, encoded the same on the device and in the JVM tests
internal fun encoded(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

// An analytics read with its range and, where the server buckets by day and
// hour, the zone; a missing value is left out
internal fun analyticsPath(route: String, days: Int, vararg extra: Pair<String, String?>): String =
    "/analytics/$route?days=$days" + extra.joinToString("") { (key, value) ->
        value?.let { "&$key=${encoded(it)}" }.orEmpty()
    }

internal fun channelAnalyticsPath(channelId: String, days: Int) = "/analytics/${encoded(channelId)}?date=$days"
internal fun postAnalyticsPath(postId: String, days: Int) = "/analytics/post/${encoded(postId)}?date=$days"
internal fun postStatisticsPath(postId: String) = "/posts/${encoded(postId)}/statistics"

// A zone the server doesn't know: the answer in UTC beats none
internal suspend fun <T> inZone(timezone: String?, read: suspend (String?) -> T): T = try {
    read(timezone)
} catch (error: ApiException) {
    if (timezone == null || error.status != 400) throw error
    read(null)
}

private fun Any?.numberValue(): Double? = when (this) {
    is Number -> toDouble()
    is String -> toDoubleOrNull()
    else -> null
}?.takeIf { it.isFinite() }

internal fun JSONObject.numberOrNull(key: String): Double? = if (isNull(key)) null else opt(key).numberValue()

private fun JSONArray?.numbers(): List<Double?> =
    if (this == null) emptyList() else (0 until length()).map { if (isNull(it)) null else opt(it).numberValue() }

private fun JSONArray?.strings(): List<String> =
    if (this == null) emptyList() else (0 until length()).mapNotNull { optString(it).takeIf(String::isNotBlank) }

// A channel as the analytics reads name it
internal data class AnalyticsChannelRef(val id: String, val name: String, val identifier: String, val picture: String?)

internal fun JSONObject.analyticsChannel(): AnalyticsChannelRef? {
    val id = valueOrNull("id") ?: return null
    val identifier = valueOrNull("identifier").orEmpty()
    return AnalyticsChannelRef(
        id = id,
        name = valueOrNull("name") ?: providerTitle(identifier),
        identifier = identifier,
        picture = valueOrNull("picture")?.takeUnless { it == "/no-picture.jpg" },
    )
}

// This period against the one before it (GET /analytics/trends)
internal data class PeriodComparison(val key: String, val current: Double?, val previous: Double?, val change: Double?)

internal data class AnalyticsTrends(
    val comparison: List<PeriodComparison>,
    val dates: List<String>,
    // the followers of every tracked channel on each day, null before tracking began
    val followers: List<Double?>,
    val collecting: Boolean,
)

internal fun parseTrends(json: JSONObject): AnalyticsTrends {
    val followers = json.optJSONObject("followers")
    val dates = followers?.optJSONArray("dates").strings()
    val total = followers?.optJSONArray("total").numbers()
    return AnalyticsTrends(
        comparison = json.optJSONArray("comparison").objects().mapNotNull { row ->
            PeriodComparison(
                key = row.valueOrNull("key") ?: return@mapNotNull null,
                current = row.numberOrNull("current"),
                previous = row.numberOrNull("previous"),
                change = row.numberOrNull("change"),
            )
        },
        dates = if (total.size == dates.size) dates else emptyList(),
        followers = if (total.size == dates.size) total else emptyList(),
        collecting = json.optBoolean("collecting"),
    )
}

// GET /analytics/best-times: weekdays count from Sunday (0), hours from 0 in the zone the server names
internal data class BestTimes(
    val timezone: String,
    val byEngagement: Boolean,
    val posts: Int,
    val required: Int,
    val bestDays: List<Int>,
    val bestHours: List<Int>,
    // 7 weekdays of 24 hours, empty when the server sent another shape
    val heatmap: List<List<Double>>,
)

internal fun parseBestTimes(json: JSONObject): BestTimes {
    val rows = json.optJSONArray("heatmap")
    val heatmap = (0 until (rows?.length() ?: 0)).map { rows!!.optJSONArray(it).numbers().map { value -> value ?: 0.0 } }
    return BestTimes(
        timezone = json.valueOrNull("timezone") ?: "UTC",
        byEngagement = json.optString("basis") == "engagement",
        posts = json.optInt("posts"),
        required = json.optInt("required"),
        bestDays = json.optJSONArray("bestDays").objects().map { it.optInt("weekday", -1) }.filter { it in 0..6 },
        bestHours = json.optJSONArray("bestHours").objects().map { it.optInt("hour", -1) }.filter { it in 0..23 },
        heatmap = heatmap.takeIf { it.size == 7 && it.all { day -> day.size == 24 } }.orEmpty(),
    )
}

// GET /analytics/top-posts: a metric the network doesn't report stays null
internal data class TopPost(
    val id: String,
    // the PostDelegate post, null for one published outside PostDelegate
    val postId: String?,
    val channel: AnalyticsChannelRef?,
    val title: String?,
    val publishedAt: Instant?,
    val views: Double?,
    val likes: Double?,
    val comments: Double?,
    val shares: Double?,
    val engagement: Double?,
)

internal fun topPostsPath(days: Int, limit: Int = 10) =
    analyticsPath("top-posts", days, "sort" to "engagement", "order" to "desc", "limit" to limit.toString())

internal fun parseTopPosts(json: JSONObject): List<TopPost> = json.optJSONArray("posts").objects().mapNotNull { row ->
    TopPost(
        id = row.valueOrNull("id") ?: return@mapNotNull null,
        postId = row.valueOrNull("postId"),
        channel = row.optJSONObject("channel")?.analyticsChannel(),
        title = row.valueOrNull("title")?.let(::captionText)?.trim()?.takeIf(String::isNotEmpty),
        publishedAt = row.valueOrNull("publishedAt")?.let { runCatching { Instant.parse(it) }.getOrNull() },
        views = row.numberOrNull("views"),
        likes = row.numberOrNull("likes"),
        comments = row.numberOrNull("comments"),
        shares = row.numberOrNull("shares"),
        engagement = row.numberOrNull("engagement"),
    )
}.distinctBy { it.id }

// One metric of a channel or a post over the range (GET /analytics/:channel, /analytics/post/:post)
internal data class AnalyticsSeries(
    val label: String,
    val points: List<Double>,
    val average: Boolean,
    val unit: String?,
    val rangeAverage: Double?,
    val snapshotDate: String?,
    val snapshotPosts: Int?,
) {
    val total: Double get() = if (average) rangeAverage ?: points.average() else points.sum()
}

// Keep measured zeroes. Empty series have no card and do not imply a reconnect.
internal fun parseSeries(value: Any?): List<AnalyticsSeries>? = (value as? JSONArray)?.objects()?.mapNotNull { item ->
    val points = item.optJSONArray("data").objects().mapNotNull { it.numberOrNull("total") }
    if (points.isEmpty()) return@mapNotNull null
    val snapshot = item.optJSONObject("snapshot")
    AnalyticsSeries(
        label = item.valueOrNull("label") ?: "Metric",
        points = points,
        average = item.optBoolean("average"),
        unit = item.valueOrNull("unit"),
        rangeAverage = item.numberOrNull("rangeAverage"),
        snapshotDate = snapshot?.valueOrNull("date"),
        snapshotPosts = snapshot?.optInt("posts")?.takeIf { it > 0 },
    )
}

// The analytics of a published post; missing: the network has no release id for it
internal data class PostAnalytics(val series: List<AnalyticsSeries>, val missing: Boolean)

internal fun parsePostAnalytics(value: Any?): PostAnalytics =
    if (value is JSONObject && value.optBoolean("missing")) PostAnalytics(emptyList(), missing = true)
    else PostAnalytics(parseSeries(value).orEmpty(), missing = false)

// The clicks of the short links in a post (GET /posts/:id/statistics)
internal data class ShortLinkClicks(val short: String, val original: String, val clicks: Double?)

internal fun parseShortLinks(json: JSONObject): List<ShortLinkClicks> = json.optJSONArray("clicks").objects().mapNotNull { row ->
    ShortLinkClicks(
        short = row.valueOrNull("short") ?: return@mapNotNull null,
        original = row.valueOrNull("original").orEmpty(),
        clicks = row.numberOrNull("clicks"),
    )
}

internal fun metricText(value: Double?): String =
    value?.let { NumberFormat.getIntegerInstance().format(Math.round(it)) } ?: "–"

internal fun seriesTotalText(series: AnalyticsSeries): String = when {
    series.unit == "seconds" -> {
        val seconds = Math.round(series.total)
        String.format(Locale.getDefault(), "%d:%02d", seconds / 60, seconds % 60)
    }
    series.unit == "percent" || series.average -> String.format(Locale.getDefault(), "%.2f%%", series.total)
    else -> metricText(series.total)
}

internal fun snapshotText(series: AnalyticsSeries): String? = series.snapshotDate?.let { date ->
    when (val posts = series.snapshotPosts) {
        null -> "Account total as of $date"
        1 -> "Lifetime total for the latest public video as of $date"
        else -> "Lifetime total for the latest $posts public videos as of $date"
    }
}

internal fun changeText(change: Double?): String? = change?.let {
    val sign = if (it > 0) "+" else if (it < 0) "−" else ""
    "$sign${abs(it).roundToInt()}%"
}

private fun comparisonLabel(key: String) = when (key) {
    "followers" -> "Followers gained"
    "published" -> "Posts published"
    "engagement" -> "Engagement"
    "views" -> "Views"
    else -> key.replaceFirstChar(Char::uppercaseChar)
}

internal sealed interface Load<out T> {
    data object Loading : Load<Nothing>
    // message: the server's reason, when it gave one the user can act on
    data class Failed(val message: String? = null) : Load<Nothing>
    data class Ready<T>(val value: T) : Load<T>
}

// A read shown on its own: loading, failed with a retry, or its value
@Composable
internal fun <T> rememberLoad(key: Any?, onSignIn: () -> Unit, read: suspend () -> T): Pair<Load<T>, () -> Unit> {
    var retry by remember(key) { mutableIntStateOf(0) }
    var state by remember(key, retry) { mutableStateOf<Load<T>>(Load.Loading) }
    LaunchedEffect(key, retry) {
        state = try {
            Load.Ready(read())
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: ApiException) {
            if (failure.status == 401) onSignIn()
            Load.Failed(failure.message?.takeIf { failure.status in 402..499 && it.isNotBlank() })
        } catch (_: Exception) {
            Load.Failed()
        }
    }
    return state to { retry++ }
}

internal class AnalyticsSections(
    val trends: Pair<Load<AnalyticsTrends>, () -> Unit>,
    val bestTimes: Pair<Load<BestTimes>, () -> Unit>,
    val topPosts: Pair<Load<List<TopPost>>, () -> Unit>,
)

@Composable
internal fun rememberAnalyticsSections(
    api: PostDelegateApi,
    days: Int,
    timezone: String?,
    refresh: Int,
    onSignIn: () -> Unit,
) = AnalyticsSections(
    trends = rememberLoad(listOf("trends", days, refresh), onSignIn) {
        parseTrends(api.get(analyticsPath("trends", days)))
    },
    bestTimes = rememberLoad(listOf("best-times", days, timezone, refresh), onSignIn) {
        parseBestTimes(inZone(timezone) { zone -> api.get(analyticsPath("best-times", days, "timezone" to zone)) })
    },
    topPosts = rememberLoad(listOf("top-posts", days, refresh), onSignIn) {
        parseTopPosts(api.get(topPostsPath(days)))
    },
)

// The sections after the publishing overview, like the web Analytics page
internal fun LazyListScope.analyticsSections(sections: AnalyticsSections, onOpenPost: (String) -> Unit) {
    item { SectionTitle("Compared with the period before") }
    item {
        LoadSection(sections.trends, "trends") { trends ->
            TrendsCard(trends)
        }
    }
    item { SectionTitle("Best times to post") }
    item {
        LoadSection(sections.bestTimes, "best times") { best -> BestTimesCard(best) }
    }
    item { SectionTitle("Top posts") }
    val (topPosts, retry) = sections.topPosts
    when (topPosts) {
        is Load.Ready -> if (topPosts.value.isEmpty()) {
            item {
                ActivityState(
                    Icons.Filled.DateRange,
                    "No post analytics yet",
                    "Posts show here once their networks report views, likes or comments.",
                )
            }
        } else {
            items(topPosts.value, key = { "top-${it.id}" }) { post ->
                TopPostRow(post, post.postId?.let { id -> { onOpenPost(id) } })
            }
        }
        else -> item { LoadSection(topPosts to retry, "top posts") {} }
    }
}

@Composable
internal fun SectionTitle(title: String) {
    Text(
        title,
        Modifier.padding(start = 3.dp, top = 6.dp).semantics { heading() },
        style = MaterialTheme.typography.titleMedium,
    )
}

@Composable
internal fun <T> LoadSection(load: Pair<Load<T>, () -> Unit>, name: String, ready: @Composable (T) -> Unit) {
    when (val state = load.first) {
        is Load.Ready -> ready(state.value)
        Load.Loading -> Box(Modifier.fillMaxWidth().padding(20.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(Modifier.size(24.dp), color = MaterialTheme.colorScheme.secondary)
        }
        is Load.Failed -> ActivityState(
            Icons.Filled.Warning, "Couldn’t load $name", state.message ?: "Check your connection and try again.",
        ) {
            TextButton(onClick = load.second) { Text("Try again") }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TrendsCard(trends: AnalyticsTrends) {
    val colors = MaterialTheme.colorScheme
    ActivitySurface {
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            maxItemsInEachRow = 2,
        ) {
            trends.comparison.forEach { item ->
                Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(metricText(item.current), style = MaterialTheme.typography.titleLarge)
                    Text(comparisonLabel(item.key), style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
                    changeText(item.change)?.let { change ->
                        Text(
                            "$change vs before",
                            style = MaterialTheme.typography.labelMedium,
                            color = when {
                                (item.change ?: 0.0) > 0 -> colors.primary
                                (item.change ?: 0.0) < 0 -> colors.error
                                else -> colors.onSurfaceVariant
                            },
                        )
                    }
                }
            }
        }
        if (trends.followers.count { it != null } >= 2) {
            HorizontalDivider()
            Text("Followers", style = MaterialTheme.typography.titleSmall)
            LineChart(trends.followers, Modifier.fillMaxWidth().height(120.dp), "Followers over the range")
            Row(Modifier.fillMaxWidth()) {
                Text(trends.dates.first(), Modifier.weight(1f), style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
                Text(trends.dates.last(), style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
            }
        } else if (trends.collecting) {
            Text(
                "Follower history builds up day by day. The chart shows once there are two days of data.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun BestTimesCard(best: BestTimes) {
    val colors = MaterialTheme.colorScheme
    val locale = Locale.getDefault()
    val day = { weekday: Int -> DayOfWeek.SUNDAY.plus(weekday.toLong()).getDisplayName(TextStyle.SHORT, locale) }
    val hour = { value: Int -> String.format(locale, "%02d:00", value) }
    ActivitySurface {
        Text(best.timezone.replace('_', ' '), style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
        if (best.bestDays.isEmpty() && best.bestHours.isEmpty()) {
            Text(
                "Publish a few more posts to see when your audience responds most.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.onSurfaceVariant,
            )
        } else {
            if (best.bestDays.isNotEmpty()) {
                Text("Best days: ${best.bestDays.joinToString(", ") { day(it) }}", style = MaterialTheme.typography.bodyLarge)
            }
            if (best.bestHours.isNotEmpty()) {
                Text("Best hours: ${best.bestHours.joinToString(", ") { hour(it) }}", style = MaterialTheme.typography.bodyLarge)
            }
        }
        if (best.heatmap.isNotEmpty() && best.heatmap.any { row -> row.any { it > 0 } }) {
            Heatmap(best.heatmap, day)
        }
        Text(
            if (best.byEngagement) "Based on the engagement of ${best.posts} posts."
            else "Based on when posts were published. Engagement counts once ${best.required} posts have it.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant,
        )
    }
}

// The week from Monday, as the web grid shows it, one cell per hour
@Composable
private fun Heatmap(heatmap: List<List<Double>>, day: (Int) -> String) {
    val colors = MaterialTheme.colorScheme
    val maximum = heatmap.maxOf { row -> row.max() }.coerceAtLeast(0.0001)
    val order = listOf(1, 2, 3, 4, 5, 6, 0)
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        order.forEach { weekday ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(day(weekday), Modifier.width(38.dp), style = MaterialTheme.typography.labelSmall)
                Canvas(
                    Modifier.weight(1f).height(14.dp).semantics {
                        contentDescription = "${day(weekday)} activity by hour"
                    },
                ) {
                    val gap = 1.5.dp.toPx()
                    val cell = (size.width - gap * 23) / 24
                    heatmap[weekday].forEachIndexed { index, value ->
                        drawRoundRect(
                            color = if (value <= 0) colors.surfaceContainerHighest
                            else colors.secondary.copy(alpha = (0.25f + 0.75f * (value / maximum).toFloat()).coerceAtMost(1f)),
                            topLeft = Offset(index * (cell + gap), 0f),
                            size = Size(cell, size.height),
                            cornerRadius = CornerRadius(2.dp.toPx()),
                        )
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(start = 38.dp)) {
            listOf("00", "06", "12", "18").forEach {
                Text(it, Modifier.weight(1f), style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun TopPostRow(post: TopPost, onOpen: (() -> Unit)?) {
    val colors = MaterialTheme.colorScheme
    val date = post.publishedAt?.let {
        DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withZone(ZoneId.systemDefault()).format(it)
    }
    Surface(
        modifier = Modifier.fillMaxWidth().then(
            if (onOpen != null) Modifier.clickable(onClickLabel = "Open post statistics", onClick = onOpen) else Modifier,
        ),
        shape = RoundedCornerShape(17.dp),
        color = colors.surfaceContainerLow,
        border = BorderStroke(1.dp, colors.outlineVariant),
    ) {
        Column(Modifier.padding(15.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(11.dp), verticalAlignment = Alignment.CenterVertically) {
                post.channel?.let { ChannelAvatar(it.identifier, it.name, it.picture, size = 32.dp) }
                Column(Modifier.weight(1f)) {
                    Text(post.channel?.name ?: "Post", style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    date?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant) }
                }
            }
            post.title?.let { Text(it, style = MaterialTheme.typography.bodyMedium, maxLines = 3, overflow = TextOverflow.Ellipsis) }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                PostMetric("Engagement", post.engagement, Modifier.weight(1f))
                PostMetric("Views", post.views, Modifier.weight(1f))
                PostMetric("Likes", post.likes, Modifier.weight(1f))
                PostMetric("Comments", post.comments, Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun PostMetric(label: String, value: Double?, modifier: Modifier) {
    Column(modifier.semantics(mergeDescendants = true) {}) {
        Text(metricText(value), style = MaterialTheme.typography.titleSmall)
        Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
    }
}

// A line through the values in order; a null leaves a gap
@Composable
internal fun LineChart(values: List<Double?>, modifier: Modifier, description: String, color: Color = MaterialTheme.colorScheme.secondary) {
    val present = values.filterNotNull()
    val low = present.minOrNull() ?: 0.0
    val high = present.maxOrNull() ?: 0.0
    val line = MaterialTheme.colorScheme.outlineVariant
    Canvas(modifier.semantics { contentDescription = "$description, from ${metricText(present.firstOrNull())} to ${metricText(present.lastOrNull())}" }) {
        val span = (high - low).takeIf { it > 0 } ?: 1.0
        val step = if (values.size > 1) size.width / (values.size - 1) else 0f
        val y = { value: Double -> (size.height - ((value - low) / span).toFloat() * size.height).coerceIn(0f, size.height) }
        drawLine(line, Offset(0f, size.height), Offset(size.width, size.height), strokeWidth = 1.dp.toPx())
        val path = Path()
        var drawing = false
        values.forEachIndexed { index, value ->
            if (value == null) {
                drawing = false
            } else {
                val point = Offset(if (values.size > 1) index * step else size.width / 2, if (high == low) size.height / 2 else y(value))
                if (drawing) path.lineTo(point.x, point.y) else path.moveTo(point.x, point.y)
                drawing = true
            }
        }
        drawPath(path, color, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

@Composable
private fun RangeChips(days: Int, onChange: (Int) -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        ANALYTICS_RANGES.forEach { range ->
            FilterChip(
                selected = days == range,
                onClick = { onChange(range) },
                label = { Text("$range days") },
                colors = FilterChipDefaults.filterChipColors(
                    selectedContainerColor = colors.secondaryContainer,
                    selectedLabelColor = colors.onSecondaryContainer,
                ),
            )
        }
    }
}

@Composable
private fun SeriesCard(series: AnalyticsSeries) {
    ActivitySurface {
        Text(series.label, style = MaterialTheme.typography.titleSmall)
        snapshotText(series)?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
        if (series.points.size >= 2) {
            LineChart(series.points, Modifier.fillMaxWidth().height(72.dp), series.label)
        }
        Text(seriesTotalText(series), style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
    }
}

// A full-screen page over the current screen, with a back arrow and a title
@Composable
private fun AnalyticsPage(title: String, onDismiss: () -> Unit, content: LazyListScope.() -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Column(Modifier.fillMaxSize()) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = onDismiss, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                    Text(
                        title,
                        Modifier.weight(1f).semantics { heading() },
                        style = MaterialTheme.typography.titleLarge,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                LazyColumn(
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    content = content,
                )
            }
        }
    }
}

// A channel's own analytics, as the network reports them, and its followers over the range
@Composable
internal fun ChannelAnalyticsPage(api: PostDelegateApi, channel: AnalyticsChannelRef, onSignIn: () -> Unit, onDismiss: () -> Unit) {
    var days by rememberSaveable { mutableIntStateOf(7) }
    val series = rememberLoad(listOf(channel.id, days), onSignIn) {
        parseSeries(api.getValue(channelAnalyticsPath(channel.id, days))).orEmpty()
    }
    val trends = rememberLoad(listOf(channel.id, "trends", days), onSignIn) {
        parseTrends(api.get(analyticsPath("trends", days, "integration" to channel.id)))
    }
    AnalyticsPage(channel.name, onDismiss) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(11.dp), verticalAlignment = Alignment.CenterVertically) {
                ChannelAvatar(channel.identifier, channel.name, channel.picture, size = 38.dp)
                Text(providerTitle(channel.identifier), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.secondary)
            }
        }
        item { RangeChips(days) { days = it } }
        val (state, retry) = series
        when (state) {
            is Load.Ready -> if (state.value.isEmpty()) {
                item {
                    ActivityState(
                        Icons.Filled.DateRange,
                        "No analytics for this channel",
                        "The network hasn’t reported measurements for the last $days days.",
                    )
                }
            } else {
                items(state.value) { SeriesCard(it) }
            }
            else -> item { LoadSection(state to retry, "channel analytics") {} }
        }
        val history = (trends.first as? Load.Ready)?.value
        if (history != null && history.followers.count { it != null } >= 2) {
            item { SectionTitle("Followers") }
            item {
                ActivitySurface {
                    LineChart(history.followers, Modifier.fillMaxWidth().height(120.dp), "Followers over the range")
                    Row(Modifier.fillMaxWidth()) {
                        Text(history.dates.first(), Modifier.weight(1f), style = MaterialTheme.typography.labelSmall)
                        Text(history.dates.last(), style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}

// A published post's analytics and the clicks on its short links, like the web statistics
@Composable
internal fun PostStatisticsPage(api: PostDelegateApi, postId: String, onSignIn: () -> Unit, onDismiss: () -> Unit) {
    var days by rememberSaveable { mutableIntStateOf(7) }
    val analytics = rememberLoad(listOf(postId, days), onSignIn) {
        parsePostAnalytics(api.getValue(postAnalyticsPath(postId, days)))
    }
    val links = rememberLoad(postId, onSignIn) { parseShortLinks(api.get(postStatisticsPath(postId))) }
    AnalyticsPage("Post statistics", onDismiss) {
        item { RangeChips(days) { days = it } }
        val (state, retry) = analytics
        when (state) {
            is Load.Ready -> when {
                state.value.missing -> item {
                    ActivityState(
                        Icons.Filled.Warning,
                        "This post isn’t linked to the network",
                        "PostDelegate couldn’t match it with the published post. Link it in PostDelegate on the web to see its analytics.",
                    )
                }
                state.value.series.isEmpty() -> item {
                    ActivityState(
                        Icons.Filled.DateRange,
                        "No analytics for this post",
                        "The network hasn’t reported analytics for this post yet, or doesn’t report them.",
                    )
                }
                else -> items(state.value.series) { SeriesCard(it) }
            }
            else -> item { LoadSection(state to retry, "post analytics") {} }
        }
        item { SectionTitle("Short link clicks") }
        item {
            LoadSection(links, "short link clicks") { clicks ->
                ActivitySurface {
                    if (clicks.isEmpty()) {
                        Text("No short links in this post.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    clicks.forEachIndexed { index, link ->
                        if (index > 0) HorizontalDivider()
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(link.short, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(
                                    link.original, style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Text("${metricText(link.clicks)} clicks", style = MaterialTheme.typography.titleSmall)
                        }
                    }
                }
            }
        }
    }
}
