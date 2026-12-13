package app.briefready.core

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** Which BriefReady server the app talks to. Defaults to the live site; a developer can point it at their own. */
object ServerAddress {
    const val DEFAULT = "https://briefreadygo.cv"

    /** The site's earlier address. It now redirects, so a saved copy is read as the default. */
    const val OLD_DEFAULT_HOST = "brief-ready-sooty.vercel.app"

    /** Hosts allowed over plain http: the emulator's view of the computer, and localhost via `adb reverse`. */
    val LOCAL_HOSTS = setOf("10.0.2.2", "localhost", "127.0.0.1")

    sealed interface Result {
        data class Ok(val url: HttpUrl) : Result
        data class Invalid(val message: String) : Result
    }

    fun parse(input: String): Result {
        var text = input.trim().trimEnd('/')
        if (text.isEmpty()) return Result.Invalid("Enter the server address, for example $DEFAULT")
        if (!text.contains("://")) {
            val host = text.substringBefore('/').substringBefore(':')
            text = (if (host in LOCAL_HOSTS) "http://" else "https://") + text
        }
        val url = text.toHttpUrlOrNull() ?: return Result.Invalid("That isn't a web address.")
        if (url.scheme == "http" && url.host !in LOCAL_HOSTS) {
            return Result.Invalid("Use an https:// address. Plain http only works for 10.0.2.2 and localhost.")
        }
        // Only the origin matters; the app adds /api/... itself.
        return Result.Ok(url.newBuilder().encodedPath("/").query(null).fragment(null).build())
    }

    fun display(url: HttpUrl): String = url.toString().trimEnd('/')
}
