package com.postdelegate.app

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.compose.runtime.saveable.listSaver
import java.util.Locale
import java.util.UUID

// What another app shared: files to upload and attach, and the caption. The
// id tells one share from the next, so a composer opens once for each.
internal data class SharedContent(
    val id: String,
    val text: String,
    val files: List<String>,
    // items left out: not a file the app can read, or past the limit
    val skipped: Int,
)

internal const val MAX_SHARED_FILES = 10
internal const val MAX_SHARED_TEXT = 5000
internal const val ACTION_SHARE_TO_COMPOSER = "com.postdelegate.app.action.COMPOSE_SHARED"
private const val EXTRA_SHARED_FILES = "com.postdelegate.app.extra.SHARED_FILES"
private const val EXTRA_SHARED_TEXT = "com.postdelegate.app.extra.SHARED_TEXT"
private const val EXTRA_SHARED_SKIPPED = "com.postdelegate.app.extra.SHARED_SKIPPED"
private const val EXTRA_SHARE_TOKEN = "com.postdelegate.app.extra.SHARE_TOKEN"

// MainActivity is exported: a share only counts when ShareActivity in this
// process handed it on, never when another app sends the action to it directly
private val shareToken = UUID.randomUUID().toString()

// A share the composer can take. Only content:// files another app granted
// are read, never file:// paths nor the app's own content; none of it is
// trusted to be what it claims, the composer checks each file's type.
internal fun sharedContent(
    action: String?,
    streams: List<String?>,
    text: CharSequence?,
    id: String = UUID.randomUUID().toString(),
): SharedContent? {
    if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE && action != ACTION_SHARE_TO_COMPOSER) return null
    val readable = streams.filterNotNull().filter(::readableShare).distinct()
    val files = readable.take(MAX_SHARED_FILES)
    val caption = text?.toString()?.trim()?.take(MAX_SHARED_TEXT).orEmpty()
    if (files.isEmpty() && caption.isEmpty()) return null
    return SharedContent(id, caption, files, skipped = streams.size - files.size)
}

private fun readableShare(value: String): Boolean {
    if (!value.startsWith("content://")) return false
    val authority = value.removePrefix("content://").substringBefore('/').substringBefore('?').lowercase(Locale.ROOT)
    // the app's own providers (such as the one its libraries merge in) are never read for another app
    return authority.isNotBlank() && '@' !in authority && !authority.startsWith(OWN_AUTHORITIES)
}

private const val OWN_AUTHORITIES = "com.postdelegate.app"

// Why a shared file can't be attached, read before uploading it; a provider
// that names no type is left to the server, as a picked file is
internal fun sharedFileProblem(mime: String?, name: String?): String? {
    unsupportedUpload(mime, name)?.let { return it }
    // image/jpg is a common misspelling providers report for JPEG
    val type = mime?.lowercase(Locale.ROOT)?.substringBefore(';')?.trim()?.let { if (it == "image/jpg") "image/jpeg" else it }
    return if (type != null && type !in attachableTypes) {
        "${name ?: "This file"} can't be attached to a post. Choose a JPEG, PNG, WebP, GIF or MP4."
    } else null
}

internal val sharedContentSaver = listSaver<SharedContent?, String>(
    save = { share -> share?.let { listOf(it.id, it.text, it.skipped.toString()) + it.files }.orEmpty() },
    restore = { saved -> saved.takeIf { it.size >= 3 }?.let { SharedContent(it[0], it[1], it.drop(3), it[2].toIntOrNull() ?: 0) } },
)

internal fun Bundle.putShare(key: String, share: SharedContent?) {
    if (share == null) return
    putStringArrayList(key, arrayListOf(share.id, share.text, share.skipped.toString()).apply { addAll(share.files) })
}

internal fun Bundle.getShare(key: String): SharedContent? = getStringArrayList(key)?.takeIf { it.size >= 3 }?.let { saved ->
    SharedContent(saved[0], saved[1], saved.drop(3), saved[2].toIntOrNull() ?: 0)
}

// The share MainActivity received from ShareActivity
internal fun Intent.forwardedShare(): SharedContent? {
    if (action != ACTION_SHARE_TO_COMPOSER) return null
    // reopened from Recents: the share was taken in already, and the access to its files ended
    if (flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
    return runCatching {
        if (getStringExtra(EXTRA_SHARE_TOKEN) != shareToken) return@runCatching null
        sharedContent(action, getStringArrayListExtra(EXTRA_SHARED_FILES).orEmpty(), getStringExtra(EXTRA_SHARED_TEXT))
            ?.let { it.copy(skipped = it.skipped + getIntExtra(EXTRA_SHARED_SKIPPED, 0).coerceIn(0, 1000)) }
    }.getOrNull()
}

// The share target. It opens the app's own task, where sign-in and the
// composer live, and hands the files on with read access to them; the access
// another app granted this activity ends when it finishes.
class ShareActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val share = runCatching { sharedContent(intent.action, streams(intent), intent.getCharSequenceExtra(Intent.EXTRA_TEXT)) }
            .getOrNull()
        if (share == null) {
            Toast.makeText(this, "Nothing PostDelegate can post was shared.", Toast.LENGTH_SHORT).show()
        } else {
            val files = share.files.map(Uri::parse)
            startActivity(
                Intent(this, MainActivity::class.java).apply {
                    action = ACTION_SHARE_TO_COMPOSER
                    putStringArrayListExtra(EXTRA_SHARED_FILES, ArrayList(share.files))
                    putExtra(EXTRA_SHARED_TEXT, share.text)
                    putExtra(EXTRA_SHARED_SKIPPED, share.skipped)
                    putExtra(EXTRA_SHARE_TOKEN, shareToken)
                    if (files.isNotEmpty()) {
                        clipData = ClipData.newRawUri(null, files.first()).apply {
                            files.drop(1).forEach { addItem(ClipData.Item(it)) }
                        }
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                },
            )
        }
        finish()
    }

    @Suppress("DEPRECATION")
    private fun streams(intent: Intent): List<String?> = when (intent.action) {
        Intent.ACTION_SEND -> listOf(
            // the typed reads are unreliable on Android 13, like IntentCompat, they're used from 14
            if (Build.VERSION.SDK_INT >= 34) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else intent.getParcelableExtra(Intent.EXTRA_STREAM),
        ).filterNotNull().map(Uri::toString)
        Intent.ACTION_SEND_MULTIPLE -> (
            if (Build.VERSION.SDK_INT >= 34) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
            ).orEmpty().map { it?.toString() }
        else -> emptyList()
    }
}
