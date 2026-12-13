package app.briefready.android.ui.account

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.briefready.android.data.AppContainer
import app.briefready.core.ServerAddress
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class SignInState(
    /** Making a new account rather than signing in to one. */
    val creating: Boolean = false,
    val name: String = "",
    val notice: String? = null,
    val email: String = "",
    val password: String = "",
    val busy: Boolean = false,
    val error: Throwable? = null,
    val done: Boolean = false,
) {

    val canSubmit: Boolean get() = !busy && email.contains('@') && (if (creating) password.length >= 10 else password.isNotEmpty())
}

class SignInViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(SignInState(email = container.settings.user?.email.orEmpty()))
    val state: StateFlow<SignInState> = _state.asStateFlow()
    val serverLabel: String get() = ServerAddress.display(container.settings.server)

    fun setEmail(v: String) = _state.update { it.copy(email = v.trim(), error = null) }
    fun setPassword(v: String) = _state.update { it.copy(password = v, error = null) }
    fun setName(v: String) = _state.update { it.copy(name = v, error = null) }
    fun setCreating(on: Boolean) = _state.update { it.copy(creating = on, error = null, notice = null) }

    /** Google sign-in shows only when the build knows the server's Google client ID. */
    val googleAvailable: Boolean get() = app.briefready.android.BuildConfig.GOOGLE_WEB_CLIENT_ID.isNotBlank()

    /** Asks the phone for a Google account (the system sheet), then signs in to BriefReady with it. */
    fun signInWithGoogle(context: android.content.Context) {
        if (_state.value.busy || !googleAvailable) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                val idToken = GoogleSignIn.idToken(context, app.briefready.android.BuildConfig.GOOGLE_WEB_CLIENT_ID)
                if (idToken == null) {
                    _state.update { it.copy(busy = false) } // cancelled
                    return@launch
                }
                container.signInWithGoogle(idToken)
                _state.update { it.copy(busy = false, done = true) }
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = e) }
            }
        }
    }

    fun submit() {
        val s = _state.value
        if (!s.canSubmit) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                if (s.creating) {
                    val signedIn = container.signUp(s.name, s.email, s.password)
                    _state.update {
                        if (signedIn) it.copy(busy = false, password = "", done = true)
                        // Email verification is on: no session until the link in the email is opened.
                        else it.copy(busy = false, password = "", creating = false, notice = "Check your inbox for a link to confirm your email, then sign in.")
                    }
                } else {
                    container.signIn(s.email, s.password)
                    // The password is not kept anywhere once the server has answered.
                    _state.update { it.copy(busy = false, password = "", done = true) }
                }
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = e) }
            }
        }
    }
}

data class SettingsState(
    val serverInput: String,
    val serverError: String? = null,
    val serverSaved: Boolean = false,
    val notifyReplies: Boolean,
    val signingOut: Boolean = false,
    /** Null until known; accounts made with Google have no password. */
    val hasPassword: Boolean? = null,
    val accountBusy: String? = null,
    val accountNote: String? = null,
    val accountError: String? = null,
)

class SettingsViewModel(private val container: AppContainer) : ViewModel() {
    val session = container.session
    private val _state = MutableStateFlow(
        SettingsState(
            serverInput = ServerAddress.display(container.settings.server),
            notifyReplies = container.settings.notifyReplies,
        ),
    )
    val state: StateFlow<SettingsState> = _state.asStateFlow()
    val defaultServer: String get() = ServerAddress.display(container.settings.defaultServer)

    fun setServerInput(v: String) = _state.update { it.copy(serverInput = v, serverError = null, serverSaved = false) }

    fun saveServer() {
        when (val parsed = ServerAddress.parse(_state.value.serverInput)) {
            is ServerAddress.Result.Invalid -> _state.update { it.copy(serverError = parsed.message) }
            is ServerAddress.Result.Ok -> viewModelScope.launch {
                container.changeServer(parsed.url)
                _state.update { it.copy(serverInput = ServerAddress.display(parsed.url), serverSaved = true) }
            }
        }
    }

    fun resetServer() {
        setServerInput(defaultServer)
        saveServer()
    }

    fun setNotify(on: Boolean) {
        container.setNotifyReplies(on)
        _state.update { it.copy(notifyReplies = on) }
    }

    fun loadAccount() {
        if (session.value !is app.briefready.android.data.Session.SignedIn || _state.value.hasPassword != null) return
        viewModelScope.launch {
            runCatching { container.api.hasPassword() }.onSuccess { has -> _state.update { it.copy(hasPassword = has) } }
        }
    }

    fun changePassword(current: String, new: String, done: () -> Unit) = account("password") {
        if (new.length < 10) error("Use at least 10 characters for the new password.")
        container.changePassword(current, new)
        done()
        "Password changed. Other devices have been signed out."
    }

    fun deleteAccount(password: String?) = account("delete") {
        container.deleteAccount(password)
        "Your account and its projects were deleted."
    }

    /** Saves everything stored for the account as JSON and opens the share sheet for it. */
    fun exportData(context: android.content.Context) = account("export") {
        val json = container.api.exportAccount()
        val dir = java.io.File(context.cacheDir, "exports").apply { mkdirs() }
        val file = java.io.File(dir, "briefready-export-${java.time.LocalDate.now()}.json").apply { writeText(json) }
        val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType("application/json")
            .putExtra(android.content.Intent.EXTRA_STREAM, uri)
            .addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
        context.startActivity(android.content.Intent.createChooser(send, "Your BriefReady data").addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
        null
    }

    private fun account(key: String, call: suspend () -> String?) {
        if (_state.value.accountBusy != null) return
        _state.update { it.copy(accountBusy = key, accountNote = null, accountError = null) }
        viewModelScope.launch {
            try {
                val note = call()
                _state.update { it.copy(accountBusy = null, accountNote = note) }
            } catch (e: Exception) {
                _state.update { it.copy(accountBusy = null, accountError = app.briefready.android.ui.components.friendlyMessage(e)) }
            }
        }
    }

    fun signOut() {
        _state.update { it.copy(signingOut = true) }
        viewModelScope.launch {
            container.signOut()
            _state.update { it.copy(signingOut = false) }
        }
    }
}
