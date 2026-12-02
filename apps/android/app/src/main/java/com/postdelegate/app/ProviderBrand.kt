package com.postdelegate.app

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale

private data class ProviderBrand(val title: String, val drawable: Int)

private val brands = mapOf(
    "bluesky" to ProviderBrand("Bluesky", R.drawable.provider_bluesky),
    "devto" to ProviderBrand("Dev.to", R.drawable.provider_devto),
    "discord" to ProviderBrand("Discord", R.drawable.provider_discord),
    "dribbble" to ProviderBrand("Dribbble", R.drawable.provider_dribbble),
    "facebook" to ProviderBrand("Facebook Page", R.drawable.provider_facebook),
    "gmb" to ProviderBrand("Google Business Profile", R.drawable.provider_gmb),
    "hashnode" to ProviderBrand("Hashnode", R.drawable.provider_hashnode),
    "instagram" to ProviderBrand("Instagram", R.drawable.provider_instagram),
    "instagram-standalone" to ProviderBrand("Instagram (Standalone)", R.drawable.provider_instagram),
    "kick" to ProviderBrand("Kick", R.drawable.provider_kick),
    "lemmy" to ProviderBrand("Lemmy", R.drawable.provider_lemmy),
    "linkedin" to ProviderBrand("LinkedIn", R.drawable.provider_linkedin),
    "linkedin-page" to ProviderBrand("LinkedIn Page", R.drawable.provider_linkedin),
    "listmonk" to ProviderBrand("ListMonk", R.drawable.provider_listmonk),
    "mastodon" to ProviderBrand("Mastodon", R.drawable.provider_mastodon),
    "mastodon-custom" to ProviderBrand("Mastodon Instance", R.drawable.provider_mastodon),
    "medium" to ProviderBrand("Medium", R.drawable.provider_medium),
    "mewe" to ProviderBrand("MeWe", R.drawable.provider_mewe),
    "moltbook" to ProviderBrand("Moltbook", R.drawable.provider_moltbook),
    "nostr" to ProviderBrand("Nostr", R.drawable.provider_nostr),
    "pinterest" to ProviderBrand("Pinterest", R.drawable.provider_pinterest),
    "reddit" to ProviderBrand("Reddit", R.drawable.provider_reddit),
    "reddit-own-key" to ProviderBrand("Reddit (Own app)", R.drawable.provider_reddit),
    "skool" to ProviderBrand("Skool", R.drawable.provider_skool),
    "slack" to ProviderBrand("Slack", R.drawable.provider_slack),
    "telegram" to ProviderBrand("Telegram", R.drawable.provider_telegram),
    "threads" to ProviderBrand("Threads", R.drawable.provider_threads),
    "tiktok" to ProviderBrand("TikTok", R.drawable.provider_tiktok),
    "tiktok-business" to ProviderBrand("TikTok Business", R.drawable.provider_tiktok),
    "tumblr" to ProviderBrand("Tumblr", R.drawable.provider_tumblr),
    "twitch" to ProviderBrand("Twitch", R.drawable.provider_twitch),
    "vk" to ProviderBrand("VK", R.drawable.provider_vk),
    "whop" to ProviderBrand("Whop", R.drawable.provider_whop),
    "wordpress" to ProviderBrand("WordPress", R.drawable.provider_wordpress),
    "wrapcast" to ProviderBrand("Farcaster", R.drawable.provider_wrapcast),
    "x" to ProviderBrand("X", R.drawable.provider_x),
    "x-own-key" to ProviderBrand("X (Own app)", R.drawable.provider_x),
    "youtube" to ProviderBrand("YouTube", R.drawable.provider_youtube),
)

private val aliases = mapOf(
    "bsky" to "bluesky",
    "dev.to" to "devto",
    "facebook-page" to "facebook",
    "farcaster" to "wrapcast",
    "google-business" to "gmb",
    "google-business-profile" to "gmb",
    "google-my-business" to "gmb",
    "instagram-business" to "instagram",
    "linkedin-company" to "linkedin-page",
    "linkedin-organization" to "linkedin-page",
    "linkedin-personal" to "linkedin",
    "tik-tok" to "tiktok",
    "twitter" to "x",
    "twitter-own-key" to "x-own-key",
    "warpcast" to "wrapcast",
    "youtube-shorts" to "youtube",
)

private fun providerKey(identifier: String): String {
    val key = identifier.trim().lowercase(Locale.ROOT).replace('_', '-').replace(' ', '-')
    return aliases[key] ?: key
}

internal fun providerTitle(identifier: String): String {
    val key = providerKey(identifier)
    return brands[key]?.title ?: key
        .split('-', '.', '/')
        .map { it.filter(Char::isLetterOrDigit) }
        .filter(String::isNotBlank)
        .joinToString(" ") { it.replaceFirstChar(Char::titlecaseChar).take(32) }
        .take(64)
        .ifBlank { "Social channel" }
}

@Composable
internal fun ProviderLogo(
    identifier: String,
    modifier: Modifier = Modifier,
    size: Dp = 24.dp,
    contentDescription: String? = null,
) {
    val brand = brands[providerKey(identifier)]
    val colors = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(percent = 25)
    val tileModifier = modifier.size(size)
        .clip(shape)
        .background(colors.surfaceContainerHighest)
        .border(1.dp, colors.outlineVariant, shape)

    if (brand != null) {
        Box(tileModifier, contentAlignment = Alignment.Center) {
            Image(
                painter = painterResource(brand.drawable),
                contentDescription = contentDescription,
                modifier = Modifier.fillMaxSize(),
                contentScale = ContentScale.Fit,
            )
        }
    } else {
        val description = contentDescription
        Box(
            modifier = tileModifier.clearAndSetSemantics {
                description?.let { this.contentDescription = it }
            },
            contentAlignment = Alignment.Center,
        ) {
            Text(
                providerTitle(identifier).take(1).uppercase(Locale.ROOT),
                color = colors.onSurfaceVariant,
                fontSize = (size.value * 0.47f).sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
            )
        }
    }
}
