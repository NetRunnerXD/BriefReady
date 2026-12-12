package app.briefready.android.data

import android.content.Context
import app.briefready.android.work.ReplyCheckWorker
import app.briefready.core.AccountUser
import app.briefready.core.ApiException
import app.briefready.core.BriefReadyApi
import app.briefready.core.ProjectView
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.HttpUrl

/** Who is signed in, as the screens see it. */
sealed interface Session {
    data object SignedOut : Session
    data class SignedIn(val user: AccountUser) : Session
}

/** A client message waiting to be analyzed, from the share sheet. */
data class SharedRequest(val text: String, val trimmed: Boolean, val id: Long = System.nanoTime())

/** The app's single set of services, created once in [app.briefready.android.BriefReadyApplication]. */
class AppContainer(private val context: Context) {
    val settings = AppSettings(context)
    private val tokens = SecureTokenStore(context)
    @Volatile private var token: String? = tokens.read()

    val api = BriefReadyApi(baseUrl = { settings.server }, token = { token })

    private val _session = MutableStateFlow(
        settings.user?.takeIf { token != null }?.let { Session.SignedIn(it) } ?: Session.SignedOut,
    )
    val session: StateFlow<Session> = _session.asStateFlow()

    private val _shared = MutableStateFlow<SharedRequest?>(null)
    /** Text shared into the app that the capture screen hasn't picked up yet. */
    val shared: StateFlow<SharedRequest?> = _shared.asStateFlow()

    /** The last analysis made while signed out; shown read-only and never stored on disk. */
    var preview: ProjectView? = null

    /** Set when the user opens a reply notification, so the app goes straight to that project. */
    private val _openProject = MutableStateFlow<String?>(null)
    val openProject: StateFlow<String?> = _openProject.asStateFlow()

    fun offerShared(request: SharedRequest) { _shared.value = request }
    fun takeShared(): SharedRequest? = _shared.value.also { _shared.value = null }
    fun requestOpenProject(id: String) { _openProject.value = id }
    fun openedProject() { _openProject.value = null }

    suspend fun signIn(email: String, password: String) {
        val signed = api.signIn(email, password)
        tokens.write(signed.token)
        token = signed.token
        settings.user = signed.user
        _session.value = Session.SignedIn(signed.user)
        if (settings.notifyReplies) ReplyCheckWorker.schedule(context)
    }

    suspend fun signOut() {
        runCatching { api.signOut() }
        forgetSession()
    }

    /** Drops the token locally, for sign-out or when the server says the session ended. */
    fun forgetSession() {
        tokens.clear()
        token = null
        settings.user = null
        preview = null
        _session.value = Session.SignedOut
        ReplyCheckWorker.cancel(context)
    }

    /** Signs out locally when a call shows the session has ended, so the app doesn't keep failing. */
    fun noteFailure(e: Throwable) {
        if (e is ApiException && e.kind == ApiException.Kind.SIGNED_OUT && token != null) forgetSession()
    }

    /** Changing servers signs out: a token from one server means nothing on another. */
    suspend fun changeServer(url: HttpUrl) {
        if (url == settings.server) return
        if (token != null) signOut()
        settings.server = url
    }

    fun setNotifyReplies(on: Boolean) {
        settings.notifyReplies = on
        if (on && session.value is Session.SignedIn) ReplyCheckWorker.schedule(context) else ReplyCheckWorker.cancel(context)
    }
}
