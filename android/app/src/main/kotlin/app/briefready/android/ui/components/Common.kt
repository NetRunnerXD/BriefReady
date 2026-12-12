package app.briefready.android.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.briefready.android.ui.theme.LocalBriefColors
import app.briefready.core.Priority
import app.briefready.core.ProjectStatus
import app.briefready.core.RequirementStatus

/** A small rounded label, like the web's status pills. */
@Composable
fun Pill(text: String, fill: androidx.compose.ui.graphics.Color, ink: androidx.compose.ui.graphics.Color, modifier: Modifier = Modifier) {
    Box(
        modifier
            .background(fill, RoundedCornerShape(50))
            .padding(horizontal = 10.dp, vertical = 3.dp),
    ) {
        Text(text, color = ink, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun RequirementStatusPill(status: RequirementStatus) {
    val c = LocalBriefColors.current.of(status)
    Pill(
        when (status) {
            RequirementStatus.CONFIRMED -> "Confirmed"
            RequirementStatus.UNCLEAR -> "Unclear"
            RequirementStatus.MISSING -> "Missing"
        },
        c.fill, c.ink,
    )
}

@Composable
fun PriorityPill(priority: Priority) {
    val colors = LocalBriefColors.current
    val (label, c) = when (priority) {
        Priority.HIGH -> "High" to colors.missing
        Priority.MEDIUM -> "Medium" to colors.unclear
        Priority.LOW -> "Low" to colors.confirmed
    }
    Pill(label, c.wash, c.ink)
}

fun ProjectStatus.label(): String = when (this) {
    ProjectStatus.DRAFT -> "Draft"
    ProjectStatus.AWAITING_REVIEW -> "With client"
    ProjectStatus.APPROVED -> "Signed off"
    ProjectStatus.CHANGES_REQUESTED -> "Changes asked"
}

@Composable
fun ProjectStatusPill(status: ProjectStatus) {
    val colors = LocalBriefColors.current
    when (status) {
        ProjectStatus.DRAFT -> Pill(status.label(), MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.colorScheme.onSurfaceVariant)
        ProjectStatus.AWAITING_REVIEW -> Pill(status.label(), MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.onPrimaryContainer)
        ProjectStatus.APPROVED -> Pill(status.label(), colors.confirmed.fill, colors.confirmed.ink)
        ProjectStatus.CHANGES_REQUESTED -> Pill(status.label(), colors.missing.fill, colors.missing.ink)
    }
}

/** A plain-language problem with an optional way forward. */
@Composable
fun ErrorCard(message: String, modifier: Modifier = Modifier, actionLabel: String? = null, onAction: (() -> Unit)? = null) {
    Surface(color = MaterialTheme.colorScheme.errorContainer, shape = RoundedCornerShape(12.dp), modifier = modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(message, color = MaterialTheme.colorScheme.onErrorContainer, style = MaterialTheme.typography.bodyMedium)
            if (actionLabel != null && onAction != null) {
                OutlinedButton(onClick = onAction) { Text(actionLabel) }
            }
        }
    }
}

/** A calm note, for things that are fine but worth knowing. */
@Composable
fun NoteCard(text: String, modifier: Modifier = Modifier) {
    Surface(color = MaterialTheme.colorScheme.surfaceVariant, shape = RoundedCornerShape(12.dp), modifier = modifier.fillMaxWidth()) {
        Text(text, Modifier.padding(14.dp), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
fun EmptyState(title: String, body: String, actionLabel: String? = null, onAction: (() -> Unit)? = null) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(title, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Text(body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        if (actionLabel != null && onAction != null) Button(onClick = onAction) { Text(actionLabel) }
    }
}

/** A quoted line from the client's own words. */
@Composable
fun Evidence(quote: String, verified: Boolean, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth()) {
        Box(Modifier.padding(end = 10.dp).background(LocalBriefColors.current.unclear.fill, RoundedCornerShape(2.dp)).padding(horizontal = 1.5.dp, vertical = 12.dp))
        Column {
            Text("“$quote”", style = MaterialTheme.typography.bodyMedium)
            if (!verified) {
                Text("Not found word for word in the client's text", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
