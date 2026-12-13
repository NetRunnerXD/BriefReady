package app.briefready.android.work

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.briefready.android.BriefReadyApplication
import app.briefready.android.MainActivity
import app.briefready.android.R
import app.briefready.android.data.Session
import app.briefready.core.ApiException
import app.briefready.core.ClientActivity
import java.util.concurrent.TimeUnit

/**
 * Every 15 minutes (Android's shortest interval), checks each project for new agent approvals and,
 * where there's a review link, for new client answers, approvals, change requests and comments,
 * and posts a notification when something came in.
 * It only reads the client's responses into the project; it never sends anything to the client.
 */
class ReplyCheckWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val container = (applicationContext as BriefReadyApplication).container
        if (container.session.value !is Session.SignedIn || !container.settings.notifyReplies) return Result.success()
        return try {
            val all = container.api.projects()
            // The agent: tell the owner when something new waits for their approval.
            val prefs = applicationContext.getSharedPreferences("agent-notified", Context.MODE_PRIVATE)
            val seen = prefs.getStringSet("approvals", emptySet()).orEmpty()
            val stillPending = mutableSetOf<String>()
            for (summary in all) {
                val agent = try {
                    container.api.agent(summary.id)
                } catch (e: ApiException) {
                    if (e.kind == ApiException.Kind.SIGNED_OUT) throw e
                    continue
                }
                val pending = agent.approvals.filter { it.status == "pending" }
                stillPending += pending.map { it.id }
                val fresh = pending.count { it.id !in seen }
                if (fresh > 0) {
                    val line = if (fresh == 1) "The agent needs your approval." else "The agent needs $fresh approvals."
                    notify(applicationContext, summary.id, summary.name, line, tag = "agent")
                }
            }
            prefs.edit().putStringSet("approvals", stillPending).apply()

            val linked = all.filter { it.review.hasLink }
            for (summary in linked) {
                val envelope = try {
                    container.api.syncClient(summary.id)
                } catch (e: ApiException) {
                    if (e.kind == ApiException.Kind.SIGNED_OUT) throw e
                    continue
                }
                val sync = envelope.sync ?: continue
                val line = ClientActivity.describe(sync, envelope.project.review.reviewerName) ?: continue
                notify(applicationContext, envelope.project.id, envelope.project.name, line)
            }
            Result.success()
        } catch (e: ApiException) {
            when (e.kind) {
                ApiException.Kind.SIGNED_OUT -> { container.forgetSession(); Result.success() }
                ApiException.Kind.NETWORK, ApiException.Kind.SERVER, ApiException.Kind.RATE_LIMITED -> Result.retry()
                else -> Result.success()
            }
        }
    }

    companion object {
        private const val WORK_NAME = "client-reply-check"
        const val CHANNEL_ID = "client_replies"
        const val EXTRA_PROJECT_ID = "app.briefready.extra.PROJECT_ID"

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<ReplyCheckWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
        }

        fun createChannel(context: Context) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.channel_client_replies),
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply { description = context.getString(R.string.channel_client_replies_description) }
            context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }

        fun canNotify(context: Context): Boolean =
            Build.VERSION.SDK_INT < 33 ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        private fun notify(context: Context, projectId: String, projectName: String, line: String, tag: String = "client") {
            if (!canNotify(context)) return
            val open = Intent(context, MainActivity::class.java)
                .putExtra(EXTRA_PROJECT_ID, projectId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            val pending = PendingIntent.getActivity(
                context, projectId.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_brief)
                .setContentTitle(projectName)
                .setContentText(line)
                .setStyle(NotificationCompat.BigTextStyle().bigText(line))
                .setContentIntent(pending)
                .setAutoCancel(true)
                .build()
            try {
                NotificationManagerCompat.from(context).notify(tag, projectId.hashCode(), notification)
            } catch (e: SecurityException) {
                // Permission was withdrawn between the check and the post.
            }
        }
    }
}
