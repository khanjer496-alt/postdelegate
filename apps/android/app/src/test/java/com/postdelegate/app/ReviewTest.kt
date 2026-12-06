package com.postdelegate.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class ReviewTest {
    // the shape GET /approvals/review returns
    private val queue = JSONArray("""
        [
          {
            "id": "post-1", "group": "g-1", "content": "<p>Hello</p>",
            "image": "[{\"id\":\"m-1\",\"path\":\"https://cdn.example/a.mp4\",\"thumbnail\":\"https://cdn.example/a.jpg\"}]",
            "publishDate": "2026-12-08T09:00:00.000Z", "approvalStatus": "IN_REVIEW",
            "agentSource": "Claude", "creationMethod": "MCP", "createdAt": "2026-12-06T10:00:00.000Z",
            "updatedAt": "2026-12-06T10:05:00.123Z",
            "integration": {"id": "c-1", "name": "Shop", "picture": "/uploads/a.png", "providerIdentifier": "instagram"},
            "submittedBy": "Claude", "submittedAt": "2026-12-06T10:05:00.000Z", "changesRequested": null
          },
          {
            "id": "post-2", "group": "g-2", "content": "Plain", "image": null,
            "publishDate": "2026-12-07T09:00:00.000Z", "approvalStatus": "CHANGES_REQUESTED",
            "agentSource": null, "updatedAt": "2026-12-06T11:00:00.000Z",
            "integration": {"id": "c-2", "name": "Page", "picture": null, "providerIdentifier": "facebook"},
            "submittedBy": "Sam", "submittedAt": "2026-12-06T09:00:00.000Z",
            "changesRequested": {"by": "Ana", "comment": "Shorter please", "at": "2026-12-06T11:00:00.000Z"}
          },
          {"id": "post-3", "group": "g-3", "publishDate": "not a date"},
          {"group": "g-4", "publishDate": "2026-12-07T09:00:00.000Z"}
        ]
    """.trimIndent())

    @Test
    fun readsTheQueueAndSkipsRowsItCannotAct() {
        val items = parseReviewQueue(queue)
        assertEquals(listOf("post-1", "post-2"), items.map(ReviewItem::id))

        val agent = items[0]
        assertEquals("g-1", agent.group)
        assertEquals("IN_REVIEW", agent.approval)
        assertEquals(Instant.parse("2026-12-08T09:00:00Z"), agent.publishDate)
        assertEquals(Instant.parse("2026-12-06T10:05:00.123Z"), agent.updatedAt)
        assertEquals("Shop", agent.channelName)
        assertEquals("instagram", agent.provider)
        assertEquals("From Claude", agent.sender)
        assertTrue(agent.media!!.video)
        assertEquals("https://cdn.example/a.jpg", agent.media!!.thumbnail)
        assertNull(agent.changesRequested)
        assertFalse(agent.remainingThreadReview)

        val person = items[1]
        assertEquals("Submitted by Sam", person.sender)
        assertNull(person.media)
        assertEquals(ReviewChanges("Ana", "Shorter please"), person.changesRequested)
    }

    @Test
    fun aPostNobodyIsNamedForWasSentForReview() {
        val row = JSONArray().put(
            JSONObject(queue.getJSONObject(1).toString()).put("submittedBy", JSONObject.NULL),
        )
        assertEquals("Sent for review", parseReviewQueue(row).single().sender)
    }

    @Test
    fun everyMemberSeesReviewButOnlyApproversDecide() {
        assertTrue(ReviewAccess.parse(JSONObject().put("canApprove", true).put("isAdmin", false)).canApprove)
        assertFalse(ReviewAccess.parse(JSONObject().put("canApprove", false).put("isAdmin", true)).canApprove)
        // settings that did not load, or a value that isn't a boolean, decide nothing
        assertFalse(ReviewAccess.parse(null).canApprove)
        assertFalse(ReviewAccess.parse(JSONObject().put("canApprove", "true")).canApprove)

        assertEquals(ReviewActions(approve = true, requestChanges = true, reject = true), reviewActions(true, "IN_REVIEW"))
        // changes are asked for on a post in review only, like the web
        assertEquals(ReviewActions(approve = true, requestChanges = false, reject = true), reviewActions(true, "CHANGES_REQUESTED"))
        assertEquals(ReviewActions(false, false, false), reviewActions(false, "IN_REVIEW"))
        // a post that left the queue can't be decided on from here
        listOf("APPROVED", "REJECTED", "NONE", "").forEach {
            assertEquals(ReviewActions(false, false, false), reviewActions(true, it))
        }
    }

    @Test
    fun anApprovalNamesTheVersionShown() {
        val version = Instant.parse("2026-12-06T10:05:00.123Z")
        assertEquals("2026-12-06T10:05:00.123Z", approveRequest(version).getString("expectedUpdatedAt"))
        assertEquals(1, approveRequest(version).length())
        assertEquals(0, approveRequest(null).length())
    }

    @Test
    fun requestChangesNeedsWhatToChange() {
        assertEquals("Shorter", requestChangesRequest("  Shorter \n").getString("comment"))
        assertThrows { requestChangesRequest("   ") }
        assertThrows { requestChangesRequest("x".repeat(REVIEW_COMMENT_LIMIT + 1)) }
    }

    @Test
    fun aRejectionReasonIsOptional() {
        assertEquals(0, rejectRequest("  ").length())
        assertEquals("Off brand", rejectRequest(" Off brand ").getString("comment"))
    }

    @Test
    fun theApprovalSaysWhenThePostGoesOut() {
        assertEquals("Approved, publishing now.", approvedMessage(JSONObject().put("publishedNow", true)))
        assertEquals("Approved and scheduled.", approvedMessage(JSONObject().put("publishedNow", false)))
        assertEquals("Approved and scheduled.", approvedMessage(JSONObject()))
    }

    // the shape GET /posts/group/:group returns
    private fun group(rootId: String) = JSONObject("""
        {
          "group": "g-1",
          "posts": [
            {"id": "$rootId", "state": "DRAFT", "approvalStatus": "IN_REVIEW", "publishDate": "2026-12-08T09:00:00.000Z",
             "updatedAt": "2026-12-06T10:07:00.000Z", "content": "Hello", "image": []},
            {"id": "reply-1", "parentPostId": "$rootId", "content": "Reply", "image": []}
          ]
        }
    """.trimIndent())

    @Test
    fun theVersionIsTheServersCurrentRootOfThisPost() {
        val version = reviewVersion("post-1", group("post-1"))!!
        assertEquals("IN_REVIEW", version.approval)
        assertEquals("DRAFT", version.state)
        // newer than the queue's copy: it is what the screen shows, so it is what is approved
        assertEquals(Instant.parse("2026-12-06T10:07:00Z"), version.updatedAt)
        assertEquals(2, version.rows.size)
        // a group whose root is another post is never acted on
        assertNull(reviewVersion("post-1", group("post-9")))
        assertNull(reviewVersion("post-1", JSONObject()))
    }

    @Test
    fun theHistoryReadsLikeTheWeb() {
        val history = parseReviewHistory(JSONObject("""
            {"total": 4, "pages": 1, "items": [
              {"id": "a", "action": "CHANGES_REQUESTED", "actorType": "USER", "actorName": "Ana", "comment": "Shorter", "createdAt": "2026-12-06T11:00:00.000Z"},
              {"id": "b", "action": "SUBMITTED", "actorType": "AGENT", "actorName": null, "createdAt": "2026-12-06T10:00:00.000Z"},
              {"id": "c", "action": "APPROVED", "actorType": "CLIENT", "actorName": "Lee", "actorEmail": "lee@example.com"},
              {"id": "d", "action": "PUBLISHED", "actorType": "SYSTEM"},
              {"id": "e", "actorType": "USER"}
            ]}
        """.trimIndent()))
        assertEquals(
            listOf(
                "Ana asked for changes",
                "An AI agent sent it for review",
                "Lee (lee@example.com) approved it",
                "The post was published",
            ),
            history.map(ReviewHistoryEntry::sentence),
        )
        assertEquals("Shorter", history[0].comment)
        assertEquals(Instant.parse("2026-12-06T11:00:00Z"), history[0].at)
        assertNull(history[2].at)
    }

    private fun assertThrows(block: () -> Unit) {
        try {
            block()
        } catch (_: IllegalArgumentException) {
            return
        }
        throw AssertionError("expected the request to be refused")
    }
}
