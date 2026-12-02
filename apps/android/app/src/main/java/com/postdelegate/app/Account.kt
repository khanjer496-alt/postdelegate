package com.postdelegate.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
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
    val email = identity.optString("email")
    val name = listOf(identity.optString("name"), identity.optString("lastName"))
        .filter { it.isNotBlank() && it != "null" }.joinToString(" ")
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

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text("Account", Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium)
        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(name.ifBlank { email }, style = MaterialTheme.typography.titleLarge)
                if (name.isNotBlank() && email.isNotBlank()) {
                    Text(email, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        Text("Workspace", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge)
        TextButton(enabled = !pending, onClick = { onOpen(WorkspaceDestination.Analytics) }) { Text("Publishing analytics") }
        TextButton(enabled = !pending, onClick = { onOpen(WorkspaceDestination.Notifications) }) { Text("Notifications") }
        TextButton(
            enabled = !pending,
            onClick = { perform { workspaces = parseAccountItems(api.getArray("/user/organizations"), "Workspace") } },
        ) { Text("Switch workspace") }
        TextButton(
            enabled = !pending,
            onClick = {
                perform {
                    val data = api.get("/content-reports/members").optJSONArray("members")
                    members = parseAccountItems(data, "Workspace member")
                }
            },
        ) { Text("Report a workspace member") }
        HorizontalDivider()
        Text("Privacy and account", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge)
        Row {
            TextButton(onClick = { openPostDelegatePage(context, "/legal/privacy/") }) { Text("Privacy policy") }
            TextButton(onClick = { openPostDelegatePage(context, "/legal/terms/") }) { Text("Terms") }
        }
        OutlinedButton(onClick = onSignOut, enabled = !pending) { Text("Sign out") }
        TextButton(enabled = !pending, onClick = { perform { deletion = api.get("/user/delete-account-info") } }) {
            Text("Delete account", color = MaterialTheme.colorScheme.error)
        }
        if (pending) Text("Please wait…", color = MaterialTheme.colorScheme.onSurfaceVariant)
        failure?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    }

    workspaces?.let { choices ->
        AccountListDialog("Switch workspace", choices, "No other workspaces are available.", { workspaces = null }) { choice ->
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
private fun AccountListDialog(
    title: String,
    items: List<AccountItem>,
    emptyMessage: String,
    onDismiss: () -> Unit,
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
                    items.forEach { item ->
                        TextButton(onClick = { onChoose(item) }, modifier = Modifier.fillMaxWidth()) {
                            Text(item.name)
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
