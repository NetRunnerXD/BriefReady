package app.briefready.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/*
 * Mirrors of the JSON the server sends to the app (src/lib/mobile/view.ts on the web side).
 * Unknown fields are ignored and unknown enum values fall back to the defaults below, so a
 * newer server never breaks an older app.
 */

@Serializable
enum class ProjectStatus {
    @SerialName("draft") DRAFT,
    @SerialName("awaiting_review") AWAITING_REVIEW,
    @SerialName("approved") APPROVED,
    @SerialName("changes_requested") CHANGES_REQUESTED,
}

@Serializable
enum class RequirementStatus {
    @SerialName("confirmed") CONFIRMED,
    @SerialName("unclear") UNCLEAR,
    @SerialName("missing") MISSING,
}

@Serializable
enum class Priority {
    @SerialName("high") HIGH,
    @SerialName("medium") MEDIUM,
    @SerialName("low") LOW,
}

@Serializable
enum class QuestionStatus {
    @SerialName("open") OPEN,
    @SerialName("answered") ANSWERED,
    @SerialName("deferred") DEFERRED,
    @SerialName("not_applicable") NOT_APPLICABLE,
}

@Serializable
enum class ClientDecisionKind {
    @SerialName("approved") APPROVED,
    @SerialName("changes_requested") CHANGES_REQUESTED,
}

@Serializable
enum class ReviewOverall {
    @SerialName("none") NONE,
    @SerialName("awaiting_review") AWAITING_REVIEW,
    @SerialName("approved") APPROVED,
    @SerialName("changes_requested") CHANGES_REQUESTED,
}

@Serializable
data class Counts(
    val requirements: Int = 0,
    val confirmed: Int = 0,
    val unclear: Int = 0,
    val missing: Int = 0,
    val questions: Int = 0,
    val openQuestions: Int = 0,
)

@Serializable
data class ReviewDigest(
    val hasLink: Boolean = false,
    val reviewerName: String? = null,
    val clientUpdatedAt: String? = null,
    val needsAttention: Int = 0,
)

@Serializable
data class ProjectSummary(
    val id: String,
    val name: String,
    val description: String = "",
    val status: ProjectStatus = ProjectStatus.DRAFT,
    val updatedAt: String = "",
    val counts: Counts = Counts(),
    val review: ReviewDigest = ReviewDigest(),
)

@Serializable
data class ClientDecision(
    val decision: ClientDecisionKind = ClientDecisionKind.APPROVED,
    val note: String? = null,
    val handled: Boolean = false,
    val receivedAt: String = "",
)

@Serializable
data class Requirement(
    val id: String,
    val title: String,
    val description: String = "",
    val category: String = "",
    val status: RequirementStatus = RequirementStatus.UNCLEAR,
    val priority: Priority = Priority.MEDIUM,
    val evidence: String? = null,
    val evidenceVerified: Boolean = false,
    val reason: String = "",
    val clientDecision: ClientDecision? = null,
)

@Serializable
data class Question(
    val id: String,
    val question: String,
    val priority: Priority = Priority.MEDIUM,
    val impactArea: String = "",
    val whyItMatters: String = "",
    val answerOptions: List<String> = emptyList(),
    val status: QuestionStatus = QuestionStatus.OPEN,
    val answer: String? = null,
    /** "client" or "user"; null while unanswered. */
    val answeredBy: String? = null,
    val answeredAt: String? = null,
    /** The client answered differently from the user's own answer. */
    val clientAnswer: String? = null,
    /** The answer is still too vague to quote from. */
    val followUp: String? = null,
) {
    val isOpen: Boolean get() = status != QuestionStatus.ANSWERED && status != QuestionStatus.NOT_APPLICABLE
    val answeredByClient: Boolean get() = answeredBy == "client"
}

@Serializable
data class ChangeRequest(
    val requirementId: String,
    val title: String,
    val note: String? = null,
)

@Serializable
data class Review(
    val hasLink: Boolean = false,
    val url: String? = null,
    val reviewerName: String? = null,
    val clientUpdatedAt: String? = null,
    val syncedAt: String? = null,
    val overall: ReviewOverall = ReviewOverall.NONE,
    val overallChangesHandled: Boolean = false,
    val approvedCount: Int = 0,
    val changeRequests: List<ChangeRequest> = emptyList(),
    val needsAttention: Int = 0,
)

@Serializable
data class ClientComment(
    val id: String,
    val author: String = "Client",
    val comment: String,
    val createdAt: String = "",
    val targetType: String = "general",
)

@Serializable
data class NextAction(
    val id: String,
    val title: String,
    val detail: String = "",
    val priority: Priority = Priority.MEDIUM,
)

@Serializable
data class ProjectView(
    val id: String,
    val name: String,
    val description: String = "",
    val status: ProjectStatus = ProjectStatus.DRAFT,
    val updatedAt: String = "",
    val counts: Counts = Counts(),
    val version: Int = 0,
    val requestText: String = "",
    /** "ai" or "fallback" (the rule-based analyzer). */
    val analysisMode: String? = null,
    val providerLabel: String? = null,
    val fallbackReason: String? = null,
    val summary: String = "",
    val requirements: List<Requirement> = emptyList(),
    val questions: List<Question> = emptyList(),
    val nextActions: List<NextAction> = emptyList(),
    val review: Review = Review(),
    val comments: List<ClientComment> = emptyList(),
) {
    /** True for an analysis shown before signing in: nothing is saved, so nothing can be edited. */
    val isPreview: Boolean get() = version == 0
}

@Serializable
data class SyncInfo(
    /** "active", "expired" or "none". */
    val linkStatus: String = "none",
    val changed: Boolean = false,
    val expiresAt: String? = null,
    val answersAdded: Int = 0,
    val answersConflicting: Int = 0,
    val newChangeRequests: Int = 0,
    val newComments: Int = 0,
    val becameApproved: Boolean = false,
    val becameChangesRequested: Boolean = false,
)

@Serializable
data class ProjectEnvelope(
    val project: ProjectView,
    val sync: SyncInfo? = null,
    val expiresAt: String? = null,
)

@Serializable
data class ProjectList(val projects: List<ProjectSummary> = emptyList())

@Serializable
data class AccountUser(val id: String, val name: String = "", val email: String = "")

@Serializable
data class MeResponse(val enabled: Boolean = false, val user: AccountUser? = null)

@Serializable
data class SignedIn(val token: String, val user: AccountUser)
