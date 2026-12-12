package app.briefready.android

import android.app.Application
import app.briefready.android.data.AppContainer
import app.briefready.android.work.ReplyCheckWorker

class BriefReadyApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        ReplyCheckWorker.createChannel(this)
    }
}
