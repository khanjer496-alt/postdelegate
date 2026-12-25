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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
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
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId

class MainActivity : ComponentActivity() {
    private var browserCallback by mutableStateOf<Uri?>(null)
    // a share waiting for sign-in and the workspace before the composer opens with it
    private var pendingShare by mutableStateOf<SharedContent?>(null)
    // the link the browser returns with after connecting a channel
    private var connectCallback by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(0), SystemBarStyle.dark(0))
        val api = PostDelegateApi(this)
        // a recreated activity (also after its process ended) gets its first
        // intent again, whose link and share were read already: what still
        // waits is in the saved state. A sign-in link is used once, it is not kept
        if (savedInstanceState == null) {
            readIntentLink(intent)
            pendingShare = intent.forwardedShare()
        } else {
            pendingShare = savedInstanceState.getShare(PENDING_SHARE)
            connectCallback = savedInstanceState.getString(CONNECT_CALLBACK)
        }
        setContent {
            MaterialTheme(colorScheme = PostDelegateColors, typography = PostDelegateTypography) {
                PostDelegateApp(
                    api, browserCallback, { browserCallback = null }, pendingShare, { pendingShare = null },
                    connectCallback,
                ) { connectCallback = null }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        readIntentLink(intent)
        intent.forwardedShare()?.let { pendingShare = it }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putShare(PENDING_SHARE, pendingShare)
        connectCallback?.let { outState.putString(CONNECT_CALLBACK, it) }
    }

    private fun readIntentLink(intent: Intent) {
        if (intent.action != Intent.ACTION_VIEW) return
        // reopened from Recents: a task a link started gets that link again
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val link = intent.data ?: return
        if (isConnectReturnLink(link.toString())) {
            connectCallback = link.toString()
            intent.data = null
            return
        }
        if (link.scheme != "https" || link.encodedAuthority != "app.postdelegate.com" || link.path != "/android/callback") return
        browserCallback = link
        intent.data = null
    }

    private companion object {
        const val PENDING_SHARE = "pendingShare"
        const val CONNECT_CALLBACK = "connectCallback"
    }
}

private enum class AppTab(val label: String, val icon: ImageVector? = null, val drawable: Int = 0) {
    Calendar("Calendar", icon = Icons.Filled.DateRange),
    Review("Review", drawable = R.drawable.ic_review),
    Media("Media", drawable = R.drawable.ic_media),
    Channels("Channels", drawable = R.drawable.ic_channels),
    Account("Account", icon = Icons.Filled.AccountCircle),
}

@Composable
private fun PostDelegateApp(
    api: PostDelegateApi,
    browserCallback: Uri?,
    clearBrowserCallback: () -> Unit,
    share: SharedContent?,
    clearShare: () -> Unit,
    connectCallback: String?,
    clearConnectCallback: () -> Unit,
) {
    var tab by rememberSaveable { mutableStateOf(AppTab.Calendar) }
    var composer by rememberSaveable { mutableStateOf(false) }
    var composerDay by rememberSaveable { mutableStateOf<Long?>(null) }
    // a saved post the composer edits or duplicates
    var composerGroup by rememberSaveable { mutableStateOf<String?>(null) }
    var composerDuplicate by rememberSaveable { mutableStateOf(false) }
    // what another app shared, which the open composer starts from
    var composerShare by rememberSaveable(stateSaver = sharedContentSaver) { mutableStateOf<SharedContent?>(null) }
    var replacingDraft by remember { mutableStateOf(false) }
    var unreadNotifications by remember { mutableIntStateOf(0) }
    // the posts waiting for review, and whether this member decides on them
    var reviewCount by remember { mutableIntStateOf(0) }
    // read once per workspace; null until it is known
    var reviewAccess by remember { mutableStateOf<Pair<JSONObject, Boolean>?>(null) }
    var reviewReload by remember { mutableIntStateOf(0) }
    var workspaceDestination by rememberSaveable { mutableStateOf<WorkspaceDestination?>(null) }
    var identity by remember { mutableStateOf<JSONObject?>(null) }
    val canApprove = reviewAccess?.takeIf { it.first === identity }?.second
    var signingIn by remember { mutableStateOf(!api.hasSession) }
    var loading by remember { mutableStateOf(api.hasSession) }
    var failed by remember { mutableStateOf(false) }
    var reload by remember { mutableIntStateOf(0) }
    var calendarReload by remember { mutableIntStateOf(0) }
    var channelsReload by remember { mutableIntStateOf(0) }
    var connectReturn by remember { mutableStateOf<ConnectReturn?>(null) }
    val scope = rememberCoroutineScope()
    val showAppChrome = !signingIn && !loading && !failed && identity != null &&
        !composer && workspaceDestination == null

    fun closeComposer() {
        composer = false
        composerShare = null
    }

    fun clearSession() {
        signingIn = true
        loading = false
        identity = null
        closeComposer()
        composerDay = null
        composerGroup = null
        workspaceDestination = null
        tab = AppTab.Calendar
        reviewCount = 0
        reviewAccess = null
        scope.launch { api.signOut() }
    }

    fun refreshWorkspace() {
        failed = false
        loading = true
        reviewCount = 0
        reload++
    }

    LaunchedEffect(reload, signingIn) {
        if (signingIn) return@LaunchedEffect
        try {
            val result = api.get("/user/self")
            val workspaceId = result.optString("orgId")
            if (!WorkspaceChoice.valid(workspaceId)) {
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

    // back from connecting a channel in the browser: the channels are read
    // again, and the open composer (also one a share opened meanwhile) or else
    // the Channels tab says how it went.
    // keyed on whether the workspace is loaded, not on its value: a reload
    // must not cancel the effect after the attempt was spent
    LaunchedEffect(connectCallback, identity == null, signingIn) {
        val link = connectCallback ?: return@LaunchedEffect
        if (signingIn) return@LaunchedEffect clearConnectCallback()
        if (identity == null) return@LaunchedEffect
        try {
            val result = api.finishChannelConnect(link)
            channelsReload++
            connectReturnTarget(composer, workspaceDestination != null)?.let { target ->
                connectReturn = result
                if (target == ConnectReturnTarget.Channels) tab = AppTab.Channels
            }
        } finally {
            clearConnectCallback()
        }
    }

    // the unread count, read again whenever the app comes back to its main screens
    LaunchedEffect(identity, workspaceDestination) {
        if (identity == null || workspaceDestination != null) return@LaunchedEffect
        try {
            unreadNotifications = api.get("/notifications").optInt("total").coerceAtLeast(0)
        } catch (error: CancellationException) {
            throw error
        } catch (_: ApiException) {
            // the badge is a hint; the screens report a lost session or connection
        }
    }

    // tried again on the next tab change when it couldn't be read; the server checks every decision
    LaunchedEffect(identity, tab) {
        val current = identity ?: return@LaunchedEffect
        if (canApprove != null) return@LaunchedEffect
        try {
            reviewAccess = current to ReviewAccess.parse(api.get("/approvals/settings")).canApprove
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiException) {
            if (error.status == 401) clearSession()
        }
    }

    // the review badge, like the web menu's: read again on the main screens and after a decision
    LaunchedEffect(identity, workspaceDestination, composer, tab, reviewReload, calendarReload) {
        if (identity == null || workspaceDestination != null || composer) return@LaunchedEffect
        try {
            reviewCount = api.get("/approvals/review/count").optInt("count").coerceAtLeast(0)
        } catch (error: CancellationException) {
            throw error
        } catch (_: ApiException) {
            // the badge is a hint; the Review screen reports a lost session or connection
        }
    }

    fun openShare(shared: SharedContent) {
        replacingDraft = false
        clearShare()
        composerShare = shared
        composerDay = null
        composerGroup = null
        composerDuplicate = false
        workspaceDestination = null
        composer = true
    }

    // a share opens the composer once the user is signed in and the workspace is
    // known; a post being written isn't dropped without asking
    LaunchedEffect(share, identity, signingIn, loading) {
        if (share == null || identity == null || signingIn || loading) return@LaunchedEffect
        if (composer) replacingDraft = true else openShare(share)
    }

    BackHandler(enabled = !signingIn && (composer || workspaceDestination != null || tab != AppTab.Calendar)) {
        when {
            composer -> closeComposer()
            workspaceDestination != null -> workspaceDestination = null
            else -> tab = AppTab.Calendar
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            if (showAppChrome) {
                NativeAppHeader(unreadNotifications) {
                    unreadNotifications = 0
                    workspaceDestination = WorkspaceDestination.Notifications
                }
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
                                val badge = if (item == AppTab.Review) reviewCount else 0
                                BadgedBox(
                                    badge = {
                                        if (badge > 0) {
                                            Badge(
                                                containerColor = MaterialTheme.colorScheme.primary,
                                                contentColor = MaterialTheme.colorScheme.onPrimary,
                                            ) { Text(if (badge > 99) "99+" else badge.toString()) }
                                        }
                                    },
                                    modifier = Modifier.semantics {
                                        if (badge > 0) contentDescription = "${item.label}, $badge waiting"
                                    },
                                ) {
                                    if (item.icon == null) Icon(painterResource(item.drawable), contentDescription = null)
                                    else Icon(item.icon, contentDescription = null)
                                }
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
                    // the times the calendar and the post details show
                    val zone = remember(current) {
                        runCatching { ZoneId.of(current.optString("timezoneName")) }
                            .getOrDefault(ZoneId.systemDefault())
                    }
                    key(organizationId) {
                        if (composer) key(composerShare?.id) {
                            ComposerScreen(
                                api = api,
                                onBack = ::closeComposer,
                                onSaved = {
                                    calendarReload++
                                    closeComposer()
                                    tab = AppTab.Calendar
                                },
                                onSignIn = ::clearSession,
                                onChannels = {
                                    closeComposer()
                                    tab = AppTab.Channels
                                },
                                initialDate = composerDay?.let(LocalDate::ofEpochDay),
                                source = composerGroup?.let { ComposerSource(it, composerDuplicate) },
                                zone = zone,
                                shared = composerShare,
                                channelsReload = channelsReload,
                                connectReturn = connectReturn,
                                onReturnShown = { connectReturn = null },
                            )
                        } else if (workspaceDestination == WorkspaceDestination.Comments) {
                            CommentsScreen(api, { workspaceDestination = null }, ::clearSession)
                        } else if (workspaceDestination != null) {
                            workspaceDestination?.let { destination ->
                                WorkspaceActivityScreen(
                                    destination, api, remember(current) { analyticsTimezone(current.optString("timezoneName")) },
                                    { workspaceDestination = null }, ::clearSession,
                                )
                            }
                        } else when (tab) {
                            AppTab.Calendar -> PlannerScreen(
                                api, calendarReload,
                                onCompose = { day ->
                                    composerDay = day.toEpochDay()
                                    composerGroup = null
                                    composerShare = null
                                    composer = true
                                },
                                onOpenComposer = { source ->
                                    composerShare = null
                                    composerDay = null
                                    composerGroup = source.group
                                    composerDuplicate = source.duplicate
                                    composer = true
                                },
                                onSignIn = ::clearSession,
                                canReview = canApprove == true,
                                onOpenReview = { tab = AppTab.Review },
                                onReviewed = { reviewReload++ },
                            )
                            AppTab.Review -> ReviewScreen(
                                api, zone, canApprove, calendarReload,
                                onSignIn = ::clearSession,
                                onReviewed = { reviewReload++ },
                                onOpenComposer = { source ->
                                    composerDay = null
                                    composerGroup = source.group
                                    composerDuplicate = source.duplicate
                                    composer = true
                                },
                            )
                            AppTab.Media -> LibraryScreen(api, ::clearSession)
                            AppTab.Channels -> ChannelsScreen(
                                api, zone, channelsReload, connectReturn,
                                onReturnShown = { connectReturn = null },
                                onSignIn = ::clearSession,
                            )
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

    if (replacingDraft) {
        share?.let { waiting ->
            AlertDialog(
                onDismissRequest = { replacingDraft = false; clearShare() },
                title = { Text("Start a new post with what you shared?") },
                text = { Text("The post you’re writing now isn’t saved and is discarded.") },
                confirmButton = { TextButton(onClick = { openShare(waiting) }) { Text("Start new post") } },
                dismissButton = {
                    TextButton(onClick = { replacingDraft = false; clearShare() }) { Text("Keep writing") }
                },
            )
        }
    }
}

@Composable
internal fun NativeAppHeader(unread: Int, onNotifications: () -> Unit) {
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
                IconButton(
                    onClick = onNotifications,
                    modifier = Modifier.semantics {
                        contentDescription = if (unread > 0) "Notifications, $unread unread" else "Notifications"
                    },
                ) {
                    BadgedBox(
                        badge = {
                            if (unread > 0) {
                                Badge(
                                    containerColor = MaterialTheme.colorScheme.primary,
                                    contentColor = MaterialTheme.colorScheme.onPrimary,
                                ) { Text(if (unread > 99) "99+" else unread.toString()) }
                            }
                        },
                    ) {
                        Icon(Icons.Filled.Notifications, contentDescription = null, tint = MaterialTheme.colorScheme.secondary)
                    }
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
