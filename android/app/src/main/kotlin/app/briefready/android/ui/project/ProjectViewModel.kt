package app.briefready.android.ui.project

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.briefready.android.data.AppContainer
import app.briefready.android.ui.components.friendlyMessage
import app.briefready.core.ClientActivity
import app.briefready.core.PREVIEW_ID
import app.briefready.core.ProjectView
import app.briefready.core.SyncInfo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class ProjectState(
    val project: ProjectView? = null,
    val loading: Boolean = false,
    val error: Throwable? = null,
    /** What is being saved right now: a question id, "link", "sync", "handled" or a requirement id. */
    val busy: String? = null,
    /** The last check for client replies, while this screen is open. */
    val sync: SyncInfo? = null,
    val linkExpiresAt: String? = null,
    /** A one-line note for the snackbar. */
    val message: String? = null,
    val askAboutNotifications: Boolean = false,
)

class ProjectViewModel(private val container: AppContainer, saved: SavedStateHandle) : ViewModel() {
    val id: String = checkNotNull(saved["id"])
    private val _state = MutableStateFlow(ProjectState())
    val state: StateFlow<ProjectState> = _state.asStateFlow()

    init {
        if (id == PREVIEW_ID) {
            _state.value = ProjectState(project = container.preview, error = if (container.preview == null) IllegalStateException(GONE) else null)
        } else {
            load(checkReplies = true)
        }
    }

    fun load(checkReplies: Boolean = false) {
        if (id == PREVIEW_ID || _state.value.loading) return
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            try {
                val project = container.api.project(id)
                _state.update { it.copy(project = project, loading = false) }
                // Opening a project that is with the client pulls in anything they sent since.
                if (checkReplies && project.review.hasLink) checkClient(quiet = true)
            } catch (e: Exception) {
                container.noteFailure(e)
                _state.update { it.copy(loading = false, error = e) }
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

    fun notificationsAnswered(on: Boolean) {
        container.settings.askedAboutNotifications = true
        if (on) container.setNotifyReplies(true)
        _state.update { it.copy(askAboutNotifications = false) }
    }

    fun messageShown() = _state.update { it.copy(message = null) }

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
        const val GONE = "This preview is no longer in memory. Analyze the message again."
    }
}
