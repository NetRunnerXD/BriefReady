package app.briefready.android.ui.home

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.height
import app.briefready.android.ui.components.MarkRow
import app.briefready.android.ui.components.RowDivider
import app.briefready.android.ui.components.ScopeBar
import app.briefready.android.ui.components.SectionHeader
import app.briefready.android.ui.components.Sheet
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.briefready.android.data.Session
import app.briefready.android.ui.LocalContainer
import app.briefready.android.ui.components.EmptyState
import app.briefready.android.ui.components.ErrorCard
import app.briefready.android.ui.components.Pill
import app.briefready.android.ui.components.ProjectStatusPill
import app.briefready.android.ui.components.friendlyMessage
import app.briefready.android.ui.theme.LocalBriefColors
import app.briefready.core.ClientActivity
import app.briefready.core.ProjectSummary
import app.briefready.core.When

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(onNewRequest: () -> Unit, onOpen: (String) -> Unit, onSignIn: () -> Unit, onSettings: () -> Unit) {
    val container = LocalContainer.current
    val vm: HomeViewModel = viewModel(factory = viewModelFactory { initializer { HomeViewModel(container) } })
    val state by vm.state.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()

    // Coming back to the list (after answering, or from another app) shows fresh counts.
    LifecycleResumeEffect(Unit) {
        vm.refresh()
        onPauseOrDispose { }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("BriefReady", style = MaterialTheme.typography.headlineSmall) },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                actions = {
                    IconButton(onClick = onSettings) { Icon(Icons.Filled.Settings, contentDescription = "Settings") }
                },
            )
        },
        floatingActionButton = {
            ExtendedFloatingActionButton(
                onClick = onNewRequest,
                icon = { Icon(Icons.Filled.Add, contentDescription = null) },
                text = { Text("New request") },
            )
        },
    ) { padding ->
        when (session) {
            Session.SignedOut -> SignedOutHome(Modifier.padding(padding), onNewRequest, onSignIn)
            is Session.SignedIn -> PullToRefreshBox(
                isRefreshing = state.loading && state.loadedOnce,
                onRefresh = vm::refresh,
                modifier = Modifier.padding(padding).fillMaxSize(),
            ) {
                when {
                    state.projects.isEmpty() && state.error != null -> Column(Modifier.padding(16.dp)) {
                        ErrorCard(friendlyMessage(state.error!!), actionLabel = "Try again", onAction = vm::refresh)
                    }
                    state.projects.isEmpty() && state.loadedOnce -> EmptyState(
                        title = "No projects yet",
                        body = "Paste a client's message, or share one from your mail or chat app with \"Analyze in BriefReady\".",
                    )
                    else -> {
                        val needsYou = state.projects.filter { it.review.needsAttention > 0 || it.counts.openQuestions > 0 }
                            .sortedByDescending { it.review.needsAttention }
                            .take(3)
                        LazyColumn(
                            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 112.dp),
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            state.error?.let { e -> item { ErrorCard(friendlyMessage(e), actionLabel = "Try again", onAction = vm::refresh) } }
                            if (needsYou.isNotEmpty()) {
                                item { SectionHeader("Needs you", detail = "Client replies and questions still open") }
                                item {
                                    Spacer(Modifier.height(10.dp))
                                    Sheet {
                                        needsYou.forEachIndexed { i, p ->
                                            if (i > 0) RowDivider()
                                            NeedsYouRow(p) { onOpen(p.id) }
                                        }
                                    }
                                    Spacer(Modifier.height(24.dp))
                                }
                            }
                            item {
                                SectionHeader("Projects", detail = ClientActivity.plural(state.projects.size, "project"))
                                Spacer(Modifier.height(4.dp))
                            }
                            items(state.projects, key = { it.id }) {
                                ProjectRow(it, onClick = { onOpen(it.id) })
                                RowDivider()
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SignedOutHome(modifier: Modifier, onNewRequest: () -> Unit, onSignIn: () -> Unit) {
    Column(
        modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    ) {
        Text("Turn a client's message into a clear brief", style = MaterialTheme.typography.headlineLarge)
        Text(
            "Paste or share a client request to see what's confirmed, what's unclear and what to ask. " +
                "Sign in with your BriefReady account to save projects, send review links and get told when the client replies.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Button(onClick = onSignIn, modifier = Modifier.fillMaxWidth()) { Text("Sign in") }
        OutlinedButton(onClick = onNewRequest, modifier = Modifier.fillMaxWidth()) { Text("Try it without an account") }
    }
}

@Composable
private fun NeedsYouRow(project: ProjectSummary, onClick: () -> Unit) {
    val colors = LocalBriefColors.current
    val fromClient = project.review.needsAttention > 0
    MarkRow(edge = if (fromClient) colors.unclear.fill else MaterialTheme.colorScheme.primary, onClick = onClick) {
        Text(project.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            if (fromClient) "The client sent ${ClientActivity.plural(project.review.needsAttention, "reply", "replies")} to review"
            else "${ClientActivity.plural(project.counts.openQuestions, "question")} to answer before the brief is ready",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ProjectRow(project: ProjectSummary, onClick: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            Text(
                project.name,
                style = MaterialTheme.typography.titleLarge,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(10.dp))
            ProjectStatusPill(project.status)
        }
        if (project.counts.requirements > 0) ScopeBar(project.counts, height = 5)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (project.counts.requirements > 0) {
                    "${project.counts.confirmed} of ${ClientActivity.plural(project.counts.requirements, "requirement")} confirmed"
                } else "Not analyzed yet",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f),
            )
            Text(When.relative(project.updatedAt), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
