package app.briefready.core

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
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
        return finishSignIn(execute(post("api/account/auth/sign-in/email", body, auth = false)))
    }

    /** Signs in with an ID token from Google on the phone. Creates the account if it is new, like the web. */
    suspend fun signInWithGoogle(idToken: String): SignedIn {
        val body = buildJsonObject {
            put("provider", "google")
            put("idToken", buildJsonObject { put("token", idToken) })
        }
        return finishSignIn(execute(post("api/account/auth/sign-in/social", body, auth = false)))
    }

    /** True when the server can email a one-time sign-in code (Supabase). False on any failure. */
    suspend fun codeSignInAvailable(): Boolean = runCatching {
        execute(get("api/account/auth/sign-in/supabase-otp/status", auth = false)).use {
            it.isSuccessful && decode<JsonObject>(it.body?.string().orEmpty())["enabled"]?.toString() == "true"
        }
    }.getOrDefault(false)

    /** Asks the server to email a one-time sign-in code. */
    suspend fun sendSignInCode(email: String) {
        val body = buildJsonObject { put("email", email.trim()) }
        execute(post("api/account/auth/sign-in/supabase-otp/send", body, auth = false)).use {
            if (!it.isSuccessful) {
                val text = it.body?.string().orEmpty()
                throw if (it.code == 404) ApiException(ApiException.Kind.ACCOUNTS_OFF, "This server can't send sign-in codes.", 404)
                else errorFor(it.code, text)
            }
        }
    }

    /** Signs in with the code from the email. Creates the account the first time, like the web. */
    suspend fun signInWithCode(email: String, code: String): SignedIn {
        val body = buildJsonObject {
            put("email", email.trim())
            put("code", code.trim())
        }
        val response = execute(post("api/account/auth/sign-in/supabase-otp/verify", body, auth = false))
        if (response.code == 401) {
            response.close()
            throw ApiException(ApiException.Kind.INVALID, "That code is wrong or has expired. Ask for a new one.", 401)
        }
        return finishSignIn(response)
    }

    private fun finishSignIn(response: okhttp3.Response): SignedIn {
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

    suspend fun renameProject(projectId: String, name: String): ProjectView =
        call<ProjectEnvelope>(request("api/mobile/projects/${seg(projectId)}", "PATCH", buildJsonObject { put("name", name.trim()) })).project

    suspend fun deleteProject(projectId: String) {
        call<JsonObject>(request("api/mobile/projects/${seg(projectId)}", "DELETE", null))
    }

    suspend fun addRequirement(projectId: String, title: String, description: String): ProjectView =
        editRequirements(projectId, buildJsonObject {
            put("action", "add")
            put("title", title.trim())
            put("description", description.trim())
        })

    suspend fun updateRequirement(
        projectId: String,
        requirementId: String,
        title: String? = null,
        description: String? = null,
        status: RequirementStatus? = null,
    ): ProjectView = editRequirements(projectId, buildJsonObject {
        put("action", "update")
        put("requirementId", requirementId)
        if (title != null) put("title", title.trim())
        if (description != null) put("description", description.trim())
        if (status != null) put("status", status.wire)
    })

    suspend fun deleteRequirement(projectId: String, requirementId: String): ProjectView =
        editRequirements(projectId, buildJsonObject {
            put("action", "delete")
            put("requirementId", requirementId)
        })

    private suspend fun editRequirements(projectId: String, body: JsonObject): ProjectView =
        call<ProjectEnvelope>(post("api/mobile/projects/${seg(projectId)}/requirements", body)).project

    /** The brief, spec, checklist, proposal estimate and history. */
    suspend fun documents(projectId: String): ProjectDocuments = call(get("api/mobile/projects/${seg(projectId)}/documents"))

    // --- Brief, checklist, decisions, proposal (the web workspace's own actions) ----------------

    suspend fun editBriefText(projectId: String, field: String, value: String): ProjectView = workspace(projectId, buildJsonObject {
        put("action", "brief_text"); put("field", field); put("value", value.trim())
    })

    suspend fun editBriefList(projectId: String, field: String, items: List<String>): ProjectView = workspace(projectId, buildJsonObject {
        put("action", "brief_list"); put("field", field)
        put("items", JsonArray(items.map { JsonPrimitive(it.trim()) }.filter { it.content.isNotEmpty() }))
    })

    suspend fun setTask(projectId: String, taskId: String, completed: Boolean): ProjectView = workspace(projectId, buildJsonObject {
        put("action", "checklist"); put("taskId", taskId); put("completed", completed)
    })

    suspend fun recordDecision(projectId: String, text: String): ProjectView = workspace(projectId, buildJsonObject {
        put("action", "decision"); put("text", text.trim())
    })

    suspend fun saveProposalSettings(projectId: String, settings: JsonObject, briefConfirmedOutside: Boolean? = null): ProjectView =
        workspace(projectId, buildJsonObject {
            put("action", "proposal_settings"); put("settings", settings)
            if (briefConfirmedOutside != null) put("briefConfirmedOutside", briefConfirmedOutside)
        })

    /** Builds a version from today's scope and approves it. A 409 carries what still blocks it. */
    suspend fun approveProposal(projectId: String): ProjectView = try {
        workspace(projectId, buildJsonObject { put("action", "proposal_approve") })
    } catch (e: ApiException) {
        // A 409 here isn't an edit clash: it carries the first thing stopping approval.
        throw if (e.kind == ApiException.Kind.CONFLICT) ApiException(ApiException.Kind.INVALID, e.message.orEmpty(), e.status) else e
    }

    suspend fun emailDraft(projectId: String, template: String, tone: String, modifier: String): EmailDraft =
        call<EmailDraftEnvelope>(post("api/mobile/projects/${seg(projectId)}/workspace", buildJsonObject {
            put("action", "email_draft"); put("template", template); put("tone", tone); put("modifier", modifier)
        })).draft

    private suspend fun workspace(projectId: String, body: JsonObject): ProjectView =
        call<ProjectEnvelope>(post("api/mobile/projects/${seg(projectId)}/workspace", body)).project

    // --- Assistant ----------------------------------------------------------------------------

    /** Asks the workspace assistant, with this project as its context. Suggestions come back as actions. */
    suspend fun assistant(project: ProjectView, message: String, history: List<ChatTurn>): AssistantReply =
        call(post("api/assistant/chat", buildJsonObject {
            put("message", message.trim())
            put("projectName", project.name.take(200).ifBlank { "Project" })
            put("projectDescription", project.summary.take(2000))
            put("requestText", project.requestText.take(15000))
            put("requirements", JsonArray(project.requirements.take(200).map { r ->
                buildJsonObject {
                    put("id", r.id); put("title", r.title); put("status", r.status.wire)
                    put("category", r.category); put("description", r.description.take(2000))
                }
            }))
            put("openQuestions", JsonArray(project.questions.filter { it.isOpen }.take(200).map { q ->
                buildJsonObject { put("id", q.id); put("question", q.question); put("priority", q.priority.name.lowercase()); put("impactArea", "") }
            }))
            put("nextActions", JsonArray(project.nextActions.take(10).map { JsonPrimitive(it.title.take(200)) }))
            put("history", JsonArray(history.takeLast(20).map { t -> buildJsonObject { put("role", t.role); put("text", t.text.take(4000)) } }))
        }, auth = false))

    // --- Account ------------------------------------------------------------------------------

    /** Creates an account. Returns null when the server wants the email confirmed before signing in. */
    suspend fun signUp(name: String, email: String, password: String): SignedIn? {
        val body = buildJsonObject {
            put("name", name.trim().ifBlank { email.trim().substringBefore('@') })
            put("email", email.trim()); put("password", password)
        }
        execute(post("api/account/auth/sign-up/email", body, auth = false)).use {
            if (!it.isSuccessful) throw signInError(it)
            val signed = it.header("set-auth-token") ?: return null
            val parsed = decode<JsonObject>(it.body?.string().orEmpty())
            val user = parsed["user"]?.let { u -> json.decodeFromJsonElement(AccountUser.serializer(), u) } ?: return null
            return SignedIn(signed, user)
        }
    }

    /** Whether the account has a password (accounts made with Google don't). */
    suspend fun hasPassword(): Boolean {
        val list = call<kotlinx.serialization.json.JsonArray>(get("api/account/auth/list-accounts"))
        return list.any { (it as? JsonObject)?.get("providerId")?.let { p -> (p as? JsonPrimitive)?.content } == "credential" }
    }

    /** Changes the password and signs other devices out. Returns the new session token, if the server sent one. */
    suspend fun changePassword(current: String, new: String): String? {
        execute(post("api/account/auth/change-password", buildJsonObject {
            put("currentPassword", current); put("newPassword", new); put("revokeOtherSessions", true)
        })).use {
            if (!it.isSuccessful) throw accountError(it)
            return it.header("set-auth-token")
        }
    }

    /** Deletes the account and everything in it. Without a password, the sign-in must be recent. */
    suspend fun deleteAccount(password: String?) {
        execute(post("api/account/auth/delete-user", buildJsonObject { if (!password.isNullOrEmpty()) put("password", password) })).use {
            if (!it.isSuccessful) throw accountError(it)
        }
    }

    /** Everything stored for this account, as the JSON the web's "Export my data" gives. */
    suspend fun exportAccount(): String = execute(get("api/account/export")).use {
        if (!it.isSuccessful) throw errorFor(it.code, it.body?.string().orEmpty())
        it.body?.string().orEmpty()
    }

    private fun accountError(response: Response): ApiException {
        val text = response.body?.string().orEmpty()
        return when (serverCode(text)) {
            "INVALID_PASSWORD" -> ApiException(ApiException.Kind.INVALID, "That password is incorrect.", response.code)
            "SESSION_EXPIRED" -> ApiException(ApiException.Kind.INVALID, "For safety, sign out and sign in again, then try once more.", response.code)
            "PASSWORD_TOO_SHORT" -> ApiException(ApiException.Kind.INVALID, "Use at least 10 characters for the password.", response.code)
            else -> errorFor(response.code, text)
        }
    }

    // --- AI agent ------------------------------------------------------------------------------

    /** The agent's latest run on a project, its pending approvals and whether it is on. `check` asks it to look for replies now. */
    suspend fun agent(projectId: String, check: Boolean = false): AgentOverview =
        call(get("api/agent/runs?projectId=${seg(projectId)}" + if (check) "&check=1" else ""))

    /** The project's agent rules, as the server keeps them. Kept whole so saving changes nothing else. */
    suspend fun agentPolicy(projectId: String): JsonObject =
        call<JsonObject>(get("api/agent/policy?projectId=${seg(projectId)}"))["policy"] as? JsonObject
            ?: throw ApiException(ApiException.Kind.SERVER, "The server didn't send the agent's settings.", 200)

    /** Saves the rules with the given fields changed. */
    suspend fun saveAgentPolicy(projectId: String, policy: JsonObject, changes: Map<String, kotlinx.serialization.json.JsonElement>): JsonObject {
        val body = JsonObject(policy + changes + mapOf("projectId" to kotlinx.serialization.json.JsonPrimitive(projectId)))
        return call<JsonObject>(request("api/agent/policy", "PUT", body))["policy"] as? JsonObject ?: policy
    }

    suspend fun agentEvents(projectId: String): List<AgentEvent> =
        call<AgentEvents>(get("api/agent/events?projectId=${seg(projectId)}")).events

    suspend fun startAgent(projectId: String, level: String): AgentRun? =
        call<RunEnvelope>(post("api/agent/runs", buildJsonObject {
            put("projectId", projectId)
            put("level", level)
        })).run

    /** pause, resume, cancel or set_level. */
    suspend fun commandAgent(runId: String, action: String, level: String? = null): AgentRun? =
        call<RunEnvelope>(request("api/agent/runs/${seg(runId)}", "PATCH", buildJsonObject {
            put("action", action)
            if (level != null) put("level", level)
        })).run

    suspend fun decideApproval(approvalId: String, approve: Boolean) {
        call<JsonObject>(post("api/agent/approvals/${seg(approvalId)}", buildJsonObject {
            put("decision", if (approve) "approve" else "reject")
        }))
    }

    // --- Gmail -------------------------------------------------------------------------------

    /** Whether the server sends through Gmail, and whether [session] (the sealed connection the app holds) is this account's. */
    suspend fun gmailStatus(session: String?): GmailStatus =
        call(builder("api/mobile/gmail", auth = true).apply { if (session != null) header(GMAIL_HEADER, session) }.get().build())

    /** Google's consent page for connecting Gmail; it ends at briefready://gmail with the sealed connection. */
    suspend fun gmailConnectUrl(): String =
        call<GmailConnect>(post("api/mobile/gmail", buildJsonObject { })).url

    /** Forgets this account's Gmail on the server, so the agent stops sending from it. */
    suspend fun gmailDisconnect() {
        call<JsonObject>(request("api/mobile/gmail", "DELETE", null))
    }

    /** Whether the server can send the client email (from its own address, under the user's name). */
    suspend fun emailSendStatus(): EmailSendStatus = call(builder("api/mobile/email", auth = true).get().build())

    /** Sends [draft] from the server's address under the user's name; replies go to the user. */
    suspend fun emailSend(draft: EmailDraft, idempotencyKey: String): EmailSent {
        val body = buildJsonObject {
            put("recipient", draft.recipient)
            put("cc", draft.cc)
            put("bcc", draft.bcc)
            put("subject", draft.subject)
            put("body", draft.body)
            put("confirmedByUser", true)
            put("idempotencyKey", idempotencyKey)
        }
        return call(post("api/mobile/email", body))
    }

    /**
     * Sends [draft] through the connected Gmail. Returns a refreshed sealed connection to store, if the
     * server renewed it. A lost connection fails with status 401 and kind INVALID, not a sign-out.
     */
    suspend fun gmailSend(session: String, draft: EmailDraft, idempotencyKey: String): GmailSent {
        val body = buildJsonObject {
            put("recipient", draft.recipient)
            put("cc", draft.cc)
            put("bcc", draft.bcc)
            put("subject", draft.subject)
            put("body", draft.body)
            put("confirmedByUser", true)
            put("idempotencyKey", idempotencyKey)
        }
        val request = builder("api/mobile/gmail/send", auth = true)
            .header(GMAIL_HEADER, session)
            .post(body.toString().toRequestBody(JSON))
            .build()
        execute(request).use { response ->
            val text = response.body?.string().orEmpty()
            if (response.code == 401 && serverCode(text) == "GMAIL_NOT_CONNECTED") {
                throw ApiException(ApiException.Kind.INVALID, serverMessage(text) ?: "Connect Gmail again, then send.", 401)
            }
            if (!response.isSuccessful) throw errorFor(response.code, text)
            return decode(text)
        }
    }

    // --- Plumbing ----------------------------------------------------------------------------

    private fun url(path: String): HttpUrl {
        val (p, q) = path.split("?", limit = 2).let { it[0] to it.getOrNull(1) }
        return baseUrl().newBuilder().encodedPath("/$p").encodedQuery(q).build()
    }

    private fun seg(value: String): String = java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    private fun builder(path: String, auth: Boolean): Request.Builder {
        val b = Request.Builder().url(url(path)).header("Accept", "application/json")
        val t = if (auth) token() else null
        if (t != null) b.header("Authorization", "Bearer $t")
        return b
    }

    private fun request(path: String, method: String, body: JsonObject?): Request =
        builder(path, auth = true).method(method, body?.toString()?.toRequestBody(JSON)).build()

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
