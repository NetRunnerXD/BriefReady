package app.briefready.android.ui.project

import app.briefready.core.AssistantAction
import app.briefready.core.ChatTurn
import app.briefready.core.ApiException
import app.briefready.core.EmailDraft
import app.briefready.core.GmailStatus
import kotlinx.serialization.json.JsonObject
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.briefready.android.data.AppContainer
import app.briefready.android.ui.components.friendlyMessage
import app.briefready.core.ClientActivity
import app.briefready.core.PREVIEW_ID
import app.briefready.core.AgentEvent
import app.briefready.core.AgentOverview
import app.briefready.core.ProjectDocuments
import app.briefready.core.ProjectView
import app.briefready.core.RequirementStatus
import app.briefready.core.SyncInfo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class ProjectState(
    val project: ProjectView? = null,
    val loading: Boolean = false,
    /** Only a pull to refresh shows the spinner; background updates stay quiet. */
    val pulling: Boolean = false,
    val error: Throwable? = null,
    /** What is being saved right now: a question id, "link", "sync", "handled" or a requirement id. */
    val busy: String? = null,
    /** The last check for client replies, while this screen is open. */
    val sync: SyncInfo? = null,
    val linkExpiresAt: String? = null,
    /** A one-line note for the snackbar. */
    val message: String? = null,
    /** When set, the snackbar offers "View", which opens this stage. */
    val messageStage: Int? = null,
    val askAboutNotifications: Boolean = false,
    /** Brief, spec, checklist, proposal and history; loaded when the Brief or Share stage first opens. */
    val documents: ProjectDocuments? = null,
    val documentsError: Throwable? = null,
    /** The documents were built on the phone because the server couldn't provide them. */
    val documentsLocal: Boolean = false,
    val agent: AgentOverview? = null,
    val agentEvents: List<AgentEvent> = emptyList(),
    /** The agent's rules for this project; null until loaded. */
    val agentPolicy: kotlinx.serialization.json.JsonObject? = null,
    /** Set once the project is deleted, so the screen can close. */
    val deleted: Boolean = false,
    /** The email being written, once a template has been drafted. */
    val email: EmailDraft? = null,
    val emailOpen: Boolean = false,
    /** Whether this server sends through Gmail and this phone holds a connection for the account. */
    val gmail: GmailStatus? = null,
    /** The server can send the client email itself. */
    val canSendEmail: Boolean = false,
    /** Google's consent page to open in the browser; the screen opens it and clears it. */
    val gmailConnectUrl: String? = null,
    val chat: List<ChatTurn> = emptyList(),
    /** Suggestions from the assistant's latest reply, waiting for the user to apply or ignore. */
    val chatActions: List<AssistantAction> = emptyList(),
    val chatFollowUps: List<String> = emptyList(),
    val chatBusy: Boolean = false,
    /** Set when the assistant asks to open a stage; the screen pages there and clears it. */
    val openStage: Int? = null,
    val showTour: Boolean = false,
)

class ProjectViewModel(private val container: AppContainer, saved: SavedStateHandle) : ViewModel() {
    val id: String = checkNotNull(saved["id"])
    private val _state = MutableStateFlow(ProjectState(showTour = !container.settings.tourSeen))
    val state: StateFlow<ProjectState> = _state.asStateFlow()

    init {
        // Back from connecting Gmail in the browser.
        viewModelScope.launch {
            container.gmailEvent.collect { status ->
                if (status == null) return@collect
                container.gmailEventSeen()
                val note = when (status) {
                    "connected" -> "Gmail connected. Emails now send from your Gmail."
                    "error_state" -> "Connecting Gmail took too long. Try again."
                    else -> "Gmail didn't connect. Try again."
                }
                _state.update { it.copy(message = note) }
                loadGmail()
            }
        }
        if (id == PREVIEW_ID) {
            _state.value = ProjectState(project = container.preview, error = if (container.preview == null) IllegalStateException(GONE) else null)
        } else {
            load(checkReplies = true)
        }
    }

    /** Pulls the project, its documents and the agent again. */
    fun reload() {
        if (id == PREVIEW_ID) {
            _state.update { it.copy(project = container.preview ?: it.project, documents = null) }
            loadDocuments()
            _state.update { it.copy(message = "Reloaded.") }
            return
        }
        _state.update { it.copy(pulling = true) }
        load()
        loadDocuments(force = true)
        loadAgent()
    }

    fun load(checkReplies: Boolean = false) {
        if (id == PREVIEW_ID || _state.value.loading) return
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            try {
                val project = container.api.project(id)
                _state.update { it.copy(project = project, loading = false, pulling = false) }
                // Opening a project that is with the client pulls in anything they sent since.
                if (checkReplies && project.review.hasLink) checkClient(quiet = true)
            } catch (e: Exception) {
                container.noteFailure(e)
                _state.update { it.copy(loading = false, pulling = false, error = if (it.project == null) e else it.error) }
            }
        }
    }

    fun answer(questionId: String, text: String) = save(questionId, "Answer saved.") {
        container.api.answer(id, questionId, text.trim())
    }

    fun pick(questionId: String, useClient: Boolean) = save(questionId, if (useClient) "Using the client's answer." else "Kept your answer.") {
        container.api.pickAnswer(id, questionId, useClient)
    }

    fun markHandled(requirementId: String?) = save(requirementId ?: "handled", "Marked as handled.") {
        container.api.markHandled(id, requirementId)
    }

    /** Creates the review link, or renews it if it ran out. Nothing is sent to the client. */
    fun createReviewLink() {
        if (_state.value.busy != null) return
        _state.update { it.copy(busy = "link") }
        viewModelScope.launch {
            try {
                val envelope = container.api.reviewLink(id)
                val first = !container.settings.askedAboutNotifications && !container.settings.notifyReplies
                _state.update {
                    it.copy(
                        project = envelope.project, busy = null, linkExpiresAt = envelope.expiresAt, sync = null,
                        message = "Review link ready. Share it with your client.",
                        askAboutNotifications = first,
                    )
                }
            } catch (e: Exception) {
                fail(e)
            }
        }
    }

    fun checkClient(quiet: Boolean = false) {
        if (_state.value.busy != null) return
        _state.update { it.copy(busy = "sync") }
        viewModelScope.launch {
            try {
                val envelope = container.api.syncClient(id)
                val sync = envelope.sync
                val line = sync?.let { ClientActivity.describe(it, envelope.project.review.reviewerName) }
                _state.update {
                    it.copy(
                        project = envelope.project, busy = null, sync = sync,
                        linkExpiresAt = sync?.expiresAt ?: it.linkExpiresAt,
                        message = when {
                            line != null -> line
                            quiet -> null
                            sync?.linkStatus == "expired" -> "The review link has run out."
                            else -> "Nothing new from the client yet."
                        },
                    )
                }
            } catch (e: Exception) {
                if (quiet) {
                    container.noteFailure(e)
                    _state.update { it.copy(busy = null) }
                } else {
                    fail(e)
                }
            }
        }
    }

    // --- Scope edits -------------------------------------------------------------------------

    fun setStatus(requirementId: String, status: RequirementStatus) = save(requirementId, "Marked ${status.wire}.") {
        container.api.updateRequirement(id, requirementId, status = status)
    }.also { documentsStale() }

    fun editRequirement(requirementId: String, title: String, description: String) = save(requirementId, "Requirement saved.") {
        container.api.updateRequirement(id, requirementId, title = title, description = description)
    }.also { documentsStale() }

    fun addRequirement(title: String, description: String) = save("add", "Requirement added.") {
        container.api.addRequirement(id, title, description)
    }.also { documentsStale() }

    fun deleteRequirement(requirementId: String) = save(requirementId, "Requirement removed.") {
        container.api.deleteRequirement(id, requirementId)
    }.also { documentsStale() }

    fun rename(name: String) = save("rename", "Project renamed.") { container.api.renameProject(id, name) }

    fun delete() {
        if (_state.value.busy != null || id == PREVIEW_ID) return
        _state.update { it.copy(busy = "delete") }
        viewModelScope.launch {
            try {
                container.api.deleteProject(id)
                _state.update { it.copy(busy = null, deleted = true) }
            } catch (e: Exception) {
                fail(e)
            }
        }
    }

    // --- Documents ---------------------------------------------------------------------------

    /** Loads the brief, proposal and history. Cheap to call again; it only fetches when needed. */
    fun loadDocuments(force: Boolean = false) {
        if (id == PREVIEW_ID) {
            _state.value.project?.let { p -> _state.update { it.copy(documents = app.briefready.core.LocalDocuments.build(p), documentsLocal = true) } }
            return
        }
        if (!force && (_state.value.documents != null || loadingDocs)) return
        loadingDocs = true
        viewModelScope.launch {
            try {
                val docs = container.api.documents(id)
                _state.update { it.copy(documents = docs, documentsError = null, documentsLocal = false) }
            } catch (e: Exception) {
                container.noteFailure(e)
                // An older server has no documents endpoint: build what the phone can from the project.
                val project = _state.value.project
                if (project != null && e is app.briefready.core.ApiException && e.kind == app.briefready.core.ApiException.Kind.NOT_FOUND) {
                    _state.update { it.copy(documents = app.briefready.core.LocalDocuments.build(project), documentsError = null, documentsLocal = true) }
                } else {
                    _state.update { it.copy(documentsError = e) }
                }
            } finally {
                loadingDocs = false
            }
        }
    }

    private var loadingDocs = false

    /** The documents are built from the scope, so a scope change makes the copy here out of date. */
    private fun documentsStale() = _state.update { it.copy(documents = null) }

    // --- AI agent ----------------------------------------------------------------------------

    // --- Live updates while the project is on screen --------------------------------------------

    private var live: kotlinx.coroutines.Job? = null
    private var agentLoading = false

    /** Keeps the agent's activity and approvals current while the screen is open, without a spinner. */
    fun startLive() {
        if (id == PREVIEW_ID || live?.isActive == true) return
        live = viewModelScope.launch {
            while (true) {
                val run = _state.value.agent?.run
                // While it waits on the client, ask the server to read the review link too, like the website does.
                val watching = run?.open == true && run.status == "waiting_on_client"
                refreshAgent(check = watching)
                kotlinx.coroutines.delay(if (run?.open == true) 15_000 else 60_000)
            }
        }
    }

    fun stopLive() {
        live?.cancel()
        live = null
    }

    /** Fetches the agent; when it did something new, also pulls the project quietly and says what happened. */
    private suspend fun refreshAgent(check: Boolean) {
        if (agentLoading || _state.value.busy != null) return
        agentLoading = true
        try {
            val before = _state.value
            val overview = container.api.agent(id, check)
            val events = runCatching { container.api.agentEvents(id) }.getOrDefault(before.agentEvents)
            val policy = before.agentPolicy ?: runCatching { container.api.agentPolicy(id) }.getOrNull()
            val known = before.agentEvents.map { it.id }.toSet()
            val fresh = if (before.agent == null) emptyList() else events.filter { it.id !in known }
            val oldPending = before.agent?.approvals?.filter { it.status == "pending" }?.map { it.id }?.toSet().orEmpty()
            val newPending = overview.approvals.count { it.status == "pending" && it.id !in oldPending }
            val note = when {
                before.agent == null -> null
                newPending > 0 -> if (newPending == 1) "The agent needs your approval." else "The agent needs $newPending approvals."
                fresh.isNotEmpty() -> fresh.maxByOrNull { it.at }?.summary?.takeIf { it.isNotBlank() }?.let { "Agent: $it" }
                else -> null
            }
            _state.update { it.copy(agent = overview, agentEvents = events, agentPolicy = policy, message = note ?: it.message, messageStage = if (note != null) ProjectStage.SHARE.ordinal else it.messageStage) }
            // The agent may have changed the brief or read the client's answers.
            if (fresh.isNotEmpty()) {
                runCatching { container.api.project(id) }.getOrNull()?.let { p -> _state.update { it.copy(project = p) } }
            }
        } catch (e: Exception) {
            container.noteFailure(e)
        } finally {
            agentLoading = false
        }
    }

    fun loadAgent(check: Boolean = false) {
        if (id == PREVIEW_ID) return
        viewModelScope.launch {
            try {
                // Checking Gmail first lets the server keep a connection made on this phone, so the agent can send from it.
                if (container.gmail.value != null && _state.value.gmail == null) {
                    runCatching { container.api.gmailStatus(container.gmail.value) }.getOrNull()?.let { s -> _state.update { it.copy(gmail = s) } }
                }
                val overview = container.api.agent(id, check)
                val events = runCatching { container.api.agentEvents(id) }.getOrDefault(_state.value.agentEvents)
                val policy = runCatching { container.api.agentPolicy(id) }.getOrDefault(_state.value.agentPolicy)
                _state.update { it.copy(agent = overview, agentEvents = events, agentPolicy = policy) }
            } catch (e: Exception) {
                container.noteFailure(e)
            }
        }
    }

    fun startAgent(level: String) = agentCall("Agent started.") { container.api.startAgent(id, level) }

    fun commandAgent(action: String, level: String? = null) {
        val run = _state.value.agent?.run ?: return
        val done = when (action) {
            "pause" -> "Agent paused."
            "resume" -> "Agent resumed."
            "cancel" -> "Agent stopped."
            else -> "Autonomy level changed."
        }
        agentCall(done) { container.api.commandAgent(run.id, action, level) }
    }

    /** Turns the full-autonomy override on or off: the agent works end to end with no approvals. */
    fun setFullAutonomy(on: Boolean) = savePolicy(
        if (on) "Full autonomy on. The agent won't wait for you." else "Full autonomy off. Steps wait for your approval again.",
        mapOf("fullAutonomy" to kotlinx.serialization.json.JsonPrimitive(on)),
    )

    /** The addresses the agent may email. */
    fun setAgentRecipients(text: String) {
        val emails = text.split(Regex("[\\s,;]+")).map { it.trim() }.filter { it.isNotEmpty() }
        val bad = emails.firstOrNull { !Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$").matches(it) }
        if (bad != null) {
            _state.update { it.copy(message = "\"$bad\" doesn't look like an email address.") }
            return
        }
        savePolicy("Saved who the agent may email.", mapOf("allowedRecipients" to kotlinx.serialization.json.JsonArray(emails.map { kotlinx.serialization.json.JsonPrimitive(it) })))
    }

    private fun savePolicy(done: String, changes: Map<String, kotlinx.serialization.json.JsonElement>) {
        val policy = _state.value.agentPolicy ?: return
        if (_state.value.busy != null || id == PREVIEW_ID) return
        _state.update { it.copy(busy = "policy") }
        viewModelScope.launch {
            try {
                val saved = container.api.saveAgentPolicy(id, policy, changes)
                _state.update { it.copy(busy = null, agentPolicy = saved, message = done) }
            } catch (e: Exception) {
                fail(e)
            }
        }
    }

    fun decide(approvalId: String, approve: Boolean) =
        agentCall(if (approve) "Approved." else "Rejected.", busyKey = approvalId) { container.api.decideApproval(approvalId, approve) }

    private fun agentCall(done: String, busyKey: String = "agent", call: suspend () -> Unit) {
        if (_state.value.busy != null || id == PREVIEW_ID) return
        _state.update { it.copy(busy = busyKey) }
        viewModelScope.launch {
            try {
                call()
                _state.update { it.copy(busy = null, message = done) }
                loadAgent()
                // An approved update changes the project, so show the new scope, without the spinner.
                runCatching { container.api.project(id) }.getOrNull()?.let { p -> _state.update { it.copy(project = p) } }
            } catch (e: Exception) {
                fail(e)
            }
        }
    }

    fun notificationsAnswered(on: Boolean) {
        container.settings.askedAboutNotifications = true
        if (on) container.setNotifyReplies(true)
        _state.update { it.copy(askAboutNotifications = false) }
    }

    fun messageShown() = _state.update { it.copy(message = null, messageStage = null) }

    // --- Brief, checklist, decisions, proposal ------------------------------------------------

    fun editBriefText(field: String, value: String) = saveDocs(field, "Brief saved.") { container.api.editBriefText(id, field, value) }
    fun editBriefList(field: String, items: List<String>) = saveDocs(field, "Brief saved.") { container.api.editBriefList(id, field, items) }
    fun setTask(taskId: String, done: Boolean) = saveDocs(taskId, if (done) "Task done." else "Task reopened.") { container.api.setTask(id, taskId, done) }
    fun recordDecision(text: String) = saveDocs("decision", "Decision recorded in the brief.") { container.api.recordDecision(id, text) }
    fun saveProposalSettings(settings: JsonObject, confirmedOutside: Boolean?) =
        saveDocs("rates", "Proposal settings saved.") { container.api.saveProposalSettings(id, settings, confirmedOutside) }
    fun approveProposal() = saveDocs("approve", "Proposal approved. Share the client copy below.") { container.api.approveProposal(id) }

    /** Like [save], then refreshes the documents, since they're built from what just changed. */
    private fun saveDocs(busyKey: String, done: String, call: suspend () -> ProjectView) =
        save(busyKey, done) { call().also { documentsStale(); loadDocuments(force = true) } }

    // --- Email --------------------------------------------------------------------------------

    fun draftEmail(template: String, tone: String, modifier: String = "normal") {
        if (_state.value.busy != null || id == PREVIEW_ID) return
        _state.update { it.copy(busy = "email") }
        viewModelScope.launch {
            try {
                val draft = container.api.emailDraft(id, template, tone, modifier)
                // Keep a recipient the user already typed when they switch templates.
                _state.update { s -> s.copy(busy = null, email = draft.copy(recipient = s.email?.recipient.orEmpty().ifBlank { draft.recipient })) }
            } catch (e: Exception) {
                fail(e)
            }
        }
    }

    fun editEmail(draft: EmailDraft) {
        sendKey = java.util.UUID.randomUUID().toString()
        _state.update { it.copy(email = draft) }
    }
    fun openEmail() {
        _state.update { it.copy(emailOpen = true) }
        loadGmail()
        loadEmailSend()
    }

    private fun loadGmail() {
        if (id == PREVIEW_ID) return
        viewModelScope.launch {
            val status = runCatching { container.api.gmailStatus(container.gmail.value) }.getOrNull() ?: return@launch
            // A connection the server no longer accepts (another account, new server secret) is dropped.
            if (!status.connected && container.gmail.value != null) container.keepGmail(null)
            _state.update { it.copy(gmail = status) }
        }
    }

    fun connectGmail() {
        if (_state.value.busy != null) return
        _state.update { it.copy(busy = "gmail") }
        viewModelScope.launch {
            try {
                val url = container.api.gmailConnectUrl()
                _state.update { it.copy(busy = null, gmailConnectUrl = url) }
            } catch (e: Exception) {
                fail(e)
            }
        }
    }

    fun gmailConnectOpened() = _state.update { it.copy(gmailConnectUrl = null) }

    fun disconnectGmail() {
        container.keepGmail(null)
        _state.update { it.copy(gmail = it.gmail?.copy(connected = false), message = "Gmail disconnected.") }
        viewModelScope.launch { runCatching { container.api.gmailDisconnect() } }
    }

    /** One key per draft, so a double tap or a retry after a timeout never sends twice. */
    private var sendKey: String = java.util.UUID.randomUUID().toString()

    private fun loadEmailSend() {
        viewModelScope.launch {
            val status = runCatching { container.api.emailSendStatus() }.getOrNull() ?: return@launch
            _state.update { it.copy(canSendEmail = status.available) }
        }
    }

    fun sendEmail() {
        val draft = _state.value.email ?: return
        if (_state.value.busy != null) return
        _state.update { it.copy(busy = "email_send") }
        viewModelScope.launch {
            try {
                container.api.emailSend(draft, sendKey)
                sendKey = java.util.UUID.randomUUID().toString()
                _state.update { it.copy(busy = null, email = null, emailOpen = false, message = "Sent to ${draft.recipient.trim()}. Replies come to your inbox.") }
            } catch (e: Exception) {
                fail(e)
            }
        }
    }

    fun sendWithGmail() {
        val draft = _state.value.email ?: return
        val session = container.gmail.value ?: return
        if (_state.value.busy != null) return
        _state.update { it.copy(busy = "gmail_send") }
        viewModelScope.launch {
            try {
                val sent = container.api.gmailSend(session, draft, sendKey)
                sent.session?.let { container.keepGmail(it) }
                sendKey = java.util.UUID.randomUUID().toString()
                _state.update { it.copy(busy = null, email = null, emailOpen = false, message = "Sent from your Gmail to ${draft.recipient.trim()}.") }
            } catch (e: ApiException) {
                if (e.status == 401 && e.kind == ApiException.Kind.INVALID) {
                    container.keepGmail(null)
                    _state.update { it.copy(busy = null, gmail = it.gmail?.copy(connected = false), message = e.message) }
                } else {
                    fail(e)
                }
            } catch (e: Exception) {
                fail(e)
            }
        }
    }
    fun closeEmail() = _state.update { it.copy(email = null, emailOpen = false) }

    // --- Assistant ----------------------------------------------------------------------------

    fun ask(message: String) {
        val project = _state.value.project ?: return
        val text = message.trim()
        if (text.isEmpty() || _state.value.chatBusy) return
        val history = _state.value.chat
        _state.update { it.copy(chat = history + ChatTurn("user", text), chatBusy = true, chatActions = emptyList(), chatFollowUps = emptyList()) }
        viewModelScope.launch {
            try {
                val reply = container.api.assistant(project, text, history)
                _state.update {
                    it.copy(
                        chat = it.chat + ChatTurn("assistant", reply.reply),
                        chatBusy = false,
                        chatActions = reply.actions.filter { a -> a.type in APPLICABLE },
                        chatFollowUps = reply.suggestedFollowUps.take(3),
                    )
                }
            } catch (e: Exception) {
                container.noteFailure(e)
                _state.update { it.copy(chat = it.chat + ChatTurn("assistant", friendlyMessage(e)), chatBusy = false) }
            }
        }
    }

    /** Applies one suggestion. Nothing the assistant suggests changes the project until this runs. */
    fun applyAction(action: AssistantAction) {
        _state.update { it.copy(chatActions = it.chatActions - action) }
        when (action.type) {
            "answer_question" -> if (action.questionId != null && !action.answer.isNullOrBlank()) answer(action.questionId!!, action.answer!!)
            "record_decision" -> action.text?.takeIf { it.isNotBlank() }?.let { recordDecision(it) }
            "add_requirement" -> action.title?.takeIf { it.isNotBlank() }?.let { addRequirement(it, action.description.orEmpty()) }
            "update_requirement" -> action.requirementId?.let { rid ->
                val current = _state.value.project?.requirements?.firstOrNull { it.id == rid } ?: return
                editRequirement(rid, action.title ?: current.title, action.description ?: current.description)
            }
            "open_section" -> _state.update { it.copy(openStage = SECTION_STAGE[action.section] ?: return) }
        }
    }

    fun dismissAction(action: AssistantAction) = _state.update { it.copy(chatActions = it.chatActions - action) }
    fun stageOpened() = _state.update { it.copy(openStage = null) }

    fun tourDone() {
        container.settings.tourSeen = true
        _state.update { it.copy(showTour = false) }
    }

    private fun save(busyKey: String, done: String, call: suspend () -> ProjectView) {
        if (_state.value.busy != null || id == PREVIEW_ID) return
        _state.update { it.copy(busy = busyKey) }
        viewModelScope.launch {
            try {
                val project = call()
                _state.update { it.copy(project = project, busy = null, message = done) }
            } catch (e: Exception) {
                fail(e)
            }
        }
    }

    private fun fail(e: Exception) {
        container.noteFailure(e)
        _state.update { it.copy(busy = null, message = friendlyMessage(e)) }
    }

    companion object {
        private val APPLICABLE = setOf("answer_question", "record_decision", "add_requirement", "update_requirement", "open_section")
        /** The web's sections, as this screen's stages. */
        private val SECTION_STAGE = mapOf("request" to 0, "requirements" to 1, "questions" to 2, "summary" to 3, "deliver" to 4)
        const val GONE = "This preview is no longer in memory. Analyze the message again."
    }
}
