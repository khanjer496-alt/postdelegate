package com.postdelegate.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private enum class SignInAction { EMAIL, BROWSER, RETURNING, RESET }

@Composable
internal fun SignInScreen(
    api: PostDelegateApi,
    browserCallback: Uri?,
    clearBrowserCallback: () -> Unit,
    onSignedIn: () -> Unit,
) {
    val context = LocalContext.current
    val keyboard = LocalSoftwareKeyboardController.current
    val keyboardVisible = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    val passwordFocus = remember { FocusRequester() }
    val scope = rememberCoroutineScope()
    val colors = MaterialTheme.colorScheme
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var action by remember { mutableStateOf<SignInAction?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    val pending = action != null
    val validEmail = android.util.Patterns.EMAIL_ADDRESS.matcher(email.trim()).matches()
    val fieldShape = RoundedCornerShape(12.dp)
    val controlShape = RoundedCornerShape(14.dp)
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = colors.secondary,
        focusedLabelColor = colors.secondary,
        unfocusedBorderColor = colors.outline,
        focusedContainerColor = colors.surfaceContainerLowest,
        unfocusedContainerColor = colors.surfaceContainerLowest,
    )

    fun submitEmail() {
        if (action != null || !validEmail || password.length < 3) return
        keyboard?.hide()
        action = SignInAction.EMAIL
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
                action = null
            }
        }
    }

    fun openBrowser(preferGoogle: Boolean) {
        action = SignInAction.BROWSER
        error = null
        notice = null
        scope.launch {
            try {
                val url = api.beginBrowserSignIn(preferGoogle)
                context.startActivity(Intent(Intent.ACTION_VIEW, url))
                notice = "Finish signing in in your browser, then choose Open PostDelegate."
            } catch (failure: CancellationException) {
                throw failure
            } catch (_: ActivityNotFoundException) {
                error = "Install a browser to use browser sign-in."
            } catch (failure: ApiException) {
                error = failure.message
            } finally {
                action = null
            }
        }
    }

    LaunchedEffect(browserCallback) {
        val callback = browserCallback ?: return@LaunchedEffect
        action = SignInAction.RETURNING
        notice = null
        try {
            api.finishBrowserSignIn(callback)
            password = ""
            onSignedIn()
        } catch (failure: CancellationException) {
            throw failure
        } catch (failure: ApiException) {
            error = failure.message
        } finally {
            action = null
            clearBrowserCallback()
        }
    }

    Box(Modifier.fillMaxSize().background(colors.background).imePadding()) {
        SignInBackdrop(Modifier.matchParentSize())
        Column(
            Modifier.align(Alignment.Center).widthIn(max = 440.dp).fillMaxWidth()
                .verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 24.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            if (!keyboardVisible) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Image(
                        painterResource(R.mipmap.ic_launcher),
                        contentDescription = null,
                        modifier = Modifier.size(52.dp).clip(RoundedCornerShape(14.dp)),
                    )
                    Text(
                        "PostDelegate",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                }
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        "Sign in",
                        Modifier.semantics { heading() },
                        style = MaterialTheme.typography.displaySmall.copy(letterSpacing = (-1).sp),
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        "Open your calendar, media, and scheduled posts.",
                        color = colors.onSurfaceVariant,
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                color = colors.surfaceContainer,
                border = BorderStroke(1.dp, colors.outlineVariant),
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (!keyboardVisible) {
                        Image(
                            painter = painterResource(R.drawable.ic_google_signin_light),
                            contentDescription = "Sign in with Google",
                            modifier = Modifier.align(Alignment.CenterHorizontally)
                                .widthIn(max = 216.dp).fillMaxWidth().height(48.dp)
                                .alpha(if (pending) 0.54f else 1f)
                                .clip(RoundedCornerShape(6.dp))
                                .clickable(enabled = !pending, role = Role.Button) { openBrowser(preferGoogle = true) },
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            HorizontalDivider(Modifier.weight(1f), color = colors.outlineVariant)
                            Text("or use email", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                            HorizontalDivider(Modifier.weight(1f), color = colors.outlineVariant)
                        }
                    }
                    OutlinedTextField(
                        value = email,
                        onValueChange = { email = it.take(254); error = null },
                        label = { Text("Email") },
                        singleLine = true,
                        enabled = !pending,
                        modifier = Modifier.fillMaxWidth(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                        keyboardActions = KeyboardActions(onNext = { passwordFocus.requestFocus() }),
                        shape = fieldShape,
                        colors = fieldColors,
                    )
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it; error = null },
                        label = { Text("Password") },
                        singleLine = true,
                        enabled = !pending,
                        modifier = Modifier.fillMaxWidth().focusRequester(passwordFocus),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { submitEmail() }),
                        visualTransformation = PasswordVisualTransformation(),
                        shape = fieldShape,
                        colors = fieldColors,
                    )
                    val message = error ?: notice ?: when (action) {
                        SignInAction.BROWSER -> "Opening browser…"
                        SignInAction.RETURNING -> "Completing sign-in…"
                        else -> null
                    }
                    if (message != null) {
                        Surface(
                            modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
                            shape = RoundedCornerShape(12.dp),
                            color = if (error != null) colors.errorContainer else colors.secondaryContainer,
                            contentColor = if (error != null) colors.onErrorContainer else colors.onSecondaryContainer,
                        ) {
                            Text(message, Modifier.padding(12.dp), style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    Button(
                        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                        shape = controlShape,
                        enabled = validEmail && password.length >= 3 && !pending,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.primary,
                            contentColor = colors.onPrimary,
                            disabledContainerColor = colors.primaryContainer,
                            disabledContentColor = colors.onPrimaryContainer.copy(alpha = 0.72f),
                        ),
                        onClick = ::submitEmail,
                    ) {
                        Text(if (action == SignInAction.EMAIL) "Signing in…" else "Sign in", fontWeight = FontWeight.Bold)
                    }
                    TextButton(
                        modifier = Modifier.align(Alignment.CenterHorizontally),
                        enabled = !pending,
                        onClick = { openBrowser(preferGoogle = false) },
                        colors = ButtonDefaults.textButtonColors(contentColor = colors.secondary),
                    ) { Text("Other sign-in options") }
                    TextButton(
                        modifier = Modifier.align(Alignment.CenterHorizontally).heightIn(min = 44.dp),
                        enabled = validEmail && !pending,
                        colors = ButtonDefaults.textButtonColors(contentColor = colors.secondary),
                        onClick = {
                            action = SignInAction.RESET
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
                                    action = null
                                }
                            }
                        },
                    ) { Text(if (action == SignInAction.RESET) "Requesting reset…" else "Reset password") }
                }
            }
            Row(Modifier.align(Alignment.CenterHorizontally), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TextButton(
                    modifier = Modifier.heightIn(min = 44.dp),
                    colors = ButtonDefaults.textButtonColors(contentColor = colors.onSurfaceVariant),
                    onClick = { openPostDelegatePage(context, "/legal/privacy/") },
                ) { Text("Privacy") }
                TextButton(
                    modifier = Modifier.heightIn(min = 44.dp),
                    colors = ButtonDefaults.textButtonColors(contentColor = colors.onSurfaceVariant),
                    onClick = { openPostDelegatePage(context, "/legal/terms/") },
                ) { Text("Terms") }
            }
        }
    }
}

@Composable
private fun SignInBackdrop(modifier: Modifier) {
    val colors = MaterialTheme.colorScheme
    Canvas(modifier) {
        drawRect(
            Brush.radialGradient(
                colors = listOf(colors.secondaryContainer, Color.Transparent),
                center = Offset(size.width * 0.74f, 28.dp.toPx()),
                radius = size.width * 1.3f,
            )
        )
        val upperHeight = minOf(size.height * 0.55f, 440.dp.toPx())
        val step = 14.dp.toPx()
        clipRect(bottom = upperHeight) {
            val count = ((size.width + upperHeight) / step).toInt() + 1
            repeat(count) { index ->
                val x = index * step
                drawLine(
                    color = colors.secondary.copy(alpha = 0.085f),
                    start = Offset(x, 0f),
                    end = Offset(x - upperHeight, upperHeight),
                    strokeWidth = 0.75.dp.toPx(),
                )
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
    require(path in setOf("/legal/privacy/", "/legal/terms/", "/legal/data-deletion/", "/launches"))
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://app.postdelegate.com$path")))
    } catch (_: ActivityNotFoundException) {
        android.widget.Toast.makeText(context, "No browser is available to open this page.", android.widget.Toast.LENGTH_SHORT).show()
    }
}
