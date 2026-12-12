package app.briefready.android.ui.project

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.briefready.android.ui.components.NoteCard
import app.briefready.android.ui.components.Pill
import app.briefready.android.ui.theme.LocalBriefColors
import app.briefready.android.work.ReplyCheckWorker
import app.briefready.core.ClientActivity
import app.briefready.core.ProjectView
import app.briefready.core.ReviewOverall
import app.briefready.core.When

internal fun LazyListScope.client(project: ProjectView, state: ProjectState, vm: ProjectViewModel) {
    if (project.isPreview) {
        item { NoteCard("Sign in and save this project to send the client a review link and track their answers and sign-off.") }
        return
    }
    val review = project.review
    if (!review.hasLink) {
        item {
            CardBlock {
                Text("Send this brief to your client", style = MaterialTheme.typography.titleSmall)
                Text(
                    "Make a review link the client can open without an account. They can answer your questions, " +
                        "approve each requirement or ask for changes. Making the link doesn't send anything; you share it yourself.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Button(onClick = vm::createReviewLink, enabled = state.busy == null) {
                    Text(if (state.busy == "link") "Making the link" else "Make review link")
                }
            }
        }
        return
    }

    item { ReviewStatusCard(project, state, vm) }
    if (state.askAboutNotifications) item { NotificationsPrompt(vm) }

    if (review.changeRequests.isNotEmpty()) {
        item { SectionTitle("Changes the client asked for (${review.changeRequests.size})") }
        items(review.changeRequests, key = { "cr-" + it.requirementId }) { cr ->
            CardBlock {
                Text(cr.title, style = MaterialTheme.typography.titleSmall)
                cr.note?.takeIf { it.isNotBlank() }?.let { Text("“$it”", style = MaterialTheme.typography.bodyMedium) }
                Row {
                    androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
                    OutlinedButton(onClick = { vm.markHandled(cr.requirementId) }, enabled = state.busy == null) {
                        Text(if (state.busy == cr.requirementId) "Saving" else "Mark handled")
                    }
                }
            }
        }
        if (review.changeRequests.size > 1) {
            item {
                TextButton(onClick = { vm.markHandled(null) }, enabled = state.busy == null) { Text("Mark all handled") }
            }
        }
    } else if (review.overall == ReviewOverall.CHANGES_REQUESTED && !review.overallChangesHandled) {
        item {
            CardBlock {
                Text("The client asked for changes to the brief as a whole.", style = MaterialTheme.typography.bodyMedium)
                OutlinedButton(onClick = { vm.markHandled(null) }, enabled = state.busy == null) { Text("Mark handled") }
            }
        }
    }

    val clientAnswers = project.questions.count { it.answeredByClient }
    val conflicts = project.questions.count { it.clientAnswer != null }
    if (clientAnswers > 0 || conflicts > 0) {
        item {
            NoteCard(
                buildString {
                    if (clientAnswers > 0) append("The client answered ${ClientActivity.plural(clientAnswers, "question")}. ")
                    if (conflicts > 0) append("${ClientActivity.plural(conflicts, "answer")} differ from yours; pick one on the Questions tab.")
                }.trim(),
            )
        }
    }

    if (project.comments.isNotEmpty()) {
        item { SectionTitle("Client comments") }
        items(project.comments, key = { "c-" + it.id }) { c ->
            CardBlock {
                Row {
                    Text(c.author, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    Text(When.relative(c.createdAt), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Text(c.comment, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

@Composable
private fun ReviewStatusCard(project: ProjectView, state: ProjectState, vm: ProjectViewModel) {
    val review = project.review
    val colors = LocalBriefColors.current
    val context = LocalContext.current
    val expired = state.sync?.linkStatus == "expired"

    CardBlock {
        when {
            expired -> Pill("Link has run out", colors.missing.fill, colors.missing.ink)
            review.overall == ReviewOverall.APPROVED -> Pill("Signed off by the client", colors.confirmed.fill, colors.confirmed.ink)
            review.overall == ReviewOverall.CHANGES_REQUESTED -> Pill("Client asked for changes", colors.missing.fill, colors.missing.ink)
            else -> Pill("Waiting for the client", MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.onPrimaryContainer)
        }
        val who = review.reviewerName?.takeIf { it.isNotBlank() }
        Text(
            when {
                review.clientUpdatedAt != null -> "${who ?: "The client"} last replied ${When.relative(review.clientUpdatedAt)}."
                else -> "No reply from the client yet."
            },
            style = MaterialTheme.typography.bodyMedium,
        )
        if (review.approvedCount > 0) {
            Text(
                "${ClientActivity.plural(review.approvedCount, "requirement")} approved so far.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        state.sync?.let { ClientActivity.conflictLine(it) }?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = colors.unclear.ink)
        }
        state.linkExpiresAt?.takeIf { !expired }?.let {
            Text("The link works until ${When.date(it)}.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        if (expired) {
            Button(onClick = vm::createReviewLink, enabled = state.busy == null) {
                Text(if (state.busy == "link") "Making the link" else "Make a new link")
            }
        } else {
            review.url?.let { url ->
                Text(url, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(onClick = { shareLink(context, project.name, url) }) {
                        Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.padding(end = 6.dp))
                        Text("Share link")
                    }
                    OutlinedButton(onClick = { copyLink(context, url) }) { Text("Copy") }
                }
            }
        }
        OutlinedButton(
            onClick = { vm.checkClient() },
            enabled = state.busy == null,
            colors = ButtonDefaults.outlinedButtonColors(),
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (state.busy == "sync") "Checking" else "Check for replies") }
    }
}

@Composable
private fun NotificationsPrompt(vm: ProjectViewModel) {
    val context = LocalContext.current
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> vm.notificationsAnswered(granted) }
    CardBlock {
        Text("Get a notification when the client replies?", style = MaterialTheme.typography.titleSmall)
        Text(
            "The app checks your review links about once an hour. You can change this in Settings.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = {
                if (Build.VERSION.SDK_INT >= 33 && !ReplyCheckWorker.canNotify(context)) {
                    ask.launch(Manifest.permission.POST_NOTIFICATIONS)
                } else {
                    vm.notificationsAnswered(true)
                }
            }) { Text("Turn on") }
            TextButton(onClick = { vm.notificationsAnswered(false) }) { Text("Not now") }
        }
    }
}

private fun shareLink(context: Context, projectName: String, url: String) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, "Brief for review: $projectName")
        putExtra(Intent.EXTRA_TEXT, url)
    }
    context.startActivity(Intent.createChooser(send, "Share review link"))
}

private fun copyLink(context: Context, url: String) {
    context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Review link", url))
}
