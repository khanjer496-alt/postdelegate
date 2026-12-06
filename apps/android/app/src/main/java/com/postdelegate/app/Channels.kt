package com.postdelegate.app

import android.net.Uri
import android.util.Base64
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.URI
import java.time.ZonedDateTime

internal data class ConnectedChannel(
    val id: String,
    val provider: String,
    val name: String,
    val internalId: String,
    val state: String,
    val planLocked: Boolean,
    val picture: String? = null,
    // false while the optional permission replies need is not granted
    val repliesAvailable: Boolean = true,
) {
    val usableInDraft: Boolean get() = state == "ready" || state == "reconnect"
    val ready: Boolean get() = state == "ready"
    val stateLabel: String get() = when (state) {
        "ready" -> "Connected"
        "reconnect" -> "Reconnect required"
        "incomplete" -> "Connection incomplete"
        "off" -> if (planLocked) "Off · plan limit" else "Off"
        "removed" -> "Removed"
        else -> "Unavailable"
    }
}

internal suspend fun PostDelegateApi.connectedChannels(): List<ConnectedChannel> {
    val values = get("/integrations/list").getJSONArray("integrations")
    return buildList {
        for (index in 0 until values.length()) {
            val value = values.getJSONObject(index)
            val provider = value.getString("identifier")
            val state = value.optString("state").ifBlank {
                when {
                    value.optBoolean("disabled") -> "off"
                    value.optBoolean("inBetweenSteps") -> "incomplete"
                    value.optBoolean("refreshNeeded") -> "reconnect"
                    else -> "ready"
                }
            }
            if (state == "removed") continue
            add(
                ConnectedChannel(
                    id = value.getString("id"),
                    provider = provider,
                    name = value.optString("name").ifBlank { providerTitle(provider) },
                    internalId = value.optString("internalId"),
                    state = state,
                    planLocked = value.optBoolean("planLocked") ||
                        value.optString("disabledReason") == "PLAN_LIMIT",
                    picture = value.optString("picture").takeUnless {
                        it.isBlank() || it == "null" || it == "/no-picture.jpg"
                    },
                    repliesAvailable = value.optBoolean("commentsAvailable", true),
                ),
            )
        }
    }
}

@Composable
internal fun ChannelsScreen(api: PostDelegateApi, onSignIn: () -> Unit) {
    var channels by remember(api) { mutableStateOf<List<ConnectedChannel>?>(null) }
    var blueskyAvailable by remember(api) { mutableStateOf(false) }
    var catalogError by remember(api) { mutableStateOf(false) }
    var loading by remember(api) { mutableStateOf(true) }
    var error by remember(api) { mutableStateOf(false) }
    var refresh by remember(api) { mutableIntStateOf(0) }
    var connect by remember(api) { mutableStateOf(false) }
    var reconnectChannel by remember(api) { mutableStateOf<ConnectedChannel?>(null) }
    var notice by remember(api) { mutableStateOf<String?>(null) }

    LaunchedEffect(api, refresh) {
        loading = true
        error = false
        catalogError = false
        try {
            channels = api.connectedChannels()
            val entries = api.get("/integrations/available").getJSONArray("social")
            blueskyAvailable = (0 until entries.length()).any { index ->
                entries.getJSONObject(index).optString("identifier") == "bluesky"
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            if (failure is ApiException && failure.status == 401) {
                onSignIn()
            } else if (channels == null) {
                error = true
            } else {
                catalogError = true
            }
        } finally {
            loading = false
        }
    }

    Column(
        modifier = Modifier.fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Channels", style = MaterialTheme.typography.headlineMedium)
                Text(
                    "Manage the accounts you publish to.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            IconButton(onClick = { refresh++ }, enabled = !loading) {
                Icon(Icons.Filled.Refresh, contentDescription = "Refresh channels")
            }
        }
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (error) {
            Text("Couldn't load channels. Try refreshing.", color = MaterialTheme.colorScheme.error)
        }
        if (catalogError) {
            Text("Couldn't check which channels can be added. Try refreshing.", color = MaterialTheme.colorScheme.error)
        }
        notice?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        channels?.let { accounts ->
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("Workspace accounts", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    Text(accounts.size.toString(), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    if (accounts.isEmpty()) {
                        Text(
                            "Connect an account to draft and schedule posts.",
                            Modifier.padding(16.dp),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else {
                        Column {
                            accounts.forEachIndexed { index, channel ->
                                if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                ConnectedChannelRow(channel) { reconnectChannel = channel }
                            }
                        }
                    }
                }
            }
        }
        if (blueskyAvailable) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Add a channel", style = MaterialTheme.typography.titleMedium)
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(12.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        ProviderLogo("bluesky", size = 40.dp)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Bluesky", style = MaterialTheme.typography.titleSmall)
                            Text(
                                "Use a Bluesky app password.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Button(onClick = { connect = true }, enabled = !loading) { Text("Connect") }
                    }
                }
            }
        }
    }

    if (connect || reconnectChannel != null) {
        BlueskyConnectDialog(
            api = api,
            channel = reconnectChannel,
            onDismiss = {
                connect = false
                reconnectChannel = null
            },
            onConnected = {
                connect = false
                reconnectChannel = null
                notice = "Bluesky channel connected."
                refresh++
            },
            onSignIn = onSignIn,
        )
    }
}

@Composable
private fun ConnectedChannelRow(channel: ConnectedChannel, onReconnect: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        ChannelAvatar(channel.provider, channel.name, channel.picture, size = 40.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            val platform = providerTitle(channel.provider)
            Text(
                channel.name,
                style = MaterialTheme.typography.titleSmall,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            val statusColor = when (channel.state) {
                "ready" -> MaterialTheme.colorScheme.primary
                "reconnect", "incomplete" -> MaterialTheme.colorScheme.tertiary
                else -> MaterialTheme.colorScheme.onSurfaceVariant
            }
            Text(
                (if (channel.name.equals(platform, ignoreCase = true)) "" else "$platform · ") + channel.stateLabel,
                style = MaterialTheme.typography.bodySmall,
                color = statusColor,
            )
        }
        if (channel.provider == "bluesky" && channel.state == "reconnect" && channel.internalId.isNotBlank()) {
            TextButton(onClick = onReconnect) { Text("Reconnect") }
        }
    }
}

@Composable
private fun BlueskyConnectDialog(
    api: PostDelegateApi,
    channel: ConnectedChannel?,
    onDismiss: () -> Unit,
    onConnected: () -> Unit,
    onSignIn: () -> Unit,
) {
    var handle by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var service by remember { mutableStateOf("https://bsky.social") }
    var connecting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    AlertDialog(
        onDismissRequest = { if (!connecting) onDismiss() },
        title = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                ProviderLogo("bluesky", size = 32.dp)
                Text(if (channel == null) "Connect Bluesky" else "Reconnect Bluesky")
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
                Text("Use an app password from your Bluesky settings.")
                OutlinedTextField(
                    value = handle,
                    onValueChange = { handle = it },
                    label = { Text("Handle or email") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    enabled = !connecting,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("App password") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    enabled = !connecting,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    visualTransformation = PasswordVisualTransformation(),
                )
                OutlinedTextField(
                    value = service,
                    onValueChange = { service = it },
                    label = { Text("Service address") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    enabled = !connecting,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                )
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(
                enabled = !connecting && handle.isNotBlank() && password.isNotBlank(),
                onClick = {
                    val address = runCatching { URI(service.trim()) }.getOrNull()
                    if (address == null || address.scheme != "https" || address.host == null || address.userInfo != null || address.fragment != null) {
                        error = "Enter a public HTTPS service address."
                        return@Button
                    }
                    connecting = true
                    error = null
                    scope.launch {
                        try {
                            val reconnect = channel?.internalId?.let { "?refresh=${Uri.encode(it)}" }.orEmpty()
                            val started = api.get("/integrations/social/bluesky$reconnect")
                            val state = started.optString("url")
                            if (!state.matches(Regex("[A-Za-z0-9_-]{6,80}"))) {
                                error = "Couldn't start the Bluesky connection."
                                return@launch
                            }
                            val credentials = JSONObject()
                                .put("service", address.toString())
                                .put("identifier", handle.trim())
                                .put("password", password)
                            val code = Base64.encodeToString(credentials.toString().toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                            val result = api.post(
                                "/integrations/social-connect/bluesky",
                                JSONObject()
                                    .put("state", state)
                                    .put("code", code)
                                    .put("timezone", (ZonedDateTime.now().offset.totalSeconds / 60).toString()),
                            )
                            if (!result.isNull("id") && result.optString("id").isNotBlank()) {
                                password = ""
                                onConnected()
                            } else {
                                error = "Bluesky did not confirm the connection. Check your workspace channels."
                            }
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (failure: Exception) {
                            when ((failure as? ApiException)?.status) {
                                401 -> onSignIn()
                                402 -> error = "Your workspace has reached its channel limit."
                                403 -> error = "This workspace couldn't start the connection. Try opening a new connection."
                                else -> error = "Couldn't connect. Check the handle, app password and service address."
                            }
                        } finally {
                            connecting = false
                        }
                    }
                },
            ) { Text(if (connecting) "Connecting…" else "Connect") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !connecting) { Text("Cancel") }
        },
    )
}
