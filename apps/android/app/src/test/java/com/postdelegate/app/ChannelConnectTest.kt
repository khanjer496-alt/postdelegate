package com.postdelegate.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.URI
import java.net.URLDecoder

class ChannelConnectTest {
    private val attempt = "A".repeat(20) + "b_c-" + "9".repeat(19)
    private val now = 1_800_000_000_000L
    private val pending = PendingConnect(attempt, "linkedin-page", "LinkedIn Page", null, now - 60_000)

    private fun query(path: String): Map<String, String> =
        URI("https://app.postdelegate.com/api$path").rawQuery.split('&').associate {
            it.substringBefore('=') to URLDecoder.decode(it.substringAfter('='), "UTF-8")
        }

    @Test
    fun theBrowserConnectAsksToReturnToTheAppWithItsAttempt() {
        val path = connectStartPath("linkedin-page", attempt, refresh = "urn:li 1", externalUrl = null)
        assertTrue(path.startsWith("/integrations/social/linkedin-page?"))
        val params = query(path)
        assertEquals("postiz://integrations?attempt=$attempt", params["redirectUrl"])
        assertEquals("urn:li 1", params["refresh"])
        assertFalse(path.contains(' '))
        assertFalse(params.containsKey("externalUrl"))
    }

    @Test
    fun aServerNetworkSendsTheServerAddress() {
        val params = query(connectStartPath("mastodon-custom", attempt, externalUrl = "https://example.social"))
        assertEquals("https://example.social", params["externalUrl"])
        assertNull(params["refresh"])
    }

    @Test
    fun typedCredentialsStartWithoutAReturnAddress() {
        assertEquals("/integrations/social/bluesky", connectStartPath("bluesky"))
        assertEquals("/integrations/social/bluesky?refresh=did%3Aplc%3Aabc", connectStartPath("bluesky", refresh = "did:plc:abc"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun aNetworkNameCannotReachAnotherPath() {
        connectStartPath("../posts")
    }

    @Test(expected = IllegalArgumentException::class)
    fun theReturnAddressOnlyTakesANonce() {
        connectReturnAddress("short&x=1")
    }

    @Test
    fun onlyAnHttpsConsentPageIsOpened() {
        val ok = "https://www.linkedin.com/oauth/v2/authorization?client_id=1&state=abc"
        assertEquals(ok, authorizationAddress(JSONObject().put("url", ok)))
        assertNull(authorizationAddress(JSONObject().put("err", true)))
        assertNull(authorizationAddress(JSONObject().put("url", "http://example.com/oauth")))
        assertNull(authorizationAddress(JSONObject().put("url", "javascript:alert(1)")))
        assertNull(authorizationAddress(JSONObject().put("url", "intent://scan/#Intent;end")))
        assertNull(authorizationAddress(JSONObject().put("url", "https://user:pass@example.com/oauth")))
        assertNull(authorizationAddress(JSONObject().put("url", "https:///no-host")))
        assertNull(authorizationAddress(JSONObject().put("url", "https://example.com/a b")))
        // a network that answers with a bare state has no page to open
        assertNull(authorizationAddress(JSONObject().put("url", "kq9x2Lm")))
        assertNull(authorizationAddress(JSONObject().put("url", JSONObject.NULL)))
    }

    @Test
    fun theReturnOfThisDevicesAttemptSaysTheChannelConnected() {
        val link = "postiz://integrations?attempt=$attempt&added=linkedin-page&msg=Channel+Added&msgType=success"
        val result = parseConnectReturn(link, pending, now)!!
        assertTrue(result.matched)
        assertTrue(result.success)
        assertEquals("LinkedIn Page connected.", result.message)
    }

    @Test
    fun aReconnectSaysReconnected() {
        val link = "postiz://integrations?attempt=$attempt&msgType=success"
        val result = parseConnectReturn(link, pending.copy(refresh = "123"), now)!!
        assertEquals("LinkedIn Page reconnected.", result.message)
    }

    @Test
    fun aRefusalShowsTheNetworksReason() {
        val link = "postiz://integrations?attempt=$attempt&msg=Missing%20permissions&msgType=error"
        val result = parseConnectReturn(link, pending, now)!!
        assertTrue(result.matched)
        assertFalse(result.success)
        assertEquals("Missing permissions", result.message)
        val markup = parseConnectReturn("postiz://integrations?attempt=$attempt&msg=%3Cb%3Ex&msgType=error", pending, now)!!
        assertEquals("LinkedIn Page didn't connect. Try again.", markup.message)
    }

    @Test
    fun anAccountConnectedElsewhereSaysSo() {
        val result = parseConnectReturn("postiz://integrations?attempt=$attempt&precondition=true", pending, now)!!
        assertTrue(result.matched)
        assertFalse(result.success)
        assertTrue(result.message.contains("another PostDelegate account"))
    }

    @Test
    fun aLinkThisDeviceDidNotStartChangesNothing() {
        val other = "B".repeat(43)
        val links = listOf(
            "postiz://integrations?attempt=$other&msgType=success",
            "postiz://integrations?msgType=success",
            "postiz://integrations?attempt=$attempt&attempt=$attempt&msgType=success",
            "postiz://integrations/elsewhere?attempt=$attempt&msgType=success",
            "postiz://integrations?attempt=$attempt&msgType=success#x",
        )
        links.forEach { link ->
            val result = parseConnectReturn(link, pending, now)!!
            assertFalse(link, result.matched)
            assertFalse(link, result.success)
        }
        assertFalse(parseConnectReturn(links.first(), null, now)!!.matched)
        val late = parseConnectReturn("postiz://integrations?attempt=$attempt&msgType=success", pending, now + CONNECT_RETURN_MS)!!
        assertFalse(late.matched)
    }

    @Test
    fun theOpenComposerShowsHowAConnectWent() {
        // also a composer a share opened while the connect was in the browser
        assertEquals(ConnectReturnTarget.Composer, connectReturnTarget(composerOpen = true, workspaceScreenOpen = false))
        assertEquals(ConnectReturnTarget.Channels, connectReturnTarget(composerOpen = false, workspaceScreenOpen = false))
        assertNull(connectReturnTarget(composerOpen = false, workspaceScreenOpen = true))

        assertFalse(parseConnectReturn("postiz://integrations?attempt=$attempt&msgType=success", pending, now)!!.isError)
        assertTrue(parseConnectReturn("postiz://integrations?attempt=$attempt&msgType=error", pending, now)!!.isError)
        assertFalse(parseConnectReturn("postiz://integrations?msgType=error", pending, now)!!.isError)
    }

    @Test
    fun aReturnKeptAcrossARecreatedActivityIsUsedOnce() {
        // the saved state keeps a return not handled yet; once its attempt was
        // used (and cleared) the same link only refreshes the channels
        val link = "postiz://integrations?attempt=$attempt&msgType=success"
        assertTrue(parseConnectReturn(link, pending, now)!!.success)
        val replayed = parseConnectReturn(link, null, now)!!
        assertFalse(replayed.matched)
        assertFalse(replayed.success)
        assertFalse(replayed.isError)
        assertEquals("Your channels were refreshed. If a channel is missing, connect it again from Channels.", replayed.message)
    }

    @Test
    fun otherLinksAreNotConnectReturns() {
        assertNull(parseConnectReturn("postiz://auth/callback?code=1&state=2", pending, now))
        assertNull(parseConnectReturn("https://integrations?attempt=$attempt", pending, now))
        assertNull(parseConnectReturn("https://app.postdelegate.com/android/callback#code=1", pending, now))
        assertFalse(isConnectReturnLink("postiz://user@integrations?attempt=$attempt"))
        assertTrue(isConnectReturnLink("postiz://integrations?attempt=$attempt"))
    }

    @Test
    fun thePendingAttemptSurvivesARestart() {
        val saved = PendingConnect(attempt, "x", "X", "123", now)
        assertEquals(saved, PendingConnect.parse(saved.toJson()))
        assertNull(PendingConnect.parse(saved.toJson().replace(attempt, "short")))
        assertNull(PendingConnect.parse("not json"))
        assertNull(PendingConnect.parse(null))
        assertNull(PendingConnect.parse(PendingConnect(attempt, "x", "X", null, now).toJson())?.refresh)
    }

    @Test
    fun theWayANetworkConnectsComesFromItsFlags() {
        fun network(vararg pairs: Pair<String, Any>) =
            ConnectableNetwork.parse(JSONObject().put("identifier", "net").put("name", "Net").apply { pairs.forEach { put(it.first, it.second) } })!!
        val field = JSONArray().put(JSONObject().put("key", "apiKey").put("label", "API key").put("validation", "/^.{3,}$/").put("type", "password"))
        assertEquals(ConnectMethod.Browser, network().method)
        assertEquals(ConnectMethod.InstanceAddress, network("isExternal" to true).method)
        assertEquals(ConnectMethod.Credentials, network("customFields" to field).method)
        assertEquals(ConnectMethod.WebOnly, network("isWeb3" to true).method)
        assertEquals(ConnectMethod.WebOnly, network("isOwnApp" to true, "customFields" to field).method)
        val extension = network("isChromeExtension" to true)
        assertEquals(ConnectMethod.WebOnly, extension.method)
        assertTrue(extension.needsComputer)
        assertNull(ConnectableNetwork.parse(JSONObject().put("identifier", "a/b").put("name", "Bad")))
    }

    @Test
    fun theAvailableListKeepsTheServersOrder() {
        val available = JSONObject().put(
            "social",
            JSONArray()
                .put(JSONObject().put("identifier", "x").put("name", "X"))
                .put(JSONObject().put("identifier", "bluesky").put("name", "Bluesky"))
                .put(JSONObject().put("identifier", "x").put("name", "X again")),
        )
        assertEquals(listOf("x", "bluesky"), ConnectableNetwork.list(available).map(ConnectableNetwork::identifier))
    }

    @Test
    fun fieldsCheckWhatTheWebChecks() {
        val service = ConnectField.parse(
            JSONObject().put("key", "service").put("label", "Service").put("type", "text")
                .put("validation", "/^(https?:\\/\\/)?((([a-zA-Z0-9\\-_]{1,256}\\.[a-zA-Z]{2,6})|(([0-9]{1,3}\\.){3}[0-9]{1,3}))(:[0-9]{1,5})?)(\\/[^\\s]*)?$/")
                .put("defaultValue", "https://bsky.social"),
        )!!
        assertFalse(service.password)
        assertEquals("https://bsky.social", service.defaultValue)
        assertTrue(service.accepts("https://bsky.social"))
        assertFalse(service.accepts("not a url"))
        val password = ConnectField.parse(JSONObject().put("key", "password").put("label", "Password").put("validation", "/^.{3,}$/"))!!
        assertTrue(password.password)
        assertFalse(password.accepts("ab"))
        assertTrue(password.accepts("abc"))
        assertFalse(password.accepts(""))
        // a pattern Java can't read is left to the server
        val odd = ConnectField.parse(JSONObject().put("key", "k").put("validation", "/(?<=/"))!!
        assertTrue(odd.accepts("x"))
        assertTrue(ConnectField.parse(JSONObject().put("key", "k").put("validation", "/^ABC$/i"))!!.accepts("abc"))
        assertNull(ConnectField.parse(JSONObject().put("key", "bad key")))
        assertNull(ConnectField.parse(JSONObject().put("label", "no key")).also { })
        assertNull(ConnectField.parse(JSONObject().put("key", "k").put("hint", JSONObject.NULL))!!.hint)
    }

    @Test
    fun credentialsAreSentAsTheWebSendsThem() {
        val fields = listOf(
            ConnectField("identifier", "Handle", false, "", null, ""),
            ConnectField("password", "App password", true, "", null, ""),
        )
        val json = credentialsJson(fields, mapOf("identifier" to " me.bsky.social ", "password" to "abcd", "other" to "dropped"))
        assertEquals(2, json.length())
        assertFalse(json.has("other"))
        assertEquals("me.bsky.social", json.getString("identifier"))
        val body = credentialsConnectBody("state_123", "Y29kZQ==", -300)
        assertEquals("state_123", body.getString("state"))
        assertEquals("Y29kZQ==", body.getString("code"))
        assertEquals("-300", body.getString("timezone"))
        assertEquals("abcdef", credentialsState(JSONObject().put("url", "abcdef")))
        assertNull(credentialsState(JSONObject().put("url", "https://evil.example")))
    }

    @Test
    fun aChannelReconnectsTheWayItsNetworkConnects() {
        val channel = ConnectedChannel("c1", "mastodon-custom", "Me", "42", "reconnect", false)
        val server = ConnectableNetwork("mastodon-custom", "Mastodon Instance", ConnectMethod.InstanceAddress)
        assertEquals(server, ConnectableNetwork.forChannel(channel, listOf(server)))
        // a network the workspace can't add any more still reconnects
        assertEquals(ConnectMethod.Browser, ConnectableNetwork.forChannel(channel, emptyList()).method)
        val field = ConnectField("password", "Password", true, "", null, "")
        val typed = channel.copy(provider = "bluesky", fields = listOf(field))
        val hidden = ConnectableNetwork.forChannel(typed, emptyList())
        assertEquals(ConnectMethod.Credentials, hidden.method)
        assertEquals(listOf(field), hidden.fields)
    }

    @Test
    fun aServerAddressIsHttps() {
        assertEquals("https://example.social", instanceAddress(" example.social/ "))
        assertEquals("https://example.social", instanceAddress("https://example.social"))
        assertNull(instanceAddress("http://example.social"))
        assertNull(instanceAddress("https://me:pw@example.social"))
        assertNull(instanceAddress("https://example.social?x=1"))
        assertNull(instanceAddress("localhost"))
        assertNull(instanceAddress(""))
    }
}
