package app.briefready.core

import kotlinx.serialization.Serializable

/**
 * The parts of POST /api/analyze's answer the app shows before the user signs in.
 * Signed out, nothing is saved: the result is shown read-only, like the web's first analysis.
 */
@Serializable
data class AnalysisPreview(
    val analysisMode: String = "fallback",
    val providerLabel: String = "",
    val fallbackReason: String? = null,
    val analyzedAt: String = "",
    val originalRequest: String = "",
    val projectTitle: String = "",
    val projectSummary: String = "",
    val requirements: List<PreviewRequirement> = emptyList(),
    val clarificationQuestions: List<PreviewQuestion> = emptyList(),
    val nextActions: List<NextAction> = emptyList(),
)

@Serializable
data class PreviewRequirement(
    val id: String,
    val title: String,
    val description: String = "",
    val category: String = "",
    val status: RequirementStatus = RequirementStatus.UNCLEAR,
    val priority: Priority = Priority.MEDIUM,
    val evidence: String? = null,
    val evidenceVerified: Boolean = false,
    val reason: String = "",
)

@Serializable
data class PreviewQuestion(
    val id: String,
    val question: String,
    val priority: Priority = Priority.MEDIUM,
    val impactArea: String = "",
    val whyItMatters: String = "",
    val answerOptions: List<String> = emptyList(),
)

/** Shows an unsaved analysis with the same screens as a saved project (version 0 marks it read-only). */
fun AnalysisPreview.toProjectView(): ProjectView {
    val reqs = requirements.map {
        Requirement(
            id = it.id, title = it.title, description = it.description, category = it.category,
            status = it.status, priority = it.priority, evidence = it.evidence,
            evidenceVerified = it.evidenceVerified, reason = it.reason,
        )
    }
    val questions = clarificationQuestions.map {
        Question(
            id = it.id, question = it.question, priority = it.priority, impactArea = it.impactArea,
            whyItMatters = it.whyItMatters, answerOptions = it.answerOptions,
        )
    }
    return ProjectView(
        id = PREVIEW_ID,
        name = projectTitle.ifBlank { "Client request" },
        description = projectSummary,
        updatedAt = analyzedAt,
        counts = Counts(
            requirements = reqs.size,
            confirmed = reqs.count { it.status == RequirementStatus.CONFIRMED },
            unclear = reqs.count { it.status == RequirementStatus.UNCLEAR },
            missing = reqs.count { it.status == RequirementStatus.MISSING },
            questions = questions.size,
            openQuestions = questions.size,
        ),
        version = 0,
        requestText = originalRequest,
        analysisMode = analysisMode,
        providerLabel = providerLabel,
        fallbackReason = fallbackReason,
        summary = projectSummary,
        requirements = reqs,
        questions = questions,
        nextActions = nextActions.take(5),
    )
}

const val PREVIEW_ID = "preview"
