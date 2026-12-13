package app.briefready.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/*
 * Mirrors of the workspace extras (src/lib/mobile/documents.ts) and the agent API
 * (src/app/api/agent). Like Models.kt, unknown fields are ignored.
 */

@Serializable
data class DocumentText(val title: String = "", val markdown: String = "", val text: String = "")

/** One of the web's export documents (brief, spec, requirements, questions, checklist, summary). */
@Serializable
data class ExportDoc(val scope: String, val title: String = "", val markdown: String = "", val text: String = "")

/** One editable part of the brief: a single text, or a list of lines. */
@Serializable
data class BriefField(val key: String, val label: String = "", val kind: String = "text", val value: String = "", val items: List<String> = emptyList()) {
    val isList: Boolean get() = kind == "list"
}

@Serializable
data class ProposalSettings(
    val businessName: String = "",
    val businessNameIsPlaceholder: Boolean = true,
    val contactEmail: String = "",
    val contactPhone: String = "",
    val currency: String = "USD",
    val hourlyRate: Double = 0.0,
    val hourlyRateIsPlaceholder: Boolean = true,
    val contingencyPercent: Double = 10.0,
    val taxLabel: String = "",
    val taxPercent: Double = 0.0,
    val hoursPerWeek: Double = 30.0,
    val paymentTermsReviewed: Boolean = false,
    val briefConfirmed: Boolean = false,
    val briefConfirmedOutside: Boolean = false,
)

@Serializable
data class EmailDraft(val subject: String = "", val body: String = "", val recipient: String = "", val cc: String = "", val bcc: String = "")

@Serializable
internal data class EmailDraftEnvelope(val draft: EmailDraft)

/** A change the assistant suggests. Only applied when the user taps Apply. */
@Serializable
data class AssistantAction(
    val type: String,
    val questionId: String? = null,
    val answer: String? = null,
    val text: String? = null,
    val title: String? = null,
    val description: String? = null,
    val requirementId: String? = null,
    val section: String? = null,
)

@Serializable
data class AssistantReply(
    val reply: String = "",
    val suggestedFollowUps: List<String> = emptyList(),
    val actions: List<AssistantAction> = emptyList(),
    val mode: String = "ai",
)

@Serializable
data class ChatTurn(val role: String, val text: String)

@Serializable
data class ChecklistTask(
    val id: String,
    val title: String,
    val description: String = "",
    val priority: String = "medium",
    val category: String = "",
    val completed: Boolean = false,
)

@Serializable
data class EstimateModule(val title: String, val hours: String = "", val cost: String = "", val overhead: Boolean = false)

@Serializable
data class TimelinePhase(val title: String, val weeks: Int = 0, val startWeek: Int = 0)

@Serializable
data class PaymentLine(val label: String, val percent: Double = 0.0, val amount: String = "")

@Serializable
data class BudgetNote(val text: String = "", val status: String = "unknown")

@Serializable
data class ProposalEstimate(
    val number: Int = 1,
    val draft: Boolean = true,
    val preliminary: Boolean = true,
    val stale: Boolean = false,
    val total: String = "",
    val hours: String = "",
    val hoursRange: String = "",
    val weeks: Int = 0,
    /** fits, tight, over or unknown. */
    val timelineFit: String = "unknown",
    val modules: List<EstimateModule> = emptyList(),
    val phases: List<TimelinePhase> = emptyList(),
    val payments: List<PaymentLine> = emptyList(),
    val subtotal: String = "",
    val contingency: String = "",
    val tax: String = "",
    val budget: BudgetNote? = null,
    val deadline: String? = null,
    val clientReady: Boolean = false,
    val markdown: String = "",
    val blockers: List<String> = emptyList(),
    val warnings: List<String> = emptyList(),
    val settings: ProposalSettings = ProposalSettings(),
    val approvedNumber: Int? = null,
)

@Serializable
data class HistoryEntry(
    val id: String,
    val at: String = "",
    val label: String = "",
    val action: String = "",
    val entity: String = "",
    val by: String = "",
    val detail: String? = null,
)

@Serializable
data class ProjectDocuments(
    val briefFields: List<BriefField> = emptyList(),
    val exports: List<ExportDoc> = emptyList(),
    val brief: DocumentText = DocumentText(),
    val spec: DocumentText = DocumentText(),
    val summary: DocumentText = DocumentText(),
    val checklist: List<ChecklistTask> = emptyList(),
    val proposal: ProposalEstimate? = null,
    val history: List<HistoryEntry> = emptyList(),
)

// --- AI agent ----------------------------------------------------------------------------------

@Serializable
data class AgentRun(
    val id: String,
    val state: String = "",
    /** active, awaiting_approval, waiting_on_client, paused, completed, failed or cancelled. */
    val status: String = "",
    /** L0 observe, L1 approve each, L2 routine steps, L3 full loop. */
    val level: String = "L1",
    val open: Boolean = false,
    val updatedAt: String = "",
    val nextRunAt: String? = null,
    val outcome: String? = null,
    val error: String? = null,
)

@Serializable
data class AgentApproval(
    val id: String,
    /** send_email or apply_updates. */
    val kind: String = "",
    val status: String = "pending",
    val createdAt: String = "",
    val title: String = "",
    val detail: String = "",
    val draft: JsonObject? = null,
)

@Serializable
data class AgentOverview(
    val enabled: Boolean = false,
    /** live or dry_run. */
    val sendMode: String = "dry_run",
    /** gmail (the owner's connected Gmail), resend (the server's mail service), or null. */
    val sendFrom: String? = null,
    val run: AgentRun? = null,
    val pauseMessage: String? = null,
    val approvals: List<AgentApproval> = emptyList(),
)

@Serializable
data class AgentEvent(val id: String, val at: String = "", val actor: String = "agent", val summary: String = "", val type: String = "")

@Serializable
internal data class AgentEvents(val events: List<AgentEvent> = emptyList())

@Serializable
internal data class RunEnvelope(val run: AgentRun? = null)

@Serializable
data class GmailStatus(val enabled: Boolean = false, val connected: Boolean = false)

@Serializable
internal data class GmailConnect(val url: String)

@Serializable
data class EmailSendStatus(val available: Boolean = false)

@Serializable
data class EmailSent(val status: String = "", val sentAt: String? = null)

@Serializable
data class GmailSent(val status: String = "", val sentAt: String? = null, val session: String? = null)

internal const val GMAIL_HEADER = "x-gmail-session"
