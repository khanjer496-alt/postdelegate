package com.postdelegate.app

import android.app.TimePickerDialog
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

// The channel menu of the web (launches/menu/menu.tsx), as far as the phone
// can do it: picture and nickname changes and creating a post stay on the web
internal enum class ChannelAction(val label: String) {
    Reconnect("Reconnect"),
    UpdateCredentials("Update credentials"),
    FinishOnWeb("Finish connecting on the web"),
    Preferences("Preferences"),
    Rename("Rename"),
    ResetName("Reset to original name"),
    Customer("Move or add to customer"),
    TimeSlots("Time slots"),
    Enable("Enable channel"),
    Disable("Disable channel"),
    Delete("Delete channel"),
}

internal fun channelActions(channel: ConnectedChannel): List<ChannelAction> = buildList {
    // a channel with typed credentials reconnects by typing them again
    if (channel.state == "reconnect" && channel.fields.isEmpty()) add(ChannelAction.Reconnect)
    if (channel.fields.isNotEmpty()) add(ChannelAction.UpdateCredentials)
    if (channel.state == "incomplete") add(ChannelAction.FinishOnWeb)
    if (channelPreferences(channel.preferences).isNotEmpty()) add(ChannelAction.Preferences)
    add(ChannelAction.Rename)
    if (channel.name != channel.originalName) add(ChannelAction.ResetName)
    add(ChannelAction.Customer)
    if (!channel.messagingOnly) add(ChannelAction.TimeSlots)
    if (channel.state == "off") add(ChannelAction.Enable) else add(ChannelAction.Disable)
    add(ChannelAction.Delete)
}

// /integrations/:id/...: only an id the list gave, never anything to escape
internal fun channelPath(id: String, action: String? = null): String {
    require(CHANNEL_ID.matches(id))
    return if (action == null) "/integrations/$id" else "/integrations/$id/$action"
}

private val CHANNEL_ID = Regex("[A-Za-z0-9_-]{1,128}")

internal fun channelIdBody(id: String): JSONObject {
    require(CHANNEL_ID.matches(id))
    return JSONObject().put("id", id)
}

internal fun nameBody(name: String): JSONObject = JSONObject().put("name", name)

// Time slots are minutes after midnight UTC (the web subtracts the
// workspace's offset from the hour picked); the app shows them in the
// workspace's time zone
internal fun localSlot(utcMinutes: Int, offsetMinutes: Int) = Math.floorMod(utcMinutes + offsetMinutes, DAY_MINUTES)
internal fun utcSlot(localMinutes: Int, offsetMinutes: Int) = Math.floorMod(localMinutes - offsetMinutes, DAY_MINUTES)
internal fun slotLabel(localMinutes: Int) = String.format(Locale.ROOT, "%02d:%02d", localMinutes / 60, localMinutes % 60)

internal fun timeSlotsBody(times: List<Int>): JSONObject =
    JSONObject().put("time", JSONArray().apply { times.forEach { put(JSONObject().put("time", it)) } })

private const val DAY_MINUTES = 24 * 60

// A channel's preferences (additionalSettings): on/off switches the network
// defines, saved back whole with only the value changed, like the web
internal data class ChannelPreference(val index: Int, val title: String, val on: Boolean)

internal fun channelPreferences(text: String): List<ChannelPreference> {
    val values = runCatching { JSONArray(text) }.getOrNull() ?: return emptyList()
    return (0 until values.length()).mapNotNull { index ->
        val value = values.optJSONObject(index) ?: return@mapNotNull null
        val title = value.optString("title").trim().takeIf(String::isNotEmpty) ?: return@mapNotNull null
        ChannelPreference(index, title.take(120), value.opt("value") == true)
    }
}

internal fun preferencesBody(text: String, changes: Map<Int, Boolean>): JSONObject {
    val values = JSONArray(text)
    changes.forEach { (index, on) -> values.optJSONObject(index)?.put("value", on) }
    return JSONObject().put("additionalSettings", values.toString())
}

// DELETE /integrations removes the channel and every post of it, scheduled
// ones too, so the confirmation says so before the network's own notice
internal fun deleteChannelWarning(channel: ConnectedChannel): String = listOfNotNull(
    "Are you sure you want to delete ${channel.name}? Its scheduled posts are deleted from PostDelegate too, and this can't be undone.",
    channel.deletionNotice,
).joinToString(" ")

// A dialog the channel menu opens, for the channel it was opened on: the id
// is the one the list showed when the person picked the action
@Composable
internal fun ChannelActionDialog(
    api: PostDelegateApi,
    channel: ConnectedChannel,
    action: ChannelAction,
    zone: ZoneId,
    onDismiss: () -> Unit,
    onDone: (String) -> Unit,
    onSignIn: () -> Unit,
) {
    when (action) {
        ChannelAction.Rename -> RenameChannelDialog(api, channel, onDismiss, onDone, onSignIn)
        ChannelAction.Customer -> CustomerDialog(api, channel, onDismiss, onDone, onSignIn)
        ChannelAction.TimeSlots -> TimeSlotsDialog(api, channel, zone, onDismiss, onDone, onSignIn)
        ChannelAction.Preferences -> PreferencesDialog(api, channel, onDismiss, onDone, onSignIn)
        ChannelAction.Disable -> ConfirmChannelDialog(
            channel, onDismiss, onDone, onSignIn,
            title = "Disable ${channel.name}?",
            text = "PostDelegate stops publishing to it until you enable it again.",
            confirm = "Disable",
            destructive = false,
            done = "${channel.name} is disabled.",
        ) { api.postValue("/integrations/disable", channelIdBody(channel.id)) }
        ChannelAction.Enable -> ConfirmChannelDialog(
            channel, onDismiss, onDone, onSignIn,
            title = "Enable ${channel.name}?",
            text = "It counts towards your plan's channels again.",
            confirm = "Enable",
            destructive = false,
            done = "${channel.name} is enabled.",
        ) { api.postValue("/integrations/enable", channelIdBody(channel.id)) }
        ChannelAction.ResetName -> ConfirmChannelDialog(
            channel, onDismiss, onDone, onSignIn,
            title = "Reset the name?",
            text = "${channel.name} shows as ${channel.originalName} again.",
            confirm = "Reset",
            destructive = false,
            done = "Name reset.",
        ) { api.put(channelPath(channel.id, "custom-name"), nameBody("")) }
        ChannelAction.Delete -> ConfirmChannelDialog(
            channel, onDismiss, onDone, onSignIn,
            title = "Delete channel",
            text = deleteChannelWarning(channel),
            confirm = "Delete",
            destructive = true,
            done = if (channel.deletionNotice != null) {
                "Channel removed. Access revocation and data cleanup are in progress."
            } else "${channel.name} was deleted.",
        ) { api.deleteValue("/integrations", channelIdBody(channel.id)) }
        // connecting, handled by ChannelConnectDialog
        ChannelAction.Reconnect, ChannelAction.UpdateCredentials, ChannelAction.FinishOnWeb -> Unit
    }
}

// runs one request for a dialog: busy while it runs, the server's reason when
// it refuses, the sign-in screen when the session is gone
private suspend fun channelRequest(
    onSignIn: () -> Unit,
    onError: (String) -> Unit,
    fallback: String,
    request: suspend () -> Unit,
): Boolean = try {
    request()
    true
} catch (cancelled: CancellationException) {
    throw cancelled
} catch (failure: Exception) {
    if (failure is ApiException && failure.status == 401) onSignIn() else onError(requestMessage(failure, fallback))
    false
}

@Composable
private fun ConfirmChannelDialog(
    channel: ConnectedChannel,
    onDismiss: () -> Unit,
    onDone: (String) -> Unit,
    onSignIn: () -> Unit,
    title: String,
    text: String,
    confirm: String,
    destructive: Boolean,
    done: String,
    request: suspend () -> Unit,
) {
    var busy by remember(channel.id) { mutableStateOf(false) }
    var error by remember(channel.id) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(text)
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy,
                onClick = {
                    busy = true
                    error = null
                    scope.launch {
                        val ok = channelRequest(onSignIn, { error = it }, "Couldn't update ${channel.name}. Try again.", request)
                        busy = false
                        if (ok) onDone(done)
                    }
                },
            ) {
                Text(
                    if (busy) "Working…" else confirm,
                    color = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                )
            }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") } },
    )
}

@Composable
private fun RenameChannelDialog(
    api: PostDelegateApi,
    channel: ConnectedChannel,
    onDismiss: () -> Unit,
    onDone: (String) -> Unit,
    onSignIn: () -> Unit,
) {
    var name by remember(channel.id) { mutableStateOf(channel.name) }
    var busy by remember(channel.id) { mutableStateOf(false) }
    var error by remember(channel.id) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Rename channel") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(100); error = null },
                    label = { Text("Name") },
                    singleLine = true,
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "Only PostDelegate shows this name. The account keeps its name on ${providerTitle(channel.provider)}.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && name.isNotBlank() && name.trim() != channel.name,
                onClick = {
                    busy = true
                    error = null
                    scope.launch {
                        val ok = channelRequest(onSignIn, { error = it }, "Couldn't rename the channel. Try again.") {
                            api.put(channelPath(channel.id, "custom-name"), nameBody(name.trim()))
                        }
                        busy = false
                        if (ok) onDone("Channel renamed.")
                    }
                },
            ) { Text(if (busy) "Saving…" else "Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") } },
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CustomerDialog(
    api: PostDelegateApi,
    channel: ConnectedChannel,
    onDismiss: () -> Unit,
    onDone: (String) -> Unit,
    onSignIn: () -> Unit,
) {
    var customer by remember(channel.id) { mutableStateOf(channel.customer.orEmpty()) }
    var customers by remember(channel.id) { mutableStateOf<List<String>>(emptyList()) }
    var busy by remember(channel.id) { mutableStateOf(false) }
    var error by remember(channel.id) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(channel.id) {
        // the names are suggestions; a new name creates the customer
        channelRequest(onSignIn, {}, "") {
            val values = api.getArray("/integrations/customers")
            customers = (0 until values.length())
                .mapNotNull { values.optJSONObject(it)?.optString("name")?.trim()?.takeIf(String::isNotEmpty) }
                .distinct().sorted()
        }
    }

    fun save(name: String, done: String) {
        busy = true
        error = null
        scope.launch {
            val ok = channelRequest(onSignIn, { error = it }, "Couldn't update the customer. Try again.") {
                api.put(channelPath(channel.id, "customer-name"), nameBody(name))
            }
            busy = false
            if (ok) onDone(done)
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Move or add to customer") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "Group ${channel.name} under a customer. Type a new name to create one.",
                    style = MaterialTheme.typography.bodyMedium,
                )
                OutlinedTextField(
                    value = customer,
                    onValueChange = { customer = it.take(100); error = null },
                    label = { Text("Customer") },
                    singleLine = true,
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth(),
                )
                val matches = customers.filter { it.contains(customer.trim(), ignoreCase = true) && it != customer.trim() }.take(8)
                if (matches.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        matches.forEach { name ->
                            SuggestionChip(onClick = { customer = name }, label = { Text(name) }, enabled = !busy)
                        }
                    }
                }
                if (channel.customer != null) {
                    OutlinedButton(onClick = { save("", "${channel.name} was removed from ${channel.customer}.") }, enabled = !busy) {
                        Text("Remove from customer")
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && customer.isNotBlank() && customer.trim() != channel.customer,
                onClick = { save(customer.trim(), "Customer updated.") },
            ) { Text(if (busy) "Saving…" else "Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") } },
    )
}

@Composable
private fun TimeSlotsDialog(
    api: PostDelegateApi,
    channel: ConnectedChannel,
    zone: ZoneId,
    onDismiss: () -> Unit,
    onDone: (String) -> Unit,
    onSignIn: () -> Unit,
) {
    val context = LocalContext.current
    val offset = remember(zone) { zone.rules.getOffset(Instant.now()).totalSeconds / 60 }
    // the saved values stay as they are; a new slot is added in UTC minutes
    var times by remember(channel.id) { mutableStateOf(channel.times) }
    var busy by remember(channel.id) { mutableStateOf(false) }
    var error by remember(channel.id) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val slots = times.withIndex().sortedBy { localSlot(it.value, offset) }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Time slots") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "The times PostDelegate suggests for ${channel.name}, in ${zone.id}.",
                    style = MaterialTheme.typography.bodyMedium,
                )
                if (slots.isEmpty()) {
                    Text("No time slots yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                slots.forEach { (index, time) ->
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(slotLabel(localSlot(time, offset)), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                        IconButton(
                            onClick = { times = times.filterIndexed { position, _ -> position != index } },
                            enabled = !busy,
                        ) { Icon(Icons.Filled.Close, contentDescription = "Remove ${slotLabel(localSlot(time, offset))}") }
                    }
                }
                OutlinedButton(
                    enabled = !busy,
                    onClick = {
                        TimePickerDialog(context, { _, hour, minute ->
                            val added = utcSlot(hour * 60 + minute, offset)
                            if (times.none { Math.floorMod(it, 24 * 60) == added }) times = times + added
                        }, 9, 0, android.text.format.DateFormat.is24HourFormat(context)).show()
                    },
                ) { Text("Add time slot") }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && times != channel.times,
                onClick = {
                    busy = true
                    error = null
                    scope.launch {
                        val ok = channelRequest(onSignIn, { error = it }, "Couldn't save the time slots. Try again.") {
                            api.postValue(channelPath(channel.id, "time"), timeSlotsBody(times))
                        }
                        busy = false
                        if (ok) onDone("Time slots saved.")
                    }
                },
            ) { Text(if (busy) "Saving…" else "Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") } },
    )
}

@Composable
private fun PreferencesDialog(
    api: PostDelegateApi,
    channel: ConnectedChannel,
    onDismiss: () -> Unit,
    onDone: (String) -> Unit,
    onSignIn: () -> Unit,
) {
    val preferences = remember(channel.id, channel.preferences) { channelPreferences(channel.preferences) }
    var changes by remember(channel.id) { mutableStateOf(emptyMap<Int, Boolean>()) }
    var busy by remember(channel.id) { mutableStateOf(false) }
    var error by remember(channel.id) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Preferences") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                preferences.forEach { preference ->
                    val on = changes[preference.index] ?: preference.on
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(preference.title, Modifier.weight(1f))
                        Switch(
                            checked = on,
                            enabled = !busy,
                            onCheckedChange = { changes = changes + (preference.index to it) },
                        )
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && changes.isNotEmpty(),
                onClick = {
                    busy = true
                    error = null
                    scope.launch {
                        val ok = channelRequest(onSignIn, { error = it }, "Couldn't save the preferences. Try again.") {
                            api.postValue(channelPath(channel.id, "settings"), preferencesBody(channel.preferences, changes))
                        }
                        busy = false
                        if (ok) onDone("Preferences saved.")
                    }
                },
            ) { Text(if (busy) "Saving…" else "Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") } },
    )
}
