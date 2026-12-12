package app.briefready.android.ui.project

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import app.briefready.android.ui.components.Evidence
import app.briefready.android.ui.components.Pill
import app.briefready.android.ui.components.PriorityPill
import app.briefready.android.ui.components.RequirementStatusPill
import app.briefready.android.ui.theme.LocalBriefColors
import app.briefready.core.ClientDecisionKind
import app.briefready.core.ProjectView
import app.briefready.core.RequirementStatus
import androidx.compose.foundation.layout.Spacer
import androidx.compose.ui.unit.dp

/** Missing first, then unclear, then confirmed: the order the user has to deal with them. */
private val ORDER = listOf(RequirementStatus.MISSING, RequirementStatus.UNCLEAR, RequirementStatus.CONFIRMED)

internal fun LazyListScope.requirements(project: ProjectView, busy: String?, onHandled: (String) -> Unit) {
    if (project.requirements.isEmpty()) {
        item { Text("No requirements were found in this message.", style = MaterialTheme.typography.bodyMedium) }
        return
    }
    for (status in ORDER) {
        val group = project.requirements.filter { it.status == status }
        if (group.isEmpty()) continue
        item(key = "head-$status") {
            SectionTitle(
                when (status) {
                    RequirementStatus.MISSING -> "Missing (${group.size})"
                    RequirementStatus.UNCLEAR -> "Unclear (${group.size})"
                    RequirementStatus.CONFIRMED -> "Confirmed (${group.size})"
                },
            )
        }
        items(group, key = { "req-" + it.id }) { req ->
            CardBlock {
                Text(req.title, style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    RequirementStatusPill(req.status)
                    PriorityPill(req.priority)
                    if (req.category.isNotBlank()) {
                        Text(req.category, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                if (req.description.isNotBlank()) Text(req.description, style = MaterialTheme.typography.bodyMedium)
                req.evidence?.takeIf { it.isNotBlank() }?.let { Evidence(it, req.evidenceVerified) }
                if (req.status != RequirementStatus.CONFIRMED && req.reason.isNotBlank()) {
                    Text(req.reason, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                req.clientDecision?.let { d ->
                    val colors = LocalBriefColors.current
                    when (d.decision) {
                        ClientDecisionKind.APPROVED -> Pill("Client approved", colors.confirmed.fill, colors.confirmed.ink)
                        ClientDecisionKind.CHANGES_REQUESTED -> {
                            Pill(if (d.handled) "Change handled" else "Client asked for changes", colors.missing.fill, colors.missing.ink)
                            d.note?.takeIf { it.isNotBlank() }?.let { Text("“$it”", style = MaterialTheme.typography.bodyMedium) }
                            if (!d.handled && !project.isPreview) {
                                Row {
                                    Spacer(Modifier.weight(1f))
                                    OutlinedButton(onClick = { onHandled(req.id) }, enabled = busy == null) {
                                        Text(if (busy == req.id) "Saving" else "Mark handled")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
