package app.briefready.android.ui.project

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.briefready.android.ui.components.ErrorCard
import app.briefready.android.ui.components.Figure
import app.briefready.android.ui.components.MarkRow
import app.briefready.android.ui.components.MarkdownText
import app.briefready.android.ui.components.NoteCard
import app.briefready.android.ui.components.ProgressLine
import app.briefready.android.ui.components.RowDivider
import app.briefready.android.ui.components.Sheet
import app.briefready.android.ui.components.friendlyMessage
import app.briefready.android.ui.theme.LocalBriefColors
import app.briefready.core.AgentApproval
import app.briefready.core.AgentOverview
import app.briefready.core.DocumentText
import app.briefready.core.ProjectDocuments
import app.briefready.core.ProjectView
import app.briefready.core.ProposalEstimate
import app.briefready.core.Requirement
import app.briefready.core.RequirementStatus
import app.briefready.core.When
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

// --- Stage 4: Brief ---------------------------------------------------------------------------

private const val NEEDS_SERVER = "The checklist and proposal are built by the server from your saved project."

private enum class BriefView(val label: String) { BRIEF("Brief"), CHECKLIST("Checklist"), PROPOSAL("Proposal"), SPEC("Spec") }

internal fun LazyListScope.brief(project: ProjectView, state: ProjectState, vm: ProjectViewModel) {
    if (state.documentsLocal) {
        item { NoteCard(if (project.isPreview) "Built on your phone from this preview. Sign in to edit the brief, tick the checklist and price the proposal." else "The server is on an older version, so this brief was built on your phone. Editing, the checklist and the proposal return once it's updated.") }
    }
    item(key = "brief-stage") { BriefStage(project, state, vm) }
}

@Composable
private fun BriefStage(project: ProjectView, state: ProjectState, vm: ProjectViewModel) {
    var view by rememberSaveable { mutableIntStateOf(0) }
    val docs = state.documents
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            BriefView.entries.forEachIndexed { i, v ->
                SegmentedButton(
                    selected = view == i,
                    onClick = { view = i },
                    shape = SegmentedButtonDefaults.itemShape(i, BriefView.entries.size),
                    icon = {},
                ) { Text(v.label, maxLines = 1) }
            }
        }
        when {
            docs == null && state.documentsError != null ->
                ErrorCard(friendlyMessage(state.documentsError), actionLabel = "Try again", onAction = { vm.loadDocuments(force = true) })
            docs == null -> Loading()
            else -> when (BriefView.entries[view]) {
                BriefView.BRIEF -> if (state.documentsLocal) DocumentView(docs.brief, project.name) else BriefDocument(docs, project.name, state.busy, vm)
                BriefView.CHECKLIST -> if (state.documentsLocal) Text(NEEDS_SERVER, style = MaterialTheme.typography.bodyMedium) else Checklist(docs, state.busy, vm)
                BriefView.PROPOSAL -> if (state.documentsLocal) Text(NEEDS_SERVER, style = MaterialTheme.typography.bodyMedium) else docs.proposal?.let { Proposal(it, project.name, state.busy, vm) }
                    ?: Text("The proposal needs at least one requirement in the scope.", style = MaterialTheme.typography.bodyMedium)
                BriefView.SPEC -> DocumentView(docs.spec, project.name)
            }
        }
    }
}

@Composable
private fun Loading() {
    Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
}

/** The brief as a document, or as fields to edit. */
@Composable
private fun BriefDocument(docs: ProjectDocuments, projectName: String, busy: String?, vm: ProjectViewModel) {
    var edit by rememberSaveable { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SingleChoiceSegmentedButtonRow {
            listOf("Read", "Edit").forEachIndexed { i, label ->
                SegmentedButton(selected = edit == (i == 1), onClick = { edit = i == 1 }, shape = SegmentedButtonDefaults.itemShape(i, 2), icon = {}) { Text(label) }
            }
        }
        if (edit) BriefEditor(docs.briefFields, busy, vm) else DocumentView(docs.brief, projectName)
    }
}

@Composable
private fun DocumentView(doc: DocumentText, projectName: String) {
    val context = LocalContext.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { shareText(context, doc.title.ifBlank { projectName }, doc.markdown) }) { Text("Share") }
            OutlinedButton(onClick = { copy(context, doc.title, doc.markdown) }) { Text("Copy Markdown") }
        }
        Sheet { MarkdownText(doc.markdown, Modifier.padding(vertical = 12.dp)) }
    }
}

@Composable
private fun Checklist(docs: ProjectDocuments, busy: String?, vm: ProjectViewModel) {
    if (docs.checklist.isEmpty()) {
        Text("The build checklist fills in once the scope has confirmed requirements.", style = MaterialTheme.typography.bodyMedium)
        return
    }
    val done = docs.checklist.count { it.completed }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("$done of ${docs.checklist.size} done", style = MaterialTheme.typography.titleMedium)
        ProgressLine(done.toFloat() / docs.checklist.size, color = LocalBriefColors.current.confirmed.ink)
        Sheet {
            docs.checklist.groupBy { it.category.ifBlank { "Tasks" } }.entries.forEachIndexed { gi, (category, tasks) ->
                if (gi > 0) RowDivider()
                Text(category.replaceFirstChar { it.uppercase() }, style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 12.dp))
                tasks.forEach { t ->
                    Row(verticalAlignment = Alignment.Top) {
                        if (busy == t.id) CircularProgressIndicator(Modifier.padding(top = 22.dp, start = 14.dp, end = 22.dp).width(20.dp), strokeWidth = 2.dp)
                        else Checkbox(checked = t.completed, onCheckedChange = { vm.setTask(t.id, it) }, enabled = busy == null, modifier = Modifier.padding(top = 10.dp, end = 8.dp))
                        Column(Modifier.weight(1f).padding(vertical = 10.dp)) {
                            Text(t.title, style = MaterialTheme.typography.bodyMedium)
                            if (t.description.isNotBlank()) Text(t.description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Proposal(p: ProposalEstimate, projectName: String, busy: String?, vm: ProjectViewModel) {
    val context = LocalContext.current
    val colors = LocalBriefColors.current
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(verticalAlignment = Alignment.Bottom) {
            Figure(p.total, if (p.clientReady) "Version ${p.number}, approved" else "Live estimate", Modifier.weight(1f))
            Figure("${p.weeks} wk", "${p.hours} h (${p.hoursRange})")
        }
        when {
            p.preliminary -> NoteCard("Preliminary: the client hasn't signed off the brief yet, so the numbers may move.")
        }
        ProposalNotes(p)
        ProposalControls(p, busy, vm)
        p.budget?.let { b ->
            val c = when (b.status) { "within" -> colors.confirmed; "over" -> colors.missing; else -> colors.unclear }
            Text(b.text, style = MaterialTheme.typography.bodyMedium, color = c.ink)
        }
        p.deadline?.let { Text("Client deadline: $it · timeline ${p.timelineFit}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }

        Text("Work", style = MaterialTheme.typography.titleLarge)
        Sheet {
            p.modules.forEachIndexed { i, m ->
                if (i > 0) RowDivider()
                Row(Modifier.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(m.title, style = MaterialTheme.typography.bodyMedium)
                        Text("${m.hours} h", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Text(m.cost, style = MaterialTheme.typography.titleSmall)
                }
            }
            RowDivider()
            Totals("Subtotal", p.subtotal)
            Totals("Contingency", p.contingency)
            if (p.tax.isNotBlank()) Totals("Tax", p.tax)
            Totals("Total", p.total, strong = true)
        }

        if (p.phases.isNotEmpty()) {
            Text("Timeline", style = MaterialTheme.typography.titleLarge)
            val total = p.weeks.coerceAtLeast(1)
            Sheet {
                p.phases.forEach { ph ->
                    Column(Modifier.padding(vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row {
                            Text(ph.title, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                            Text("wk ${ph.startWeek + 1}–${ph.startWeek + ph.weeks}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        // Each phase as a span on the project's weeks, so overlaps and order show.
                        Row(Modifier.fillMaxWidth().height(6.dp)) {
                            if (ph.startWeek > 0) Spacer(Modifier.weight(ph.startWeek.toFloat()))
                            Box(Modifier.weight(ph.weeks.coerceAtLeast(1).toFloat()).height(6.dp).padding(0.dp)) {
                                ProgressLine(1f)
                            }
                            val rest = total - ph.startWeek - ph.weeks
                            if (rest > 0) Spacer(Modifier.weight(rest.toFloat()))
                        }
                    }
                }
            }
        }

        if (p.payments.isNotEmpty()) {
            Text("Payments", style = MaterialTheme.typography.titleLarge)
            Sheet {
                p.payments.forEachIndexed { i, pay ->
                    if (i > 0) RowDivider()
                    Row(Modifier.padding(vertical = 12.dp)) {
                        Text(pay.label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                        Text("${pay.percent.toInt()}%  ${pay.amount}", style = MaterialTheme.typography.titleSmall)
                    }
                }
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = {
                shareText(context, if (p.clientReady) "Proposal: $projectName" else "Estimate: $projectName", p.markdown)
            }) { Text(if (p.clientReady) "Share proposal" else "Share internal estimate") }
        }
    }
}

@Composable
private fun Totals(label: String, value: String, strong: Boolean = false) {
    Row(Modifier.padding(vertical = 8.dp)) {
        Text(label, style = if (strong) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Text(value, style = if (strong) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium)
    }
}

// --- Stage 5: Share (export, agent, history); the client review sits above it ---------------

internal fun LazyListScope.share(project: ProjectView, state: ProjectState, vm: ProjectViewModel) {
    item(key = "export") { Export(project, state.documents, vm) }
    if (project.isPreview) return
    item(key = "history") { History(state.documents) }
}

@Composable
private fun Export(project: ProjectView, docs: ProjectDocuments?, vm: ProjectViewModel) {
    val context = LocalContext.current
    Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 12.dp)) {
        SectionTitle("Export")
        Text("Pick a format, then a document to send to mail, Drive or any app.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (docs == null) {
            Loading()
            return
        }
        ExportPanel(docs.exports)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (!project.isPreview) Button(onClick = vm::openEmail) { Text("Write an email") }
            val open = project.questions.filter { it.isOpen }
            if (open.isNotEmpty()) {
                OutlinedButton(onClick = {
                    val body = buildString {
                        appendLine("Hi,")
                        appendLine()
                        appendLine("A few questions so we can finish the brief for ${project.name}:")
                        appendLine()
                        open.forEachIndexed { i, q -> appendLine("${i + 1}. ${q.question}") }
                        project.review.url?.let { appendLine(); appendLine("You can also answer them here: $it") }
                    }
                    email(context, "Questions about ${project.name}", body)
                }) { Text("Email the questions") }
            }
        }
    }
}

// Same names and wording as the website.
private val LEVELS = listOf(
    "L0" to "Observe",
    "L1" to "Approve each step",
    "L2" to "Routine steps",
    "L3" to "Full loop",
)

private val LEVEL_DETAIL = mapOf(
    "L0" to "Drafts each step for you to see. Takes no action.",
    "L1" to "Sends and changes nothing until you approve it.",
    "L2" to "Sends reminders on its own. You approve the rest.",
    "L3" to "Also sends follow-up questions. First email, sign-off and brief changes wait for you.",
)

/** The agent's round badge, the same mark the website uses. */
@Composable
private fun AgentMark(size: androidx.compose.ui.unit.Dp = 40.dp, attention: Boolean = false) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(size)
            .background(if (attention) LocalBriefColors.current.unclear.fill else MaterialTheme.colorScheme.primary, androidx.compose.foundation.shape.CircleShape),
    ) {
        androidx.compose.material3.Icon(
            painter = androidx.compose.ui.res.painterResource(app.briefready.android.R.drawable.ic_agent),
            contentDescription = null,
            tint = if (attention) LocalBriefColors.current.unclear.ink else MaterialTheme.colorScheme.onPrimary,
            modifier = Modifier.size(size * 0.55f),
        )
    }
}

/** The agent at the top of every stage: what it is doing and one tap to it, like the website's banner. */
internal fun LazyListScope.agentBanner(project: ProjectView, state: ProjectState, onOpen: () -> Unit) {
    if (project.isPreview) return
    val agent = state.agent ?: return
    if (!agent.enabled) return
    item(key = "agent-banner") {
        val pending = agent.approvals.count { it.status == "pending" }
        val run = agent.run
        val fullAuto = (state.agentPolicy?.get("fullAutonomy") as? JsonPrimitive)?.content == "true"
        val attention = pending > 0
        val title = when {
            attention -> "$pending ${if (pending == 1) "item waits" else "items wait"} for your approval"
            run?.open == true -> agentStatus(run.status).removeSuffix(".")
            else -> "Let the agent clarify this with the client"
        }
        val line = when {
            attention -> "Emails and brief updates the agent drafted."
            run?.open == true && fullAuto -> "AI agent, full autonomy"
            run?.open == true -> "AI agent, you approve each step"
            else -> "AI agent: emails your questions and updates the brief"
        }
        androidx.compose.material3.Surface(
            onClick = onOpen,
            shape = MaterialTheme.shapes.large,
            color = if (attention) LocalBriefColors.current.unclear.wash else MaterialTheme.colorScheme.primaryContainer,
            border = androidx.compose.foundation.BorderStroke(1.dp, if (attention) LocalBriefColors.current.unclear.fill.copy(alpha = 0.5f) else MaterialTheme.colorScheme.primary.copy(alpha = 0.3f)),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(Modifier.padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                AgentMark(size = 32.dp, attention = attention)
                Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                    Text(title, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                    Text(line, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                }
                Text(if (attention) "Review" else if (run?.open == true) "Open" else "Set up", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            }
        }
    }
}

/** Stage 5 opens with the agent, as on the website. */
internal fun LazyListScope.agentHero(project: ProjectView, state: ProjectState, vm: ProjectViewModel) {
    if (project.isPreview) return
    item(key = "agent") { Agent(state.agent, state.agentPolicy, state.busy, vm, state.agentEvents) }
}

@Composable
private fun Agent(agent: AgentOverview?, policy: kotlinx.serialization.json.JsonObject?, busy: String?, vm: ProjectViewModel, events: List<app.briefready.core.AgentEvent> = emptyList()) {
    val run = agent?.run
    val open = run?.open == true
    androidx.compose.material3.OutlinedCard(
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.3f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.6f)).padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            AgentMark(44.dp)
            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                Text("Your clarification agent", style = MaterialTheme.typography.titleMedium)
                Text(
                    if (open && run != null) "Now: ${agentStatus(run.status)}" else "Emails the client your open questions, reads their answers and updates the brief, round after round.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (agent == null) {
                Loading()
                return@Column
            }
            if (!agent.enabled) {
                Text("The agent is switched off on this server.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                return@Column
            }
            if (agent.sendMode == "dry_run") {
                NoteCard("Email isn't set up on this server yet, so the agent can't send. Copy the review link and send it yourself.")
            }
            agent.pauseMessage?.let { NoteCard(it) }
            // Before a run starts, the choice is kept here and used when it starts.
            var picked by rememberSaveable { mutableStateOf(run?.level ?: "L1") }
            val level = if (open) run!!.level else picked
            Text("How much the agent does on its own", style = MaterialTheme.typography.titleSmall)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                LEVELS.forEach { (id, label) ->
                    val selected = level == id
                    androidx.compose.material3.Surface(
                        onClick = { if (open) vm.commandAgent("set_level", id) else picked = id },
                        enabled = busy == null,
                        shape = MaterialTheme.shapes.small,
                        color = if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
                        border = androidx.compose.foundation.BorderStroke(1.dp, if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(Modifier.padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                            androidx.compose.material3.RadioButton(selected = selected, onClick = null)
                            Column(Modifier.padding(start = 10.dp)) {
                                Text(label, style = MaterialTheme.typography.titleSmall)
                                Text(LEVEL_DETAIL.getValue(id), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
            policy?.let { AutonomyOverride(it, level, busy, vm) }
            if (run == null || !run.open) {
                run?.let { Text("Last run ${it.status.replace('_', ' ')} ${When.relative(it.updatedAt)}.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                Button(onClick = { vm.startAgent(level) }, enabled = busy == null, modifier = Modifier.fillMaxWidth()) {
                    Text(if (busy == "agent") "Starting" else if (run != null) "Run the agent again" else "Run agent")
                }
            } else {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (run.status == "paused") {
                        OutlinedButton(onClick = { vm.commandAgent("resume") }, enabled = busy == null) { Text("Resume") }
                    } else {
                        OutlinedButton(onClick = { vm.commandAgent("pause") }, enabled = busy == null) { Text("Pause") }
                    }
                    TextButton(onClick = { vm.commandAgent("cancel") }, enabled = busy == null) { Text("Stop agent") }
                    TextButton(onClick = { vm.loadAgent(check = true) }, enabled = busy == null) { Text("Check now") }
                }
            }
            val pending = agent.approvals.filter { it.status == "pending" }
            if (pending.isNotEmpty()) {
                Text("Waiting for you", style = MaterialTheme.typography.titleSmall)
                pending.forEach { Approval(it, busy, vm) }
            }
            if (events.isNotEmpty()) {
                RowDivider()
                Text("Activity", style = MaterialTheme.typography.titleSmall)
                Text("Updates on its own while this screen is open.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                events.sortedByDescending { it.at }.take(10).forEach { e ->
                    Row(verticalAlignment = Alignment.Top) {
                        Box(
                            Modifier
                                .padding(top = 6.dp)
                                .size(8.dp)
                                .background(
                                    if (e.actor == "client") LocalBriefColors.current.confirmed.fill else MaterialTheme.colorScheme.primary,
                                    androidx.compose.foundation.shape.CircleShape,
                                ),
                        )
                        Column(Modifier.padding(start = 10.dp)) {
                            Text(e.summary, style = MaterialTheme.typography.bodyMedium)
                            Text(
                                (if (e.actor == "client") "Client · " else if (e.actor == "user") "You · " else "Agent · ") + When.relative(e.at),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }
}

/** The manual override: let the agent send every email and apply every update with no approvals. */
@Composable
private fun AutonomyOverride(policy: kotlinx.serialization.json.JsonObject, level: String, busy: String?, vm: ProjectViewModel) {
    val on = (policy["fullAutonomy"] as? kotlinx.serialization.json.JsonPrimitive)?.content == "true"
    val saved = (policy["allowedRecipients"] as? kotlinx.serialization.json.JsonArray)
        ?.mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }.orEmpty()
    var recipients by androidx.compose.runtime.saveable.rememberSaveable(saved) { androidx.compose.runtime.mutableStateOf(saved.joinToString(", ")) }
    androidx.compose.material3.OutlinedCard(
        colors = if (on) androidx.compose.material3.CardDefaults.outlinedCardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)
        else androidx.compose.material3.CardDefaults.outlinedCardColors(),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Full autonomy", style = MaterialTheme.typography.titleSmall)
                    Text(
                        if (on) "On: it sends every email and applies the client's answers without waiting for you."
                        else "Let it send every email, including the first and the sign-off, and update the brief on its own.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                androidx.compose.material3.Switch(
                    checked = on,
                    onCheckedChange = { vm.setFullAutonomy(it) },
                    enabled = busy == null,
                    modifier = Modifier.padding(start = 12.dp),
                )
            }
            if (on && level == "L0") {
                Text("Has no effect while the agent only watches. Pick another level.", style = MaterialTheme.typography.bodySmall)
            }
            androidx.compose.material3.OutlinedTextField(
                value = recipients,
                onValueChange = { recipients = it },
                label = { Text("Who it may email") },
                placeholder = { Text("client@example.com") },
                supportingText = {
                    Text(
                        if (on && saved.isEmpty()) "Add the client's address, or each email will wait for you."
                        else "It still only emails these addresses and keeps to the daily limit.",
                    )
                },
                isError = on && saved.isEmpty(),
                singleLine = true,
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Email),
                modifier = Modifier.fillMaxWidth(),
            )
            if (recipients.trim() != saved.joinToString(", ")) {
                OutlinedButton(onClick = { vm.setAgentRecipients(recipients) }, enabled = busy == null) {
                    Text(if (busy == "policy") "Saving" else "Save addresses")
                }
            }
        }
    }
}

private fun agentStatus(status: String) = when (status) {
    "active" -> "Working on the next step."
    "awaiting_approval" -> "Waiting for you to approve a step."
    "waiting_on_client" -> "Waiting for the client to reply."
    "paused" -> "Paused."
    else -> status.replace('_', ' ').replaceFirstChar { it.uppercase() } + "."
}

@Composable
private fun Approval(a: AgentApproval, busy: String?, vm: ProjectViewModel) {
    val field = { k: String -> (a.draft?.get(k) as? JsonPrimitive)?.contentOrNull }
    CardBlock(edge = LocalBriefColors.current.unclear.fill) {
        Text(a.title, style = MaterialTheme.typography.titleSmall)
        if (a.detail.isNotBlank()) Text(a.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (a.kind == "send_email") {
            field("recipient")?.let { Text("To $it", style = MaterialTheme.typography.labelMedium) }
            field("subject")?.let { Text(it, style = MaterialTheme.typography.titleSmall) }
            field("body")?.let { Text(it, style = MaterialTheme.typography.bodySmall, maxLines = 8, overflow = TextOverflow.Ellipsis) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { vm.decide(a.id, true) }, enabled = busy == null) { Text(if (a.kind == "send_email") "Approve and send" else "Approve") }
            TextButton(onClick = { vm.decide(a.id, false) }, enabled = busy == null) { Text("Reject") }
        }
    }
}

@Composable
private fun History(docs: ProjectDocuments?) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 12.dp)) {
        SectionTitle("History")
        val history = docs?.history ?: return
        if (history.isEmpty()) {
            Text("Changes to the scope, answers and client replies show up here.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            return
        }
        Sheet {
            history.take(30).forEachIndexed { i, h ->
                if (i > 0) RowDivider()
                MarkRow(edge = MaterialTheme.colorScheme.outlineVariant) {
                    Text("${h.by} ${h.action.replace('_', ' ')} ${h.entity.replace('_', ' ')}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(h.label, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(When.relative(h.at), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

// --- Editors ----------------------------------------------------------------------------------

/** Edit one requirement (status, wording, remove), or add a new one when [requirement] is null. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RequirementSheet(
    requirement: Requirement?,
    onDismiss: () -> Unit,
    onStatus: (RequirementStatus) -> Unit,
    onSave: (String, String) -> Unit,
    onDelete: () -> Unit,
) {
    var title by remember { mutableStateOf(requirement?.title ?: "") }
    var description by remember { mutableStateOf(requirement?.description ?: "") }
    var confirmDelete by remember { mutableStateOf(false) }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp).navigationBarsPadding(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(if (requirement == null) "Add a requirement" else "Edit requirement", style = MaterialTheme.typography.headlineSmall)
            if (requirement != null) {
                Text("Status", style = MaterialTheme.typography.titleSmall)
                val colors = LocalBriefColors.current
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RequirementStatus.entries.forEach { s ->
                        FilterChip(
                            selected = requirement.status == s,
                            onClick = { if (requirement.status != s) onStatus(s) },
                            label = { Text(s.wire.replaceFirstChar { it.uppercase() }) },
                            colors = androidx.compose.material3.FilterChipDefaults.filterChipColors(
                                selectedContainerColor = colors.of(s).fill,
                                selectedLabelColor = colors.of(s).ink,
                            ),
                        )
                    }
                }
            }
            OutlinedTextField(title, { title = it }, label = { Text("Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(description, { description = it }, label = { Text("Details") }, minLines = 3, modifier = Modifier.fillMaxWidth())
            if (requirement == null) {
                Text("New requirements start as unclear until you confirm them with the client.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (requirement != null) {
                    TextButton(onClick = { confirmDelete = true }) { Text("Remove", color = MaterialTheme.colorScheme.error) }
                }
                Spacer(Modifier.weight(1f))
                Button(
                    onClick = { onSave(title, description) },
                    enabled = title.isNotBlank() && (requirement == null || title != requirement.title || description != requirement.description),
                ) { Text(if (requirement == null) "Add requirement" else "Save") }
            }
            Spacer(Modifier.width(1.dp))
        }
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Remove this requirement?") },
            text = { Text("It comes out of the scope, the brief and the proposal. The change is kept in the history.") },
            confirmButton = { TextButton(onClick = { confirmDelete = false; onDelete() }) { Text("Remove", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Keep it") } },
        )
    }
}

@Composable
internal fun TextDialog(title: String, initial: String, confirm: String, onDismiss: () -> Unit, onConfirm: (String) -> Unit) {
    var text by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { OutlinedTextField(text, { text = it }, singleLine = true, modifier = Modifier.fillMaxWidth()) },
        confirmButton = { TextButton(onClick = { onConfirm(text.trim()) }, enabled = text.isNotBlank() && text.trim() != initial) { Text(confirm) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

// --- Intents ----------------------------------------------------------------------------------

private fun shareText(context: Context, subject: String, text: String) {
    val send = Intent(Intent.ACTION_SEND).setType("text/plain")
        .putExtra(Intent.EXTRA_SUBJECT, subject)
        .putExtra(Intent.EXTRA_TEXT, text)
    context.startActivity(Intent.createChooser(send, subject))
}

private fun email(context: Context, subject: String, body: String) {
    val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:"))
        .putExtra(Intent.EXTRA_SUBJECT, subject)
        .putExtra(Intent.EXTRA_TEXT, body)
    runCatching { context.startActivity(intent) }.onFailure { shareText(context, subject, body) }
}

private fun copy(context: Context, label: String, text: String) {
    val clipboard = context.getSystemService(android.content.ClipboardManager::class.java)
    clipboard.setPrimaryClip(android.content.ClipData.newPlainText(label, text))
}
