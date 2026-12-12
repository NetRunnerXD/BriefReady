package app.briefready.android.ui.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.briefready.android.data.AppContainer
import app.briefready.android.data.Session
import app.briefready.core.ProjectSummary
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class HomeState(
    val projects: List<ProjectSummary> = emptyList(),
    val loading: Boolean = false,
    val loadedOnce: Boolean = false,
    val error: Throwable? = null,
)

class HomeViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(HomeState())
    val state: StateFlow<HomeState> = _state.asStateFlow()
    val session = container.session

    init {
        viewModelScope.launch {
            // Reload whenever someone signs in or out.
            container.session.collect { s ->
                if (s is Session.SignedIn) refresh() else _state.value = HomeState()
            }
        }
    }

    fun refresh() {
        if (container.session.value !is Session.SignedIn || _state.value.loading) return
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            try {
                val projects = container.api.projects()
                _state.update { it.copy(projects = projects, loading = false, loadedOnce = true) }
            } catch (e: Exception) {
                container.noteFailure(e)
                _state.update { it.copy(loading = false, loadedOnce = true, error = e) }
            }
        }
    }
}
