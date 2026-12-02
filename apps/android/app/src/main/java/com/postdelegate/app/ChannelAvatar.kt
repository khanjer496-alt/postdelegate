package com.postdelegate.app

import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import java.util.Locale

private val channelAvatarDomains = setOf(
    "app.postdelegate.com", "media.postdelegate.com", "cdn.bsky.app",
    "licdn.com", "tiktokcdn.com", "tiktokcdn-us.com", "cdninstagram.com",
    "fbcdn.net", "fbsbx.com", "googleusercontent.com", "ytimg.com",
    "pinimg.com", "twimg.com", "redditmedia.com", "redd.it", "gravatar.com",
)

private fun channelAvatarUrl(picture: String?): String? {
    val value = picture?.trim()?.takeIf(String::isNotEmpty) ?: return null
    val url = if (value.startsWith("/uploads/")) "https://app.postdelegate.com$value" else value
    val uri = Uri.parse(url)
    val host = uri.host?.lowercase(Locale.ROOT) ?: return null
    return url.takeIf {
        uri.scheme == "https" && uri.userInfo == null &&
            (uri.port == -1 || uri.port == 443) &&
            channelAvatarDomains.any { host == it || host.endsWith(".$it") }
    }
}

@Composable
internal fun ChannelAvatar(
    identifier: String,
    name: String,
    picture: String?,
    modifier: Modifier = Modifier,
    size: Dp = 36.dp,
) {
    val url = channelAvatarUrl(picture)
    val avatar by produceState<Bitmap?>(initialValue = null, key1 = url) {
        value = null
        if (url != null) value = loadMediaBitmap(url, 120)
    }
    val bitmap = avatar
    if (bitmap == null) {
        ProviderLogo(identifier.ifBlank { name }, modifier, size)
        return
    }
    Box(modifier.size(size)) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = null,
            modifier = Modifier.fillMaxSize().clip(CircleShape),
            contentScale = ContentScale.Crop,
        )
        if (identifier.isNotBlank()) {
            Surface(
                modifier = Modifier.align(Alignment.BottomEnd).offset(x = 2.dp, y = 2.dp),
                color = MaterialTheme.colorScheme.surfaceContainerLow,
                shape = CircleShape,
            ) {
                ProviderLogo(identifier, size = size * 0.48f)
            }
        }
    }
}
