package app.briefready.android.ui.account

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.briefready.android.BuildConfig
import app.briefready.android.data.Session
import app.briefready.android.ui.LocalContainer
import app.briefready.android.work.ReplyCheckWorker

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(onBack: () -> Unit, onSignIn: () -> Unit) {
    val container = LocalContainer.current
    val vm: SettingsViewModel = viewModel(factory = viewModelFactory { initializer { SettingsViewModel(container) } })
    val state by vm.state.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    val context = LocalContext.current

    val askPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        vm.setNotify(granted)
    }
    val turnOnNotifications = {
        if (Build.VERSION.SDK_INT >= 33 && !ReplyCheckWorker.canNotify(context)) {
            askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            vm.setNotify(true)
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Settings") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") } },
            )
        },
    ) { padding ->
        Column(
            Modifier.padding(padding).fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text("Account", style = MaterialTheme.typography.titleMedium)
            when (val s = session) {
                Session.SignedOut -> {
                    Text("Not signed in.", style = MaterialTheme.typography.bodyMedium)
                    Button(onClick = onSignIn) { Text("Sign in") }
                }
                is Session.SignedIn -> {
                    Text(listOf(s.user.name, s.user.email).filter { it.isNotBlank() }.joinToString("\n"), style = MaterialTheme.typography.bodyMedium)
                    OutlinedButton(onClick = vm::signOut, enabled = !state.signingOut) { Text("Sign out") }
                }
            }

            HorizontalDivider()
            Text("Client replies", style = MaterialTheme.typography.titleMedium)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Notify me when a client replies", style = MaterialTheme.typography.bodyLarge)
                    Text(
                        "About once an hour the app checks your review links for answers, sign-offs and change requests.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(
                    checked = state.notifyReplies,
                    onCheckedChange = { on -> if (on) turnOnNotifications() else vm.setNotify(false) },
                    enabled = session is Session.SignedIn,
                )
            }

            HorizontalDivider()
            Text("Server", style = MaterialTheme.typography.titleMedium)
            Text(
                "Leave this as it is unless you run your own copy of BriefReady. Changing it signs you out.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedTextField(
                value = state.serverInput,
                onValueChange = vm::setServerInput,
                label = { Text("Server address") },
                singleLine = true,
                isError = state.serverError != null,
                supportingText = {
                    when {
                        state.serverError != null -> Text(state.serverError!!)
                        state.serverSaved -> Text("Saved.")
                    }
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                modifier = Modifier.fillMaxWidth(),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = vm::saveServer) { Text("Save") }
                TextButton(onClick = vm::resetServer) { Text("Use the default") }
            }

            HorizontalDivider()
            Text(
                "BriefReady for Android ${BuildConfig.VERSION_NAME}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
