package app.briefready.android.ui.project

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.briefready.android.ui.LocalContainer
import app.briefready.android.ui.components.ErrorCard
import app.briefready.android.ui.components.NoteCard
import app.briefready.android.ui.components.PriorityPill
import app.briefready.android.ui.components.ProjectStatusPill
import app.briefready.android.ui.components.friendlyMessage
import app.briefready.android.ui.theme.LocalBriefColors
import app.briefready.android.ui.theme.StatusColors
import app.briefready.core.ProjectView

private enum class ProjectTab(val label: String) { OVERVIEW("Overview"), REQUIREMENTS("Scope"), QUESTIONS("Questions"), CLIENT("Client") }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProjectScreen(onBack: () -> Unit, onSignIn: () -> Unit) {
    val container = LocalContainer.current
    val vm: ProjectViewModel = viewModel(
        factory = viewModelFactory { initializer { ProjectViewModel(container, createSavedStateHandle()) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    var tab by rememberSaveable { mutableIntStateOf(0) }

    LaunchedEffect(state.message) {
        val message = state.message ?: return@LaunchedEffect
        vm.messageShown()
        snackbar.showSnackbar(message)
    }

    val project = state.project
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(project?.name ?: "Project", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") } },
                actions = {
                    if (project != null && !project.isPreview) {
                        IconButton(onClick = { vm.load() }) { Icon(Icons.Filled.Refresh, contentDescription = "Refresh") }
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            when {
                project == null && state.error != null -> Column(Modifier.padding(16.dp)) {
                    ErrorCard(friendlyMessage(state.error!!), actionLabel = if (vm.id == app.briefready.core.PREVIEW_ID) null else "Try again", onAction = { vm.load() })
                }
                project == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                else -> {
                    PrimaryTabRow(selectedTabIndex = tab) {
                        ProjectTab.entries.forEachIndexed { index, t ->
                            val count = when (t) {
                                ProjectTab.QUESTIONS -> project.questions.count { it.isOpen || it.clientAnswer != null }
                                ProjectTab.CLIENT -> project.review.needsAttention
                                else -> 0
                            }
                            Tab(
                                selected = tab == index,
                                onClick = { tab = index },
                                text = {
                                    if (count > 0) {
                                        BadgedBox(badge = { Badge { Text("$count") } }) { Text(t.label, Modifier.padding(end = 6.dp)) }
                                    } else {
                                        Text(t.label)
                                    }
                                },
                            )
                        }
                    }
                    PullToRefreshBox(
                        isRefreshing = state.loading,
                        onRefresh = { vm.load() },
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        LazyColumn(
                            contentPadding = PaddingValues(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            if (project.isPreview) {
                                item {
                                    NoteCard("This is a preview and isn't saved. Sign in, then analyze again to keep it, answer questions and send it to the client.")
                                    TextButton(onClick = onSignIn) { Text("Sign in") }
                                }
                            }
                            when (ProjectTab.entries[tab]) {
                                ProjectTab.OVERVIEW -> overview(project)
                                ProjectTab.REQUIREMENTS -> requirements(project, state.busy, vm::markHandled)
                                ProjectTab.QUESTIONS -> questions(project, state.busy, vm::answer, vm::pick)
                                ProjectTab.CLIENT -> client(project, state, vm)
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun LazyListScope.overview(project: ProjectView) {
    item {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ProjectStatusPill(project.status)
            if (project.summary.isNotBlank()) Text(project.summary, style = MaterialTheme.typography.bodyLarge)
        }
    }
    item {
        val colors = LocalBriefColors.current
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            CountTile("Confirmed", project.counts.confirmed, colors.confirmed, Modifier.weight(1f))
            CountTile("Unclear", project.counts.unclear, colors.unclear, Modifier.weight(1f))
            CountTile("Missing", project.counts.missing, colors.missing, Modifier.weight(1f))
        }
    }
    if (project.analysisMode == "fallback") {
        item {
            NoteCard(
                "This was analyzed with BriefReady's built-in rules because the AI analysis wasn't available" +
                    (project.fallbackReason?.let { " ($it)" } ?: "") + ". Results may be less detailed.",
            )
        }
    }
    if (project.nextActions.isNotEmpty()) {
        item { SectionTitle("Next steps") }
        items(project.nextActions, key = { "action-" + it.id }) { action ->
            CardBlock {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(action.title, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    PriorityPill(action.priority)
                }
                if (action.detail.isNotBlank()) Text(action.detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
    if (project.requestText.isNotBlank()) {
        item { SectionTitle("Client's message") }
        item {
            CardBlock { Text(project.requestText, style = MaterialTheme.typography.bodyMedium) }
        }
    }
}

@Composable
private fun CountTile(label: String, count: Int, colors: StatusColors, modifier: Modifier) {
    Surface(color = colors.wash, shape = RoundedCornerShape(12.dp), modifier = modifier) {
        Column(Modifier.padding(12.dp)) {
            Text("$count", style = MaterialTheme.typography.headlineSmall, color = colors.ink, fontWeight = FontWeight.SemiBold)
            Text(label, style = MaterialTheme.typography.labelMedium, color = colors.ink)
        }
    }
}

@Composable
internal fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 4.dp))
}

/** The bordered white block every item on the project screens sits in. */
@Composable
internal fun CardBlock(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }
    }
}
