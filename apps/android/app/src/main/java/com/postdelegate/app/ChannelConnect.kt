package com.postdelegate.app

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest

// How the app connects a network, read from what /integrations/available says
// about it (never from its name), the same flags the web's Add Channel uses:
// - Browser: the network's consent page in the browser; the web page it
//   returns to finishes the connect (confirming the workspace and picking a
//   page where the network has one) and sends the person back to the app
// - InstanceAddress: the same, on a server the person names (isExternal)
// - Credentials: fields the person types in the app (customFields)
// - WebOnly: a step the phone can't do (a wallet, the browser extension, the
//   person's own developer app), done in PostDelegate on the web
internal enum class ConnectMethod { Browser, InstanceAddress, Credentials, WebOnly }

internal data class ConnectField(
    val key: String,
    val label: String,
    val password: Boolean,
    val defaultValue: String,
    val hint: String?,
    val validation: String,
) {
    // the web form's check: the field's /pattern/flags searched in the value,
    // and never empty. A pattern Java can't read is left to the server
    fun accepts(value: String): Boolean {
        if (value.isEmpty()) return false
        val pattern = jsPattern(validation) ?: return true
        return pattern.containsMatchIn(value)
    }

    companion object {
        private val KEY = Regex("[A-Za-z0-9_.-]{1,64}")

        fun parse(value: JSONObject): ConnectField? {
            val key = value.text("key")?.takeIf(KEY::matches) ?: return null
            return ConnectField(
                key = key,
                label = value.text("label")?.take(80) ?: key,
                password = value.text("type") != "text",
                defaultValue = value.text("defaultValue")?.take(500).orEmpty(),
                hint = value.text("hint")?.take(300),
                validation = value.text("validation").orEmpty(),
            )
        }

        fun list(values: JSONArray?): List<ConnectField> {
            if (values == null) return emptyList()
            return (0 until values.length()).mapNotNull { index -> values.optJSONObject(index)?.let(::parse) }
                .distinctBy(ConnectField::key)
        }
    }
}

internal data class ConnectableNetwork(
    val identifier: String,
    val name: String,
    val method: ConnectMethod,
    val fields: List<ConnectField> = emptyList(),
    val note: String? = null,
    // the browser extension it needs only runs on a computer
    val needsComputer: Boolean = false,
) {
    companion object {
        fun parse(value: JSONObject): ConnectableNetwork? {
            val identifier = value.text("identifier")?.takeIf(PROVIDER_PATTERN::matches) ?: return null
            val fields = ConnectField.list(value.optJSONArray("customFields"))
            val extension = value.optBoolean("isChromeExtension")
            val method = when {
                extension || value.optBoolean("isWeb3") || value.optBoolean("isOwnApp") -> ConnectMethod.WebOnly
                fields.isNotEmpty() -> ConnectMethod.Credentials
                value.optBoolean("isExternal") -> ConnectMethod.InstanceAddress
                else -> ConnectMethod.Browser
            }
            return ConnectableNetwork(
                identifier = identifier,
                name = value.text("name")?.take(64) ?: providerName(identifier),
                method = method,
                fields = fields,
                note = value.text("toolTip")?.take(300),
                needsComputer = extension,
            )
        }

        fun list(available: JSONObject): List<ConnectableNetwork> {
            val values = available.optJSONArray("social") ?: return emptyList()
            return (0 until values.length()).mapNotNull { index -> values.optJSONObject(index)?.let(::parse) }
                .distinctBy(ConnectableNetwork::identifier)
        }

        // A channel is reconnected the way its network connects. A network the
        // workspace can't add any more (hidden since) still reconnects: by its
        // fields when it has them, otherwise in the browser like the web does
        fun forChannel(channel: ConnectedChannel, available: List<ConnectableNetwork>): ConnectableNetwork =
            available.firstOrNull { it.identifier == channel.provider }
                ?.let { network -> if (channel.fields.isEmpty()) network else network.copy(fields = channel.fields) }
                ?: ConnectableNetwork(
                    identifier = channel.provider,
                    name = providerName(channel.provider),
                    method = if (channel.fields.isEmpty()) ConnectMethod.Browser else ConnectMethod.Credentials,
                    fields = channel.fields,
                )
    }
}

// A connect sent to the browser, kept (encrypted) until its return link comes
// back: the attempt is a nonce only this device knows, the link must carry it
internal data class PendingConnect(
    val attempt: String,
    val provider: String,
    val name: String,
    // internalId of the channel being reconnected
    val refresh: String?,
    val started: Long,
) {
    fun expired(now: Long) = now - started !in 0L..CONNECT_RETURN_MS

    fun toJson(): String = JSONObject()
        .put("attempt", attempt)
        .put("provider", provider)
        .put("name", name)
        .put("refresh", refresh ?: JSONObject.NULL)
        .put("started", started)
        .toString()

    companion object {
        fun parse(text: String?): PendingConnect? {
            val value = text?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return null
            val attempt = value.text("attempt")?.takeIf(ATTEMPT_PATTERN::matches) ?: return null
            val provider = value.text("provider")?.takeIf(PROVIDER_PATTERN::matches) ?: return null
            val started = value.optLong("started", -1L).takeIf { it > 0 } ?: return null
            return PendingConnect(attempt, provider, value.text("name") ?: providerName(provider), value.text("refresh"), started)
        }
    }
}

// What the app tells the person after the browser sent them back. matched is
// false for a link this device didn't start (or started too long ago): the
// list is read again, nothing is taken from the link
internal data class ConnectReturn(val matched: Boolean, val success: Boolean, val message: String) {
    // a return this device started that says the connect failed
    val isError: Boolean get() = matched && !success
}

// Where the person sees how a connect went when the browser hands back: the
// open composer (also one a share opened while the browser was out), else the
// Channels tab. While another workspace screen is open the channels are only
// read again
internal enum class ConnectReturnTarget { Composer, Channels }

internal fun connectReturnTarget(composerOpen: Boolean, workspaceScreenOpen: Boolean): ConnectReturnTarget? = when {
    composerOpen -> ConnectReturnTarget.Composer
    workspaceScreenOpen -> null
    else -> ConnectReturnTarget.Channels
}

// the address the web page sends the person back to (allowedConnectRedirect
// accepts the postiz: scheme), which makes the server treat the connect as a
// mobile one: confirmed by the person in the browser, not tied to a cookie
internal fun connectReturnAddress(attempt: String): String {
    require(ATTEMPT_PATTERN.matches(attempt))
    return "$RETURN_SCHEME://$RETURN_HOST?attempt=$attempt"
}

// GET /integrations/social/:provider, which answers with the network's
// consent address (or, for typed credentials, the state to post them with)
internal fun connectStartPath(
    provider: String,
    attempt: String? = null,
    refresh: String? = null,
    externalUrl: String? = null,
): String {
    require(PROVIDER_PATTERN.matches(provider))
    val query = buildList {
        attempt?.let { add("redirectUrl" to connectReturnAddress(it)) }
        refresh?.takeIf(String::isNotBlank)?.let { add("refresh" to it) }
        externalUrl?.let { add("externalUrl" to it) }
    }
    return "/integrations/social/$provider" +
        if (query.isEmpty()) "" else query.joinToString("&", prefix = "?") { (key, value) -> "$key=${encodeQuery(value)}" }
}

// The consent page the app opens: only an https address with a host. The
// server answers { err: true } when the network couldn't start
internal fun authorizationAddress(response: JSONObject): String? {
    if (response.optBoolean("err")) return null
    val url = response.text("url") ?: return null
    if (url.length > 8192 || url.any { it.isWhitespace() || it.isISOControl() }) return null
    val parsed = runCatching { URI(url) }.getOrNull() ?: return null
    if (!parsed.scheme.equals("https", ignoreCase = true) || parsed.host.isNullOrBlank() || parsed.rawUserInfo != null) return null
    return url
}

// the server of a network that runs on many (isExternal): https only, as the
// person types it or with https:// added
internal fun instanceAddress(input: String): String? {
    val typed = input.trim().trimEnd('/')
    if (typed.isEmpty() || typed.length > 300 || typed.any { it.isWhitespace() || it.isISOControl() }) return null
    val withScheme = if (typed.contains("://")) typed else "https://$typed"
    val parsed = runCatching { URI(withScheme) }.getOrNull() ?: return null
    if (!parsed.scheme.equals("https", ignoreCase = true) || parsed.host.isNullOrBlank() || !parsed.host.contains('.') ||
        parsed.rawUserInfo != null || parsed.rawQuery != null || parsed.rawFragment != null
    ) return null
    return withScheme
}

internal fun isConnectReturnLink(link: String): Boolean {
    val parsed = runCatching { URI(link) }.getOrNull() ?: return false
    return parsed.scheme == RETURN_SCHEME && parsed.rawAuthority == RETURN_HOST
}

// The link the web page sends the person back with: postiz://integrations
// with the attempt the app put in, plus what the page adds (msgType success
// or error, msg, precondition). Anything else about the link makes it one
// this device didn't start
internal fun parseConnectReturn(link: String, pending: PendingConnect?, now: Long): ConnectReturn? {
    if (!isConnectReturnLink(link)) return null
    val unmatched = ConnectReturn(
        matched = false,
        success = false,
        message = "Your channels were refreshed. If a channel is missing, connect it again from Channels.",
    )
    val parsed = runCatching { URI(link) }.getOrNull() ?: return unmatched
    if (parsed.rawUserInfo != null || parsed.port != -1 || parsed.rawFragment != null ||
        parsed.rawPath.orEmpty() !in setOf("", "/") || (parsed.rawQuery?.length ?: 0) > 2048
    ) return unmatched
    val params = queryParameters(parsed.rawQuery) ?: return unmatched
    val attempt = params["attempt"]?.singleOrNull() ?: return unmatched
    if (pending == null || pending.expired(now) || !sameSecret(attempt, pending.attempt)) return unmatched

    val single = { key: String -> params[key]?.singleOrNull() }
    if (single("precondition") == "true") {
        return ConnectReturn(
            true, false,
            "This ${pending.name} account was connected to another PostDelegate account before. Connect it from PostDelegate on the web.",
        )
    }
    return when (single("msgType")) {
        "success" -> ConnectReturn(
            true, true,
            if (pending.refresh != null) "${pending.name} reconnected." else "${pending.name} connected.",
        )
        "error" -> ConnectReturn(
            true, false,
            single("msg")?.let(::readableMessage) ?: "${pending.name} didn't connect. Try again.",
        )
        else -> ConnectReturn(true, false, "Back from ${pending.name}. Check your channels below.")
    }
}

// what POST /integrations/social-connect/:provider takes for typed credentials:
// the fields as JSON (base64 encoded by the caller, as the web does)
internal fun credentialsJson(fields: List<ConnectField>, values: Map<String, String>): JSONObject =
    JSONObject().apply { fields.forEach { field -> put(field.key, values[field.key].orEmpty().trim()) } }

internal fun credentialsConnectBody(state: String, code: String, offsetMinutes: Int): JSONObject =
    JSONObject().put("state", state).put("code", code).put("timezone", offsetMinutes.toString())

// the state GET /integrations/social/:provider answers with for typed credentials
internal fun credentialsState(response: JSONObject): String? =
    response.text("url")?.takeIf { STATE_PATTERN.matches(it) }

internal fun validAttempt(attempt: String) = ATTEMPT_PATTERN.matches(attempt)

internal const val CONNECT_RETURN_MS = 60 * 60 * 1000L
private const val RETURN_SCHEME = "postiz"
private const val RETURN_HOST = "integrations"
private val PROVIDER_PATTERN = Regex("[A-Za-z0-9_-]{1,64}")
private val ATTEMPT_PATTERN = Regex("[A-Za-z0-9_-]{43}")
private val STATE_PATTERN = Regex("[A-Za-z0-9_-]{6,80}")

private fun providerName(identifier: String) = providerTitle(identifier)

// a JavaScript /pattern/flags as the web reads it: the text between the first
// and the last slash, i, m and s as Java options
internal fun jsPattern(source: String): Regex? {
    val end = source.lastIndexOf('/')
    if (!source.startsWith('/') || end <= 0) return null
    val options = source.substring(end + 1).mapNotNull { flag ->
        when (flag) {
            'i' -> RegexOption.IGNORE_CASE
            'm' -> RegexOption.MULTILINE
            's' -> RegexOption.DOT_MATCHES_ALL
            else -> null
        }
    }.toSet()
    return runCatching { Regex(source.substring(1, end), options) }.getOrNull()
}

private fun queryParameters(rawQuery: String?): Map<String, List<String>>? {
    if (rawQuery.isNullOrEmpty()) return emptyMap()
    return runCatching {
        rawQuery.split('&').filter(String::isNotEmpty).map { part ->
            val key = part.substringBefore('=')
            val value = if (part.contains('=')) part.substringAfter('=') else ""
            URLDecoder.decode(key, "UTF-8") to URLDecoder.decode(value, "UTF-8")
        }.groupBy({ it.first }, { it.second })
    }.getOrNull()
}

private fun readableMessage(text: String): String? =
    text.filterNot(Char::isISOControl).trim().takeIf { it.isNotEmpty() && !it.contains('<') }?.take(300)

private fun sameSecret(first: String, second: String) =
    MessageDigest.isEqual(first.toByteArray(Charsets.US_ASCII), second.toByteArray(Charsets.US_ASCII))

private fun encodeQuery(value: String) = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

// optString answers "null" for a JSON null; these fields are absent or text
private fun JSONObject.text(key: String): String? =
    if (isNull(key)) null else optString(key).trim().takeIf(String::isNotEmpty)
