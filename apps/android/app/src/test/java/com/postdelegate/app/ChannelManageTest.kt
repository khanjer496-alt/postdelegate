package com.postdelegate.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChannelManageTest {
    private val ready = ConnectedChannel("ch_1", "linkedin-page", "Acme", "123", "ready", false)

    @Test
    fun theMenuOffersWhatTheWebMenuOffers() {
        assertEquals(
            listOf(ChannelAction.Rename, ChannelAction.Customer, ChannelAction.TimeSlots, ChannelAction.Disable, ChannelAction.Delete),
            channelActions(ready),
        )
        val broken = channelActions(ready.copy(state = "reconnect"))
        assertEquals(ChannelAction.Reconnect, broken.first())
        assertTrue(ChannelAction.Disable in broken)
        val off = channelActions(ready.copy(state = "off"))
        assertTrue(ChannelAction.Enable in off)
        assertFalse(ChannelAction.Disable in off)
        assertTrue(ChannelAction.FinishOnWeb in channelActions(ready.copy(state = "incomplete")))
        assertTrue(ChannelAction.ResetName in channelActions(ready.copy(name = "Acme EU", originalName = "Acme")))
        assertTrue(
            ChannelAction.Preferences in channelActions(ready.copy(preferences = """[{"title":"Post as reel","value":false}]""")),
        )
    }

    @Test
    fun typedCredentialsAreUpdatedInsteadOfReconnected() {
        val field = ConnectField("password", "App password", true, "", null, "")
        val actions = channelActions(ready.copy(provider = "bluesky", state = "reconnect", fields = listOf(field)))
        assertFalse(ChannelAction.Reconnect in actions)
        assertTrue(ChannelAction.UpdateCredentials in actions)
    }

    @Test
    fun requestsNameOnlyTheChannelPicked() {
        assertEquals("/integrations/ch_1/custom-name", channelPath("ch_1", "custom-name"))
        assertEquals("""{"id":"ch_1"}""", channelIdBody("ch_1").toString())
        assertEquals("""{"name":""}""", nameBody("").toString())
    }

    @Test(expected = IllegalArgumentException::class)
    fun aChannelIdCannotReachAnotherPath() {
        channelPath("../posts", "time")
    }

    @Test(expected = IllegalArgumentException::class)
    fun anEmptyChannelIdIsNeverSent() {
        channelIdBody("")
    }

    @Test
    fun timeSlotsShowInTheWorkspaceZone() {
        // the web saves 01:00 in UTC+3 as -120 minutes
        assertEquals(60, localSlot(-120, 180))
        assertEquals("01:00", slotLabel(localSlot(-120, 180)))
        assertEquals("23:30", slotLabel(localSlot(30, -60)))
        // a new slot is saved in UTC, within the day
        assertEquals(1320, utcSlot(60, 180))
        assertEquals(60, localSlot(utcSlot(60, 180), 180))
        assertEquals(330, utcSlot(0, -330))
        assertEquals(
            """{"time":[{"time":-120},{"time":400}]}""",
            timeSlotsBody(listOf(-120, 400)).toString(),
        )
    }

    @Test
    fun preferencesChangeOnlyTheirValue() {
        val saved = JSONArray()
            .put(JSONObject().put("title", "Post as reel").put("value", false).put("name", "reel"))
            .put(JSONObject().put("title", "Notify").put("value", true))
            .put(JSONObject().put("value", true))
            .toString()
        val preferences = channelPreferences(saved)
        assertEquals(listOf("Post as reel", "Notify"), preferences.map(ChannelPreference::title))
        assertFalse(preferences[0].on)
        assertTrue(preferences[1].on)
        val body = preferencesBody(saved, mapOf(0 to true))
        val sent = JSONArray(body.getString("additionalSettings"))
        assertEquals(true, sent.getJSONObject(0).get("value"))
        assertEquals("reel", sent.getJSONObject(0).getString("name"))
        assertEquals(true, sent.getJSONObject(1).get("value"))
        assertEquals(3, sent.length())
        assertTrue(channelPreferences("[]").isEmpty())
        assertTrue(channelPreferences("not json").isEmpty())
    }

    @Test
    fun deletingWarnsAboutScheduledPostsAndTheNetworksNotice() {
        val plain = deleteChannelWarning(ready)
        assertTrue(plain.contains("Acme"))
        assertTrue(plain.contains("scheduled posts"))
        val notice = deleteChannelWarning(ready.copy(deletionNotice = "Meta deletes the data within 30 days."))
        assertTrue(notice.endsWith("Meta deletes the data within 30 days."))
    }

    @Test
    fun inboxChannelsStayManageableButAreNotPostingDestinations() {
        val response = JSONObject().put("integrations", JSONArray()
            .put(JSONObject().put("id", "inbox").put("identifier", "example").put("state", "ready").put("messagingOnly", true))
            .put(JSONObject().put("id", "publish").put("identifier", "another").put("state", "ready")))
        val channels = parseConnectedChannels(response)
        assertEquals(listOf("inbox", "publish"), channels.map(ConnectedChannel::id))
        assertEquals(listOf("publish"), channels.filter(ConnectedChannel::usableInDraft).map(ConnectedChannel::id))
        assertFalse(channels.first().ready)
        assertFalse(channels.first().copy(state = "reconnect").usableInDraft)
        assertTrue(ChannelAction.Disable in channelActions(channels.first()))
        assertFalse(ChannelAction.TimeSlots in channelActions(channels.first()))
    }

    @Test
    fun theListCarriesWhatManagingAChannelNeeds() {
        val response = JSONObject().put(
            "integrations",
            JSONArray()
                .put(
                    JSONObject()
                        .put("id", "ch_1").put("identifier", "bluesky").put("name", "Me EU").put("originalName", "Me")
                        .put("internalId", "did:plc:1").put("state", "ready").put("picture", "/no-picture.jpg")
                        .put("customer", JSONObject().put("id", "cu_1").put("name", "Client A"))
                        .put("time", JSONArray().put(JSONObject().put("time", 120)).put(JSONObject().put("time", -60)))
                        .put("customFields", JSONArray().put(JSONObject().put("key", "password").put("label", "App password")))
                        .put("additionalSettings", "[]")
                        .put("dataDeletionNotice", JSONObject.NULL),
                )
                .put(
                    JSONObject().put("id", "ch_2").put("identifier", "x").put("name", "Old").put("state", "removed"),
                )
                .put(
                    JSONObject().put("id", "ch_3").put("identifier", "x").put("name", "").put("disabled", true)
                        .put("customer", JSONObject.NULL),
                ),
        )
        val channels = parseConnectedChannels(response)
        assertEquals(listOf("ch_1", "ch_3"), channels.map(ConnectedChannel::id))
        val first = channels[0]
        assertEquals("Me", first.originalName)
        assertEquals("Client A", first.customer)
        assertEquals(listOf(120, -60), first.times)
        assertEquals(listOf("password"), first.fields.map(ConnectField::key))
        assertNull(first.deletionNotice)
        assertNull(first.picture)
        val second = channels[1]
        assertEquals("off", second.state)
        assertEquals("X", second.name)
        assertEquals(second.name, second.originalName)
        assertNull(second.customer)
        assertEquals("[]", second.preferences)
    }
}
