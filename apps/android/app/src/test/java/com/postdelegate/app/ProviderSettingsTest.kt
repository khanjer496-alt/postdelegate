package com.postdelegate.app

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

// The payloads must match the settings DTOs the server validates
// (libraries/nestjs-libraries/src/dtos/posts/providers-settings) key for key
class ProviderSettingsTest {
    private fun keys(json: JSONObject) = json.keys().asSequence().toSet()

    // the same settings, whatever their order
    private fun assertSame(expected: JSONObject, actual: JSONObject) {
        assertEquals(keys(expected), keys(actual))
        keys(expected).forEach { assertEquals(it, expected.get(it).toString(), actual.get(it).toString()) }
    }

    // a form fills back in from what it sends: an edited form survives rotation as JSON
    private fun roundTrips(provider: String, form: ProviderForm) =
        assertEquals(form, network(provider).form(form.json()))

    @Test
    fun everyNetworkWithAFormGetsIt() {
        assertTrue(network("youtube").form(JSONObject()) is YoutubeForm)
        assertTrue(network("linkedin-page").form(JSONObject()) is LinkedinForm)
        assertTrue(network("facebook").form(JSONObject()) is FacebookForm)
        assertTrue(network("tiktok").form(JSONObject()) is TikTokForm)
        assertTrue(network("x-own-key").form(JSONObject()) is XForm)
        assertTrue(network("instagram-standalone").form(JSONObject()) is InstagramForm)
        assertTrue(network("pinterest").form(JSONObject()) is PinterestForm)
        assertTrue(network("reddit-own-key").form(JSONObject()) is RedditForm)
        assertTrue(network("gmb").form(JSONObject()) is GmbForm)
        assertTrue(network("discord").form(JSONObject()) is ChannelForm)
        assertTrue(network("slack").form(JSONObject()) is ChannelForm)
        listOf("threads", "telegram", "bluesky", "mastodon", "nostr", "vk", "kick").forEach {
            assertEquals(NoSettings, network(it).form(JSONObject()))
        }
        // a network without a form here: the server's check decides
        assertEquals(WebSettings, network("tiktok-business").form(JSONObject()))
        assertEquals(WebSettings, network("medium").form(JSONObject()))
        assertNull(WebSettings.missing())
    }

    @Test
    fun followUpsGoOnlyToNetworksThatPostThem() {
        listOf("x", "x-own-key", "threads", "bluesky", "linkedin", "facebook", "instagram", "discord", "slack", "telegram")
            .forEach { assertTrue(it, network(it).replies) }
        listOf("youtube", "tiktok", "pinterest", "reddit", "gmb", "medium", "tiktok-business")
            .forEach { assertFalse(it, network(it).replies) }
    }

    @Test
    fun storiesTakeNoFollowUps() {
        assertFalse(FacebookForm(story = true).takesFollowUps)
        assertTrue(FacebookForm().takesFollowUps)
        assertFalse(InstagramForm(story = true).takesFollowUps)
        assertTrue(InstagramForm().takesFollowUps)
        assertTrue(XForm().takesFollowUps)
    }

    // a form keeps the fields as typed: only what is sent is trimmed
    @Test
    fun formsKeepWhatIsBeingTyped() {
        val typing = InstagramForm(collaborators = "alice, ")
        assertEquals("alice, ", typing.collaborators)
        assertEquals(1, typing.json().getJSONArray("collaborators").length())
        assertEquals("My ", YoutubeForm(title = "My ").title)
        assertEquals("My", YoutubeForm(title = "My ").json().getString("title"))
        // every form survives rotation as it is
        val forms = listOf(
            YoutubeForm("A ", "public"), TikTokForm("t ", direct = true), XForm(community = "https://x"),
            InstagramForm(collaborators = "a,"), PinterestForm("1", "T "), ChannelForm("c"),
            RedditForm(subreddit = "/r/a/", allow = listOf("self"), flairs = listOf(Option("f", "F"))),
            GmbForm(callToAction = "BOOK", callToActionUrl = "https://a "), LinkedinForm(true, "D "), FacebookForm(true),
        )
        forms.forEach { form ->
            val bytes = java.io.ByteArrayOutputStream().also { java.io.ObjectOutputStream(it).use { out -> out.writeObject(form) } }
            val back = java.io.ObjectInputStream(bytes.toByteArray().inputStream()).use { it.readObject() }
            assertEquals(form, back)
        }
    }

    @Test
    fun youtubeNeedsATitleAndVisibility() {
        val form = YoutubeForm(title = " Launch ", visibility = "unlisted", madeForKids = "no")
        val json = form.json()
        assertEquals("Launch", json.getString("title"))
        assertEquals("unlisted", json.getString("type"))
        assertEquals("no", json.getString("selfDeclaredMadeForKids"))
        assertFalse(json.has("containsSyntheticMedia"))
        assertNull(form.missing())
        assertNotNull(YoutubeForm(title = "A", visibility = "public").missing())
        assertNotNull(YoutubeForm(title = "Title").missing())
        roundTrips("youtube", form.copy(title = "Launch"))
    }

    @Test
    fun tiktokSendsTheMediaToTheInbox() {
        val json = TikTokForm(title = "Photo title").json()
        assertEquals("UPLOAD", json.getString("content_posting_method"))
        assertEquals("Photo title", json.getString("title"))
        // required by the DTO even for an upload
        listOf("comment", "duet", "stitch", "brand_content_toggle", "brand_organic_toggle").forEach {
            assertFalse(it, json.getBoolean(it))
        }
        assertEquals("no", json.getString("autoAddMusic"))
        // never acknowledgements the app didn't ask for
        assertFalse(json.has("music_usage_consent"))
        assertFalse(json.has("creator_info_verified"))
        assertFalse(json.has("privacy_level"))
        assertFalse(TikTokForm().json().has("title"))
        assertNull(TikTokForm().missing())
        roundTrips("tiktok", TikTokForm(title = "Photo title"))
    }

    @Test
    fun aWebDirectPostKeepsItsSettingsUntilSentToTheInbox() {
        val saved = JSONObject()
            .put("__type", "tiktok")
            .put("content_posting_method", "DIRECT_POST")
            .put("privacy_level", "PUBLIC_TO_EVERYONE")
            .put("music_usage_consent", true)
            .put("creator_info_verified", true)
            .put("disclose", false)
            .put("comment", true)
            .put("video_made_with_ai", true)
        val form = network("tiktok").form(saved) as TikTokForm
        assertTrue(form.direct)
        // a draft keeps the Direct Post as set up on the web, without the
        // consent given there: the web composer asks for it again
        val kept = form.settings(saved)
        assertEquals("DIRECT_POST", kept.getString("content_posting_method"))
        assertEquals("PUBLIC_TO_EVERYONE", kept.getString("privacy_level"))
        assertTrue(kept.getBoolean("comment"))
        assertFalse(kept.has("music_usage_consent"))
        assertFalse(kept.has("creator_info_verified"))
        // scheduling or changing it here needs fresh consent the app can't take
        assertNotNull(form.missing())

        val inbox = form.copy(direct = false).settings(saved)
        assertEquals("UPLOAD", inbox.getString("content_posting_method"))
        listOf("music_usage_consent", "creator_info_verified", "privacy_level", "disclose").forEach {
            assertFalse(it, inbox.has(it))
        }
        assertFalse(inbox.getBoolean("comment"))
        // the settings the form doesn't edit stay
        assertTrue(inbox.getBoolean("video_made_with_ai"))
        assertEquals("tiktok", inbox.getString("__type"))
    }

    @Test
    fun xPostsAndArticles() {
        val post = XForm(whoCanReply = "following", community = "https://x.com/i/communities/1493446837214187523",
            madeWithAi = true).json()
        assertEquals(setOf("post_type", "who_can_reply_post", "made_with_ai", "paid_partnership", "community"), keys(post))
        assertEquals("post", post.getString("post_type"))
        assertEquals("following", post.getString("who_can_reply_post"))
        assertTrue(post.getBoolean("made_with_ai"))
        assertFalse(post.getBoolean("paid_partnership"))
        // no community: none is sent
        assertFalse(XForm().json().has("community"))
        assertEquals("everyone", XForm().json().getString("who_can_reply_post"))
        assertNotNull(XForm(community = "https://x.com/someone").missing())

        val article = XForm(article = true, articleTitle = "Long read").json()
        assertEquals(setOf("post_type", "article_title", "article_status"), keys(article))
        assertEquals("draft", article.getString("article_status"))
        assertNotNull(XForm(article = true).missing())
        roundTrips("x", XForm(whoCanReply = "verified", paidPartnership = true))
        roundTrips("x-own-key", XForm(article = true, articleTitle = "Long read", articleStatus = "published"))
        assertEquals("everyone", XForm.from(JSONObject().put("who_can_reply_post", "nobody")).whoCanReply)
    }

    @Test
    fun instagramTypesCollaboratorsAndTrialReels() {
        val json = InstagramForm(collaborators = "@one, two  three", trialReel = true).json()
        assertEquals("post", json.getString("post_type"))
        val collaborators = json.getJSONArray("collaborators")
        assertEquals(3, collaborators.length())
        assertEquals("@one", collaborators.getJSONObject(0).getString("label"))
        assertTrue(json.getBoolean("is_trial_reel"))
        assertEquals("MANUAL", json.getString("graduation_strategy"))
        assertNotNull(InstagramForm(collaborators = "a, b, c, d").missing())

        val story = InstagramForm(story = true).json()
        assertEquals("story", story.getString("post_type"))
        assertFalse(story.has("is_trial_reel"))
        assertFalse(InstagramForm().json().has("graduation_strategy"))

        val saved = JSONObject().put("post_type", "post")
            .put("collaborators", JSONArray().put(JSONObject().put("label", "one").put("value", "one")))
            .put("audio", JSONObject().put("id", "a-1"))
        val form = network("instagram").form(saved) as InstagramForm
        assertEquals("one", form.collaborators)
        // the audio picked on the web stays
        assertEquals("a-1", form.copy(story = true).settings(saved).getJSONObject("audio").getString("id"))
        roundTrips("instagram", InstagramForm(collaborators = "one, two", trialReel = true, graduation = "SS_PERFORMANCE"))
    }

    @Test
    fun pinterestNeedsABoard() {
        assertEquals("Choose a board.", PinterestForm().missing())
        val json = PinterestForm(board = "1234", title = " Pin ", link = "https://example.com").json()
        assertEquals("1234", json.getString("board"))
        assertEquals("Pin", json.getString("title"))
        assertEquals("https://example.com", json.getString("link"))
        assertEquals(setOf("board"), keys(PinterestForm(board = "1234").json()))
        // the pin colour chosen on the web stays
        val saved = JSONObject().put("board", "1").put("dominant_color", "#fff")
        assertEquals("#fff", PinterestForm(board = "2").settings(saved).getString("dominant_color"))
        roundTrips("pinterest", PinterestForm(board = "1234", title = "Pin"))
    }

    @Test
    fun discordAndSlackNeedAChannel() {
        assertEquals("Choose a channel.", ChannelForm().missing())
        assertEquals(JSONObject().put("channel", "c-1").toString(), ChannelForm("c-1").json().toString())
        roundTrips("discord", ChannelForm("c-1"))
        roundTrips("slack", ChannelForm("c-2"))
    }

    @Test
    fun redditSendsOneSubredditLikeTheWeb() {
        val restrictions = JSONObject("""
            {"subreddit": "/r/selfhosted/", "allow": ["self", "link"], "is_flair_required": true,
             "flairs": [{"id": "f-1", "name": "Guide"}, {"id": "f-2", "name": "News"}]}
        """.trimIndent())
        val chosen = RedditForm(title = "Kept").choose(restrictions)
        assertEquals("self", chosen.type)
        assertEquals("Kept", chosen.title)
        assertEquals("Choose a flair.", chosen.missing())
        assertEquals("Add the link.", chosen.copy(type = "link", flair = chosen.flairs[0]).missing())

        val form = chosen.copy(title = "Hello Reddit", flair = chosen.flairs[1])
        assertNull(form.missing())
        val json = form.json()
        assertEquals(setOf("subreddit"), keys(json))
        val value = json.getJSONArray("subreddit").getJSONObject(0).getJSONObject("value")
        assertEquals("/r/selfhosted/", value.getString("subreddit"))
        assertEquals("Hello Reddit", value.getString("title"))
        assertEquals("self", value.getString("type"))
        assertEquals("", value.getString("url"))
        assertTrue(value.getBoolean("is_flair_required"))
        assertEquals("f-2", value.getJSONObject("flair").getString("id"))
        assertEquals("News", value.getJSONObject("flair").getString("name"))
        assertEquals(0, value.getJSONArray("media").length())
        roundTrips("reddit", form)

        // nothing chosen: an empty list, which only a draft can save
        assertEquals(0, RedditForm().json().getJSONArray("subreddit").length())
        assertEquals("Choose a subreddit.", RedditForm().missing())
    }

    @Test
    fun googleBusinessSendsTheFieldsOfItsType() {
        val standard = GmbForm().json()
        assertEquals(setOf("topicType", "callToActionType"), keys(standard))
        assertEquals("STANDARD", standard.getString("topicType"))
        assertEquals("NONE", standard.getString("callToActionType"))

        assertEquals("Add the link of the button.", GmbForm(callToAction = "BOOK").missing())
        assertNull(GmbForm(callToAction = "CALL").missing())
        assertFalse(GmbForm(callToAction = "CALL", callToActionUrl = "https://x.test").json().has("callToActionUrl"))

        val event = GmbForm(topicType = "EVENT", eventTitle = "Opening", eventStartDate = "2026-12-10",
            eventEndDate = "2026-12-11", eventStartTime = "09:00", offerCouponCode = "SAVE")
        assertNull(event.missing())
        assertEquals(setOf("topicType", "callToActionType", "eventTitle", "eventStartDate", "eventEndDate", "eventStartTime"),
            keys(event.json()))

        val offer = GmbForm(topicType = "OFFER", eventTitle = "20% off", offerCouponCode = "SAVE20")
        assertEquals("Choose the start and end dates.", offer.missing())
        val offerJson = offer.copy(eventStartDate = "2026-12-10", eventEndDate = "2026-12-20").json()
        assertEquals("SAVE20", offerJson.getString("offerCouponCode"))
        assertFalse(offerJson.has("eventStartTime"))
        roundTrips("gmb", event.copy(offerCouponCode = ""))
    }

    @Test
    fun theFormsTheAppHadBeforeKeepTheirPayloads() {
        assertEquals("""{"post_as_images_carousel":true,"carousel_name":"Deck"}""",
            LinkedinForm(carousel = true, carouselName = " Deck ").json().toString())
        assertEquals("""{"post_type":"story"}""", FacebookForm(story = true).json().toString())
        assertEquals("{}", NoSettings.json().toString())
    }

    @Test
    fun aNetworkWithoutAFormKeepsItsSavedSettings() {
        val saved = JSONObject().put("title", "On the web").put("tags", JSONArray().put("a"))
        assertSame(saved, WebSettings.settings(saved))
        assertEquals("{}", WebSettings.settings(null).toString())
    }

    @Test
    fun theServersCheckDecidesEveryChannel() {
        fun check(vararg pairs: Pair<String, Any>) = JSONObject().put("valid", true).put("errors", true).apply {
            pairs.forEach { (key, value) -> put(key, value) }
        }
        assertNull(validationProblem(check(), "schedule", XForm()))
        assertEquals("The server couldn't validate this channel.", validationProblem(null, "schedule", XForm()))
        assertEquals("Add a caption or an attachment.", validationProblem(check("emptyContent" to true), "draft", XForm()))
        // a draft saves with settings still to finish
        assertNull(validationProblem(check("valid" to false, "settingsError" to "Board is required"), "draft", PinterestForm()))
        assertEquals("Board is required",
            validationProblem(check("valid" to false, "settingsError" to "Board is required"), "schedule", PinterestForm()))
        // without a form here, the user is sent to the web to set it
        assertEquals("Choose a Whop company Set this channel's settings in PostDelegate on the web.",
            validationProblem(check("valid" to false, "settingsError" to "Choose a Whop company"), "schedule", WebSettings))
        assertEquals("This channel is off or unavailable.", validationProblem(check("disabled" to true), "schedule", NoSettings))
        assertNull(validationProblem(check("disabled" to true), "update", NoSettings))
        assertEquals("Videos must be under 60 seconds",
            validationProblem(check("errors" to "Videos must be under 60 seconds"), "update", NoSettings))
        assertEquals("The caption or a follow-up is too long for this channel (up to 280 characters).",
            validationProblem(check("tooLong" to true, "maximumCharacters" to 280), "schedule", XForm()))
    }

    @Test
    fun eachChannelSendsItsOwnCaptionAndFollowUps() {
        val image = Attachment("m-1", "https://cdn.example/a.png", "a.png", "ready", null)
        val followUps = listOf(FollowUp("Second", 5), FollowUp("Third line\nnext", 0))
        val request = postRequest(
            "schedule", Instant.parse("2026-12-08T09:00:00Z"), "g-1",
            listOf(
                ChannelPost("x-1", XForm().json(), newEntries(contentHtml("Shared"), listOf(image), followUps)),
                ChannelPost("yt-1", YoutubeForm("Title", "public").json(),
                    newEntries(contentHtml("Own caption"), listOf(image), emptyList())),
            ),
        )
        val posts = request.getJSONArray("posts")
        val x = posts.getJSONObject(0)
        assertEquals("x-1", x.getJSONObject("integration").getString("id"))
        assertEquals("g-1", x.getString("group"))
        val thread = x.getJSONArray("value")
        assertEquals(3, thread.length())
        assertEquals("<p>Shared</p>", thread.getJSONObject(0).getString("content"))
        assertEquals("m-1", thread.getJSONObject(0).getJSONArray("image").getJSONObject(0).getString("id"))
        assertEquals("<p>Second</p>", thread.getJSONObject(1).getString("content"))
        assertEquals(5, thread.getJSONObject(1).getInt("delay"))
        assertEquals(0, thread.getJSONObject(1).getJSONArray("image").length())
        assertEquals("<p>Third line</p><p>next</p>", thread.getJSONObject(2).getString("content"))
        assertFalse(thread.getJSONObject(1).has("id"))
        assertEquals("<p>a &lt;b&gt; &amp; &#39;c&#39; &quot;d&quot;</p>", contentHtml(" a <b> & 'c' \"d\" "))

        val youtube = posts.getJSONObject(1).getJSONArray("value")
        assertEquals(1, youtube.length())
        assertEquals("<p>Own caption</p>", youtube.getJSONObject(0).getString("content"))
        assertEquals("public", posts.getJSONObject(1).getJSONObject("settings").getString("type"))
    }

    @Test
    fun functionListsAreReadSafely() {
        val boards = JSONArray().put(JSONObject().put("id", "1").put("name", "Recipes‮"))
            .put(JSONObject().put("id", "2").put("name", "  "))
            .put(JSONObject().put("name", "no id"))
        assertEquals(listOf(Option("1", "Recipes"), Option("2", "2")), options(boards))
        // the dashboard function answers false when the network refused
        assertNull(options(false))
        assertNull(options(JSONObject()))
        assertEquals("A B", optionLabel("A​ \n B", "id"))
    }

    @Test
    fun anUploadIsReadUntilItIsProcessed() = runBlocking {
        val processing = Attachment("m-1", "https://cdn.example/a.mov", "a.mov", "processing", null)
        val ready = processing.copy(path = "https://cdn.example/a.mp4", status = "ready")
        var reads = 0
        val done = processed(processing, pause = 0) { reads++; if (reads < 3) processing else ready }
        assertEquals(ready, done)
        assertEquals(3, reads)

        var capped = 0
        val stillProcessing = processed(processing, attempts = 4, pause = 0) { capped++; processing }
        assertEquals("processing", stillProcessing.status)
        assertEquals(4, capped)

        var none = 0
        assertEquals(ready, processed(ready, pause = 0) { none++; ready })
        assertEquals(0, none)
    }

    @Test
    fun heicPhotosAreRefusedBeforeUploading() {
        assertNotNull(unsupportedUpload("image/heic", "IMG_1.HEIC"))
        assertNotNull(unsupportedUpload("image/heif", null))
        assertNotNull(unsupportedUpload(null, "photo.heic"))
        assertNotNull(unsupportedUpload("application/octet-stream", "photo.HEIF"))
        assertNull(unsupportedUpload("image/jpeg", "photo.jpg"))
        assertNull(unsupportedUpload("video/mp4", null))
        assertTrue("image/heic" !in attachableTypes)
    }
}
