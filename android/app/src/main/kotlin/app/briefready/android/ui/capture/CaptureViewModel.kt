package app.briefready.android.ui.capture

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.briefready.android.data.AppContainer
import app.briefready.android.data.Session
import app.briefready.core.PREVIEW_ID
import app.briefready.core.RequestText
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class CaptureState(
    val text: String = "",
    val name: String = "",
    val fromShare: Boolean = false,
    val trimmed: Boolean = false,
    val analyzing: Boolean = false,
    val error: Throwable? = null,
    /** Set once analysis finishes: a saved project's id, or [PREVIEW_ID]. */
    val done: String? = null,
) {
    val problem: String? get() = RequestText.problem(text)
}

class CaptureViewModel(private val container: AppContainer, private val saved: SavedStateHandle) : ViewModel() {
    private val _state = MutableStateFlow(
        CaptureState(text = saved.get<String>(KEY_TEXT).orEmpty(), name = saved.get<String>(KEY_NAME).orEmpty()),
    )
    val state: StateFlow<CaptureState> = _state.asStateFlow()
    val session = container.session

    init {
        viewModelScope.launch {
            container.shared.collect { request ->
                if (request != null) {
                    container.takeShared()
                    setText(request.text)
                    _state.update { it.copy(fromShare = true, trimmed = request.trimmed) }
                }
            }
        }
    }

    fun setText(value: String) {
        saved[KEY_TEXT] = value
        _state.update { it.copy(text = value, error = null) }
    }

    fun setName(value: String) {
        saved[KEY_NAME] = value
        _state.update { it.copy(name = value) }
    }

    fun analyze() {
        val current = _state.value
        if (current.analyzing || current.problem != null) return
        _state.update { it.copy(analyzing = true, error = null) }
        viewModelScope.launch {
            try {
                val text = RequestText.normalize(current.text)
                val id = if (container.session.value is Session.SignedIn) {
                    container.api.createProject(text, current.name.trim().ifBlank { null }).id
                } else {
                    container.preview = container.api.analyzePreview(text)
                    PREVIEW_ID
                }
                saved.remove<String>(KEY_TEXT)
                saved.remove<String>(KEY_NAME)
                _state.update { it.copy(analyzing = false, done = id) }
            } catch (e: Exception) {
                container.noteFailure(e)
                _state.update { it.copy(analyzing = false, error = e) }
            }
        }
    }

    fun consumedDone() = _state.update { it.copy(done = null, text = "", name = "") }

    private companion object {
        const val KEY_TEXT = "text"
        const val KEY_NAME = "name"
    }
}
