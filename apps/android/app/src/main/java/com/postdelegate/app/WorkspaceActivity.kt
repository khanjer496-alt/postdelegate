package com.postdelegate.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import org.json.JSONObject
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

internal enum class WorkspaceDestination { Analytics, Notifications }

@Composable
internal fun WorkspaceActivityScreen(
    destination: WorkspaceDestination,
    api: PostDelegateApi,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
) {
    var days by rememberSaveable { mutableIntStateOf(30) }
    var refresh by remember { mutableIntStateOf(0) }
    var result by remember(destination, days, refresh) { mutableStateOf<JSONObject?>(null) }
    var failed by remember(destination, days, refresh) { mutableStateOf(false) }
    LaunchedEffect(destination, days, refresh) {
        try {
            result = api.get(
                if (destination == WorkspaceDestination.Analytics) "/analytics/overview?days=$days"
                else "/notifications/list",
            )
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiException) {
            if (error.status == 401) onSignIn() else failed = true
        }
    }

    LazyColumn(
        modifier = Modifier.padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back to account") }
                Text(destination.name, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium)
            }
        }
        if (destination == WorkspaceDestination.Analytics) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(7, 30, 90).forEach { range ->
                        FilterChip(days == range, onClick = { days = range }, label = { Text("$range days") })
                    }
                }
            }
        }
        val data = result
        when {
            failed -> item {
                Column {
                    Text("Couldn’t load ${destination.name.lowercase()}.")
                    TextButton(onClick = { refresh++ }) { Text("Try again") }
                }
            }
            data == null -> item { CircularProgressIndicator(Modifier.padding(8.dp).size(26.dp)) }
            destination == WorkspaceDestination.Analytics -> {
                val totals = data.optJSONObject("totals")
                val channels = entries(data, "channels")
                val week = data.optJSONArray("byWeekday")
                item {
                    ActivityCard("Publishing overview") {
                        Text("${count(totals, "published")} published · ${count(totals, "scheduled")} scheduled")
                        Text("${count(totals, "failed")} failed", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                if (week != null && week.length() == 7 && (0..6).any { week.optInt(it) > 0 }) {
                    item {
                        ActivityCard("Published by day") {
                            val high = (0..6).maxOf { week.optInt(it) }.coerceAtLeast(1)
                            listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat").forEachIndexed { index, day ->
                                val value = week.optInt(index).coerceAtLeast(0)
                                Column(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
                                    Text("$day · ${NumberFormat.getIntegerInstance().format(value)}", style = MaterialTheme.typography.labelMedium)
                                    Box(Modifier.fillMaxWidth().height(6.dp).background(
                                        MaterialTheme.colorScheme.surfaceContainerHighest, RoundedCornerShape(3.dp),
                                    )) {
                                        if (value > 0) Box(Modifier.fillMaxWidth(value.toFloat() / high).height(6.dp)
                                            .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(3.dp)))
                                    }
                                }
                            }
                        }
                    }
                }
                if (channels.isEmpty()) item { Text("Connect a social account to see publishing activity by channel.") }
                items(channels) { channel ->
                    ActivityCard(channel.optString("name", "Channel")) {
                        Text("${count(channel, "published")} published · ${count(channel, "scheduled")} scheduled")
                        if (channel.optInt("failed") > 0) Text("${count(channel, "failed")} failed")
                    }
                }
            }
            else -> {
                val notifications = entries(data, "notifications")
                if (notifications.isEmpty()) item { Text("You’re all caught up. New workspace notifications will appear here.") }
                items(notifications) { notification ->
                    val timestamp = runCatching {
                        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
                            .withZone(ZoneId.systemDefault()).format(Instant.parse(notification.getString("createdAt")))
                    }.getOrNull().orEmpty()
                    ActivityCard(timestamp) { Text(notification.optString("content")) }
                }
            }
        }
        item { Box(Modifier.height(16.dp)) }
    }
}

@Composable
private fun ActivityCard(title: String, body: @Composable () -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (title.isNotBlank()) Text(title, style = MaterialTheme.typography.titleMedium)
            body()
        }
    }
}

private fun entries(objectValue: JSONObject, key: String): List<JSONObject> {
    val array = objectValue.optJSONArray(key) ?: return emptyList()
    return (0 until array.length()).mapNotNull { array.optJSONObject(it) }
}

private fun count(data: JSONObject?, key: String): String =
    NumberFormat.getIntegerInstance().format(data?.optInt(key) ?: 0)
