package com.postdelegate.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.filled.AccountBox
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private data class AccountItem(val id: String, val name: String)

@Composable
internal fun AccountScreen(
    api: PostDelegateApi,
    identity: JSONObject,
    onWorkspaceChanged: () -> Unit,
    onOpen: (WorkspaceDestination) -> Unit,
    onSignOut: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val currentWorkspace = identity.optString("orgId")
    val email = identity.optString("email").takeUnless { it == "null" }.orEmpty()
    val name = listOf(identity.optString("name"), identity.optString("lastName"))
        .filter { it.isNotBlank() && it != "null" }.joinToString(" ")
    val workspaceRole = when (identity.optString("role")) {
        "SUPERADMIN" -> "Workspace owner"
        "ADMIN" -> "Workspace admin"
        "USER" -> "Workspace member"
        else -> null
    }
    var workspaces by remember { mutableStateOf<List<AccountItem>?>(null) }
    var members by remember { mutableStateOf<List<AccountItem>?>(null) }
    var reporting by remember { mutableStateOf<AccountItem?>(null) }
    var deletion by remember { mutableStateOf<JSONObject?>(null) }
    var pending by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }

    fun perform(work: suspend () -> Unit) {
        pending = true
        failure = null
        scope.launch {
            try {
                work()
            } catch (error: CancellationException) {
                throw error
            } catch (error: ApiException) {
                if (error.status == 401) onSignOut() else failure = error.message
            } finally {
                pending = false
            }
        }
    }

    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxSize()) {
        Text(
            "Account",
            Modifier.padding(horizontal = 20.dp, vertical = 16.dp).semantics { heading() },
            style = MaterialTheme.typography.headlineMedium,
        )
        if (pending) {
            LinearProgressIndicator(Modifier.fillMaxWidth(), color = colors.secondary)
        }
        Column(
            modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())
                .padding(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp),
        ) {
            AccountSummary(name, email, workspaceRole)
            failure?.let { message ->
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    color = colors.errorContainer,
                    contentColor = colors.onErrorContainer,
                ) {
                    Text(message, Modifier.padding(14.dp), style = MaterialTheme.typography.bodyMedium)
                }
            }
            AccountSection("Workspace") {
                AccountAction("Publishing analytics", Icons.Filled.DateRange, enabled = !pending) {
                    onOpen(WorkspaceDestination.Analytics)
                }
                HorizontalDivider()
                AccountAction(
                    "Notifications", Icons.Filled.Notifications, enabled = !pending,
                ) { onOpen(WorkspaceDestination.Notifications) }
                HorizontalDivider()
                AccountAction("Comments", Icons.Filled.Email, enabled = !pending) {
                    onOpen(WorkspaceDestination.Comments)
                }
                HorizontalDivider()
                AccountAction("Switch workspace", Icons.Filled.AccountBox, enabled = !pending) {
                    perform { workspaces = parseAccountItems(api.getArray("/user/organizations"), "Workspace") }
                }
                HorizontalDivider()
                AccountAction("Report a workspace member", Icons.Filled.Warning, enabled = !pending) {
                    perform {
                        val data = api.get("/content-reports/members").optJSONArray("members")
                        members = parseAccountItems(data, "Workspace member")
                    }
                }
            }
            AccountSection("Privacy and account") {
                AccountAction("Privacy policy", Icons.Filled.Lock) { openPostDelegatePage(context, "/legal/privacy/") }
                HorizontalDivider()
                AccountAction("Terms", Icons.Filled.Info) { openPostDelegatePage(context, "/legal/terms/") }
                HorizontalDivider()
                AccountAction("Sign out", Icons.AutoMirrored.Filled.ExitToApp, enabled = !pending, onClick = onSignOut)
            }
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                color = colors.surfaceContainerLow,
                border = BorderStroke(1.dp, colors.outlineVariant),
            ) {
                AccountAction("Delete account", Icons.Filled.Delete, enabled = !pending, destructive = true) {
                    perform { deletion = api.get("/user/delete-account-info") }
                }
            }
        }
    }

    workspaces?.let { choices ->
        AccountListDialog(
            "Switch workspace", choices, "No other workspaces are available.", { workspaces = null },
            currentId = currentWorkspace,
        ) { choice ->
            workspaces = null
            if (choice.id != currentWorkspace) {
                api.selectWorkspace(choice.id)
                onWorkspaceChanged()
            }
        }
    }
    members?.let { choices ->
        AccountListDialog("Report a workspace member", choices, "There are no other members in this workspace.", { members = null }) {
            members = null
            reporting = it
        }
    }
    reporting?.let { member ->
        NativeContentReportDialog(api, "USER", member.id, onSignOut) { reporting = null }
    }
    deletion?.let { info ->
        val hasSharedWorkspace = (info.optJSONArray("sharedWorkspaces")?.length() ?: 0) > 0
        AlertDialog(
            onDismissRequest = { if (!pending) deletion = null },
            title = { Text(if (hasSharedWorkspace) "Transfer workspace ownership first" else "Delete your account?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        when {
                            hasSharedWorkspace -> "Other members use a workspace you own. Assign another owner before deleting your account."
                            info.optBoolean("hasSubscription") -> "Your account and your owned workspaces will be deleted, and your subscription will be cancelled. This is permanent."
                            else -> "Your account and your owned workspaces will be deleted. This is permanent."
                        },
                    )
                    failure?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                if (hasSharedWorkspace) {
                    TextButton(onClick = { deletion = null }) { Text("Done") }
                } else {
                    TextButton(
                        enabled = !pending,
                        onClick = {
                            perform {
                                api.post("/user/delete-account", JSONObject())
                                deletion = null
                                onSignOut()
                            }
                        },
                    ) { Text(if (pending) "Deleting…" else "Delete account", color = MaterialTheme.colorScheme.error) }
                }
            },
            dismissButton = {
                if (!hasSharedWorkspace) TextButton(enabled = !pending, onClick = { deletion = null }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun AccountSummary(name: String, email: String, workspaceRole: String?) {
    val colors = MaterialTheme.colorScheme
    val initials = name.split(' ').filter { it.isNotBlank() }.take(2)
        .joinToString("") { it.take(1) }.ifBlank { email.take(1) }.uppercase()
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = colors.surfaceContainer,
        border = BorderStroke(1.dp, colors.outlineVariant),
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Surface(
                modifier = Modifier.size(52.dp).clearAndSetSemantics {},
                shape = CircleShape,
                color = colors.secondaryContainer,
                contentColor = colors.onSecondaryContainer,
            ) {
                Box(contentAlignment = Alignment.Center) {
                    if (initials.isBlank()) Icon(Icons.Filled.AccountBox, contentDescription = null)
                    else Text(initials, style = MaterialTheme.typography.titleLarge)
                }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(name.ifBlank { email.ifBlank { "Your account" } }, style = MaterialTheme.typography.titleLarge)
                if (name.isNotBlank() && email.isNotBlank()) {
                    Text(email, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
                }
                workspaceRole?.let {
                    Text(it, style = MaterialTheme.typography.labelMedium, color = colors.secondary)
                }
            }
        }
    }
}

@Composable
private fun AccountSection(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            title,
            Modifier.padding(horizontal = 4.dp).semantics { heading() },
            style = MaterialTheme.typography.titleMedium,
        )
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            color = MaterialTheme.colorScheme.surfaceContainerLow,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        ) {
            Column { content() }
        }
    }
}

@Composable
private fun AccountAction(
    title: String,
    icon: ImageVector,
    enabled: Boolean = true,
    destructive: Boolean = false,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val labelColor = if (destructive) colors.error else colors.onSurface
    val iconColor = if (destructive) colors.error else colors.secondary
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            icon, contentDescription = null,
            tint = iconColor.copy(alpha = if (enabled) 1f else 0.38f),
            modifier = Modifier.size(20.dp),
        )
        Text(
            title,
            Modifier.weight(1f),
            color = labelColor.copy(alpha = if (enabled) 1f else 0.38f),
            style = MaterialTheme.typography.bodyLarge,
        )
        Icon(
            Icons.AutoMirrored.Filled.ArrowForward,
            contentDescription = null,
            tint = colors.onSurfaceVariant.copy(alpha = if (enabled) 0.75f else 0.38f),
            modifier = Modifier.size(16.dp),
        )
    }
}

@Composable
private fun AccountListDialog(
    title: String,
    items: List<AccountItem>,
    emptyMessage: String,
    onDismiss: () -> Unit,
    currentId: String? = null,
    onChoose: (AccountItem) -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            if (items.isEmpty()) {
                Text(emptyMessage)
            } else {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    items.forEachIndexed { index, item ->
                        if (index > 0) HorizontalDivider()
                        Row(
                            modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp)
                                .clickable(role = Role.Button) { onChoose(item) }
                                .padding(horizontal = 6.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(item.name, style = MaterialTheme.typography.bodyLarge)
                                if (item.id == currentId) {
                                    Text(
                                        "Current workspace",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MaterialTheme.colorScheme.secondary,
                                    )
                                }
                            }
                            if (item.id == currentId) {
                                Icon(
                                    Icons.Filled.Check, contentDescription = null,
                                    tint = MaterialTheme.colorScheme.secondary,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close") } },
    )
}

private fun parseAccountItems(array: JSONArray?, fallback: String): List<AccountItem> {
    if (array == null) return emptyList()
    return (0 until array.length()).mapNotNull { index ->
        val item = array.optJSONObject(index) ?: return@mapNotNull null
        val id = item.optString("id").takeIf { it.matches(Regex("[A-Za-z0-9_-]{1,128}")) } ?: return@mapNotNull null
        AccountItem(id, item.optString("name").takeUnless { it.isBlank() || it == "null" } ?: fallback)
    }
}
