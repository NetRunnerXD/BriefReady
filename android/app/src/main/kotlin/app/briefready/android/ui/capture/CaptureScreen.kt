package app.briefready.android.ui.capture

import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.briefready.android.data.Session
import app.briefready.android.ui.LocalContainer
import app.briefready.android.ui.components.ErrorCard
import app.briefready.android.ui.components.NoteCard
import app.briefready.android.ui.components.friendlyMessage
import app.briefready.core.RequestText

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CaptureScreen(onBack: () -> Unit, onAnalyzed: (String) -> Unit, onSignIn: () -> Unit) {
    val container = LocalContainer.current
    val vm: CaptureViewModel = viewModel(
        factory = viewModelFactory { initializer { CaptureViewModel(container, createSavedStateHandle()) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val signedIn = session is Session.SignedIn

    LaunchedEffect(state.done) {
        val id = state.done ?: return@LaunchedEffect
        vm.consumedDone()
        onAnalyzed(id)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("New request") },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") }
                },
            )
        },
    ) { padding ->
        Column(
            Modifier
                .padding(padding)
                .fillMaxSize()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (state.fromShare) {
                NoteCard(
                    if (state.trimmed) "Shared text added. It was longer than ${"%,d".format(RequestText.MAX_LENGTH)} characters, so the end was cut."
                    else "Shared text added. Check it's the client's message, then analyze.",
                )
            }
            OutlinedTextField(
                value = state.text,
                onValueChange = vm::setText,
                label = { Text("Client's message") },
                placeholder = { Text("Paste the email, chat or notes from the client") },
                minLines = 8,
                modifier = Modifier.fillMaxWidth().heightIn(min = 200.dp),
                supportingText = {
                    Row(Modifier.fillMaxWidth()) {
                        Spacer(Modifier.weight(1f))
                        Text("${"%,d".format(state.text.length)} / ${"%,d".format(RequestText.MAX_LENGTH)}")
                    }
                },
                isError = state.text.length > RequestText.MAX_LENGTH,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TextButton(onClick = { pasteFromClipboard(context)?.let { vm.setText(it) } }) { Text("Paste") }
                if (state.text.isNotEmpty()) TextButton(onClick = { vm.setText("") }) { Text("Clear") }
            }
            if (signedIn) {
                OutlinedTextField(
                    value = state.name,
                    onValueChange = vm::setName,
                    label = { Text("Project name (optional)") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth(),
                )
            } else {
                NoteCard("You're not signed in, so this analysis won't be saved. Sign in to keep it, answer questions and send it to the client.")
                TextButton(onClick = onSignIn) { Text("Sign in") }
            }
            state.error?.let { ErrorCard(friendlyMessage(it)) }
            val hint = state.problem.takeIf { state.text.isNotEmpty() }
            if (hint != null) Text(hint, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Button(
                onClick = vm::analyze,
                enabled = !state.analyzing && state.problem == null,
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (state.analyzing) {
                    CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(10.dp))
                    Text("Analyzing")
                } else {
                    Text("Analyze")
                }
            }
            if (state.analyzing) {
                Text(
                    "This can take up to a minute for a long message.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.align(Alignment.CenterHorizontally),
                )
            }
        }
    }
}

private fun pasteFromClipboard(context: Context): String? {
    val clipboard = context.getSystemService(ClipboardManager::class.java) ?: return null
    val clip = clipboard.primaryClip ?: return null
    if (clip.itemCount == 0) return null
    return clip.getItemAt(0).coerceToText(context)?.toString()?.let { RequestText.normalize(it) }?.ifBlank { null }
}
