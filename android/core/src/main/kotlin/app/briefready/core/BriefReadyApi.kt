package app.briefready.core

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Why a call failed, so the app can say the right thing and offer the right next step. */
class ApiException(val kind: Kind, message: String, val status: Int? = null) : Exception(message) {
    enum class Kind { NETWORK, SIGNED_OUT, ACCOUNTS_OFF, NOT_FOUND, RATE_LIMITED, INVALID, CONFLICT, SERVER }
}

/**
 * The BriefReady server's API, as the Android app uses it.
 *
 * Signing in goes through Better Auth's own route, which hands back a signed session token
 * in the `set-auth-token` header; every later call sends it as `Authorization: Bearer`.
 * The app never stores cookies.
 */
class BriefReadyApi(
    private val baseUrl: () -> HttpUrl,
    private val token: () -> String?,
    client: OkHttpClient? = null,
) {
    private val http: OkHttpClient = client ?: OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        // An AI analysis can take a while; the server gives up and falls back on its own before this.
        .readTimeout(120, TimeUnit.SECONDS)
        .callTimeout(150, TimeUnit.SECONDS)
        .build()

    // --- Account ---------------------------------------------------------------------------

    suspend fun signIn(email: String, password: String): SignedIn {
        val body = buildJsonObject {
            put("email", email.trim())
            put("password", password)
            put("rememberMe", true)
        }
        val response = execute(post("api/account/auth/sign-in/email", body, auth = false))
        response.use {
            if (!it.isSuccessful) throw signInError(it)
            val signed = it.header("set-auth-token")
                ?: throw ApiException(ApiException.Kind.SERVER, "This server doesn't support signing in from the app yet. Update the server and try again.", it.code)
            val parsed = decode<JsonObject>(it.body?.string().orEmpty())
            val user = parsed["user"]?.let { u -> json.decodeFromJsonElement(AccountUser.serializer(), u) }
                ?: throw ApiException(ApiException.Kind.SERVER, "Unexpected answer from the server.", it.code)
            return SignedIn(signed, user)
        }
    }

    /** Ends the session on the server. Failure is ignored by callers: the token is dropped either way. */
    suspend fun signOut() {
        execute(post("api/account/auth/sign-out", buildJsonObject {})).close()
    }

    suspend fun me(): MeResponse = call(get("api/account/me"))

    // --- Analysis without an account -------------------------------------------------------

    suspend fun analyzePreview(requestText: String): ProjectView {
        val preview: AnalysisPreview = call(post("api/analyze", buildJsonObject { put("requestText", requestText) }, auth = false))
        return preview.toProjectView()
    }

    // --- Projects ----------------------------------------------------------------------------

    suspend fun projects(): List<ProjectSummary> = call<ProjectList>(get("api/mobile/projects")).projects

    suspend fun project(id: String): ProjectView = call<ProjectEnvelope>(get("api/mobile/projects/${seg(id)}")).project

    /** Analyzes the client's message and saves it as a new project in the account. */
    suspend fun createProject(requestText: String, name: String? = null): ProjectView =
        call<ProjectEnvelope>(post("api/mobile/projects", buildJsonObject {
            put("requestText", requestText)
            if (!name.isNullOrBlank()) put("name", name.trim())
        })).project

    suspend fun answer(projectId: String, questionId: String, answer: String): ProjectView =
        call<ProjectEnvelope>(post("api/mobile/projects/${seg(projectId)}/answers", buildJsonObject {
            put("questionId", questionId)
            put("answer", answer.trim())
        })).project

    /** The client answered differently from the user: keep the client's answer (true) or the user's own. */
    suspend fun pickAnswer(projectId: String, questionId: String, useClient: Boolean): ProjectView =
        call<ProjectEnvelope>(post("api/mobile/projects/${seg(projectId)}/answers", buildJsonObject {
            put("questionId", questionId)
            put("use", if (useClient) "client" else "own")
        })).project

    /** Creates the client review link, or refreshes it with the current requirements and questions. */
    suspend fun reviewLink(projectId: String): ProjectEnvelope =
        call(post("api/mobile/projects/${seg(projectId)}/review-link", buildJsonObject {}))

    /** Picks up the client's answers, approvals, change requests and comments from the review link. */
    suspend fun syncClient(projectId: String): ProjectEnvelope =
        call(post("api/mobile/projects/${seg(projectId)}/client-sync", buildJsonObject {}))

    /** Marks one client change request as dealt with, or all of them. */
    suspend fun markHandled(projectId: String, requirementId: String? = null): ProjectView =
        call<ProjectEnvelope>(post("api/mobile/projects/${seg(projectId)}/changes-handled", buildJsonObject {
            if (requirementId != null) put("requirementId", requirementId)
        })).project

    // --- Plumbing ----------------------------------------------------------------------------

    private fun url(path: String): HttpUrl = baseUrl().newBuilder().encodedPath("/$path").build()

    private fun seg(value: String): String = java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    private fun builder(path: String, auth: Boolean): Request.Builder {
        val b = Request.Builder().url(url(path)).header("Accept", "application/json")
        val t = if (auth) token() else null
        if (t != null) b.header("Authorization", "Bearer $t")
        return b
    }

    private fun get(path: String, auth: Boolean = true): Request = builder(path, auth).get().build()

    private fun post(path: String, body: JsonObject, auth: Boolean = true): Request =
        builder(path, auth).post(body.toString().toRequestBody(JSON)).build()

    private suspend inline fun <reified T> call(request: Request): T {
        execute(request).use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw errorFor(response.code, text)
            return decode(text)
        }
    }

    private inline fun <reified T> decode(text: String): T = try {
        json.decodeFromString<T>(text)
    } catch (e: SerializationException) {
        throw ApiException(ApiException.Kind.SERVER, "The server sent something the app couldn't read. Check the server address in Settings.")
    } catch (e: IllegalArgumentException) {
        throw ApiException(ApiException.Kind.SERVER, "The server sent something the app couldn't read. Check the server address in Settings.")
    }

    private suspend fun execute(request: Request): Response = try {
        http.newCall(request).await()
    } catch (e: IOException) {
        throw ApiException(ApiException.Kind.NETWORK, "Couldn't reach BriefReady. Check your connection and try again.")
    }

    private fun serverMessage(text: String): String? = try {
        (json.parseToJsonElement(text) as? JsonObject)?.let { obj ->
            obj["error"]?.jsonPrimitive?.contentOrNull ?: obj["message"]?.jsonPrimitive?.contentOrNull
        }?.takeIf { it.isNotBlank() && it.length < 400 }
    } catch (e: Exception) {
        null
    }

    private fun serverCode(text: String): String? = try {
        (json.parseToJsonElement(text) as? JsonObject)?.get("code")?.jsonPrimitive?.contentOrNull
    } catch (e: Exception) {
        null
    }

    internal fun errorFor(status: Int, text: String): ApiException {
        val message = serverMessage(text)
        val kind = when (status) {
            401 -> ApiException.Kind.SIGNED_OUT
            404 -> if (message?.contains("Accounts aren't enabled") == true) ApiException.Kind.ACCOUNTS_OFF else ApiException.Kind.NOT_FOUND
            409 -> ApiException.Kind.CONFLICT
            429 -> ApiException.Kind.RATE_LIMITED
            400, 413, 415, 422 -> ApiException.Kind.INVALID
            else -> ApiException.Kind.SERVER
        }
        val fallback = when (kind) {
            ApiException.Kind.SIGNED_OUT -> "You've been signed out. Sign in again to continue."
            ApiException.Kind.ACCOUNTS_OFF -> "This server doesn't have accounts turned on."
            ApiException.Kind.NOT_FOUND -> "That project isn't in your account any more."
            ApiException.Kind.RATE_LIMITED -> "Too many requests. Wait a minute and try again."
            ApiException.Kind.CONFLICT -> "This project changed somewhere else. Refresh and try again."
            ApiException.Kind.INVALID -> "The server couldn't use that. Check it and try again."
            else -> "Something went wrong on the server. Try again."
        }
        return ApiException(kind, message ?: fallback, status)
    }

    private fun signInError(response: Response): ApiException {
        val text = response.body?.string().orEmpty()
        val code = serverCode(text)
        return when {
            code == "EMAIL_NOT_VERIFIED" || response.code == 403 && text.contains("verif", ignoreCase = true) ->
                ApiException(ApiException.Kind.INVALID, "Confirm your email first, using the link BriefReady sent you, then sign in.", response.code)
            response.code == 401 || code == "INVALID_EMAIL_OR_PASSWORD" ->
                ApiException(ApiException.Kind.INVALID, "That email and password don't match an account.", response.code)
            response.code == 404 ->
                ApiException(ApiException.Kind.ACCOUNTS_OFF, "This server doesn't have accounts turned on.", response.code)
            else -> errorFor(response.code, text)
        }
    }

    companion object {
        private val JSON = "application/json; charset=utf-8".toMediaType()

        val json = Json {
            ignoreUnknownKeys = true
            coerceInputValues = true
            explicitNulls = false
            isLenient = true
        }
    }
}

/** OkHttp's callback, as a suspending call that cancels the request when the coroutine is cancelled. */
internal suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) {
            cont.resume(response) { _, _, _ -> response.close() }
        }

        override fun onFailure(call: Call, e: IOException) {
            if (!cont.isCancelled) cont.resumeWithException(e)
        }
    })
    cont.invokeOnCancellation { runCatching { cancel() } }
}
