package com.postdelegate.app

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject

private enum class ReportReason(val label: String) {
    ABUSE("Abuse or harassment"),
    UNSAFE("Unsafe content"),
    SPAM("Spam or scams"),
    PRIVACY("Privacy concern"),
    OTHER("Something else"),
}

@Composable
internal fun NativeContentReportDialog(
    api: PostDelegateApi,
    targetType: String,
    targetId: String,
    onSignIn: () -> Unit,
    onDismiss: () -> Unit,
) {
    var reason by remember(targetId) { mutableStateOf<ReportReason?>(null) }
    var details by remember(targetId) { mutableStateOf("") }
    var pending by remember(targetId) { mutableStateOf(false) }
    var submitted by remember(targetId) { mutableStateOf(false) }
    var error by remember(targetId) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val item = when (targetType) {
        "POST" -> "post"
        "MEDIA" -> "media"
        else -> "content"
    }
    AlertDialog(
        onDismissRequest = { if (!pending) onDismiss() },
        title = { Text(if (submitted) "Report sent" else "Report $item") },
        text = {
            if (submitted) {
                Text("The PostDelegate team will review your report.")
            } else {
                Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                    Text("Choose a reason for reporting this $item.")
                    Column(Modifier.selectableGroup()) {
                        ReportReason.entries.forEach { option ->
                            Row(
                                Modifier.fillMaxWidth().selectable(
                                    selected = reason == option,
                                    enabled = !pending,
                                    onClick = { reason = option },
                                    role = Role.RadioButton,
                                ).heightIn(min = 48.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                RadioButton(selected = reason == option, onClick = null, enabled = !pending)
                                Text(option.label, Modifier.padding(start = 12.dp))
                            }
                        }
                    }
                    OutlinedTextField(
                        value = details,
                        onValueChange = { details = it.take(1000) },
                        label = { Text("Details (optional)") },
                        enabled = !pending,
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                        minLines = 2,
                        maxLines = 4,
                    )
                    error?.let { Text(it, Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.error) }
                }
            }
        },
        confirmButton = {
            if (submitted) {
                TextButton(onClick = onDismiss) { Text("Done") }
            } else {
                TextButton(
                    enabled = reason != null && !pending,
                    onClick = {
                        val selected = reason ?: return@TextButton
                        pending = true
                        error = null
                        scope.launch {
                            try {
                                val body = JSONObject()
                                    .put("targetType", targetType)
                                    .put("targetId", targetId)
                                    .put("reason", selected.name)
                                if (details.isNotBlank()) body.put("details", details.trim())
                                api.post("/content-reports", body)
                                details = ""
                                submitted = true
                            } catch (exception: CancellationException) {
                                throw exception
                            } catch (exception: ApiException) {
                                when (exception.status) {
                                    401 -> { onDismiss(); onSignIn() }
                                    404 -> error = "This $item is no longer available."
                                    429 -> error = "Too many reports. Wait a few minutes and try again."
                                    else -> error = "Could not send your report. Try again."
                                }
                            } catch (_: Exception) {
                                error = "Could not send your report. Try again."
                            } finally {
                                pending = false
                            }
                        }
                    },
                ) { Text(if (pending) "Sending…" else "Send report") }
            }
        },
        dismissButton = {
            if (!submitted) TextButton(onClick = onDismiss, enabled = !pending) { Text("Cancel") }
        },
    )
}
