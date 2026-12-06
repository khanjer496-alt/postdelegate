package com.postdelegate.app

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.Serializable
import java.time.LocalDate
import java.util.Locale

// The settings of a network's posts, like the web composer's provider settings
// (and the settings DTOs the server validates them with). The composer asks a
// channel's form what to send and what is still missing; POST /posts/valid
// checks the rest before anything is saved. A form holds the fields as typed
// (kept across rotation), json() is what is sent.
internal sealed interface ProviderForm : Serializable {
    // the settings this form edits: the others a saved post has (set on the
    // web) are sent back as they were
    val keys: List<String>

    fun json(): JSONObject

    // what the user still has to fill in before the post can be scheduled or updated
    fun missing(): String? = null

    // a post set up this way can carry follow-ups (a story can't)
    val takesFollowUps: Boolean get() = true

    fun merge(saved: JSONObject): JSONObject {
        val merged = JSONObject(saved.toString())
        keys.forEach(merged::remove)
        val edited = json()
        edited.keys().forEach { merged.put(it, edited.get(it)) }
        return merged
    }
}

// A network the web composer has no settings for
internal data object NoSettings : ProviderForm {
    override val keys: List<String> = emptyList()
    override fun json() = JSONObject()
}

// A network whose settings are only set on the web: the post goes without
// them, and the server's check says what it needs
internal data object WebSettings : ProviderForm {
    override val keys: List<String> = emptyList()
    override fun json() = JSONObject()
}

internal data class YoutubeForm(
    val title: String = "",
    val visibility: String = "",
    val madeForKids: String? = null,
    val syntheticMedia: String? = null,
) : ProviderForm {
    override val keys = listOf("title", "type", "selfDeclaredMadeForKids", "containsSyntheticMedia")

    override fun json(): JSONObject = JSONObject().put("title", title.trim()).apply {
        if (visibility.isNotEmpty()) put("type", visibility)
        madeForKids?.let { put("selfDeclaredMadeForKids", it) }
        syntheticMedia?.let { put("containsSyntheticMedia", it) }
    }

    override fun missing(): String? = when {
        title.trim().length !in 2..100 -> "Add a video title of 2 to 100 characters."
        visibility !in VISIBILITY -> "Choose who can see the video."
        else -> null
    }

    companion object {
        val VISIBILITY = listOf("public", "private", "unlisted")

        fun from(saved: JSONObject) = YoutubeForm(
            title = saved.text("title"),
            visibility = saved.text("type").takeIf { it in VISIBILITY }.orEmpty(),
            madeForKids = saved.text("selfDeclaredMadeForKids").takeIf { it == "yes" || it == "no" },
            syntheticMedia = saved.text("containsSyntheticMedia").takeIf { it == "yes" || it == "no" },
        )
    }
}

internal data class LinkedinForm(val carousel: Boolean = false, val carouselName: String = "") : ProviderForm {
    override val keys = listOf("post_as_images_carousel", "carousel_name")

    override fun json(): JSONObject = JSONObject().put("post_as_images_carousel", carousel).apply {
        if (carousel && carouselName.isNotBlank()) put("carousel_name", carouselName.trim())
    }

    companion object {
        fun from(saved: JSONObject) = LinkedinForm(
            carousel = saved.optBoolean("post_as_images_carousel"),
            carouselName = saved.text("carousel_name"),
        )
    }
}

internal data class FacebookForm(val story: Boolean = false) : ProviderForm {
    override val keys = listOf("post_type")
    override val takesFollowUps: Boolean get() = !story
    override fun json(): JSONObject = JSONObject().put("post_type", if (story) "story" else "post")

    companion object {
        fun from(saved: JSONObject) = FacebookForm(story = saved.optString("post_type") == "story")
    }
}

// TikTok's Direct Post needs the web composer's account check and consent, so
// the app sends the media to the creator's TikTok inbox, like the server does
// for every post made outside the composer. A Direct Post set up on the web
// can only be saved here as a draft, without the consent given there (the web
// asks for it again), or once the user sends it to the inbox instead.
internal data class TikTokForm(val title: String = "", val direct: Boolean = false) : ProviderForm {
    override val keys = if (direct) DIRECT_KEYS else INBOX_KEYS

    override fun json(): JSONObject = if (direct) JSONObject().put("content_posting_method", "DIRECT_POST") else {
        JSONObject()
            .put("content_posting_method", "UPLOAD")
            .put("comment", false)
            .put("duet", false)
            .put("stitch", false)
            .put("autoAddMusic", "no")
            .put("brand_content_toggle", false)
            .put("brand_organic_toggle", false)
            .apply { if (title.isNotBlank()) put("title", title.trim()) }
    }

    override fun missing(): String? = when {
        direct -> "This post publishes directly to TikTok, which only PostDelegate on the web can schedule or change. Send it to your TikTok inbox to do it here."
        title.trim().length > 90 -> "Keep the photo title to 90 characters."
        else -> null
    }

    companion object {
        // the acknowledgements only the web composer takes, never kept
        private val DIRECT_KEYS = listOf("content_posting_method", "music_usage_consent", "creator_info_verified")

        // the Direct Post choices and acknowledgements an inbox upload drops
        private val INBOX_KEYS = listOf(
            "content_posting_method", "title", "privacy_level", "comment", "duet", "stitch", "autoAddMusic",
            "brand_content_toggle", "brand_organic_toggle", "disclose", "music_usage_consent", "creator_info_verified",
        )

        fun from(saved: JSONObject) = TikTokForm(
            title = saved.text("title"),
            direct = saved.optString("content_posting_method") == "DIRECT_POST",
        )
    }
}

internal data class XForm(
    val article: Boolean = false,
    val whoCanReply: String = "everyone",
    val community: String = "",
    val madeWithAi: Boolean = false,
    val paidPartnership: Boolean = false,
    val articleTitle: String = "",
    val articleStatus: String = "draft",
) : ProviderForm {
    override val keys = listOf(
        "post_type", "who_can_reply_post", "community", "made_with_ai", "paid_partnership", "article_title", "article_status",
    )

    override fun json(): JSONObject = if (article) {
        JSONObject().put("post_type", "article").put("article_title", articleTitle.trim()).put("article_status", articleStatus)
    } else {
        JSONObject()
            .put("post_type", "post")
            .put("who_can_reply_post", whoCanReply)
            .put("made_with_ai", madeWithAi)
            .put("paid_partnership", paidPartnership)
            .apply { if (community.isNotBlank()) put("community", community.trim()) }
    }

    override fun missing(): String? = when {
        article && articleTitle.isBlank() -> "Add the article title."
        !article && community.isNotBlank() && !COMMUNITY.matches(community.trim()) ->
            "Enter the community link, like https://x.com/i/communities/1493446837214187523."
        else -> null
    }

    companion object {
        val WHO_CAN_REPLY = listOf(
            "everyone" to "Everyone",
            "following" to "Accounts you follow",
            "mentionedUsers" to "Mentioned accounts",
            "subscribers" to "Subscribers",
            "verified" to "Verified accounts",
        )
        private val COMMUNITY = Regex("https://x\\.com/i/communities/\\d+")

        fun from(saved: JSONObject) = XForm(
            article = saved.optString("post_type") == "article",
            whoCanReply = saved.text("who_can_reply_post").takeIf { value -> WHO_CAN_REPLY.any { it.first == value } }
                ?: "everyone",
            community = saved.text("community"),
            madeWithAi = saved.optBoolean("made_with_ai"),
            paidPartnership = saved.optBoolean("paid_partnership"),
            articleTitle = saved.text("article_title"),
            articleStatus = if (saved.optString("article_status") == "published") "published" else "draft",
        )
    }
}

internal data class InstagramForm(
    val story: Boolean = false,
    // usernames as typed, separated by commas or spaces
    val collaborators: String = "",
    val trialReel: Boolean = false,
    val graduation: String = "MANUAL",
) : ProviderForm {
    override val keys = listOf("post_type", "collaborators", "is_trial_reel", "graduation_strategy")
    override val takesFollowUps: Boolean get() = !story

    val collaboratorNames: List<String> get() =
        collaborators.split(',', ' ', '\n').map { it.trim() }.filter { it.isNotEmpty() }.distinct()

    override fun json(): JSONObject = JSONObject()
        .put("post_type", if (story) "story" else "post")
        .put("collaborators", JSONArray().apply {
            collaboratorNames.forEach { put(JSONObject().put("label", it).put("value", it)) }
        })
        .apply {
            if (!story) put("is_trial_reel", trialReel)
            if (!story && trialReel) put("graduation_strategy", graduation)
        }

    override fun missing(): String? =
        if (!story && collaboratorNames.size > 3) "Add up to 3 collaborators." else null

    companion object {
        fun from(saved: JSONObject) = InstagramForm(
            story = saved.optString("post_type") == "story",
            collaborators = saved.optJSONArray("collaborators").objects().mapNotNull { it.valueOrNull("label") }
                .joinToString(", "),
            trialReel = saved.optBoolean("is_trial_reel"),
            graduation = if (saved.optString("graduation_strategy") == "SS_PERFORMANCE") "SS_PERFORMANCE" else "MANUAL",
        )
    }
}

internal data class PinterestForm(val board: String = "", val title: String = "", val link: String = "") : ProviderForm {
    override val keys = listOf("board", "title", "link")

    override fun json(): JSONObject = JSONObject().apply {
        if (board.isNotEmpty()) put("board", board)
        if (title.isNotBlank()) put("title", title.trim())
        if (link.isNotBlank()) put("link", link.trim())
    }

    override fun missing(): String? = when {
        board.isEmpty() -> "Choose a board."
        title.trim().length > 100 -> "Keep the pin title to 100 characters."
        else -> null
    }

    companion object {
        const val BOARDS = "boards"

        fun from(saved: JSONObject) = PinterestForm(
            board = saved.text("board"),
            title = saved.text("title"),
            link = saved.text("link"),
        )
    }
}

// A channel picked from the ones the network's account has (Discord, Slack)
internal data class ChannelForm(val channel: String = "") : ProviderForm {
    override val keys = listOf("channel")
    override fun json(): JSONObject = JSONObject().apply { if (channel.isNotEmpty()) put("channel", channel) }
    override fun missing(): String? = if (channel.isEmpty()) "Choose a channel." else null

    companion object {
        const val CHANNELS = "channels"

        fun from(saved: JSONObject) = ChannelForm(channel = saved.text("channel"))
    }
}

internal data class Option(val id: String, val name: String) : Serializable

// One subreddit, with the post types and flairs it allows (the "restrictions" function)
internal data class RedditForm(
    val subreddit: String = "",
    val title: String = "",
    val type: String = "",
    val url: String = "",
    val allow: List<String> = emptyList(),
    val flairRequired: Boolean = false,
    val flairs: List<Option> = emptyList(),
    val flair: Option? = null,
) : ProviderForm {
    override val keys = listOf("subreddit")

    override fun json(): JSONObject = JSONObject().put("subreddit", JSONArray().apply {
        if (subreddit.isEmpty()) return@apply
        val value = JSONObject()
            .put("subreddit", subreddit)
            .put("allow", JSONArray(allow))
            .put("is_flair_required", flairRequired)
            .put("flairs", JSONArray().apply { flairs.forEach { put(it.json()) } })
            .put("type", type)
            .put("media", JSONArray())
            .put("url", url.trim())
            .put("title", title.trim())
            .apply { flair?.let { put("flair", it.json()) } }
        put(JSONObject().put("value", value))
    })

    override fun missing(): String? = when {
        subreddit.isEmpty() -> "Choose a subreddit."
        title.trim().length < 2 -> "Add a title of at least 2 characters."
        type !in allow -> "Choose the post type."
        type == "link" && url.isBlank() -> "Add the link."
        flairRequired && flair == null -> "Choose a flair."
        else -> null
    }

    // the subreddit and what it allows, from the "restrictions" function
    fun choose(restrictions: JSONObject): RedditForm {
        val allowed = restrictions.optJSONArray("allow").strings()
        return RedditForm(
            subreddit = restrictions.text("subreddit"),
            title = title,
            type = allowed.firstOrNull().orEmpty(),
            allow = allowed,
            flairRequired = restrictions.optBoolean("is_flair_required"),
            flairs = restrictions.optJSONArray("flairs").objects().mapNotNull { it.option() },
        )
    }

    companion object {
        const val SEARCH = "subreddits"
        const val RESTRICTIONS = "restrictions"

        fun from(saved: JSONObject): RedditForm {
            val value = saved.optJSONArray("subreddit").objects().firstOrNull()?.optJSONObject("value")
                ?: return RedditForm()
            return RedditForm(
                subreddit = value.text("subreddit"),
                title = value.text("title"),
                type = value.text("type"),
                url = value.text("url"),
                allow = value.optJSONArray("allow").strings(),
                flairRequired = value.optBoolean("is_flair_required"),
                flairs = value.optJSONArray("flairs").objects().mapNotNull { it.option() },
                flair = value.optJSONObject("flair")?.option(),
            )
        }
    }
}

internal data class GmbForm(
    val topicType: String = "STANDARD",
    val callToAction: String = "NONE",
    val callToActionUrl: String = "",
    val eventTitle: String = "",
    val eventStartDate: String = "",
    val eventEndDate: String = "",
    val eventStartTime: String = "",
    val eventEndTime: String = "",
    val offerCouponCode: String = "",
    val offerRedeemUrl: String = "",
    val offerTerms: String = "",
) : ProviderForm {
    override val keys = listOf(
        "topicType", "callToActionType", "callToActionUrl", "eventTitle", "eventStartDate", "eventEndDate",
        "eventStartTime", "eventEndTime", "offerCouponCode", "offerRedeemUrl", "offerTerms",
    )

    val needsUrl: Boolean get() = callToAction != "NONE" && callToAction != "CALL"
    private val dated: Boolean get() = topicType == "EVENT" || topicType == "OFFER"

    override fun json(): JSONObject = JSONObject()
        .put("topicType", topicType)
        .put("callToActionType", callToAction)
        .apply {
            fun text(key: String, value: String) { if (value.isNotBlank()) put(key, value.trim()) }
            if (needsUrl) text("callToActionUrl", callToActionUrl)
            if (dated) {
                text("eventTitle", eventTitle)
                text("eventStartDate", eventStartDate)
                text("eventEndDate", eventEndDate)
            }
            if (topicType == "EVENT") {
                text("eventStartTime", eventStartTime)
                text("eventEndTime", eventEndTime)
            }
            if (topicType == "OFFER") {
                text("offerCouponCode", offerCouponCode)
                text("offerRedeemUrl", offerRedeemUrl)
                text("offerTerms", offerTerms)
            }
        }

    override fun missing(): String? = when {
        needsUrl && callToActionUrl.isBlank() -> "Add the link of the button."
        dated && eventTitle.isBlank() -> if (topicType == "EVENT") "Add the event title." else "Add the offer title."
        dated && (eventStartDate.isEmpty() || eventEndDate.isEmpty()) -> "Choose the start and end dates."
        else -> null
    }

    companion object {
        val TOPICS = listOf("STANDARD" to "Standard update", "EVENT" to "Event", "OFFER" to "Offer")
        val CALLS_TO_ACTION = listOf(
            "NONE" to "None", "BOOK" to "Book", "ORDER" to "Order online", "SHOP" to "Shop",
            "LEARN_MORE" to "Learn more", "SIGN_UP" to "Sign up", "GET_OFFER" to "Get offer", "CALL" to "Call",
        )

        fun from(saved: JSONObject) = GmbForm(
            topicType = saved.text("topicType").takeIf { value -> TOPICS.any { it.first == value } } ?: "STANDARD",
            callToAction = saved.text("callToActionType").takeIf { value -> CALLS_TO_ACTION.any { it.first == value } }
                ?: "NONE",
            callToActionUrl = saved.text("callToActionUrl"),
            eventTitle = saved.text("eventTitle"),
            eventStartDate = saved.text("eventStartDate"),
            eventEndDate = saved.text("eventEndDate"),
            eventStartTime = saved.text("eventStartTime"),
            eventEndTime = saved.text("eventEndTime"),
            offerCouponCode = saved.text("offerCouponCode"),
            offerRedeemUrl = saved.text("offerRedeemUrl"),
            offerTerms = saved.text("offerTerms"),
        )
    }
}

// What the app knows about a network: its settings form, and whether a post
// can carry follow-up entries (a thread or comments) on it
internal class Network(val form: (saved: JSONObject) -> ProviderForm, val replies: Boolean)

private val networks: Map<String, Network> = buildMap {
    fun add(form: (JSONObject) -> ProviderForm, replies: Boolean, vararg providers: String) =
        providers.forEach { put(it, Network(form, replies)) }
    add(YoutubeForm::from, replies = false, "youtube")
    add(LinkedinForm::from, replies = true, "linkedin", "linkedin-page")
    add(FacebookForm::from, replies = true, "facebook")
    add(TikTokForm::from, replies = false, "tiktok")
    add(XForm::from, replies = true, "x", "x-own-key")
    add(InstagramForm::from, replies = true, "instagram", "instagram-standalone")
    add(PinterestForm::from, replies = false, "pinterest")
    add(RedditForm::from, replies = false, "reddit", "reddit-own-key")
    add(GmbForm::from, replies = false, "gmb")
    add(ChannelForm::from, replies = true, "discord", "slack")
    add({ NoSettings }, replies = true, "threads", "telegram", "bluesky", "mastodon", "nostr", "vk", "kick")
}

private val webOnly = Network({ WebSettings }, replies = false)

internal fun network(provider: String): Network = networks[provider] ?: webOnly

// The settings to save for a channel: the form's, over the ones a saved post has
internal fun ProviderForm.settings(saved: JSONObject?): JSONObject = saved?.let(::merge) ?: json()

// Why the server's check (POST /posts/valid) refuses a channel for this save,
// null when it can be saved
internal fun validationProblem(check: JSONObject?, type: String, form: ProviderForm): String? = when {
    check == null -> "The server couldn't validate this channel."
    check.optBoolean("emptyContent") -> "Add a caption or an attachment."
    type == "draft" -> null
    (type == "schedule" || type == "now") && check.optBoolean("disabled") -> "This channel is off or unavailable."
    !check.optBoolean("valid") -> check.optString("settingsError").ifBlank { "Review the channel settings." }.let {
        if (form == WebSettings) "$it Set this channel's settings in PostDelegate on the web." else it
    }
    check.opt("errors") != true -> check.optString("errors").ifBlank { "The attached media doesn't meet this channel's requirements." }
    check.optBoolean("tooLong") -> check.optInt("maximumCharacters").takeIf { it > 0 }
        ?.let { "The caption or a follow-up is too long for this channel (up to $it characters)." }
        ?: "The caption or a follow-up is too long for this channel."
    else -> null
}

// The options a network function returns ([{id, name}]), null when it refused
internal fun options(result: Any?): List<Option>? =
    (result as? JSONArray)?.objects()?.mapNotNull { it.option() }

private val HIDDEN_CHARACTERS = Regex("[\\u0000-\\u001f\\u007f\\u061c\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2069]")

// a name from the network, without the characters that hide or reorder text
internal fun optionLabel(name: String, id: String): String =
    name.replace(HIDDEN_CHARACTERS, "").replace(Regex("\\s+"), " ").trim().ifEmpty { id }

private fun JSONObject.option(): Option? {
    val id = valueOrNull("id") ?: return null
    return Option(id, optionLabel(valueOrNull("name").orEmpty(), id))
}

private fun Option.json(): JSONObject = JSONObject().put("id", id).put("name", name)

private fun JSONObject.text(key: String): String = valueOrNull(key).orEmpty()

private fun JSONArray?.strings(): List<String> =
    if (this == null) emptyList() else (0 until length()).mapNotNull { optString(it).takeIf(String::isNotEmpty) }

// A network function of a channel, like the web composer's provider functions
// (the boards of a Pinterest account, the channels of a Discord server)
internal suspend fun PostDelegateApi.channelFunction(channel: String, name: String, data: JSONObject? = null): Any? =
    postValue(
        "/integrations/function",
        JSONObject().put("name", name).put("id", channel).apply { data?.let { put("data", it) } },
    )

@Composable
internal fun ProviderSettingsForm(
    api: PostDelegateApi,
    channel: ConnectedChannel,
    form: ProviderForm,
    // the settings a saved post brings along
    saved: JSONObject?,
    enabled: Boolean,
    onSignIn: () -> Unit,
    onChange: (ProviderForm) -> Unit,
) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    when (form) {
        NoSettings -> Unit
        WebSettings -> Text(
            if (saved != null) "The settings saved with this post for ${channel.name} are kept. Change them in PostDelegate on the web."
            else "This app has no settings for ${providerTitle(channel.provider)}. If it needs some, scheduling tells you what to set in PostDelegate on the web.",
            color = muted,
        )
        is YoutubeForm -> {
            OutlinedTextField(
                value = form.title,
                onValueChange = { if (it.length <= 100) onChange(form.copy(title = it)) },
                label = { Text("Video title") },
                singleLine = true,
                enabled = enabled,
                modifier = Modifier.fillMaxWidth(),
            )
            ChoiceChips("Visibility", YoutubeForm.VISIBILITY.map { it to it.replaceFirstChar { c -> c.uppercase() } },
                form.visibility, enabled) { onChange(form.copy(visibility = it)) }
            ChoiceToggle("Made for kids", form.madeForKids, enabled) { onChange(form.copy(madeForKids = it)) }
            ChoiceToggle("Realistic altered or synthetic content", form.syntheticMedia, enabled) { onChange(form.copy(syntheticMedia = it)) }
        }
        is LinkedinForm -> {
            CheckOption("Publish as an image carousel on ${channel.name}", form.carousel, enabled) {
                onChange(form.copy(carousel = it))
            }
            if (form.carousel) {
                OutlinedTextField(form.carouselName, { onChange(form.copy(carouselName = it)) },
                    label = { Text("Carousel name (optional)") }, singleLine = true,
                    enabled = enabled, modifier = Modifier.fillMaxWidth())
            }
        }
        is FacebookForm -> CheckOption("Publish as a Facebook story on ${channel.name}", form.story, enabled) {
            onChange(form.copy(story = it))
        }
        is TikTokForm -> {
            if (saved?.let(TikTokForm::from)?.direct == true) {
                CheckOption("Send it to my TikTok inbox instead", !form.direct, enabled) { onChange(form.copy(direct = !it)) }
            }
            if (form.direct) {
                Text("This post was set up on the web to publish directly to TikTok. A draft saved here keeps that, and TikTok's consent is asked again on the web.", color = muted)
            } else {
                Text(
                    "From the app, TikTok posts go to your TikTok inbox. Open the notification in the TikTok app to add a sound, " +
                        "finish editing and publish there; add a video's caption in TikTok. To publish directly, use PostDelegate on the web.",
                    color = muted,
                )
                OutlinedTextField(
                    value = form.title,
                    onValueChange = { if (it.length <= 90) onChange(form.copy(title = it)) },
                    label = { Text("Photo title (optional)") },
                    singleLine = true,
                    enabled = enabled,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        is XForm -> {
            ChoiceChips("Post type", listOf("post" to "Post", "article" to "Article (long-form)"),
                if (form.article) "article" else "post", enabled) { onChange(form.copy(article = it == "article")) }
            if (form.article) {
                OutlinedTextField(form.articleTitle, { onChange(form.copy(articleTitle = it)) },
                    label = { Text("Article title") }, singleLine = true, enabled = enabled, modifier = Modifier.fillMaxWidth())
                ChoiceChips("When it goes out", listOf("draft" to "Save as a draft on X", "published" to "Publish"),
                    form.articleStatus, enabled) { onChange(form.copy(articleStatus = it)) }
            } else {
                ChoiceChips("Who can reply?", XForm.WHO_CAN_REPLY, form.whoCanReply, enabled) { onChange(form.copy(whoCanReply = it)) }
                OutlinedTextField(form.community, { onChange(form.copy(community = it)) },
                    label = { Text("Community link (optional)") },
                    placeholder = { Text("https://x.com/i/communities/…") },
                    singleLine = true, enabled = enabled,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    modifier = Modifier.fillMaxWidth())
                CheckOption("Made with AI", form.madeWithAi, enabled) { onChange(form.copy(madeWithAi = it)) }
                CheckOption("Paid partnership", form.paidPartnership, enabled) { onChange(form.copy(paidPartnership = it)) }
            }
        }
        is InstagramForm -> {
            ChoiceChips("Post type", listOf("post" to "Post / Reel", "story" to "Story"),
                if (form.story) "story" else "post", enabled) { onChange(form.copy(story = it == "story")) }
            if (!form.story) {
                OutlinedTextField(form.collaborators, { onChange(form.copy(collaborators = it)) },
                    label = { Text("Collaborators (optional)") },
                    supportingText = { Text("Up to 3 public accounts, separated by commas") },
                    singleLine = true, enabled = enabled, modifier = Modifier.fillMaxWidth())
                CheckOption("Trial reel (share only to non-followers first)", form.trialReel, enabled) {
                    onChange(form.copy(trialReel = it))
                }
                if (form.trialReel) {
                    ChoiceChips("Graduation", listOf("MANUAL" to "Manual", "SS_PERFORMANCE" to "Auto (based on performance)"),
                        form.graduation, enabled) { onChange(form.copy(graduation = it)) }
                }
            }
        }
        is PinterestForm -> {
            FunctionPicker(api, channel, PinterestForm.BOARDS, "Board", form.board, enabled, onSignIn) {
                onChange(form.copy(board = it?.id.orEmpty()))
            }
            OutlinedTextField(form.title, { if (it.length <= 100) onChange(form.copy(title = it)) },
                label = { Text("Pin title (optional)") }, singleLine = true, enabled = enabled, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(form.link, { onChange(form.copy(link = it)) },
                label = { Text("Link (optional)") }, singleLine = true, enabled = enabled,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
        }
        is ChannelForm -> FunctionPicker(api, channel, ChannelForm.CHANNELS, "Channel", form.channel, enabled, onSignIn) {
            onChange(form.copy(channel = it?.id.orEmpty()))
        }
        is RedditForm -> RedditSettings(api, channel, form, enabled, onSignIn, onChange)
        is GmbForm -> GmbSettings(form, enabled, onChange)
    }
    form.missing()?.let {
        Text("Still needed: $it", style = MaterialTheme.typography.bodySmall, color = muted)
    }
}

@Composable
private fun RedditSettings(
    api: PostDelegateApi,
    channel: ConnectedChannel,
    form: RedditForm,
    enabled: Boolean,
    onSignIn: () -> Unit,
    onChange: (ProviderForm) -> Unit,
) {
    val scope = rememberCoroutineScope()
    // the form when an answer comes back, with what was typed meanwhile
    val current by rememberUpdatedState(form)
    var query by rememberSaveable(channel.id) { mutableStateOf("") }
    var results by remember(channel.id) { mutableStateOf<List<Option>?>(null) }
    var busy by remember(channel.id) { mutableStateOf(false) }
    var failure by remember(channel.id) { mutableStateOf<String?>(null) }
    fun load(block: suspend () -> Unit) {
        busy = true
        failure = null
        scope.launch {
            try {
                block()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                if (error is ApiException && error.status == 401) onSignIn() else failure = "Reddit didn't answer. Try again."
            } finally {
                busy = false
            }
        }
    }

    if (form.subreddit.isEmpty()) {
        OutlinedTextField(query, { query = it }, label = { Text("Search subreddits") },
            placeholder = { Text("r/selfhosted") }, singleLine = true, enabled = enabled && !busy,
            modifier = Modifier.fillMaxWidth())
        OutlinedButton(
            onClick = {
                load {
                    results = options(api.channelFunction(channel.id, RedditForm.SEARCH, JSONObject().put("word", query.trim())))
                        ?: throw ApiException(0, "")
                }
            },
            enabled = enabled && !busy && query.isNotBlank(),
            modifier = Modifier.heightIn(min = 48.dp),
        ) { Text("Search") }
        results?.let { found ->
            if (found.isEmpty()) Text("No public subreddits found.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            found.forEach { subreddit ->
                TextButton(
                    onClick = {
                        load {
                            val restrictions = api.channelFunction(
                                channel.id, RedditForm.RESTRICTIONS, JSONObject().put("subreddit", subreddit.name),
                            ) as? JSONObject ?: throw ApiException(0, "")
                            onChange(current.choose(restrictions))
                            results = null
                            query = ""
                        }
                    },
                    enabled = enabled && !busy,
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(subreddit.name, Modifier.fillMaxWidth(), maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
        }
    } else {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(form.subreddit, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall)
            TextButton(onClick = { onChange(RedditForm(title = form.title)) }, enabled = enabled) { Text("Change") }
        }
        ChoiceChips("Post type", form.allow.map { it to (REDDIT_TYPES[it] ?: it) }, form.type, enabled) {
            onChange(form.copy(type = it))
        }
        OutlinedTextField(form.title, { onChange(form.copy(title = it)) }, label = { Text("Title") },
            singleLine = true, enabled = enabled, modifier = Modifier.fillMaxWidth())
        if (form.type == "link") {
            OutlinedTextField(form.url, { onChange(form.copy(url = it)) }, label = { Text("Link") },
                singleLine = true, enabled = enabled,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
        }
        if (form.flairs.isNotEmpty()) {
            val none = if (form.flairRequired) emptyList() else listOf("" to "None")
            ChoiceChips(if (form.flairRequired) "Flair" else "Flair (optional)", none + form.flairs.map { it.id to it.name },
                form.flair?.id.orEmpty(), enabled) { id -> onChange(form.copy(flair = form.flairs.firstOrNull { it.id == id })) }
        }
    }
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    failure?.let { Text(it, color = MaterialTheme.colorScheme.error) }
}

private val REDDIT_TYPES = mapOf("self" to "Post", "link" to "Link", "media" to "Media")

@Composable
private fun GmbSettings(form: GmbForm, enabled: Boolean, onChange: (ProviderForm) -> Unit) {
    ChoiceChips("Post type", GmbForm.TOPICS, form.topicType, enabled) { onChange(form.copy(topicType = it)) }
    ChoiceChips("Button", GmbForm.CALLS_TO_ACTION, form.callToAction, enabled) { onChange(form.copy(callToAction = it)) }
    if (form.needsUrl) {
        OutlinedTextField(form.callToActionUrl, { onChange(form.copy(callToActionUrl = it)) },
            label = { Text("Button link") }, placeholder = { Text("https://example.com") }, singleLine = true,
            enabled = enabled, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            modifier = Modifier.fillMaxWidth())
    }
    if (form.callToAction == "CALL") {
        Text("The Call button dials the phone number on your Business Profile.", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    if (form.topicType == "EVENT" || form.topicType == "OFFER") {
        val event = form.topicType == "EVENT"
        OutlinedTextField(form.eventTitle, { onChange(form.copy(eventTitle = it)) },
            label = { Text(if (event) "Event title" else "Offer title") }, singleLine = true,
            enabled = enabled, modifier = Modifier.fillMaxWidth())
        DateField("Start date", form.eventStartDate, enabled) { onChange(form.copy(eventStartDate = it)) }
        DateField("End date", form.eventEndDate, enabled) { onChange(form.copy(eventEndDate = it)) }
        if (event) {
            TimeField("Start time (optional)", form.eventStartTime, enabled) { onChange(form.copy(eventStartTime = it)) }
            TimeField("End time (optional)", form.eventEndTime, enabled) { onChange(form.copy(eventEndTime = it)) }
        } else {
            OutlinedTextField(form.offerCouponCode, { onChange(form.copy(offerCouponCode = it)) },
                label = { Text("Coupon code (optional)") }, singleLine = true, enabled = enabled, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(form.offerRedeemUrl, { onChange(form.copy(offerRedeemUrl = it)) },
                label = { Text("Redeem online link (optional)") }, singleLine = true, enabled = enabled,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(form.offerTerms, { onChange(form.copy(offerTerms = it)) },
                label = { Text("Terms and conditions (optional)") }, enabled = enabled, modifier = Modifier.fillMaxWidth())
        }
    }
}

// A list the network's account has, read with a network function
@Composable
private fun FunctionPicker(
    api: PostDelegateApi,
    channel: ConnectedChannel,
    function: String,
    label: String,
    selected: String,
    enabled: Boolean,
    onSignIn: () -> Unit,
    // null when the saved choice is no longer on the account
    onPick: (Option?) -> Unit,
) {
    var choices by remember(channel.id, function) { mutableStateOf<List<Option>?>(null) }
    var failed by remember(channel.id, function) { mutableStateOf(false) }
    var retry by remember(channel.id, function) { mutableIntStateOf(0) }
    var picking by remember(channel.id, function) { mutableStateOf(false) }
    val loadedChoices = choices
    // a board or channel deleted since it was saved has to be chosen again
    LaunchedEffect(loadedChoices, selected) {
        if (loadedChoices != null && selected.isNotEmpty() && loadedChoices.none { it.id == selected }) onPick(null)
    }
    LaunchedEffect(api, channel.id, function, retry) {
        failed = false
        try {
            choices = options(api.channelFunction(channel.id, function))
            failed = choices == null
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            if (error is ApiException && error.status == 401) onSignIn() else failed = true
        }
    }
    val loaded = choices
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label)
        when {
            failed -> {
                Text("Couldn't load the list from ${providerTitle(channel.provider)}.", color = MaterialTheme.colorScheme.error)
                TextButton(onClick = { retry++ }) { Text("Retry") }
            }
            loaded == null -> LinearProgressIndicator(Modifier.fillMaxWidth())
            loaded.isEmpty() -> Text("${channel.name} has none to choose from. Add one on ${providerTitle(channel.provider)}.",
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            else -> OutlinedButton(
                onClick = { picking = true },
                enabled = enabled,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                Text(
                    loaded.firstOrNull { it.id == selected }?.name
                        ?: "Choose",
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
    if (picking) {
        AlertDialog(
            onDismissRequest = { picking = false },
            title = { Text(label) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    loaded.orEmpty().forEach { option ->
                        TextButton(
                            onClick = {
                                onPick(option)
                                picking = false
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text(option.name, Modifier.fillMaxWidth(), maxLines = 2, overflow = TextOverflow.Ellipsis) }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { picking = false }) { Text("Close") } },
        )
    }
}

@Composable
private fun DateField(label: String, value: String, enabled: Boolean, onChange: (String) -> Unit) {
    val context = LocalContext.current
    OutlinedButton(
        onClick = {
            val initial = runCatching { LocalDate.parse(value) }.getOrNull() ?: LocalDate.now()
            DatePickerDialog(context, { _, year, month, day ->
                onChange(LocalDate.of(year, month + 1, day).toString())
            }, initial.year, initial.monthValue - 1, initial.dayOfMonth).show()
        },
        enabled = enabled,
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
    ) { Text(if (value.isEmpty()) "Choose ${label.lowercase(Locale.ROOT)}" else "$label: $value") }
}

@Composable
private fun TimeField(label: String, value: String, enabled: Boolean, onChange: (String) -> Unit) {
    val context = LocalContext.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        OutlinedButton(
            onClick = {
                val (hour, minute) = value.split(':').mapNotNull(String::toIntOrNull).takeIf { it.size == 2 }
                    ?.let { it[0] to it[1] } ?: (9 to 0)
                TimePickerDialog(context, { _, pickedHour, pickedMinute ->
                    onChange(String.format(Locale.ROOT, "%02d:%02d", pickedHour, pickedMinute))
                }, hour, minute, android.text.format.DateFormat.is24HourFormat(context)).show()
            },
            enabled = enabled,
            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
        ) { Text(if (value.isEmpty()) label else "${label.substringBefore(" (")}: $value") }
        if (value.isNotEmpty()) TextButton(onClick = { onChange("") }, enabled = enabled) { Text("Clear") }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun ChoiceChips(
    label: String,
    choices: List<Pair<String, String>>,
    selected: String,
    enabled: Boolean,
    onSelect: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            choices.forEach { (value, name) ->
                FilterChip(selected = selected == value, enabled = enabled, onClick = { onSelect(value) },
                    label = { Text(name) })
            }
        }
    }
}

@Composable
internal fun CheckOption(label: String, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().toggleable(checked, enabled, Role.Checkbox, onValueChange = onChange).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Checkbox(checked, onCheckedChange = null, enabled = enabled)
        Text(label)
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun ChoiceToggle(label: String, value: String?, enabled: Boolean, onChange: (String?) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(null to "Unspecified", "yes" to "Yes", "no" to "No").forEach { (choice, name) ->
                FilterChip(selected = value == choice, onClick = { onChange(choice) }, enabled = enabled,
                    label = { Text(name) })
            }
        }
    }
}
