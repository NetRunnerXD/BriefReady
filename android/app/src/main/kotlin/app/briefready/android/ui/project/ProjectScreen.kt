package app.briefready.android.ui.project

import androidx.compose.ui.platform.LocalContext
import android.net.Uri
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.graphics.Color
import app.briefready.android.ui.components.MarkRow
import app.briefready.android.ui.components.MarkedMessage
import app.briefready.android.ui.components.RowDivider
import app.briefready.android.ui.components.ScopeBar
import app.briefready.android.ui.components.ScopeLegend
import app.briefready.android.ui.components.Sheet
import app.briefready.android.ui.components.Stage
import app.briefready.android.ui.components.StageRail
import app.briefready.core.ProjectStatus
import app.briefready.core.Requirement
import kotlinx.coroutines.launch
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

/** The same five stages as the web workspace, in the same order. */
internal enum class ProjectStage(val label: String) { REQUEST("Request"), REVIEW("Review"), QUESTIONS("Questions"), BRIEF("Brief"), SHARE("Share") }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProjectScreen(onBack: () -> Unit, onSignIn: () -> Unit) {
    val container = LocalContainer.current
    val vm: ProjectViewModel = viewModel(
        factory = viewModelFactory { initializer { ProjectViewModel(container, createSavedStateHandle()) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val pager = rememberPagerState(initialPage = 1) { ProjectStage.entries.size }
    val scope = rememberCoroutineScope()
    var menu by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<Requirement?>(null) }
    var adding by remember { mutableStateOf(false) }
    var assistant by remember { mutableStateOf(false) }
    var deciding by remember { mutableStateOf(false) }

    LaunchedEffect(state.message) {
        val message = state.message ?: return@LaunchedEffect
        val stage = state.messageStage
        vm.messageShown()
        val result = snackbar.showSnackbar(
            message,
            actionLabel = if (stage != null && stage != pager.currentPage) "View" else null,
            withDismissAction = stage != null,
            duration = if (stage != null) SnackbarDuration.Long else SnackbarDuration.Short,
        )
        if (result == SnackbarResult.ActionPerformed && stage != null) pager.animateScrollToPage(stage)
    }
    LaunchedEffect(state.deleted) { if (state.deleted) onBack() }
    // The assistant can ask to open a stage; close it so the stage is visible.
    LaunchedEffect(state.openStage) {
        val stage = state.openStage ?: return@LaunchedEffect
        vm.stageOpened()
        assistant = false
        pager.animateScrollToPage(stage)
    }
    // The brief and share stages need the documents and the agent; fetch them the first time either opens.
    LaunchedEffect(pager.currentPage) {
        val stage = ProjectStage.entries[pager.currentPage]
        if (stage == ProjectStage.BRIEF || stage == ProjectStage.SHARE) vm.loadDocuments()
    }
    // The agent shows on every stage: keep it live while this screen is in front, and stop when it isn't.
    androidx.lifecycle.compose.LifecycleResumeEffect(Unit) {
        vm.startLive()
        onPauseOrDispose { vm.stopLive() }
    }

    val project = state.project
    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    if (project != null) {
                        Text(project.name, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") } },
                actions = {
                    if (project != null && !project.isPreview) {
                        TextButton(onClick = { assistant = true }) { Text("Ask") }
                        Box {
                            IconButton(onClick = { menu = true }) { Icon(Icons.Filled.MoreVert, contentDescription = "More") }
                            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                                DropdownMenuItem(text = { Text("Reload") }, onClick = { menu = false; vm.reload() })
                                DropdownMenuItem(text = { Text("Email the client") }, onClick = { menu = false; vm.openEmail() })
                                DropdownMenuItem(text = { Text("Record a decision") }, onClick = { menu = false; deciding = true })
                                DropdownMenuItem(text = { Text("Rename") }, onClick = { menu = false; renaming = true })
                                DropdownMenuItem(text = { Text("Delete project") }, onClick = { menu = false; deleting = true })
                            }
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
            )
        },
        floatingActionButton = {
            if (project != null && !project.isPreview && pager.currentPage == ProjectStage.REVIEW.ordinal) {
                ExtendedFloatingActionButton(
                    onClick = { adding = true },
                    icon = { Icon(Icons.Filled.Add, contentDescription = null) },
                    text = { Text("Add requirement") },
                )
            }
        },
        snackbarHost = {
            SnackbarHost(snackbar) { data ->
                Snackbar(
                    data,
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
                    containerColor = MaterialTheme.colorScheme.inverseSurface,
                    contentColor = MaterialTheme.colorScheme.inverseOnSurface,
                    actionColor = MaterialTheme.colorScheme.inversePrimary,
                    dismissActionContentColor = MaterialTheme.colorScheme.inverseOnSurface,
                )
            }
        },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            when {
                project == null && state.error != null -> Column(Modifier.padding(16.dp)) {
                    ErrorCard(friendlyMessage(state.error!!), actionLabel = if (vm.id == app.briefready.core.PREVIEW_ID) null else "Try again", onAction = { vm.load() })
                }
                project == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                else -> {
                    ProjectHeader(project)
                    StageRail(
                        stages = stagesFor(project),
                        selected = pager.currentPage,
                        onSelect = { scope.launch { pager.animateScrollToPage(it) } },
                    )
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.padding(top = 6.dp))
                    PullToRefreshBox(
                        isRefreshing = state.pulling,
                        onRefresh = vm::reload,
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        HorizontalPager(state = pager, modifier = Modifier.fillMaxSize(), beyondViewportPageCount = 1) { page ->
                            LazyColumn(
                                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 112.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                                modifier = Modifier.fillMaxSize(),
                            ) {
                                if (state.showTour && !project.isPreview && page == pager.currentPage) {
                                    item(key = "tour") {
                                        TourCard(step = page, onDone = vm::tourDone, onStep = { scope.launch { pager.animateScrollToPage(it) } })
                                    }
                                }
                                if (project.isPreview) {
                                    item {
                                        NoteCard("This is a preview and isn't saved. Sign in, then analyze again to keep it, answer questions and send it to the client.")
                                        TextButton(onClick = onSignIn) { Text("Sign in") }
                                    }
                                }
                                if (ProjectStage.entries[page] != ProjectStage.SHARE && project.counts.requirements > 0) {
                                    agentBanner(project, state, onOpen = { scope.launch { pager.animateScrollToPage(ProjectStage.SHARE.ordinal) } })
                                }
                                when (ProjectStage.entries[page]) {
                                    ProjectStage.REQUEST -> request(project)
                                    ProjectStage.REVIEW -> {
                                        overview(project)
                                        requirements(project, state.busy, vm::markHandled, onOpen = { editing = it })
                                    }
                                    ProjectStage.QUESTIONS -> questions(project, state.busy, vm::answer, vm::pick)
                                    ProjectStage.BRIEF -> brief(project, state, vm)
                                    ProjectStage.SHARE -> {
                                        agentHero(project, state, vm)
                                        client(project, state, vm)
                                        share(project, state, vm)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (assistant && project != null) AssistantSheet(state, vm, onDismiss = { assistant = false })
    if (state.emailOpen) EmailComposer(state.email, state.busy, state.canSendEmail, vm, onDismiss = vm::closeEmail)
    val gmailContext = LocalContext.current
    LaunchedEffect(state.gmailConnectUrl) {
        val url = state.gmailConnectUrl ?: return@LaunchedEffect
        vm.gmailConnectOpened()
        runCatching { gmailContext.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }
    if (deciding) {
        TextDialog(
            title = "Record a decision",
            initial = "",
            confirm = "Add to brief",
            onDismiss = { deciding = false },
            onConfirm = { deciding = false; if (it.isNotBlank()) vm.recordDecision(it) },
        )
    }
    if (renaming && project != null) {
        TextDialog(
            title = "Rename project",
            initial = project.name,
            confirm = "Rename",
            onDismiss = { renaming = false },
            onConfirm = { renaming = false; vm.rename(it) },
        )
    }
    if (deleting && project != null) {
        AlertDialog(
            onDismissRequest = { deleting = false },
            title = { Text("Delete ${project.name}?") },
            text = { Text("The project, its answers and its review link are removed from your account, on the web too. This can't be undone.") },
            confirmButton = { TextButton(onClick = { deleting = false; vm.delete() }) { Text("Delete project", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { deleting = false }) { Text("Keep it") } },
        )
    }
    editing?.let { req ->
        RequirementSheet(
            requirement = req,
            onDismiss = { editing = null },
            onStatus = { vm.setStatus(req.id, it); editing = null },
            onSave = { t, d -> vm.editRequirement(req.id, t, d); editing = null },
            onDelete = { vm.deleteRequirement(req.id); editing = null },
        )
    }
    if (adding) {
        RequirementSheet(
            requirement = null,
            onDismiss = { adding = false },
            onStatus = {},
            onSave = { t, d -> vm.addRequirement(t, d); adding = false },
            onDelete = {},
        )
    }
}

private fun stagesFor(project: ProjectView): List<Stage> {
    val open = project.questions.count { it.isOpen }
    return listOf(
        Stage(ProjectStage.REQUEST.label, done = project.requestText.isNotBlank()),
        Stage(ProjectStage.REVIEW.label, badge = project.counts.missing, done = project.counts.requirements > 0 && project.counts.missing == 0),
        Stage(ProjectStage.QUESTIONS.label, badge = open, done = project.questions.isNotEmpty() && open == 0),
        Stage(ProjectStage.BRIEF.label, done = project.status == ProjectStatus.APPROVED),
        Stage(ProjectStage.SHARE.label, badge = project.review.needsAttention, done = project.review.hasLink),
    )
}

@Composable
private fun ProjectHeader(project: ProjectView) {
    // The name sits in the top bar; this row is just where the project stands.
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            ProjectStatusPill(project.status)
            if (project.counts.requirements > 0) ScopeBar(project.counts, Modifier.weight(1f), height = 5)
        }
    }
}

/** Stage 1: the client's own words, with what BriefReady found marked on them. */
private fun LazyListScope.request(project: ProjectView) {
    if (project.requestText.isBlank()) {
        item { Text("There's no client message on this project.", style = MaterialTheme.typography.bodyMedium) }
        return
    }
    item {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("What the client wrote", style = MaterialTheme.typography.titleLarge)
            Text(
                "Marked green where it's clear, yellow where it needs a question.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
    item {
        Row(Modifier.height(IntrinsicSize.Min)) {
            Box(Modifier.width(2.dp).fillMaxHeight().background(MaterialTheme.colorScheme.outlineVariant))
            Spacer(Modifier.width(14.dp))
            MarkedMessage(project.requestText, project.requirements, Modifier.fillMaxWidth())
        }
    }
    item { ScopeLegend(project.counts, Modifier.padding(top = 4.dp)) }
    if (project.analysisMode == "fallback") {
        item {
            NoteCard(
                "This was analyzed with BriefReady's built-in rules because the AI analysis wasn't available" +
                    (project.fallbackReason?.let { " ($it)" } ?: "") + ". Results may be less detailed.",
            )
        }
    }
}

/** Stage 2 opens with the summary and what to do next, then the scope itself. */
private fun LazyListScope.overview(project: ProjectView) {
    if (project.summary.isNotBlank()) {
        item(key = "summary") {
            var open by rememberSaveable { mutableStateOf(false) }
            Sheet {
                Column(Modifier.padding(vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Summary", style = MaterialTheme.typography.titleSmall)
                    Text(
                        project.summary,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = if (open) Int.MAX_VALUE else 4,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.animateContentSize(),
                    )
                    if (project.summary.length > 220) {
                        Text(
                            if (open) "Show less" else "Show more",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.clickable { open = !open }.padding(vertical = 4.dp),
                        )
                    }
                }
            }
        }
    }
    if (project.nextActions.isNotEmpty()) {
        item { SectionTitle("Next steps") }
        item(key = "next-steps") {
            var all by rememberSaveable { mutableStateOf(false) }
            Sheet {
                val shown = if (all) project.nextActions else project.nextActions.take(3)
                shown.forEachIndexed { i, action ->
                    if (i > 0) RowDivider()
                    MarkRow(edge = MaterialTheme.colorScheme.primary) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(action.title, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f).padding(end = 8.dp))
                            PriorityPill(action.priority)
                        }
                        if (action.detail.isNotBlank()) Text(action.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (project.nextActions.size > 3) {
                    RowDivider()
                    Text(
                        if (all) "Show fewer" else "Show all ${project.nextActions.size}",
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.fillMaxWidth().clickable { all = !all }.padding(vertical = 12.dp),
                    )
                }
            }
        }
    }
}

@Composable
internal fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 4.dp))
}

/** The bordered white block every item on the project screens sits in. */
@Composable
internal fun CardBlock(modifier: Modifier = Modifier, edge: Color? = null, content: @Composable () -> Unit) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(modifier.height(IntrinsicSize.Min)) {
            // A status edge, so a scrolled list still reads as green / yellow / red at a glance.
            if (edge != null) Box(Modifier.width(3.dp).fillMaxHeight().background(edge))
            Column(Modifier.weight(1f).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }
        }
    }
}
