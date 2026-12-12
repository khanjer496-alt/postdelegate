package com.postdelegate.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class ExistingPostTest {
    private val now = Instant.parse("2026-12-06T12:00:00Z")

    // the shape GET /posts/group/:group returns
    private fun group(state: String = "QUEUE", publishDate: String = "2026-12-08T09:00:00.000Z", approval: String? = null) =
        JSONObject("""
            {
              "group": "g-1",
              "integration": "channel-1",
              "settings": {"__type": "youtube", "title": "Old title", "type": "public", "tags": [{"value": "a"}]},
              "posts": [
                {
                  "id": "post-1", "group": "g-1", "state": "$state", "publishDate": "$publishDate",
                  "integrationId": "channel-1", "parentPostId": null,
                  "approvalStatus": ${approval?.let { "\"$it\"" } ?: "null"},
                  "content": "<p><strong>Hello</strong></p>", "delay": 0, "intervalInDays": 7,
                  "tags": [{"tag": {"name": "Launch", "color": "#fff"}}],
                  "integration": {"id": "channel-1", "name": "Channel", "providerIdentifier": "youtube"},
                  "image": [{"id": "m-1", "path": "https://cdn.example/a.png", "alt": "A", "thumbnail": null, "name": "a.png"}]
                },
                {
                  "id": "post-2", "group": "g-1", "state": "$state", "publishDate": "$publishDate",
                  "integrationId": "channel-1", "parentPostId": "post-1",
                  "content": "<p>Reply</p>", "delay": 5, "image": []
                }
              ],
              "siblings": []
            }
        """.trimIndent())

    @Test
    fun readsTheSavedPost() {
        val post = ExistingPost.parse(group())!!
        assertEquals("g-1", post.group)
        assertEquals("channel-1", post.channelId)
        assertEquals("youtube", post.provider)
        assertEquals("QUEUE", post.state)
        assertEquals("", post.approval)
        assertEquals(Instant.parse("2026-12-08T09:00:00Z"), post.publishDate)
        assertEquals("<p><strong>Hello</strong></p>", post.content)
        assertEquals(listOf("m-1"), post.media.map(Attachment::id))
        assertEquals("A", post.media.single().alt)
        assertEquals(2, post.entries.size)
        assertEquals(7, post.repeatDays)
        assertEquals("Launch", post.tags.getJSONObject(0).getString("label"))
        assertTrue(post.formatted)
    }

    @Test
    fun refusesAPostItCannotSaveBackWhole() {
        val broken = group()
        broken.getJSONArray("posts").getJSONObject(0).getJSONArray("image").put(JSONObject().put("path", "x.png"))
        assertNull(ExistingPost.parse(broken))
        assertNull(ExistingPost.parse(JSONObject().put("posts", JSONArray())))
    }

    @Test
    fun anUpdateKeepsTheGroupTheEntryIdsAndTheReplies() {
        val post = ExistingPost.parse(group())!!
        val first = postEntry("post-1", "<p>New text</p>", post.media)
        val settings = YoutubeForm.from(post.settings).copy(title = "New title").merge(post.settings)
        val request = postRequest(
            "update", post.publishDate!!, post.group, listOf(ChannelPost(post.channelId, settings, post.entries(first))),
            post.tags, post.repeatDays,
        )

        assertEquals("update", request.getString("type"))
        assertEquals("2026-12-08T09:00:00Z", request.getString("date"))
        // a save without them would clear the tags and stop the post repeating
        assertEquals("Launch", request.getJSONArray("tags").getJSONObject(0).getString("value"))
        assertEquals(7, request.getInt("inter"))
        val saved = request.getJSONArray("posts").getJSONObject(0)
        assertEquals("g-1", saved.getString("group"))
        assertEquals("channel-1", saved.getJSONObject("integration").getString("id"))
        val values = saved.getJSONArray("value")
        assertEquals(2, values.length())
        assertEquals("post-1", values.getJSONObject(0).getString("id"))
        assertEquals("<p>New text</p>", values.getJSONObject(0).getString("content"))
        val image = values.getJSONObject(0).getJSONArray("image").getJSONObject(0)
        assertEquals("m-1", image.getString("id"))
        assertEquals("https://cdn.example/a.png", image.getString("path"))
        assertEquals("A", image.getString("alt"))
        assertEquals("post-2", values.getJSONObject(1).getString("id"))
        assertEquals("<p>Reply</p>", values.getJSONObject(1).getString("content"))
        assertEquals(5, values.getJSONObject(1).getInt("delay"))
        // the form's field changes, the settings set on the web stay
        val sentSettings = saved.getJSONObject("settings")
        assertEquals("New title", sentSettings.getString("title"))
        assertEquals("public", sentSettings.getString("type"))
        assertEquals(1, sentSettings.getJSONArray("tags").length())
    }

    @Test
    fun aDuplicateCreatesNewEntries() {
        val post = ExistingPost.parse(group())!!
        val values = post.entries(postEntry(null, post.content, post.media), copy = true)
        assertEquals(2, values.length())
        assertFalse(values.getJSONObject(0).has("id"))
        assertFalse(values.getJSONObject(1).has("id"))
        assertEquals("<p>Reply</p>", values.getJSONObject(1).getString("content"))
        // the saved post is left as it was
        assertEquals("post-2", post.entries[1].getString("id"))
    }

    @Test
    fun postNowSendsTheSavedPostUnchanged() {
        val post = ExistingPost.parse(group(state = "DRAFT"))!!
        val request = post.request("now", now)
        assertEquals("now", request.getString("type"))
        assertEquals(1, request.getJSONArray("tags").length())
        assertEquals(7, request.getInt("inter"))
        val saved = request.getJSONArray("posts").getJSONObject(0)
        assertEquals("<p><strong>Hello</strong></p>", saved.getJSONArray("value").getJSONObject(0).getString("content"))
        assertEquals("Old title", saved.getJSONObject("settings").getString("title"))
    }

    @Test
    fun refusesAGroupThatIsNotOneChannelsThread() {
        val otherChannel = group()
        otherChannel.getJSONArray("posts").getJSONObject(1).put("integrationId", "channel-2")
        assertNull(ExistingPost.parse(otherChannel))

        val twoPosts = group()
        twoPosts.getJSONArray("posts").getJSONObject(1).put("parentPostId", JSONObject.NULL)
        assertNull(ExistingPost.parse(twoPosts))
    }

    @Test
    fun aPlainTextCaptionIsNotHtml() {
        assertFalse(isHtml("Line one\nLine <3 two\n\nLine & three"))
        assertTrue(isHtml("<p>Hello</p>"))
        val plain = group()
        plain.getJSONArray("posts").getJSONObject(0).put("content", "Line one\n<b> is not a tag here? no")
        assertTrue(ExistingPost.parse(plain)!!.formatted)
        plain.getJSONArray("posts").getJSONObject(0).put("content", "Line one\nLine two")
        assertFalse(ExistingPost.parse(plain)!!.formatted)
    }

    @Test
    fun postNowAndRescheduleActOnTheServersCurrentCopy() {
        // edited on the web since the details opened: the fresh caption is what is sent
        val edited = group(state = "DRAFT")
        edited.getJSONArray("posts").getJSONObject(0).put("content", "<p>Edited on the web</p>")
        val current = currentPost(edited, "channel-1", now) { it.postNow }
        assertEquals("<p>Edited on the web</p>", current.request("now", now)
            .getJSONArray("posts").getJSONObject(0).getJSONArray("value").getJSONObject(0).getString("content"))

        fun refused(response: JSONObject, channel: String = "channel-1", allowed: (PostActions) -> Boolean) =
            runCatching { currentPost(response, channel, now, allowed) }.exceptionOrNull() as? ApiException

        // published, going out within the margin, or sent for review meanwhile
        assertEquals(409, refused(group(state = "PUBLISHED", publishDate = "2026-12-01T09:00:00.000Z")) { it.postNow }?.status)
        assertEquals(409, refused(group(publishDate = "2026-12-06T12:00:30.000Z")) { it.postNow }?.status)
        assertEquals(409, refused(group(publishDate = "2026-12-06T12:00:30.000Z")) { it.reschedule }?.status)
        assertEquals(409, refused(group(state = "DRAFT", approval = "IN_REVIEW")) { it.postNow }?.status)
        // another channel's group, or one the app can't read
        assertEquals(409, refused(group(), channel = "channel-2") { it.postNow }?.status)
        assertEquals(409, refused(JSONObject().put("posts", JSONArray())) { it.reschedule }?.status)
        assertNull(refused(group()) { it.reschedule })
    }

    @Test
    fun aNewPostSendsNoTagsAndNoRepeat() {
        val request = postRequest("draft", now, "g-2", listOf(ChannelPost("channel-1", JSONObject(), JSONArray())))
        assertEquals(0, request.getJSONArray("tags").length())
        assertFalse(request.has("inter"))
    }

    @Test
    fun plainParagraphsAreNotFormatting() {
        val plain = group()
        plain.getJSONArray("posts").getJSONObject(0).put("content", "<p>One</p><p>Two<br>three</p>")
        assertFalse(ExistingPost.parse(plain)!!.formatted)
    }

    @Test
    fun aLinkedInFormDropsTheCarouselNameItTurnedOff() {
        val saved = JSONObject().put("post_as_images_carousel", true).put("carousel_name", "Deck").put("other", 1)
        val form = network("linkedin").form(saved) as LinkedinForm
        assertTrue(form.carousel)
        val merged = form.copy(carousel = false).merge(saved)
        assertFalse(merged.getBoolean("post_as_images_carousel"))
        assertFalse(merged.has("carousel_name"))
        assertEquals(1, merged.getInt("other"))
    }

    @Test
    fun aPublishedStateTheServerNamesIsShownAsNamed() {
        // GET /posts (minified, "pl") and the full shape: the label only comes on such posts
        assertEquals("Sent to TikTok inbox", publishedLabel(JSONObject().put("s", "PUBLISHED").put("pl", "Sent to TikTok inbox")))
        assertEquals("Sent to TikTok inbox", publishedLabel(JSONObject().put("state", "PUBLISHED").put("publishedLabel", "Sent to TikTok inbox")))
        assertNull(publishedLabel(JSONObject().put("s", "PUBLISHED")))
        assertNull(publishedLabel(JSONObject().put("s", "PUBLISHED").put("pl", JSONObject.NULL)))
        assertNull(publishedLabel(JSONObject().put("s", "PUBLISHED").put("pl", " ")))

        assertEquals("Sent to TikTok inbox", postStatusText("PUBLISHED", "", "Sent to TikTok inbox"))
        assertEquals("Published", postStatusText("PUBLISHED", ""))
        // a label never names another state
        assertEquals("Scheduled", postStatusText("QUEUE", "", "Sent to TikTok inbox"))
        assertEquals("In review", postStatusText("PUBLISHED", "IN_REVIEW", "Sent to TikTok inbox"))

        val published = ExistingPost.parse(group(state = "PUBLISHED", publishDate = "2026-12-01T09:00:00.000Z"))
        assertEquals(
            "Sent to TikTok inbox. You can update its details here; it isn't sent again.",
            postActions(published, now, publishedLabel = "Sent to TikTok inbox").note,
        )
        assertTrue(postActions(published, now).note!!.startsWith("This post was published."))
    }

    @Test
    fun actionsFollowWhatTheServerAllows() {
        val queued = postActions(ExistingPost.parse(group()), now)
        assertTrue(queued.edit && queued.reschedule && queued.postNow && queued.delete && queued.duplicate)
        assertNull(queued.note)

        val published = postActions(ExistingPost.parse(group(state = "PUBLISHED", publishDate = "2026-12-01T09:00:00.000Z")), now)
        assertTrue(published.edit && published.delete && published.duplicate)
        assertFalse(published.reschedule || published.postNow)

        // queued with its time passed: it is going out now
        val publishing = postActions(ExistingPost.parse(group(publishDate = "2026-12-06T11:59:00.000Z")), now)
        assertTrue(publishing.edit)
        assertFalse(publishing.reschedule || publishing.postNow)

        val inReview = postActions(ExistingPost.parse(group(state = "DRAFT", approval = "IN_REVIEW")), now)
        assertFalse(inReview.edit || inReview.reschedule || inReview.postNow)
        assertTrue(inReview.delete)

        val changesRequested = postActions(ExistingPost.parse(group(state = "DRAFT", approval = "CHANGES_REQUESTED")), now)
        assertTrue(changesRequested.edit)
        assertFalse(changesRequested.reschedule || changesRequested.postNow)

        val failed = postActions(ExistingPost.parse(group(state = "ERROR", publishDate = "2026-12-01T09:00:00.000Z")), now)
        assertTrue(failed.edit && failed.reschedule && failed.postNow)

        val unreadable = postActions(null, now)
        assertFalse(unreadable.edit || unreadable.duplicate || unreadable.delete)
    }
}
