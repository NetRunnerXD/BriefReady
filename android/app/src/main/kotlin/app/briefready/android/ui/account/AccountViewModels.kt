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
    val email: String = "",
    val password: String = "",
    val busy: Boolean = false,
    val error: Throwable? = null,
    val done: Boolean = false,
) {
    val canSubmit: Boolean get() = !busy && email.contains('@') && password.isNotEmpty()
}

class SignInViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(SignInState(email = container.settings.user?.email.orEmpty()))
    val state: StateFlow<SignInState> = _state.asStateFlow()
    val serverLabel: String get() = ServerAddress.display(container.settings.server)

    fun setEmail(v: String) = _state.update { it.copy(email = v.trim(), error = null) }
    fun setPassword(v: String) = _state.update { it.copy(password = v, error = null) }

    fun submit() {
        val s = _state.value
        if (!s.canSubmit) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                container.signIn(s.email, s.password)
                // The password is not kept anywhere once the server has answered.
                _state.update { it.copy(busy = false, password = "", done = true) }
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

    fun signOut() {
        _state.update { it.copy(signingOut = true) }
        viewModelScope.launch {
            container.signOut()
            _state.update { it.copy(signingOut = false) }
        }
    }
}
