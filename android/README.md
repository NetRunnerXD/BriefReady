# BriefReady for Android

A native Android app for BriefReady. Capture a client's request on your phone, analyze it, answer the open questions, send the client a review link, and see their answers, sign-off and change requests as they come in.

## What it does

- **Capture:** paste a client's message, or share it from Gmail, WhatsApp, Slack or any app with **Share > Analyze in BriefReady**. Shared `.txt` files work too.
- **Analyze:** the same analysis as the web app: confirmed, unclear and missing requirements, each with the client's own words, plus ranked questions and next steps. Signed out, you get a preview that isn't saved.
- **Questions:** answer from the suggested options or type your own. When the client answers differently from you, pick which answer the brief uses.
- **Client review:** make the review link, share it from your phone, check for replies, and mark change requests as handled. Making a link never sends anything; you choose who gets it.
- **Notifications (optional):** about once an hour the app checks your review links and tells you when a client answers, signs off or asks for changes.

Projects are the same ones you see on the web when you sign in with the same account.

## Stack

Kotlin 2.2, Jetpack Compose with Material 3, Navigation Compose, ViewModel, WorkManager, OkHttp and kotlinx.serialization. Minimum Android 8.0 (API 26), target API 36.

- `core/`: plain Kotlin (no Android). The API client, the JSON models and the text rules. Unit tests run on any JVM.
- `app/`: the Android app. Screens in `ui/`, session storage in `data/`, the reply check in `work/`.

The session token is encrypted with a key in the Android Keystore and is excluded from backups. Your password is only sent to the server at sign-in and is never stored.

## Build and install

You need Android Studio (Narwhal or newer) with the Android SDK, and JDK 17 or newer.

1. In Android Studio, choose **File > Open** and pick this `android` folder. Let Gradle sync finish.
2. Turn on USB debugging on your phone (Settings > About phone > tap Build number seven times, then Settings > System > Developer options > USB debugging) and plug it in.
3. Press **Run**. Android Studio builds the debug app and installs it.

From a terminal instead:

```bash
cd android
./gradlew assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
./gradlew :core:test             # the core unit tests
```

Built and checked with Gradle 8.14.3, JDK 21 and Android SDK platform 36 (build-tools 36.0.0). Newer library versions exist; Android Studio's Upgrade Assistant can move them up.

## Which server it talks to

By default the app uses the live site, https://brief-ready-sooty.vercel.app. You can change it in the app under **Settings > Server**, or at build time:

```bash
# The Android emulator sees your computer's localhost as 10.0.2.2
./gradlew installDebug -PbriefreadyServer=http://10.0.2.2:3000

# A phone on USB: forward the port, then use localhost
adb reverse tcp:3000 tcp:3000
./gradlew installDebug -PbriefreadyServer=http://localhost:3000
```

Plain `http://` only works for those local addresses; anything else must be `https://`.

## What the server needs

The app signs in with the same email and password as the web, using Better Auth's bearer plugin, and talks to the JSON endpoints under `/api/mobile/`. Both ship in the same change as this app, so the server must be deployed with that change before the app can sign in. No new environment variables are needed: accounts work when the server already has `MONGODB_URI` and `BETTER_AUTH_SECRET` set, as the live site does.

| Endpoint | What it does |
|---|---|
| `POST /api/account/auth/sign-in/email` | Sign in; the token comes back in the `set-auth-token` header |
| `GET /api/mobile/projects` | Your projects, newest first |
| `POST /api/mobile/projects` | Analyze a client message and save it as a project |
| `GET /api/mobile/projects/{id}` | One project |
| `POST /api/mobile/projects/{id}/answers` | Answer a question, or pick the client's answer or yours |
| `POST /api/mobile/projects/{id}/review-link` | Make or renew the client review link |
| `POST /api/mobile/projects/{id}/client-sync` | Pull in the client's answers, sign-off, change requests and comments |
| `POST /api/mobile/projects/{id}/changes-handled` | Mark one change request, or all of them, as handled |

Every endpoint takes `Authorization: Bearer <token>`. Requests with a bearer token and no cookies skip the browser same-origin check, because a phone app has no origin; browser requests are checked exactly as before.
