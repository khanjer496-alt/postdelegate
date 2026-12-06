package com.postdelegate.app

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener
import java.io.IOException
import java.net.CookieManager
import java.net.CookiePolicy
import java.net.HttpCookie
import java.net.URI
import java.util.Locale
import java.util.UUID
import java.security.MessageDigest
import java.security.SecureRandom
import javax.net.ssl.HttpsURLConnection

internal class ApiException(val status: Int, message: String) : IOException(message)

// The workspace the app sends as Showorg, kept across restarts. A workspace the
// user left is not an error: the server applies another one, and the app
// selects the one /user/self names.
internal class WorkspaceChoice(
    private val read: () -> String?,
    private val write: (String) -> Unit,
    private val clear: () -> Unit,
) {
    @Volatile var current: String? = read()?.let { saved ->
        if (valid(saved)) saved else {
            clear()
            null
        }
    }
        private set

    fun select(id: String) {
        require(valid(id))
        if (current == id) return
        current = id
        write(id)
    }

    fun forget() {
        current = null
        clear()
    }

    companion object {
        private val WORKSPACE_PATTERN = Regex("[A-Za-z0-9_-]{1,128}")
        fun valid(id: String) = WORKSPACE_PATTERN.matches(id)
    }
}

// The types a post can attach, the ones the app lets the user pick to upload
internal val attachableTypes = arrayOf("image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4")

// Why the app refuses a file before uploading it: HEIC photos are stored but
// no network takes them, so they couldn't be attached to a post
internal fun unsupportedUpload(mime: String?, name: String?): String? {
    val heic = mime?.lowercase(Locale.ROOT)?.substringBefore(';')?.trim() in HEIC_TYPES ||
        name?.substringAfterLast('.', "")?.lowercase(Locale.ROOT) in setOf("heic", "heif")
    return if (heic) {
        "HEIC photos can't be posted. Choose a JPEG or PNG, or set your camera to save photos as JPEG."
    } else null
}

private val HEIC_TYPES = setOf("image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence")

internal class PostDelegateApi(context: Context) {
    private val resolver = context.applicationContext.contentResolver
    private val sessions = SessionStore(context.applicationContext)
    private val cookies = CookieManager(null, CookiePolicy.ACCEPT_ORIGINAL_SERVER)
    @Volatile private var session: String? = sessions.read()
    private val workspaces = WorkspaceChoice(sessions::readWorkspace, sessions::writeWorkspace, sessions::clearWorkspace)

    val hasSession: Boolean get() = session != null

    suspend fun signIn(email: String, password: String) {
        val result = request(
            path = "/auth/login",
            method = "POST",
            body = JSONObject().put("provider", "LOCAL").put("email", email).put("password", password),
            authenticated = false,
        )
        acceptSession(result)
    }

    suspend fun beginBrowserSignIn(preferGoogle: Boolean = false): Uri = withContext(Dispatchers.IO) {
        val state = newNonce()
        val verifier = newNonce()
        val started = System.currentTimeMillis()
        val challenge = urlSafe(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)))
        sessions.writePendingSignIn(JSONObject().put("state", state).put("verifier", verifier).put("started", started).toString())
        Uri.Builder().scheme("https").authority(API_HOST).path("/android/sign-in")
            .appendQueryParameter("challenge", challenge)
            .appendQueryParameter("state", state)
            .apply { if (preferGoogle) appendQueryParameter("provider", "google") }
            .build()
    }

    suspend fun finishBrowserSignIn(link: Uri) = withContext(Dispatchers.IO) {
        val failure = "This sign-in link has expired. Start again in PostDelegate."
        val fields = callbackFields(link) ?: throw ApiException(0, failure)
        val pending = sessions.readPendingSignIn()?.let { runCatching { JSONObject(it) }.getOrNull() }
            ?: throw ApiException(0, failure)
        val verifier = pending.optString("verifier")
        val elapsed = System.currentTimeMillis() - pending.optLong("started")
        if (pending.optString("state") != fields.second || !NONCE_PATTERN.matches(verifier) || elapsed !in 0L..BROWSER_SIGN_IN_MS) {
            throw ApiException(0, failure)
        }
        val response = request(
            path = "/auth/android/exchange",
            method = "POST",
            body = JSONObject().put("code", fields.first).put("state", fields.second).put("verifier", verifier),
            authenticated = false,
        )
        acceptSession(response)
    }

    // Connects a channel in the browser. The pending attempt is written before
    // the server is asked, so a return link can never arrive for an attempt the
    // app forgot; a start that fails forgets it again
    suspend fun beginChannelConnect(
        provider: String,
        name: String,
        refresh: String? = null,
        externalUrl: String? = null,
    ): Uri = withContext(Dispatchers.IO) {
        val attempt = newNonce()
        sessions.writePendingConnect(PendingConnect(attempt, provider, name, refresh, System.currentTimeMillis()).toJson())
        try {
            val started = get(connectStartPath(provider, attempt, refresh, externalUrl))
            val address = authorizationAddress(started) ?: throw ApiException(
                0, "$name can't be connected from the app right now. Connect it from PostDelegate on the web.",
            )
            Uri.parse(address)
        } catch (failure: Exception) {
            sessions.clearPendingConnect()
            throw failure
        }
    }

    suspend fun pendingChannelConnect(): PendingConnect? = withContext(Dispatchers.IO) {
        PendingConnect.parse(sessions.readPendingConnect())?.takeIf { !it.expired(System.currentTimeMillis()) }
    }

    suspend fun cancelChannelConnect() = withContext(Dispatchers.IO) { sessions.clearPendingConnect() }

    // The link the browser came back with. Only a link carrying this device's
    // attempt ends it; any other leaves the pending attempt as it is
    suspend fun finishChannelConnect(link: String): ConnectReturn? = withContext(Dispatchers.IO) {
        val result = parseConnectReturn(link, pendingChannelConnect(), System.currentTimeMillis())
        if (result?.matched == true) sessions.clearPendingConnect()
        result
    }

    private suspend fun acceptSession(result: ApiResponse) {
        val token = result.sessionCookie ?: throw ApiException(0, "The server did not return a session. Try signing in again.")
        withContext(Dispatchers.IO) {
            sessions.write(token)
            sessions.clearPendingSignIn()
            session = token
            workspaces.forget()
        }
    }

    suspend fun forgotPassword(email: String) {
        request("/auth/forgot", "POST", JSONObject().put("email", email), authenticated = false)
    }

    suspend fun signOut() = withContext(Dispatchers.IO) {
        session = null
        workspaces.forget()
        cookies.cookieStore.removeAll()
        sessions.clear()
        sessions.clearPendingSignIn()
        sessions.clearPendingConnect()
    }

    fun selectWorkspace(id: String) = workspaces.select(id)

    suspend fun get(path: String): JSONObject = request(path).asObject()
    suspend fun getArray(path: String): JSONArray = request(path).asArray()
    suspend fun getValue(path: String): Any? = request(path).asValue()
    suspend fun post(path: String, body: JSONObject): JSONObject = request(path, "POST", body).asObject()
    suspend fun postArray(path: String, body: JSONObject): JSONArray = request(path, "POST", body).asArray()
    suspend fun postValue(path: String, body: JSONObject): Any? = request(path, "POST", body).asValue()
    suspend fun put(path: String, body: JSONObject): JSONObject = request(path, "PUT", body).asObject()
    suspend fun putArray(path: String, body: JSONObject): JSONArray = request(path, "PUT", body).asArray()
    suspend fun delete(path: String): JSONObject = request(path, "DELETE").asObject()
    suspend fun deleteValue(path: String, body: JSONObject): Any? = request(path, "DELETE", body).asValue()

    suspend fun upload(uri: Uri): JSONObject {
        if (uri.scheme != "content") throw ApiException(0, "Choose an image or video from your device.")
        val workspaceId = workspaces.current ?: throw ApiException(0, "Reload your workspace before uploading.")
        withContext(Dispatchers.IO) { unsupportedUpload(resolver.getType(uri), displayName(uri)) }
            ?.let { throw ApiException(415, it) }
        return request("/media/upload-server?expectedWorkspaceId=$workspaceId", "POST", upload = uri).asObject()
    }

    private suspend fun request(
        path: String,
        method: String = "GET",
        body: JSONObject? = null,
        authenticated: Boolean = true,
        upload: Uri? = null,
    ): ApiResponse = withContext(Dispatchers.IO) {
        require(path.startsWith("/") && !path.startsWith("//"))
        val uri = URI.create("$API_BASE$path")
        require(uri.host == API_HOST && uri.path.startsWith("/api/") && uri.rawPath == uri.normalize().rawPath)
        require(uri.path.split('/').none { it == "." || it == ".." || it.contains('\\') })
        val token = if (authenticated) session ?: throw ApiException(401, "Sign in to continue.") else null
        val connection = uri.toURL().openConnection() as HttpsURLConnection
        val requestedWorkspace = workspaces.current
        try {
            connection.instanceFollowRedirects = false
            connection.requestMethod = method
            connection.connectTimeout = 15_000
            connection.readTimeout = if (upload == null) 35_000 else 90_000
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("X-PostDelegate-Client", "android-native")
            if (token != null) {
                connection.setRequestProperty("Auth", token)
                requestedWorkspace?.let { connection.setRequestProperty("Showorg", it) }
                cookies.get(uri, emptyMap()).forEach { (name, values) ->
                    if (values.isNotEmpty()) connection.setRequestProperty(name, values.joinToString("; "))
                }
            }
            if (body != null) writeJson(connection, body)
            if (upload != null) writeUpload(connection, upload)

            val status = connection.responseCode
            if (status in 200..299) {
                if (token != null && session == token) cookies.put(uri, connection.headerFields)
                val setCookies = connection.headerFields.entries
                    .firstOrNull { it.key.equals("Set-Cookie", ignoreCase = true) }
                    ?.value.orEmpty()
                val sessionCookie = if (path == "/auth/login" || path == "/auth/android/exchange") {
                    setCookies.flatMap { runCatching { HttpCookie.parse(it) }.getOrDefault(emptyList()) }
                        .firstOrNull { it.name == "auth" && it.secure && !it.value.isNullOrBlank() }
                        ?.value?.takeIf { SESSION_PATTERN.matches(it) }
                } else {
                    null
                }
                val payload = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                ApiResponse(payload, sessionCookie)
            } else {
                val payload = connection.errorStream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                throw ApiException(status, errorMessage(status, payload, path))
            }
        } catch (error: ApiException) {
            throw error
        } catch (error: IOException) {
            throw ApiException(0, "Could not reach PostDelegate. Check your connection and try again.")
        } finally {
            connection.disconnect()
        }
    }

    private fun writeJson(connection: HttpsURLConnection, body: JSONObject) {
        val data = body.toString().toByteArray(Charsets.UTF_8)
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
        connection.setFixedLengthStreamingMode(data.size)
        connection.outputStream.use { it.write(data) }
    }

    private fun writeUpload(connection: HttpsURLConnection, uri: Uri) {
        val boundary = "pd-${UUID.randomUUID()}"
        val mime = resolver.getType(uri)?.takeIf { MIME_PATTERN.matches(it) } ?: "application/octet-stream"
        val filename = displayName(uri).orEmpty().replace(Regex("[^\\p{L}\\p{N}._ ()-]+"), "_")
            .takeLast(160).ifBlank { "postdelegate-upload" }

        connection.doOutput = true
        connection.setChunkedStreamingMode(64 * 1024)
        connection.setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
        val file = resolver.openInputStream(uri) ?: throw ApiException(0, "Could not open the selected file.")
        file.use { input ->
            connection.outputStream.use { output ->
                output.write(("--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"$filename\"\r\n" +
                    "Content-Type: $mime\r\n\r\n").toByteArray(Charsets.UTF_8))
                input.copyTo(output)
                output.write("\r\n--$boundary--\r\n".toByteArray(Charsets.UTF_8))
            }
        }
    }

    fun displayName(uri: Uri): String? =
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null }

    private fun errorMessage(status: Int, payload: String, path: String): String {
        if (status == 429) return "Too many attempts. Wait a moment and try again."
        if (path == "/auth/login" && status in 400..403) {
            return "Could not sign in. Check your email and password and confirm your email address."
        }
        if (status == 401) return "Sign in to continue."
        if (status == 413) return "This file is larger than your workspace accepts."
        if (status in 300..399 || status >= 500) return "PostDelegate could not complete the request. Try again."
        // most errors say it in message, a connect the network refused in msg
        val details = runCatching { JSONObject(payload).let { it.opt("message") ?: it.opt("msg") } }.getOrNull()
        val message = when (details) {
            is String -> details
            is JSONArray -> (0 until details.length()).joinToString("\n") { details.optString(it) }
            else -> null
        }
        return message?.trim()?.takeIf { it.isNotEmpty() && !it.contains('<') }?.take(300)
            ?: if (status == 403) "Your workspace role or plan does not allow this action."
            else "PostDelegate could not complete the request."
    }

    private data class ApiResponse(val payload: String, val sessionCookie: String?) {
        fun asObject() = parse { if (payload.isBlank()) JSONObject() else JSONObject(payload) }
        fun asArray() = parse { JSONArray(payload) }
        fun asValue(): Any? = parse { if (payload.isBlank()) null else JSONTokener(payload).nextValue() }

        private inline fun <T> parse(reader: () -> T): T = try {
            reader()
        } catch (error: JSONException) {
            throw ApiException(0, "PostDelegate returned a response the app could not read.")
        }
    }

    private fun callbackFields(uri: Uri): Pair<String, String>? {
        if (uri.scheme != "https" || uri.encodedAuthority != API_HOST || uri.encodedPath != "/android/callback" || uri.query != null) return null
        val fragment = uri.encodedFragment?.takeIf { it.length <= 100 } ?: return null
        val params = Uri.parse("https://app.postdelegate.com/?$fragment")
        if (params.queryParameterNames != setOf("code", "state")) return null
        val code = params.getQueryParameters("code").singleOrNull()?.takeIf { NONCE_PATTERN.matches(it) } ?: return null
        val state = params.getQueryParameters("state").singleOrNull()?.takeIf { NONCE_PATTERN.matches(it) } ?: return null
        return code to state
    }

    private fun newNonce() = urlSafe(ByteArray(32).also { SecureRandom().nextBytes(it) })

    private fun urlSafe(value: ByteArray): String =
        Base64.encodeToString(value, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

    private companion object {
        const val BROWSER_SIGN_IN_MS = 10 * 60 * 1000L
        val NONCE_PATTERN = Regex("[A-Za-z0-9_-]{43}")
        const val API_HOST = "app.postdelegate.com"
        const val API_BASE = "https://$API_HOST/api"
        val SESSION_PATTERN = Regex("[A-Za-z0-9._-]{16,4096}")
        val MIME_PATTERN = Regex("[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+")
    }
}
