package com.postdelegate.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Notifications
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import org.json.JSONArray
import org.json.JSONObject
import java.text.NumberFormat
import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.util.Locale

internal enum class WorkspaceDestination { Analytics, Notifications, Comments }

// The zone analytics groups days and hours in, like the web: the user's
// setting, else the device's. The server takes region names only; without
// one it uses UTC.
internal fun analyticsTimezone(preferred: String?, device: String = ZoneId.systemDefault().id): String? {
    val regions = ZoneId.getAvailableZoneIds()
    return listOf(preferred, device).firstOrNull { it != null && it in regions }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun WorkspaceActivityScreen(
    destination: WorkspaceDestination,
    api: PostDelegateApi,
    timezone: String?,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
) {
    var days by rememberSaveable { mutableIntStateOf(30) }
    var refresh by remember { mutableIntStateOf(0) }
    var result by remember(destination, days, refresh) { mutableStateOf<JSONObject?>(null) }
    var failed by remember(destination, days, refresh) { mutableStateOf(false) }
    LaunchedEffect(destination, days, refresh) {
        try {
            result = if (destination == WorkspaceDestination.Analytics) {
                inZone(timezone) { zone -> api.get(analyticsPath("overview", days, "timezone" to zone)) }
            } else api.get("/notifications/list")
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiException) {
            if (error.status == 401) onSignIn() else failed = true
        }
    }

    val analytics = destination == WorkspaceDestination.Analytics
    val sections = if (analytics) rememberAnalyticsSections(api, days, timezone, refresh, onSignIn) else null
    var openChannel by remember { mutableStateOf<AnalyticsChannelRef?>(null) }
    var openPost by rememberSaveable { mutableStateOf<String?>(null) }
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 18.dp, top = 6.dp, bottom = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(7.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
            }
            Text(
                destination.name,
                Modifier.weight(1f).semantics { heading() },
                style = MaterialTheme.typography.headlineMedium,
            )
        }
        LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (analytics) {
                item {
                    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(7, 30, 90).forEach { range ->
                            FilterChip(
                                selected = days == range,
                                onClick = { days = range },
                                label = { Text("$range days") },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = colors.secondaryContainer,
                                    selectedLabelColor = colors.onSecondaryContainer,
                                ),
                            )
                        }
                    }
                }
            }
            val data = result
            when {
                failed -> item {
                    ActivityState(
                        Icons.Filled.Warning,
                        "Couldn’t load ${destination.name.lowercase(Locale.ROOT)}",
                        "Check your connection and try again.",
                    ) { TextButton(onClick = { refresh++ }) { Text("Try again") } }
                }
                data == null -> item {
                    Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(Modifier.size(28.dp), color = colors.secondary)
                    }
                }
                analytics -> {
                    item { PublishingTotals(data.optJSONObject("totals")) }
                    val week = data.optJSONArray("byWeekday")
                    if (week != null && week.length() == 7 && (0..6).any { week.optInt(it) > 0 }) {
                        item { PublishingWeek(week, data.textValue("timezone")) }
                    }
                    sections?.let { analyticsSections(it) { post -> openPost = post } }
                    val channels = entries(data, "channels")
                    item { SectionTitle("By channel") }
                    if (channels.isEmpty()) {
                        item {
                            ActivityState(
                                Icons.Filled.DateRange,
                                "No channels connected",
                                "Connect a social account to see its publishing activity.",
                            )
                        }
                    } else {
                        items(channels) { channel ->
                            AnalyticsChannel(channel, channel.analyticsChannel()?.let { ref -> { openChannel = ref } })
                        }
                    }
                }
                else -> {
                    val notifications = entries(data, "notifications")
                    val lastRead = timestamp(data, "lastReadNotifications")
                    if (notifications.isEmpty()) {
                        item {
                            ActivityState(
                                Icons.Filled.Notifications,
                                "You’re all caught up",
                                "New workspace notifications will appear here.",
                            )
                        }
                    }
                    items(notifications) { NotificationActivity(it, lastRead) }
                }
            }
        }
    }
    openChannel?.let { channel ->
        ChannelAnalyticsPage(api, channel, onSignIn) { openChannel = null }
    }
    openPost?.let { post ->
        PostStatisticsPage(api, post, onSignIn) { openPost = null }
    }
}

@Composable
private fun PublishingTotals(totals: JSONObject?) {
    val colors = MaterialTheme.colorScheme
    ActivitySurface(color = colors.surfaceContainer) {
        Text(
            "Publishing overview",
            Modifier.semantics { heading() },
            style = MaterialTheme.typography.titleMedium,
        )
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(count(totals, "published"), style = MaterialTheme.typography.displaySmall, color = colors.primary)
            Text("Published", style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
        }
        HorizontalDivider()
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            ActivityMetric("Scheduled", count(totals, "scheduled"), Modifier.weight(1f))
            ActivityMetric(
                "Failed",
                count(totals, "failed"),
                Modifier.weight(1f),
                valueColor = if ((totals?.optInt("failed") ?: 0) > 0) colors.error else colors.onSurface,
            )
        }
    }
}

@Composable
private fun ActivityMetric(
    label: String,
    amount: String,
    modifier: Modifier,
    valueColor: Color = MaterialTheme.colorScheme.onSurface,
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(amount, style = MaterialTheme.typography.titleLarge, color = valueColor)
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun PublishingWeek(week: JSONArray, timezone: String) {
    val colors = MaterialTheme.colorScheme
    val maximum = (0..6).maxOf { week.optInt(it) }.coerceAtLeast(1)
    ActivitySurface {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Published by weekday", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
            if (timezone.isNotBlank()) {
                Text(
                    timezone.replace('_', ' '),
                    style = MaterialTheme.typography.labelMedium,
                    color = colors.onSurfaceVariant,
                )
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
            repeat(7) { index ->
                val value = week.optInt(index).coerceAtLeast(0)
                val day = DayOfWeek.SUNDAY.plus(index.toLong()).getDisplayName(TextStyle.SHORT, Locale.getDefault())
                Row(
                    Modifier.fillMaxWidth().semantics(mergeDescendants = true) {},
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(day, Modifier.widthIn(min = 38.dp), style = MaterialTheme.typography.labelMedium)
                    Box(Modifier.weight(1f).height(7.dp).background(colors.surfaceContainerHighest, CircleShape)) {
                        if (value > 0) {
                            Box(
                                Modifier.fillMaxWidth(value.toFloat() / maximum).height(7.dp)
                                    .background(colors.secondary, CircleShape),
                            )
                        }
                    }
                    Text(
                        number(value), Modifier.widthIn(min = 22.dp), style = MaterialTheme.typography.labelMedium,
                        color = colors.onSurfaceVariant, textAlign = TextAlign.End,
                    )
                }
            }
        }
    }
}

@Composable
private fun AnalyticsChannel(channel: JSONObject, onOpen: (() -> Unit)?) {
    val colors = MaterialTheme.colorScheme
    val identifier = channel.textValue("identifier")
    val name = channel.textValue("name").ifBlank { "Channel" }
    val scheduled = count(channel, "scheduled")
    val published = count(channel, "published")
    val failed = channel.optInt("failed")
    ActivitySurface(
        modifier = if (onOpen != null) Modifier.clickable(onClickLabel = "Open channel analytics", onClick = onOpen) else Modifier,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(11.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ChannelAvatar(identifier, name, channel.textValue("picture").ifBlank { null }, size = 38.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(name, style = MaterialTheme.typography.titleMedium)
                if (identifier.isNotBlank()) {
                    Text(providerTitle(identifier), style = MaterialTheme.typography.labelMedium, color = colors.secondary)
                }
                Text(
                    "$published published · $scheduled scheduled",
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.onSurfaceVariant,
                )
                if (failed > 0) {
                    Text("${number(failed)} failed", style = MaterialTheme.typography.bodyMedium, color = colors.error)
                }
            }
        }
    }
}

@Composable
private fun NotificationActivity(notification: JSONObject, lastRead: Instant?) {
    val colors = MaterialTheme.colorScheme
    val created = timestamp(notification, "createdAt")
    val isNew = created != null && lastRead != null && created.isAfter(lastRead)
    val time = created?.let {
        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
            .withZone(ZoneId.systemDefault()).format(it)
    }
    ActivitySurface {
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.Top,
        ) {
            ActivityIcon(Icons.Filled.Notifications)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                if (isNew) Text("New", style = MaterialTheme.typography.labelMedium, color = colors.secondary)
                Text(notification.textValue("content"), style = MaterialTheme.typography.bodyLarge)
                time?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant) }
            }
        }
    }
}

@Composable
internal fun ActivityState(
    icon: ImageVector,
    title: String,
    message: String,
    action: (@Composable () -> Unit)? = null,
) {
    ActivitySurface {
        Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
            ActivityIcon(icon)
            Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
            Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            action?.invoke()
        }
    }
}

@Composable
internal fun ActivityIcon(icon: ImageVector) {
    val colors = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier.size(36.dp),
        color = colors.secondaryContainer,
        contentColor = colors.onSecondaryContainer,
        shape = RoundedCornerShape(11.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(19.dp))
        }
    }
}

@Composable
internal fun ActivitySurface(
    modifier: Modifier = Modifier,
    color: Color = MaterialTheme.colorScheme.surfaceContainerLow,
    body: @Composable () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(17.dp)).then(modifier),
        shape = RoundedCornerShape(17.dp),
        color = color,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.padding(15.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            body()
        }
    }
}

private fun entries(objectValue: JSONObject, key: String): List<JSONObject> {
    val array = objectValue.optJSONArray(key) ?: return emptyList()
    return (0 until array.length()).mapNotNull { array.optJSONObject(it) }
}

private fun JSONObject.textValue(key: String): String =
    optString(key).takeUnless { it == "null" }.orEmpty()

private fun timestamp(data: JSONObject, key: String): Instant? =
    runCatching { Instant.parse(data.getString(key)) }.getOrNull()

private fun count(data: JSONObject?, key: String): String = number(data?.optInt(key) ?: 0)

private fun number(value: Int): String = NumberFormat.getIntegerInstance().format(value)
