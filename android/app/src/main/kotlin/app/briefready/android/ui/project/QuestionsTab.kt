package app.briefready.android.ui.project

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import app.briefready.android.ui.components.NoteCard
import app.briefready.android.ui.components.Pill
import app.briefready.android.ui.components.PriorityPill
import app.briefready.android.ui.theme.LocalBriefColors
import app.briefready.core.ProjectView
import app.briefready.core.Question
import app.briefready.core.QuestionStatus

internal fun LazyListScope.questions(
    project: ProjectView,
    busy: String?,
    onAnswer: (String, String) -> Unit,
    onPick: (String, Boolean) -> Unit,
) {
    if (project.questions.isEmpty()) {
        item { Text("No questions to ask. The client's message covers everything BriefReady looked for.", style = MaterialTheme.typography.bodyMedium) }
        return
    }
    // Client answers that disagree with yours come first, then open questions, then the rest.
    val conflicts = project.questions.filter { it.clientAnswer != null }
    val open = project.questions.filter { it.clientAnswer == null && it.isOpen }
    val done = project.questions.filter { it.clientAnswer == null && !it.isOpen }

    if (conflicts.isNotEmpty()) {
        item(key = "q-head-conflict") { SectionTitle("The client answered differently (${conflicts.size})") }
        items(conflicts, key = { "q-" + it.id }) { QuestionCard(it, project.isPreview, busy, onAnswer, onPick) }
    }
    if (open.isNotEmpty()) {
        item(key = "q-head-open") { SectionTitle("To answer (${open.size})") }
        items(open, key = { "q-" + it.id }) { QuestionCard(it, project.isPreview, busy, onAnswer, onPick) }
    }
    if (done.isNotEmpty()) {
        item(key = "q-head-done") { SectionTitle("Answered (${done.size})") }
        items(done, key = { "q-" + it.id }) { QuestionCard(it, project.isPreview, busy, onAnswer, onPick) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QuestionCard(
    q: Question,
    preview: Boolean,
    busy: String?,
    onAnswer: (String, String) -> Unit,
    onPick: (String, Boolean) -> Unit,
) {
    val colors = LocalBriefColors.current
    var editing by rememberSaveable(q.id) { mutableStateOf(false) }
    var draft by rememberSaveable(q.id) { mutableStateOf("") }
    val saving = busy == q.id
    val answered = q.status == QuestionStatus.ANSWERED && q.answer != null

    CardBlock {
        Text(q.question, style = MaterialTheme.typography.titleSmall)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            PriorityPill(q.priority)
            if (q.impactArea.isNotBlank()) Text(q.impactArea, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (q.whyItMatters.isNotBlank()) {
            Text(q.whyItMatters, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        if (answered && !editing) {
            Text(
                if (q.answeredByClient) "Client's answer" else "Your answer",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(q.answer!!, style = MaterialTheme.typography.bodyLarge)
        }
        q.followUp?.takeIf { it.isNotBlank() }?.let { NoteCard("Still needs a clearer answer: $it") }

        // The client answered differently from you: pick which one the brief uses.
        q.clientAnswer?.let { theirs ->
            Pill("Client answered differently", colors.unclear.fill, colors.unclear.ink)
            Text("“$theirs”", style = MaterialTheme.typography.bodyLarge)
            if (!preview) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { onPick(q.id, true) }, enabled = busy == null) { Text("Use client's") }
                    OutlinedButton(onClick = { onPick(q.id, false) }, enabled = busy == null) { Text("Keep mine") }
                }
            }
        }

        if (preview) return@CardBlock
        if (answered && !editing && q.clientAnswer == null) {
            TextButton(onClick = { editing = true; draft = q.answer.orEmpty() }) { Text("Change answer") }
            return@CardBlock
        }
        if (q.clientAnswer != null) return@CardBlock

        if (q.answerOptions.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                q.answerOptions.forEach { option -> SuggestionChip(onClick = { draft = option }, label = { Text(option) }) }
            }
        }
        OutlinedTextField(
            value = draft,
            onValueChange = { draft = it },
            placeholder = { Text("Type your answer") },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (editing) TextButton(onClick = { editing = false }) { Text("Cancel") }
            Spacer(Modifier.weight(1f))
            Button(
                onClick = { onAnswer(q.id, draft); editing = false },
                enabled = busy == null && draft.isNotBlank(),
            ) { Text(if (saving) "Saving" else "Save answer") }
        }
    }
}
