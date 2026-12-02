package com.postdelegate.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    private var browserCallback by mutableStateOf<Uri?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(0), SystemBarStyle.dark(0))
        val api = PostDelegateApi(this)
        readSignInCallback(intent)
        setContent {
            MaterialTheme(colorScheme = PostDelegateColors, typography = PostDelegateTypography) {
                PostDelegateApp(api, browserCallback) { browserCallback = null }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        readSignInCallback(intent)
    }

    private fun readSignInCallback(intent: Intent) {
        if (intent.action != Intent.ACTION_VIEW) return
        val link = intent.data ?: return
        if (link.scheme != "https" || link.encodedAuthority != "app.postdelegate.com" || link.path != "/android/callback") return
        browserCallback = link
        intent.data = null
    }
}

private enum class AppTab(val label: String, val icon: ImageVector?) {
    Calendar("Calendar", Icons.Filled.DateRange),
    Media("Media", null),
    Channels("Channels", Icons.Filled.Share),
    Account("Account", Icons.Filled.AccountCircle),
}

@Composable
private fun PostDelegateApp(api: PostDelegateApi, browserCallback: Uri?, clearBrowserCallback: () -> Unit) {
    var tab by rememberSaveable { mutableStateOf(AppTab.Calendar) }
    var composer by rememberSaveable { mutableStateOf(false) }
    var workspaceDestination by rememberSaveable { mutableStateOf<WorkspaceDestination?>(null) }
    var identity by remember { mutableStateOf<JSONObject?>(null) }
    var signingIn by remember { mutableStateOf(!api.hasSession) }
    var loading by remember { mutableStateOf(api.hasSession) }
    var failed by remember { mutableStateOf(false) }
    var reload by remember { mutableIntStateOf(0) }
    var calendarReload by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()

    fun clearSession() {
        signingIn = true
        loading = false
        identity = null
        composer = false
        workspaceDestination = null
        tab = AppTab.Calendar
        scope.launch { api.signOut() }
    }

    fun refreshWorkspace() {
        failed = false
        loading = true
        reload++
    }

    LaunchedEffect(reload, signingIn) {
        if (signingIn) return@LaunchedEffect
        try {
            val result = api.get("/user/self")
            val workspaceId = result.optString("orgId")
            if (!workspaceId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) {
                throw ApiException(0, "PostDelegate could not determine the workspace.")
            }
            api.selectWorkspace(workspaceId)
            identity = result
            loading = false
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiException) {
            if (error.status == 401) clearSession()
            else {
                failed = true
                loading = false
            }
        }
    }

    BackHandler(enabled = !signingIn && (composer || tab != AppTab.Calendar)) {
        when {
            composer -> composer = false
            workspaceDestination != null -> workspaceDestination = null
            else -> tab = AppTab.Calendar
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            if (!signingIn && !loading && !failed && identity != null && !composer && workspaceDestination == null) {
                NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                    AppTab.entries.forEach { item ->
                        NavigationBarItem(
                            selected = tab == item,
                            onClick = { tab = item },
                            icon = {
                                if (item.icon == null) Icon(painterResource(R.drawable.ic_media), contentDescription = null)
                                else Icon(item.icon, contentDescription = null)
                            },
                            label = { Text(item.label, maxLines = 1) },
                        )
                    }
                }
            }
        },
    ) { insets ->
        Box(
            modifier = Modifier.fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(insets).consumeWindowInsets(insets),
        ) {
            when {
                signingIn -> SignInScreen(api, browserCallback, clearBrowserCallback) {
                    loading = true
                    signingIn = false
                }
                loading -> CircularProgressIndicator(Modifier.align(Alignment.Center))
                failed -> ConnectionFailure(
                    onRetry = ::refreshWorkspace,
                    onSignOut = ::clearSession,
                )
                else -> identity?.let { current ->
                    val organizationId = current.optString("orgId")
                    key(organizationId) {
                        if (composer) {
                            ComposerScreen(
                                api = api,
                                onBack = { composer = false },
                                onSaved = {
                                    calendarReload++
                                    composer = false
                                    tab = AppTab.Calendar
                                },
                                onSignIn = ::clearSession,
                                onChannels = {
                                    composer = false
                                    tab = AppTab.Channels
                                },
                            )
                        } else if (workspaceDestination != null) {
                            workspaceDestination?.let { destination ->
                                WorkspaceActivityScreen(destination, api, { workspaceDestination = null }, ::clearSession)
                            }
                        } else when (tab) {
                            AppTab.Calendar -> PlannerScreen(api, calendarReload, { composer = true }, ::clearSession)
                            AppTab.Media -> LibraryScreen(api, ::clearSession)
                            AppTab.Channels -> ChannelsScreen(api, ::clearSession)
                            AppTab.Account -> AccountScreen(
                                api = api,
                                identity = current,
                                onWorkspaceChanged = ::refreshWorkspace,
                                onOpen = { workspaceDestination = it },
                                onSignOut = ::clearSession,
                            )
                        }
                    }
                }
            }
        }
    }
}

private val PostDelegateColors = darkColorScheme(
    primary = Color(0xFFC9FB64),
    onPrimary = Color(0xFF192500),
    primaryContainer = Color(0xFF303E18),
    onPrimaryContainer = Color(0xFFDEFFAB),
    secondary = Color(0xFFCABBFF),
    onSecondary = Color(0xFF2D1C58),
    secondaryContainer = Color(0xFF342757),
    onSecondaryContainer = Color(0xFFE8DEFF),
    tertiary = Color(0xFF9AD7FF),
    background = Color(0xFF0B0C11),
    onBackground = Color(0xFFF4F1FB),
    surface = Color(0xFF0F1118),
    onSurface = Color(0xFFF1EFF8),
    surfaceVariant = Color(0xFF292635),
    onSurfaceVariant = Color(0xFFC8C3D3),
    outline = Color(0xFF878192),
    outlineVariant = Color(0xFF383442),
    surfaceContainerLowest = Color(0xFF0B0C11),
    surfaceContainerLow = Color(0xFF12131B),
    surfaceContainer = Color(0xFF181923),
    surfaceContainerHigh = Color(0xFF1F212B),
    surfaceContainerHighest = Color(0xFF282A36),
)

private val PostDelegateTypography = Typography().run {
    copy(
        headlineMedium = headlineMedium.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.65).sp),
        titleLarge = titleLarge.copy(fontWeight = FontWeight.SemiBold),
        titleMedium = titleMedium.copy(fontWeight = FontWeight.SemiBold),
        labelLarge = labelLarge.copy(fontWeight = FontWeight.SemiBold),
    )
}
