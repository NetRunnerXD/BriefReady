package app.briefready.android

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.lifecycleScope
import app.briefready.android.data.SharedRequest
import app.briefready.android.ui.BriefReadyApp
import app.briefready.android.ui.theme.BriefReadyTheme
import app.briefready.android.work.ReplyCheckWorker
import app.briefready.core.RequestText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    private val container get() = (application as BriefReadyApplication).container

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) handle(intent)
        setContent {
            BriefReadyTheme {
                BriefReadyApp(container)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent)
    }

    /** Text shared from another app, or a tap on a reply notification. */
    private fun handle(intent: Intent?) {
        intent ?: return
        intent.getStringExtra(ReplyCheckWorker.EXTRA_PROJECT_ID)?.let { container.requestOpenProject(it) }
        if (intent.action != Intent.ACTION_SEND) return

        val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
        if (!text.isNullOrBlank()) {
            offer(subject, text)
            return
        }
        // A shared .txt file instead of text.
        @Suppress("DEPRECATION")
        val stream = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: return
        lifecycleScope.launch {
            val fromFile = withContext(Dispatchers.IO) {
                runCatching {
                    contentResolver.openInputStream(stream)?.use { input ->
                        // Read a little past the limit so a too-long file is reported as cut.
                        val buffer = CharArray(RequestText.MAX_LENGTH + 1)
                        val read = input.reader(Charsets.UTF_8).read(buffer)
                        if (read > 0) String(buffer, 0, read) else null
                    }
                }.getOrNull()
            }
            offer(subject, fromFile)
        }
    }

    private fun offer(subject: String?, text: String?) {
        val combined = RequestText.fromShare(subject, text) ?: return
        container.offerShared(SharedRequest(combined, RequestText.wasTrimmed(subject, text)))
    }
}
