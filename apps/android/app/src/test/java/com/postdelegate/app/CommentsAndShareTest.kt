package com.postdelegate.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class CommentsAndShareTest {
    @Test
    fun readsTheChannelsAndPostsWithComments() {
        val channels = parseCommentChannels(JSONArray("""
            [{"id": "ch-1", "name": "Shop", "picture": "/no-picture.jpg", "identifier": "instagram-standalone"}, {"name": "no id"}]
        """.trimIndent()))
        assertEquals(listOf(AnalyticsChannelRef("ch-1", "Shop", "instagram-standalone", null)), channels)
        // the view turned off answers with an error object, not a list
        assertTrue(parseCommentChannels(JSONObject().put("statusCode", 404)).isEmpty())

        val posts = parseCommentPosts(JSONArray("""
            [
              {"id": "17900", "caption": "New drop", "permalink": "https://instagram.com/p/x", "createdAt": "2026-12-01T09:00:00+0000", "comments": 3},
              {"id": "17901", "caption": null, "createdAt": "2026-12-02T09:00:00.000Z", "comments": -1}
            ]
        """.trimIndent()))
        assertEquals("New drop", posts[0].caption)
        // Instagram's offset without a colon
        assertEquals(Instant.parse("2026-12-01T09:00:00Z"), posts[0].createdAt)
        assertNull(parseCommentPosts(JSONArray().put(JSONObject().put("id", "p").put("createdAt", "yesterday")))[0].createdAt)
        assertEquals("", posts[1].caption)
        assertEquals(Instant.parse("2026-12-02T09:00:00Z"), posts[1].createdAt)
        assertEquals(0, posts[1].comments)
    }

    @Test
    fun readsACommentThread() {
        val thread = parsePostComments(JSONObject("""
            {
              "comments": [
                {
                  "id": "c-2", "text": "Price?", "username": "ana", "createdAt": "2026-12-02T10:00:00.000Z", "hidden": false, "own": false,
                  "replies": [
                    {"id": "r-1", "text": "DM us", "username": "shop", "createdAt": "2026-12-02T10:05:00.000Z", "hidden": false, "own": true,
                     "replies": [{"id": "deep", "text": "x", "username": "y", "replies": []}]}
                  ]
                },
                {"id": "c-1", "text": "Nice", "username": "bo", "createdAt": "2026-12-01T10:00:00.000Z", "hidden": true, "own": false, "replies": []},
                {"text": "no id"}
              ],
              "rules": [],
              "autoReplies": {"c-1": "replied"}
            }
        """.trimIndent()))
        assertEquals(listOf("c-2", "c-1"), thread.comments.map { it.id })
        val reply = thread.comments[0].replies.single()
        assertEquals("r-1", reply.id)
        assertTrue(reply.own)
        assertTrue(reply.replies.isEmpty())
        assertTrue(thread.comments[1].hidden)
        assertEquals(mapOf("c-1" to "replied"), thread.autoReplies)
    }

    @Test
    fun aReplyGoesToTheCommentItWasWrittenFor() {
        val draft = ReplyDraft("ch 1", "Shop", "178_99/2", "ana", "Price?")
        assertEquals("/comments/ch%201/comments/178_99%2F2/reply", draft.path)
        assertEquals("""{"message":"DM us"}""", draft.body("  DM us \n").toString())
        assertEquals("/comments/ch-1/posts", commentPostsPath("ch-1"))
        assertEquals("/comments/ch-1/posts/17900", postCommentsPath("ch-1", "17900"))
    }

    @Test
    fun takesTheFilesAndTextAnotherAppShared() {
        val share = sharedContent(
            "android.intent.action.SEND_MULTIPLE",
            listOf(
                "content://media/external/images/media/12",
                "content://media/external/images/media/12",
                "file:///sdcard/DCIM/a.jpg",
                "content://com.postdelegate.app.androidx-startup/x",
                "content://user@media/external/1",
                null,
                "content://com.google.android.apps.photos.contentprovider/-1/1/content%3A%2F%2Fmedia/ORIGINAL/NONE/1",
            ),
            "  Our new drop  ",
            id = "share-1",
        )!!
        assertEquals("share-1", share.id)
        assertEquals("Our new drop", share.text)
        // a path, the app's own content, a user part and a duplicate are never read
        assertEquals(
            listOf(
                "content://media/external/images/media/12",
                "content://com.google.android.apps.photos.contentprovider/-1/1/content%3A%2F%2Fmedia/ORIGINAL/NONE/1",
            ),
            share.files,
        )
        assertEquals(5, share.skipped)

        val many = sharedContent("android.intent.action.SEND_MULTIPLE", (1..15).map { "content://media/external/images/media/$it" }, null)!!
        assertEquals(MAX_SHARED_FILES, many.files.size)
        assertEquals(5, many.skipped)

        val text = sharedContent("android.intent.action.SEND", emptyList(), "x".repeat(MAX_SHARED_TEXT + 10))!!
        assertEquals(MAX_SHARED_TEXT, text.text.length)
        assertTrue(text.files.isEmpty())

        assertNull(sharedContent("android.intent.action.SEND", listOf("file:///a.png"), "   "))
        assertNull(sharedContent("android.intent.action.VIEW", listOf("content://media/1"), "hi"))
        // what ShareActivity hands on is checked again
        assertEquals(listOf("content://media/1"), sharedContent(ACTION_SHARE_TO_COMPOSER, listOf("content://media/1", "file:///x"), "")!!.files)
    }

    @Test
    fun onlyFilesAPostCanAttachAreUploaded() {
        assertNull(sharedFileProblem("image/jpeg", "a.jpg"))
        assertNull(sharedFileProblem("VIDEO/MP4; codecs=avc1", "a.mp4"))
        assertNull(sharedFileProblem("image/jpg", "a.jpg"))
        // a provider that names no type is left to the server, like a picked file
        assertNull(sharedFileProblem(null, null))
        assertTrue(sharedFileProblem("image/heic", "a.heic")!!.startsWith("HEIC photos can't be posted"))
        assertTrue(sharedFileProblem("image/jpeg", "IMG_1.HEIC")!!.startsWith("HEIC"))
        assertEquals(
            "clip.mov can't be attached to a post. Choose a JPEG, PNG, WebP, GIF or MP4.",
            sharedFileProblem("video/quicktime", "clip.mov"),
        )
    }

    @Test
    fun mediaChangesNameOnlyTheFileAndTheAltText() {
        assertEquals("/media/m-1", mediaPath("m-1"))
        assertEquals("/media/a%2F..%2Fb", mediaPath("a/../b"))
        // no thumbnail fields: the thumbnail a video was given on the web stays
        val body = mediaInformationRequest("m-1", "  A red bike  ")
        assertEquals(setOf("id", "alt"), body.keys().asSequence().toSet())
        assertEquals("A red bike", body.getString("alt"))
        assertEquals("", mediaInformationRequest("m-1", "   ").getString("alt"))
    }
}
