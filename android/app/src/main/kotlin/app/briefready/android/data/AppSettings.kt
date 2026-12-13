package app.briefready.android.data

import android.content.Context
import app.briefready.android.BuildConfig
import app.briefready.core.AccountUser
import app.briefready.core.ServerAddress
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl

/** Plain settings: which server, who is signed in (name and email only), and reply notifications. */
class AppSettings(context: Context) {
    private val prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    val defaultServer: HttpUrl = (ServerAddress.parse(BuildConfig.DEFAULT_SERVER_URL) as? ServerAddress.Result.Ok)?.url
        ?: ServerAddress.DEFAULT.toHttpUrl()

    var server: HttpUrl
        get() = prefs.getString(KEY_SERVER, null)
            ?.let { (ServerAddress.parse(it) as? ServerAddress.Result.Ok)?.url }
            ?.takeUnless { it.host == ServerAddress.OLD_DEFAULT_HOST }
            ?: defaultServer
        set(value) = prefs.edit().putString(KEY_SERVER, value.toString()).apply()

    var user: AccountUser?
        get() {
            val id = prefs.getString(KEY_USER_ID, null) ?: return null
            return AccountUser(id, prefs.getString(KEY_USER_NAME, "").orEmpty(), prefs.getString(KEY_USER_EMAIL, "").orEmpty())
        }
        set(value) {
            prefs.edit().apply {
                if (value == null) {
                    remove(KEY_USER_ID); remove(KEY_USER_NAME); remove(KEY_USER_EMAIL)
                } else {
                    putString(KEY_USER_ID, value.id); putString(KEY_USER_NAME, value.name); putString(KEY_USER_EMAIL, value.email)
                }
            }.apply()
        }

    var notifyReplies: Boolean
        get() = prefs.getBoolean(KEY_NOTIFY, false)
        set(value) = prefs.edit().putBoolean(KEY_NOTIFY, value).apply()

    /** Shown once on the Client tab after the first review link, then never again. */
    var askedAboutNotifications: Boolean
        get() = prefs.getBoolean(KEY_ASKED_NOTIFY, false)
        set(value) = prefs.edit().putBoolean(KEY_ASKED_NOTIFY, value).apply()

    /** The five-stage walkthrough on the project screen, shown until dismissed. */
    var tourSeen: Boolean
        get() = prefs.getBoolean("tour_seen", false)
        set(value) = prefs.edit().putBoolean("tour_seen", value).apply()

    private companion object {
        const val KEY_SERVER = "server"
        const val KEY_USER_ID = "user_id"
        const val KEY_USER_NAME = "user_name"
        const val KEY_USER_EMAIL = "user_email"
        const val KEY_NOTIFY = "notify_replies"
        const val KEY_ASKED_NOTIFY = "asked_notify"
    }
}
