package com.postdelegate.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.util.Base64
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId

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
    // the name the network gave it, before a rename in PostDelegate
    val originalName: String = name,
    val customer: String? = null,
    // its time slots, minutes after midnight UTC
    val times: List<Int> = emptyList(),
    // the credentials its network reconnects with, when they are typed
    val fields: List<ConnectField> = emptyList(),
    // the network's on/off preferences (additionalSettings), as saved
    val preferences: String = "[]",
    // what deleting it does on the network's side, when the network says
    val deletionNotice: String? = null,
    val messagingOnly: Boolean = false,
) {
    val usableInDraft: Boolean get() = !messagingOnly && (state == "ready" || state == "reconnect")
    val ready: Boolean get() = !messagingOnly && state == "ready"
    val stateLabel: String get() = when (state) {
        "ready" -> "Connected"
        "reconnect" -> "Reconnect required"
        "incomplete" -> "Connection incomplete"
        "off" -> if (planLocked) "Off · plan limit" else "Off"
        "removed" -> "Removed"
        else -> "Unavailable"
    }
}

internal suspend fun PostDelegateApi.connectedChannels(): List<ConnectedChannel> =
    parseConnectedChannels(get("/integrations/list"))

internal fun parseConnectedChannels(response: JSONObject): List<ConnectedChannel> {
    val values = response.getJSONArray("integrations")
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
            val name = value.optString("name").ifBlank { providerTitle(provider) }
            val times = value.optJSONArray("time")
            add(
                ConnectedChannel(
                    id = value.getString("id"),
                    provider = provider,
                    name = name,
                    internalId = value.optString("internalId"),
                    state = state,
                    planLocked = value.optBoolean("planLocked") ||
                        value.optString("disabledReason") == "PLAN_LIMIT",
                    picture = value.optString("picture").takeUnless {
                        it.isBlank() || it == "null" || it == "/no-picture.jpg"
                    },
                    messagingOnly = value.optBoolean("messagingOnly", false),
                    repliesAvailable = value.optBoolean("commentsAvailable", true),
                    originalName = value.optString("originalName").takeUnless { it.isBlank() || it == "null" } ?: name,
                    customer = value.optJSONObject("customer")?.optString("name")?.trim()?.takeIf(String::isNotEmpty),
                    times = if (times == null) emptyList() else (0 until times.length()).mapNotNull { slot ->
                        (times.optJSONObject(slot)?.opt("time") as? Number)?.toInt()
                    },
                    fields = ConnectField.list(value.optJSONArray("customFields")),
                    preferences = value.optString("additionalSettings").takeUnless { it.isBlank() || it == "null" } ?: "[]",
                    deletionNotice = value.optString("dataDeletionNotice").trim().takeUnless { it.isEmpty() || it == "null" },
                ),
            )
        }
    }
}

// What the person asked to connect: a network to add, or the channel to
// reconnect with its network
internal data class ConnectRequest(val network: ConnectableNetwork, val channel: ConnectedChannel? = null)

@Composable
internal fun ChannelsScreen(
    api: PostDelegateApi,
    zone: ZoneId,
    reload: Int,
    returned: ConnectReturn?,
    onReturnShown: () -> Unit,
    onSignIn: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var channels by remember(api) { mutableStateOf<List<ConnectedChannel>?>(null) }
    var networks by remember(api) { mutableStateOf<List<ConnectableNetwork>>(emptyList()) }
    var catalogError by remember(api) { mutableStateOf(false) }
    var loading by remember(api) { mutableStateOf(true) }
    var error by remember(api) { mutableStateOf(false) }
    var refresh by remember(api) { mutableIntStateOf(0) }
    var connect by remember(api) { mutableStateOf<ConnectRequest?>(null) }
    var action by remember(api) { mutableStateOf<Pair<ConnectedChannel, ChannelAction>?>(null) }
    var notice by remember(api) { mutableStateOf<String?>(null) }
    var noticeIsError by remember(api) { mutableStateOf(false) }
    var pending by remember(api) { mutableStateOf<PendingConnect?>(null) }
    // the browser was opened for a connect; the list is read again on return
    var leftForBrowser by remember(api) { mutableStateOf(false) }

    LaunchedEffect(api, refresh, reload) {
        loading = true
        error = false
        catalogError = false
        try {
            pending = api.pendingChannelConnect()
            channels = api.connectedChannels()
            networks = ConnectableNetwork.list(api.get("/integrations/available"))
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

    LaunchedEffect(returned) {
        val result = returned ?: return@LaunchedEffect
        notice = result.message
        noticeIsError = result.matched && !result.success
        onReturnShown()
    }

    LifecycleResumeEffect(api) {
        if (leftForBrowser) {
            leftForBrowser = false
            refresh++
        }
        onPauseOrDispose { }
    }

    fun done(message: String) {
        notice = message
        noticeIsError = false
        connect = null
        action = null
        refresh++
    }

    fun choose(channel: ConnectedChannel, picked: ChannelAction) {
        notice = null
        when (picked) {
            ChannelAction.Reconnect, ChannelAction.UpdateCredentials ->
                connect = ConnectRequest(ConnectableNetwork.forChannel(channel, networks), channel)
            else -> action = channel to picked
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
        pending?.let { waiting ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.secondaryContainer,
                contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        if (waiting.refresh != null) "Reconnecting ${waiting.name}" else "Connecting ${waiting.name}",
                        style = MaterialTheme.typography.titleSmall,
                    )
                    Text(
                        "Finish in your browser, then return to PostDelegate. The list below refreshes when you come back.",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    TextButton(
                        modifier = Modifier.align(Alignment.End),
                        onClick = {
                            scope.launch {
                                api.cancelChannelConnect()
                                pending = null
                            }
                        },
                    ) { Text("Dismiss") }
                }
            }
        }
        notice?.let {
            Text(it, color = if (noticeIsError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
        }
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
                                key(channel.id) {
                                    if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                    ConnectedChannelRow(channel, enabled = !loading) { choose(channel, it) }
                                }
                            }
                        }
                    }
                }
            }
        }
        if (networks.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Add a channel", style = MaterialTheme.typography.titleMedium)
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    Column {
                        networks.forEachIndexed { index, network ->
                            key(network.identifier) {
                                if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                NetworkRow(network, enabled = !loading) {
                                    notice = null
                                    connect = ConnectRequest(network)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    connect?.let { request ->
        ChannelConnectDialog(
            api = api,
            request = request,
            zone = zone,
            onDismiss = { connect = null },
            onBrowserOpened = {
                connect = null
                leftForBrowser = true
                scope.launch { pending = api.pendingChannelConnect() }
            },
            onConnected = ::done,
            onSignIn = onSignIn,
        )
    }
    action?.let { (channel, picked) ->
        if (picked == ChannelAction.FinishOnWeb) {
            WebStepDialog(
                title = "Finish connecting ${channel.name}",
                text = "Pick the page or account for this channel in PostDelegate on the web, then refresh this list.",
                onDismiss = { action = null },
                onOpen = {
                    action = null
                    leftForBrowser = true
                    openPostDelegatePage(context, "/launches")
                },
            )
        } else {
            ChannelActionDialog(
                api = api,
                channel = channel,
                action = picked,
                zone = zone,
                onDismiss = { action = null },
                onDone = ::done,
                onSignIn = onSignIn,
            )
        }
    }
}

@Composable
private fun ConnectedChannelRow(channel: ConnectedChannel, enabled: Boolean, onAction: (ChannelAction) -> Unit) {
    var menu by remember(channel.id) { mutableStateOf(false) }
    val actions = remember(channel) { channelActions(channel) }
    Row(
        modifier = Modifier.fillMaxWidth().padding(start = 12.dp, top = 12.dp, bottom = 12.dp, end = 4.dp),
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
                listOfNotNull(
                    platform.takeUnless { channel.name.equals(it, ignoreCase = true) },
                    channel.customer,
                    channel.stateLabel,
                ).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = statusColor,
            )
        }
        // the step the channel is waiting for, one tap away
        val primary = when (channel.state) {
            "reconnect" -> actions.firstOrNull { it == ChannelAction.Reconnect || it == ChannelAction.UpdateCredentials }
            "incomplete" -> ChannelAction.FinishOnWeb
            else -> null
        }
        primary?.let { step ->
            TextButton(onClick = { onAction(step) }, enabled = enabled) {
                Text(if (step == ChannelAction.FinishOnWeb) "Finish" else "Reconnect")
            }
        }
        Box {
            IconButton(onClick = { menu = true }, enabled = enabled, modifier = Modifier.size(44.dp)) {
                Icon(Icons.Filled.MoreVert, "Actions for ${channel.name}", modifier = Modifier.size(20.dp))
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                actions.forEach { item ->
                    DropdownMenuItem(
                        text = {
                            Text(
                                item.label,
                                color = if (item == ChannelAction.Delete) MaterialTheme.colorScheme.error
                                else MaterialTheme.colorScheme.onSurface,
                            )
                        },
                        onClick = {
                            menu = false
                            onAction(item)
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun NetworkRow(network: ConnectableNetwork, enabled: Boolean, onConnect: () -> Unit) {
    Row(
        Modifier.fillMaxWidth()
            .clickable(enabled = enabled, role = Role.Button, onClick = onConnect)
            .padding(12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ProviderLogo(network.identifier, size = 40.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(network.name, style = MaterialTheme.typography.titleSmall)
            Text(
                when (network.method) {
                    ConnectMethod.Browser -> "Sign in with ${network.name} in your browser."
                    ConnectMethod.InstanceAddress -> "Sign in on your ${network.name} server in your browser."
                    ConnectMethod.Credentials -> "Enter your ${network.name} details."
                    ConnectMethod.WebOnly -> if (network.needsComputer) "Connect it on a computer."
                    else "Connect it in PostDelegate on the web."
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Text(
            "Connect",
            style = MaterialTheme.typography.labelLarge,
            color = if (enabled) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

// Connects a network or reconnects a channel, the way its network connects
// (see ConnectMethod). Used by the channel list and by the composer
@Composable
internal fun ChannelConnectDialog(
    api: PostDelegateApi,
    request: ConnectRequest,
    zone: ZoneId,
    onDismiss: () -> Unit,
    onBrowserOpened: () -> Unit,
    onConnected: (String) -> Unit,
    onSignIn: () -> Unit,
) {
    val network = request.network
    val channel = request.channel
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var values by remember(request) {
        mutableStateOf(network.fields.associate { it.key to it.defaultValue })
    }
    var address by remember(request) { mutableStateOf("") }
    var working by remember(request) { mutableStateOf(false) }
    var error by remember(request) { mutableStateOf<String?>(null) }
    val title = if (channel == null) "Connect ${network.name}" else "Reconnect ${channel.name}"

    if (network.method == ConnectMethod.WebOnly) {
        WebStepDialog(
            title = title,
            text = if (network.needsComputer) {
                "${network.name} connects through the PostDelegate browser extension, which runs on a computer. " +
                    "Connect it from PostDelegate on the web on your computer."
            } else {
                "${network.name} needs a step the app doesn't have. Connect it in PostDelegate on the web, " +
                    "then refresh your channels here."
            },
            onDismiss = onDismiss,
            onOpen = if (network.needsComputer) null else ({
                onDismiss()
                openPostDelegatePage(context, "/launches")
            }),
        )
        return
    }

    fun failed(failure: Exception, fallback: String) {
        if (failure is ApiException && failure.status == 401) return onSignIn()
        // the app's own reasons (status 0) are written for the person too
        error = if (failure is ApiException && failure.status == 0 && !failure.message.isNullOrBlank()) failure.message
        else requestMessage(failure, fallback)
    }

    fun openBrowser(externalUrl: String?) {
        working = true
        error = null
        scope.launch {
            try {
                val consent = api.beginChannelConnect(network.identifier, network.name, channel?.internalId, externalUrl)
                if (!openInBrowser(context, consent)) {
                    api.cancelChannelConnect()
                    error = "Install a browser to connect ${network.name}."
                    return@launch
                }
                onBrowserOpened()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                failed(failure, "Couldn't start the ${network.name} connection. Try again.")
            } finally {
                working = false
            }
        }
    }

    fun sendCredentials() {
        val invalid = network.fields.firstOrNull { !it.accepts(values[it.key].orEmpty().trim()) }
        if (invalid != null) {
            error = "Check ${invalid.label}."
            return
        }
        working = true
        error = null
        scope.launch {
            try {
                val state = credentialsState(api.get(connectStartPath(network.identifier, refresh = channel?.internalId)))
                    ?: throw ApiException(0, "Couldn't start the ${network.name} connection. Try again.")
                val code = Base64.encodeToString(
                    credentialsJson(network.fields, values).toString().toByteArray(Charsets.UTF_8),
                    Base64.NO_WRAP,
                )
                val offset = zone.rules.getOffset(Instant.now()).totalSeconds / 60
                val result = api.post(
                    "/integrations/social-connect/${network.identifier}",
                    credentialsConnectBody(state, code, offset),
                )
                if (result.isNull("id") || result.optString("id").isBlank()) {
                    error = "${network.name} didn't confirm the connection. Check your channels."
                    return@launch
                }
                values = emptyMap()
                onConnected(
                    when {
                        result.optBoolean("inBetweenSteps") && channel == null ->
                            "${network.name} is connected. Pick its page or account in PostDelegate on the web."
                        channel != null -> "${channel.name} reconnected."
                        else -> "${network.name} connected."
                    },
                )
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                failed(failure, "Couldn't connect. Check the details and try again.")
            } finally {
                working = false
            }
        }
    }

    AlertDialog(
        onDismissRequest = { if (!working) onDismiss() },
        title = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                ProviderLogo(network.identifier, size = 32.dp)
                Text(title)
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
                if (network.method == ConnectMethod.Credentials) {
                    network.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                    network.fields.forEach { field ->
                        OutlinedTextField(
                            value = values[field.key].orEmpty(),
                            onValueChange = { values = values + (field.key to it); error = null },
                            label = { Text(field.label) },
                            supportingText = field.hint?.let { hint -> { Text(hint) } },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true,
                            enabled = !working,
                            keyboardOptions = KeyboardOptions(
                                keyboardType = if (field.password) KeyboardType.Password else KeyboardType.Text,
                            ),
                            visualTransformation = if (field.password) PasswordVisualTransformation() else VisualTransformation.None,
                        )
                    }
                } else {
                    Text(
                        "PostDelegate opens ${network.name} in your browser. " +
                            (if (channel != null) "Sign in with the account of ${channel.name} and allow access. "
                            else "Sign in and allow access. ") +
                            "Then confirm the workspace, pick the page or account if asked, and return to PostDelegate.",
                    )
                    network.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                    if (network.method == ConnectMethod.InstanceAddress) {
                        OutlinedTextField(
                            value = address,
                            onValueChange = { address = it.take(300); error = null },
                            label = { Text("Server address") },
                            placeholder = { Text("https://example.social") },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true,
                            enabled = !working,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                        )
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(
                enabled = !working && when (network.method) {
                    ConnectMethod.Credentials -> network.fields.all { values[it.key].orEmpty().isNotBlank() }
                    ConnectMethod.InstanceAddress -> address.isNotBlank()
                    else -> true
                },
                onClick = {
                    when (network.method) {
                        ConnectMethod.Credentials -> sendCredentials()
                        ConnectMethod.InstanceAddress -> {
                            val server = instanceAddress(address)
                            if (server == null) error = "Enter the server's https address." else openBrowser(server)
                        }
                        else -> openBrowser(null)
                    }
                },
            ) {
                Text(
                    when {
                        working -> "Connecting…"
                        network.method == ConnectMethod.Credentials -> if (channel == null) "Connect" else "Reconnect"
                        else -> "Continue in browser"
                    },
                )
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !working) { Text("Cancel") }
        },
    )
}

@Composable
internal fun WebStepDialog(title: String, text: String, onDismiss: () -> Unit, onOpen: (() -> Unit)?) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Text(text) },
        confirmButton = {
            if (onOpen != null) {
                Button(onClick = onOpen) { Text("Open PostDelegate") }
            } else {
                Button(onClick = onDismiss) { Text("OK") }
            }
        },
        dismissButton = if (onOpen != null) ({ TextButton(onClick = onDismiss) { Text("Cancel") } }) else null,
    )
}

// The consent page opens in the person's browser, not in an app that claims
// the network's links: the page it returns to finishes the connect, and the
// browser hands the return link to PostDelegate
internal fun openInBrowser(context: Context, uri: Uri): Boolean {
    val view = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
    val probe = Intent(Intent.ACTION_VIEW, Uri.parse("https://www.example.com/")).addCategory(Intent.CATEGORY_BROWSABLE)
    val browser = runCatching {
        val manager = context.packageManager
        val browsers = manager.queryIntentActivities(probe, 0).map { it.activityInfo.packageName }
            .filter { it != context.packageName }.distinct()
        // the default browser, or any browser when none is set: a chooser
        // could offer the network's own app, which never returns to the web
        manager.resolveActivity(probe, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
            ?.takeIf { it in browsers } ?: browsers.firstOrNull()
    }.getOrNull()
    return try {
        context.startActivity(if (browser != null) Intent(view).setPackage(browser) else view)
        true
    } catch (_: ActivityNotFoundException) {
        try {
            context.startActivity(view)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }
}
