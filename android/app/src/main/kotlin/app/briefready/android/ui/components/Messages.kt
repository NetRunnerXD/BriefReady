package app.briefready.android.ui.components

import app.briefready.core.ApiException

/** Turns a failed call into one plain sentence for the screen. */
fun friendlyMessage(e: Throwable): String = when (e) {
    is ApiException -> when (e.kind) {
        ApiException.Kind.NETWORK -> "Couldn't reach BriefReady. Check your connection and try again."
        ApiException.Kind.SIGNED_OUT -> "You've been signed out. Sign in again to carry on."
        ApiException.Kind.ACCOUNTS_OFF -> "This BriefReady server doesn't have accounts turned on, so the app can only show previews."
        ApiException.Kind.NOT_FOUND -> "That project isn't there any more. It may have been deleted on the web."
        ApiException.Kind.RATE_LIMITED -> "Too many requests in a short time. Wait a minute and try again."
        ApiException.Kind.CONFLICT -> "This project changed somewhere else. Pull down to refresh and try again."
        ApiException.Kind.INVALID, ApiException.Kind.SERVER -> e.message ?: "Something went wrong on the server. Try again in a moment."
    }
    else -> e.message ?: "Something went wrong. Try again."
}
