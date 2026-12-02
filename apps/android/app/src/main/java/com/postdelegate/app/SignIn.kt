package com.postdelegate.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@Composable
internal fun SignInScreen(
    api: PostDelegateApi,
    browserCallback: Uri?,
    clearBrowserCallback: () -> Unit,
    onSignedIn: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    val validEmail = android.util.Patterns.EMAIL_ADDRESS.matcher(email.trim()).matches()

    LaunchedEffect(browserCallback) {
        val callback = browserCallback ?: return@LaunchedEffect
        pending = true
        try {
            api.finishBrowserSignIn(callback)
            password = ""
            onSignedIn()
        } catch (failure: CancellationException) {
            throw failure
        } catch (failure: ApiException) {
            error = failure.message
        } finally {
            pending = false
            clearBrowserCallback()
        }
    }

    Box(Modifier.fillMaxSize().imePadding()) {
        Column(
            Modifier.align(Alignment.Center).widthIn(max = 436.dp).fillMaxWidth()
                .verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Image(
                painterResource(R.mipmap.ic_launcher),
                contentDescription = null,
                modifier = Modifier.size(68.dp),
            )
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Sign in to PostDelegate", Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium)
                Text("Open your calendar, media, and scheduled posts.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            OutlinedTextField(
                value = email,
                onValueChange = { email = it.take(254); error = null },
                label = { Text("Email") },
                singleLine = true,
                enabled = !pending,
                modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            )
            OutlinedTextField(
                value = password,
                onValueChange = { password = it; error = null },
                label = { Text("Password") },
                singleLine = true,
                enabled = !pending,
                modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                visualTransformation = PasswordVisualTransformation(),
            )
            error?.let { Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, color = MaterialTheme.colorScheme.error) }
            notice?.let { Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
            Button(
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                enabled = validEmail && password.length >= 3 && !pending,
                onClick = {
                    pending = true
                    error = null
                    notice = null
                    scope.launch {
                        try {
                            api.signIn(email.trim(), password)
                            password = ""
                            onSignedIn()
                        } catch (failure: CancellationException) {
                            throw failure
                        } catch (failure: ApiException) {
                            error = failure.message
                        } finally {
                            pending = false
                        }
                    }
                },
            ) { Text(if (pending) "Please wait…" else "Sign in") }
            OutlinedButton(
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                enabled = !pending,
                onClick = {
                    pending = true
                    error = null
                    notice = null
                    scope.launch {
                        try {
                            val url = api.beginBrowserSignIn()
                            context.startActivity(Intent(Intent.ACTION_VIEW, url))
                        } catch (failure: CancellationException) {
                            throw failure
                        } catch (failure: ActivityNotFoundException) {
                            error = "Install a browser to sign in with Google or another provider."
                        } catch (failure: ApiException) {
                            error = failure.message
                        } finally {
                            pending = false
                        }
                    }
                },
            ) { Text("Continue with Google or another provider") }
            TextButton(
                enabled = validEmail && !pending,
                onClick = {
                    pending = true
                    notice = null
                    error = null
                    scope.launch {
                        try {
                            api.forgotPassword(email.trim())
                            notice = "If this email uses a password, you’ll receive a reset link."
                        } catch (failure: CancellationException) {
                            throw failure
                        } catch (failure: ApiException) {
                            error = failure.message
                        } finally {
                            pending = false
                        }
                    }
                },
            ) { Text("Reset password") }
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(onClick = { openPostDelegatePage(context, "/legal/privacy/") }) { Text("Privacy") }
                TextButton(onClick = { openPostDelegatePage(context, "/legal/terms/") }) { Text("Terms") }
            }
        }
    }
}

@Composable
internal fun ConnectionFailure(onRetry: () -> Unit, onSignOut: () -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Couldn’t load your workspace", style = MaterialTheme.typography.titleLarge)
            Text("Check your internet connection and try again.")
            Button(onClick = onRetry) { Text("Try again") }
            OutlinedButton(onClick = onSignOut) { Text("Sign out") }
        }
    }
}

internal fun openPostDelegatePage(context: Context, path: String) {
    require(path in setOf("/legal/privacy/", "/legal/terms/", "/legal/data-deletion/"))
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://app.postdelegate.com$path")))
    } catch (_: ActivityNotFoundException) {
        android.widget.Toast.makeText(context, "No browser is available to open this page.", android.widget.Toast.LENGTH_SHORT).show()
    }
}
