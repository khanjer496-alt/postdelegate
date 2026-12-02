package com.postdelegate.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.LocalDate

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

private enum class AppTab(val label: String, val icon: ImageVector? = null, val drawable: Int = 0) {
    Calendar("Calendar", icon = Icons.Filled.DateRange),
    Media("Media", drawable = R.drawable.ic_media),
    Channels("Channels", drawable = R.drawable.ic_channels),
    Account("Account", icon = Icons.Filled.AccountCircle),
}

@Composable
private fun PostDelegateApp(api: PostDelegateApi, browserCallback: Uri?, clearBrowserCallback: () -> Unit) {
    var tab by rememberSaveable { mutableStateOf(AppTab.Calendar) }
    var composer by rememberSaveable { mutableStateOf(false) }
    var composerDay by rememberSaveable { mutableStateOf<Long?>(null) }
    var workspaceDestination by rememberSaveable { mutableStateOf<WorkspaceDestination?>(null) }
    var identity by remember { mutableStateOf<JSONObject?>(null) }
    var signingIn by remember { mutableStateOf(!api.hasSession) }
    var loading by remember { mutableStateOf(api.hasSession) }
    var failed by remember { mutableStateOf(false) }
    var reload by remember { mutableIntStateOf(0) }
    var calendarReload by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    val showAppChrome = !signingIn && !loading && !failed && identity != null &&
        !composer && workspaceDestination == null

    fun clearSession() {
        signingIn = true
        loading = false
        identity = null
        composer = false
        composerDay = null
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

    BackHandler(enabled = !signingIn && (composer || workspaceDestination != null || tab != AppTab.Calendar)) {
        when {
            composer -> composer = false
            workspaceDestination != null -> workspaceDestination = null
            else -> tab = AppTab.Calendar
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            if (showAppChrome) {
                NativeAppHeader(onNotifications = { workspaceDestination = WorkspaceDestination.Notifications })
            }
        },
        bottomBar = {
            if (showAppChrome) {
                NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                    AppTab.entries.forEach { item ->
                        NavigationBarItem(
                            selected = tab == item,
                            onClick = { tab = item },
                            icon = {
                                if (item.icon == null) Icon(painterResource(item.drawable), contentDescription = null)
                                else Icon(item.icon, contentDescription = null)
                            },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = MaterialTheme.colorScheme.onSecondaryContainer,
                                selectedTextColor = MaterialTheme.colorScheme.secondary,
                                indicatorColor = MaterialTheme.colorScheme.secondaryContainer,
                            ),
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
                                initialDate = composerDay?.let(LocalDate::ofEpochDay),
                            )
                        } else if (workspaceDestination != null) {
                            workspaceDestination?.let { destination ->
                                WorkspaceActivityScreen(destination, api, { workspaceDestination = null }, ::clearSession)
                            }
                        } else when (tab) {
                            AppTab.Calendar -> PlannerScreen(
                                api, calendarReload,
                                onCompose = { day ->
                                    composerDay = day.toEpochDay()
                                    composer = true
                                },
                                onSignIn = ::clearSession,
                            )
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

@Composable
internal fun NativeAppHeader(onNotifications: () -> Unit) {
    Surface(color = MaterialTheme.colorScheme.background) {
        Column(
            Modifier.fillMaxWidth()
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Image(
                    painterResource(R.mipmap.ic_launcher),
                    contentDescription = null,
                    modifier = Modifier.size(32.dp),
                )
                Text(
                    "PostDelegate",
                    modifier = Modifier.weight(1f).padding(start = 8.dp),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                IconButton(onClick = onNotifications) {
                    Icon(Icons.Filled.Notifications, "Notifications", tint = MaterialTheme.colorScheme.secondary)
                }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f))
        }
    }
}

internal val PostDelegateColors = darkColorScheme(
    primary = Color(0xFFC9FB64),
    onPrimary = Color(0xFF192500),
    primaryContainer = Color(0xFF303E18),
    onPrimaryContainer = Color(0xFFDEFFAB),
    secondary = Color(0xFFCCB9FF),
    onSecondary = Color(0xFF2D1C58),
    secondaryContainer = Color(0xFF392661),
    onSecondaryContainer = Color(0xFFE8DEFF),
    tertiary = Color(0xFF9AD7FF),
    background = Color(0xFF100F17),
    onBackground = Color(0xFFF4F1FB),
    surface = Color(0xFF171421),
    onSurface = Color(0xFFF1EFF8),
    surfaceVariant = Color(0xFF292635),
    onSurfaceVariant = Color(0xFFC8C3D3),
    outline = Color(0xFF878192),
    outlineVariant = Color(0xFF393142),
    surfaceContainerLowest = Color(0xFF100F17),
    surfaceContainerLow = Color(0xFF181522),
    surfaceContainer = Color(0xFF1C1828),
    surfaceContainerHigh = Color(0xFF231E31),
    surfaceContainerHighest = Color(0xFF2B243B),
)

internal val PostDelegateTypography = Typography().run {
    copy(
        headlineMedium = headlineMedium.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.65).sp),
        titleLarge = titleLarge.copy(fontWeight = FontWeight.SemiBold),
        titleMedium = titleMedium.copy(fontWeight = FontWeight.SemiBold),
        labelLarge = labelLarge.copy(fontWeight = FontWeight.SemiBold),
    )
}
