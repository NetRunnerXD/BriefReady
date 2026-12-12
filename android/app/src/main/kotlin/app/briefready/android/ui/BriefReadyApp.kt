package app.briefready.android.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.CompositionLocalProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import app.briefready.android.data.AppContainer
import app.briefready.android.ui.account.SettingsScreen
import app.briefready.android.ui.account.SignInScreen
import app.briefready.android.ui.capture.CaptureScreen
import app.briefready.android.ui.home.HomeScreen
import app.briefready.android.ui.project.ProjectScreen

val LocalContainer = staticCompositionLocalOf<AppContainer> { error("No AppContainer") }

object Routes {
    const val HOME = "home"
    const val CAPTURE = "capture"
    const val SIGN_IN = "signin"
    const val SETTINGS = "settings"
    const val PROJECT = "project/{id}"
    fun project(id: String) = "project/$id"
}

@Composable
fun BriefReadyApp(container: AppContainer) {
    val nav = rememberNavController()
    val shared by container.shared.collectAsStateWithLifecycle()
    val openProject by container.openProject.collectAsStateWithLifecycle()

    // Text shared from another app opens the capture screen, wherever the user was.
    LaunchedEffect(shared?.id) {
        if (shared != null && nav.currentDestination?.route != Routes.CAPTURE) nav.navigate(Routes.CAPTURE) { launchSingleTop = true }
    }
    // A tap on a reply notification opens that project.
    LaunchedEffect(openProject) {
        val id = openProject ?: return@LaunchedEffect
        container.openedProject()
        nav.openProject(id)
    }

    CompositionLocalProvider(LocalContainer provides container) {
        NavHost(nav, startDestination = Routes.HOME) {
            composable(Routes.HOME) {
                HomeScreen(
                    onNewRequest = { nav.navigate(Routes.CAPTURE) },
                    onOpen = { nav.openProject(it) },
                    onSignIn = { nav.navigate(Routes.SIGN_IN) },
                    onSettings = { nav.navigate(Routes.SETTINGS) },
                )
            }
            composable(Routes.CAPTURE) {
                CaptureScreen(
                    onBack = { nav.popBackStack() },
                    onAnalyzed = { id ->
                        nav.navigate(Routes.project(id)) { popUpTo(Routes.CAPTURE) { inclusive = true } }
                    },
                    onSignIn = { nav.navigate(Routes.SIGN_IN) },
                )
            }
            composable(Routes.PROJECT) {
                ProjectScreen(onBack = { nav.popBackStack() }, onSignIn = { nav.navigate(Routes.SIGN_IN) })
            }
            composable(Routes.SIGN_IN) {
                SignInScreen(onDone = { nav.popBackStack() })
            }
            composable(Routes.SETTINGS) {
                SettingsScreen(onBack = { nav.popBackStack() }, onSignIn = { nav.navigate(Routes.SIGN_IN) })
            }
        }
    }
}

private fun NavHostController.openProject(id: String) {
    navigate(Routes.project(id)) {
        popUpTo(Routes.HOME)
        launchSingleTop = true
    }
}
