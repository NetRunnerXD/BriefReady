package app.briefready.android.ui.project

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.briefready.android.ui.components.MarkdownText
import app.briefready.android.ui.components.NoteCard
import app.briefready.android.ui.components.RowDivider
import app.briefready.android.ui.components.Sheet
import app.briefready.android.ui.theme.LocalBriefColors
import app.briefready.core.AssistantAction
import app.briefready.core.BriefField
import app.briefready.core.EmailDraft
import app.briefready.core.ExportDoc
import app.briefready.core.ProposalEstimate
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.Locale

// --- Brief editor -----------------------------------------------------------------------------

/** Every field of the brief, each opening an editor. Lists edit as one item per line. */
@Composable
internal fun BriefEditor(fields: List<BriefField>, busy: String?, vm: ProjectViewModel) {
    var editing by remember { mutableStateOf<BriefField?>(null) }
    if (fields.isEmpty()) {
        Text("The brief fills in once the request is analyzed.", style = MaterialTheme.typography.bodyMedium)
        return
    }
    Sheet {
        fields.forEachIndexed { i, f ->
            if (i > 0) RowDivider()
            Column(
                Modifier.fillMaxWidth().clickable(enabled = busy == null) { editing = f }.padding(vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(f.label, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    if (busy == f.key) CircularProgressIndicator(Modifier.padding(start = 8.dp).widthIn(max = 16.dp), strokeWidth = 2.dp)
                    else Text("Edit", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                }
                val shown = if (f.isList) f.items else listOf(f.value).filter { it.isNotBlank() }
                if (shown.isEmpty()) {
                    Text("Nothing yet", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    shown.take(6).forEach { Text(if (f.isList) "• $it" else it, style = MaterialTheme.typography.bodyMedium, maxLines = 4) }
                    if (shown.size > 6) Text("and ${shown.size - 6} more", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
    editing?.let { f ->
        var text by rememberSaveable(f.key) { mutableStateOf(if (f.isList) f.items.joinToString("\n") else f.value) }
        AlertDialog(
            onDismissRequest = { editing = null },
            title = { Text(f.label) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (f.isList) Text("One item per line.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    OutlinedTextField(text, { text = it }, modifier = Modifier.fillMaxWidth().heightIn(min = 140.dp), minLines = 4)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    if (f.isList) vm.editBriefList(f.key, text.lines().map { it.trim().removePrefix("•").removePrefix("-").trim() }.filter { it.isNotEmpty() })
                    else vm.editBriefText(f.key, text)
                    editing = null
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { editing = null }) { Text("Cancel") } },
        )
    }
}

// --- Proposal: settings and approval ----------------------------------------------------------

@Composable
internal fun ProposalControls(p: ProposalEstimate, busy: String?, vm: ProjectViewModel) {
    val colors = LocalBriefColors.current
    var editing by remember { mutableStateOf(false) }
    val s = p.settings
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Sheet {
            Row(Modifier.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(if (s.businessNameIsPlaceholder) "Add your business name" else s.businessName, style = MaterialTheme.typography.titleSmall)
                    Text(
                        if (s.hourlyRateIsPlaceholder) "Set your hourly rate" else "${s.currency} ${trim(s.hourlyRate)} an hour · contingency ${trim(s.contingencyPercent)}%",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                TextButton(onClick = { editing = true }, enabled = busy == null) { Text("Rates") }
            }
            RowDivider()
            Row(
                Modifier.fillMaxWidth().clickable(enabled = busy == null && !(s.briefConfirmed && !s.briefConfirmedOutside)) {
                    vm.saveProposalSettings(buildJsonObject { }, !s.briefConfirmedOutside)
                }.padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Checkbox(checked = s.briefConfirmed, onCheckedChange = null, modifier = Modifier.padding(end = 8.dp))
                Text(
                    if (s.briefConfirmed && !s.briefConfirmedOutside) "The client approved the brief" else "The client confirmed the brief by call or email",
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }
        if (!p.clientReady) {
            if (p.blockers.isNotEmpty()) {
                Text("Before you can approve", style = MaterialTheme.typography.titleSmall)
                p.blockers.forEach { Text("• $it", style = MaterialTheme.typography.bodySmall, color = colors.missing.ink) }
            }
            p.warnings.forEach { Text("• $it", style = MaterialTheme.typography.bodySmall, color = colors.unclear.ink) }
            Button(onClick = vm::approveProposal, enabled = busy == null && p.blockers.isEmpty()) {
                Text(if (busy == "approve") "Approving…" else "Approve as version ${(p.approvedNumber ?: 0) + 1}")
            }
        } else {
            Text("Version ${p.number} is approved. The share button sends the client copy.", style = MaterialTheme.typography.bodySmall, color = colors.confirmed.ink)
        }
    }
    if (editing) RatesDialog(p, onDismiss = { editing = false }) { json -> vm.saveProposalSettings(json, null); editing = false }
}

private fun trim(n: Double): String = if (n % 1.0 == 0.0) n.toLong().toString() else String.format(Locale.US, "%.2f", n)

@Composable
private fun RatesDialog(p: ProposalEstimate, onDismiss: () -> Unit, onSave: (kotlinx.serialization.json.JsonObject) -> Unit) {
    val s = p.settings
    var business by rememberSaveable { mutableStateOf(if (s.businessNameIsPlaceholder) "" else s.businessName) }
    var email by rememberSaveable { mutableStateOf(s.contactEmail) }
    var phone by rememberSaveable { mutableStateOf(s.contactPhone) }
    var currency by rememberSaveable { mutableStateOf(s.currency) }
    var rate by rememberSaveable { mutableStateOf(if (s.hourlyRateIsPlaceholder) "" else trim(s.hourlyRate)) }
    var contingency by rememberSaveable { mutableStateOf(trim(s.contingencyPercent)) }
    var taxLabel by rememberSaveable { mutableStateOf(s.taxLabel) }
    var tax by rememberSaveable { mutableStateOf(trim(s.taxPercent)) }
    var week by rememberSaveable { mutableStateOf(trim(s.hoursPerWeek)) }
    var terms by rememberSaveable { mutableStateOf(s.paymentTermsReviewed) }
    val number = KeyboardOptions(keyboardType = KeyboardType.Decimal)
    val valid = currency.trim().length == 3 && (rate.isBlank() || rate.toDoubleOrNull()?.let { it > 0 } == true) &&
        contingency.toDoubleOrNull() != null && tax.toDoubleOrNull() != null && week.toDoubleOrNull()?.let { it > 0 } == true
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Rates and business") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(business, { business = it }, label = { Text("Business name") }, singleLine = true)
                OutlinedTextField(email, { email = it }, label = { Text("Contact email") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
                OutlinedTextField(phone, { phone = it }, label = { Text("Contact phone") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(currency, { currency = it.take(3).uppercase() }, label = { Text("Currency") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(rate, { rate = it }, label = { Text("Hourly rate") }, singleLine = true, keyboardOptions = number, modifier = Modifier.weight(1.4f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(contingency, { contingency = it }, label = { Text("Contingency %") }, singleLine = true, keyboardOptions = number, modifier = Modifier.weight(1f))
                    OutlinedTextField(week, { week = it }, label = { Text("Hours a week") }, singleLine = true, keyboardOptions = number, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(taxLabel, { taxLabel = it }, label = { Text("Tax name") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(tax, { tax = it }, label = { Text("Tax %") }, singleLine = true, keyboardOptions = number, modifier = Modifier.weight(1f))
                }
                Row(Modifier.clickable { terms = !terms }, verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(terms, { terms = it })
                    Text("I've checked the payment terms", style = MaterialTheme.typography.bodyMedium)
                }
            }
        },
        confirmButton = {
            TextButton(enabled = valid, onClick = {
                onSave(buildJsonObject {
                    if (business.isNotBlank()) put("businessName", business.trim())
                    put("contactEmail", email.trim())
                    put("contactPhone", phone.trim())
                    put("currency", currency.trim())
                    rate.toDoubleOrNull()?.let { put("hourlyRate", it) }
                    put("contingencyPercent", contingency.toDouble())
                    put("taxLabel", taxLabel.trim())
                    put("taxPercent", tax.toDouble())
                    put("hoursPerWeek", week.toDouble())
                    put("paymentTermsReviewed", terms)
                })
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

// --- Export: every document, every format -----------------------------------------------------

private val SCOPE_LABELS = mapOf(
    "complete_brief" to "Project brief",
    "complete_srs" to "Requirements spec",
    "requirements_only" to "Requirements list",
    "clarification_questions" to "Client questions",
    "checklist" to "Build checklist",
    "project_summary" to "Summary",
    "client_request" to "Client request",
)

@Composable
internal fun ExportPanel(exports: List<ExportDoc>) {
    val context = LocalContext.current
    var format by rememberSaveable { mutableStateOf(ExportFormat.PDF) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ExportFormat.entries.forEach { f -> FilterChip(selected = format == f, onClick = { format = f }, label = { Text(f.label) }) }
        }
        Sheet {
            exports.forEachIndexed { i, doc ->
                if (i > 0) RowDivider()
                Row(
                    Modifier.fillMaxWidth().clickable { Exporter.share(context, doc.title, doc.markdown, doc.text, format) }.padding(vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(SCOPE_LABELS[doc.scope] ?: doc.title, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                    Text(".${format.extension}", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                }
            }
        }
    }
}

// --- Email composer ---------------------------------------------------------------------------

private val TEMPLATES = listOf(
    "clarification_request" to "Questions",
    "follow_up_reminder" to "Reminder",
    "confirmed_scope" to "Confirmed scope",
    "project_summary" to "Summary",
    "scope_approval" to "Ask for approval",
    "meeting_request" to "Meeting",
    "custom" to "Blank",
)
private val TONES = listOf("professional" to "Professional", "friendly" to "Friendly", "concise" to "Concise")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun EmailComposer(draft: EmailDraft?, busy: String?, canSend: Boolean, vm: ProjectViewModel, onDismiss: () -> Unit) {
    val context = LocalContext.current
    var confirmSend by remember { mutableStateOf(false) }
    var needRecipient by remember { mutableStateOf(false) }
    var template by rememberSaveable { mutableStateOf("clarification_request") }
    var tone by rememberSaveable { mutableStateOf("professional") }
    LaunchedEffect(Unit) { if (draft == null) vm.draftEmail(template, tone) }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(
            Modifier.padding(horizontal = 20.dp).navigationBarsPadding().imePadding().verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Email the client", style = MaterialTheme.typography.headlineSmall)
            Text("Drafted from the confirmed brief only. Edit anything before you send it.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TEMPLATES.forEach { (key, label) ->
                    FilterChip(selected = template == key, onClick = { template = key; vm.draftEmail(key, tone) }, label = { Text(label) }, enabled = busy == null)
                }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TONES.forEach { (key, label) ->
                    FilterChip(selected = tone == key, onClick = { tone = key; vm.draftEmail(template, key) }, label = { Text(label) }, enabled = busy == null)
                }
                AssistChip(onClick = { vm.draftEmail(template, tone, "shorten") }, label = { Text("Shorter") }, enabled = busy == null)
                AssistChip(onClick = { vm.draftEmail(template, tone, "expand") }, label = { Text("Longer") }, enabled = busy == null)
            }
            if (draft == null || busy == "email") {
                Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            }
            if (draft != null) {
                OutlinedTextField(
                    draft.recipient,
                    { needRecipient = false; vm.editEmail(draft.copy(recipient = it)) },
                    label = { Text("To") },
                    placeholder = { Text("client@example.com") },
                    isError = needRecipient,
                    supportingText = if (needRecipient) { { Text("Add the client's email address to send.") } } else null,
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                )
                OutlinedTextField(draft.subject, { vm.editEmail(draft.copy(subject = it)) }, label = { Text("Subject") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(draft.body, { vm.editEmail(draft.copy(body = it)) }, label = { Text("Message") }, modifier = Modifier.fillMaxWidth().heightIn(min = 220.dp))
                if (canSend) {
                    Text("Sends under your name from BriefReady's address. Replies come to your inbox.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(bottom = 20.dp)) {
                    if (canSend) {
                        Button(onClick = { if (draft.recipient.isBlank()) needRecipient = true else confirmSend = true }, enabled = busy == null) {
                            Text(if (busy == "email_send") "Sending" else "Send")
                        }
                    }
                    val openMail = {
                        val uri = Uri.parse("mailto:" + Uri.encode(draft.recipient.trim()))
                        val intent = Intent(Intent.ACTION_SENDTO, uri)
                            .putExtra(Intent.EXTRA_EMAIL, arrayOf(draft.recipient.trim()).filter { it.isNotEmpty() }.toTypedArray())
                            .putExtra(Intent.EXTRA_SUBJECT, draft.subject)
                            .putExtra(Intent.EXTRA_TEXT, draft.body)
                        try { context.startActivity(intent) } catch (_: ActivityNotFoundException) {
                            context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, draft.subject).putExtra(Intent.EXTRA_TEXT, draft.body), draft.subject))
                        }
                    }
                    if (canSend) OutlinedButton(onClick = openMail) { Text("Open in mail app") }
                    else Button(onClick = openMail) { Text("Open in mail app") }
                    TextButton(onClick = onDismiss) { Text("Close") }
                }
                if (confirmSend) {
                    AlertDialog(
                        onDismissRequest = { confirmSend = false },
                        title = { Text("Send this email?") },
                        text = { Text("It goes to ${draft.recipient.trim()} now: \"${draft.subject}\"") },
                        confirmButton = { Button(onClick = { confirmSend = false; vm.sendEmail() }) { Text("Send") } },
                        dismissButton = { TextButton(onClick = { confirmSend = false }) { Text("Cancel") } },
                    )
                }
            }
        }
    }
}

// --- Assistant --------------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AssistantSheet(state: ProjectState, vm: ProjectViewModel, onDismiss: () -> Unit) {
    val context = LocalContext.current
    var input by rememberSaveable { mutableStateOf("") }
    var speak by rememberSaveable { mutableStateOf(false) }
    val listState = rememberLazyListState()

    // Replies are read aloud only when the user turns it on.
    val tts = remember { mutableStateOf<TextToSpeech?>(null) }
    DisposableEffect(Unit) {
        var engine: TextToSpeech? = null
        engine = TextToSpeech(context) { status -> if (status == TextToSpeech.SUCCESS) tts.value = engine }
        onDispose { engine.stop(); engine.shutdown() }
    }
    val last = state.chat.lastOrNull()
    LaunchedEffect(state.chat.size) {
        if (state.chat.isNotEmpty()) listState.animateScrollToItem(state.chat.size - 1)
        if (speak && last?.role == "assistant") tts.value?.speak(last.text, TextToSpeech.QUEUE_FLUSH, null, "reply")
    }

    val voice = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val heard = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        if (!heard.isNullOrBlank()) vm.ask(heard)
    }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxHeight(0.92f).padding(horizontal = 20.dp).navigationBarsPadding().imePadding()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Assistant", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
                FilterChip(selected = speak, onClick = { speak = !speak; if (!speak) tts.value?.stop() }, label = { Text("Read aloud") })
            }
            Text(
                "Ask about this project. Anything it suggests changing waits for you to tap Apply.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            LazyColumn(Modifier.weight(1f).padding(vertical = 12.dp), state = listState, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (state.chat.isEmpty()) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("What's still unclear?", "Summarize the scope for the client", "Which questions matter most?").forEach { q ->
                                AssistChip(onClick = { vm.ask(q) }, label = { Text(q) })
                            }
                        }
                    }
                }
                items(state.chat) { turn ->
                    val mine = turn.role == "user"
                    Box(Modifier.fillMaxWidth(), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
                        Box(
                            Modifier.widthIn(max = 320.dp)
                                .background(if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.shapes.medium)
                                .padding(12.dp),
                        ) {
                            if (mine) Text(turn.text, color = MaterialTheme.colorScheme.onPrimary, style = MaterialTheme.typography.bodyMedium)
                            else MarkdownText(turn.text)
                        }
                    }
                }
                if (state.chatBusy) item { CircularProgressIndicator(Modifier.padding(8.dp).widthIn(max = 20.dp), strokeWidth = 2.dp) }
                if (state.chatActions.isNotEmpty()) {
                    item { Text("Suggested changes", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 4.dp)) }
                    items(state.chatActions) { a -> SuggestedAction(a, state, vm) }
                }
                if (state.chatFollowUps.isNotEmpty() && !state.chatBusy) {
                    item {
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            state.chatFollowUps.forEach { f -> AssistChip(onClick = { vm.ask(f) }, label = { Text(f, maxLines = 2) }) }
                        }
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(bottom = 12.dp)) {
                OutlinedTextField(input, { input = it }, placeholder = { Text("Ask or say what to change") }, modifier = Modifier.weight(1f), maxLines = 4)
                if (input.isBlank()) {
                    OutlinedButton(onClick = {
                        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                            .putExtra(RecognizerIntent.EXTRA_PROMPT, "Ask about this project")
                        try { voice.launch(intent) } catch (_: ActivityNotFoundException) {
                            android.widget.Toast.makeText(context, "This phone has no speech input.", android.widget.Toast.LENGTH_SHORT).show()
                        }
                    }, enabled = !state.chatBusy) { Text("Speak") }
                } else {
                    Button(onClick = { vm.ask(input); input = "" }, enabled = !state.chatBusy) { Text("Send") }
                }
            }
        }
    }
}

@Composable
private fun SuggestedAction(a: AssistantAction, state: ProjectState, vm: ProjectViewModel) {
    val project = state.project
    val text = when (a.type) {
        "answer_question" -> {
            val q = project?.questions?.firstOrNull { it.id == a.questionId }?.question
            "Answer “${q ?: "a question"}”: ${a.answer.orEmpty()}"
        }
        "record_decision" -> "Record decision: ${a.text.orEmpty()}"
        "add_requirement" -> "Add requirement: ${a.title.orEmpty()}"
        "update_requirement" -> {
            val r = project?.requirements?.firstOrNull { it.id == a.requirementId }?.title
            "Update “${r ?: "requirement"}”" + (a.title?.let { " to $it" } ?: "")
        }
        "open_section" -> "Go to ${a.section.orEmpty()}"
        else -> a.type
    }
    Sheet {
        Column(Modifier.padding(vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(text, style = MaterialTheme.typography.bodyMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { vm.applyAction(a) }, enabled = state.busy == null) { Text(if (a.type == "open_section") "Open" else "Apply") }
                TextButton(onClick = { vm.dismissAction(a) }) { Text("Ignore") }
            }
        }
    }
}

// --- First-run tour ---------------------------------------------------------------------------

private val TOUR = listOf(
    "Request" to "The client's own words. Highlights show what's confirmed, unclear or missing.",
    "Review" to "Each requirement the message asks for. Tap one to edit, confirm or remove it.",
    "Questions" to "What to ask the client. Answer them yourself or send a review link.",
    "Brief" to "The brief, checklist, proposal and spec, built from the confirmed scope.",
    "Share" to "Client review, exports, email and the agent. The Assistant button is on every stage.",
)

@Composable
internal fun TourCard(step: Int, onDone: () -> Unit, onStep: (Int) -> Unit) {
    val (title, body) = TOUR[step.coerceIn(0, TOUR.lastIndex)]
    Sheet {
        Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("${step + 1} of ${TOUR.size}: $title", style = MaterialTheme.typography.titleSmall)
            Text(body, style = MaterialTheme.typography.bodyMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (step < TOUR.lastIndex) {
                    Button(onClick = { onStep(step + 1) }) { Text("Next") }
                    TextButton(onClick = onDone) { Text("Skip") }
                } else {
                    Button(onClick = onDone) { Text("Done") }
                }
            }
        }
    }
}

@Composable
internal fun ProposalNotes(p: ProposalEstimate) {
    if (p.stale) NoteCard("The scope changed since the approved version. Approve again to send the new numbers.")
}
