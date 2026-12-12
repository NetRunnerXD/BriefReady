package app.briefready.core

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

/** The API client against a local fake server, using JSON captured from the real server's tests. */
class BriefReadyApiTest {
    private lateinit var server: MockWebServer
    private var token: String? = "signed.token"
    private lateinit var api: BriefReadyApi

    private fun fixture(name: String) = javaClass.classLoader!!.getResource(name)!!.readText()
    private fun json(code: Int, body: String) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

    @Before fun setUp() {
        server = MockWebServer()
        server.start()
        api = BriefReadyApi(baseUrl = { server.url("/") }, token = { token })
    }

    @After fun tearDown() = server.shutdown()

    @Test fun `signs in through Better Auth and keeps the signed token from the header`() = runTest {
        server.enqueue(
            json(200, """{"redirect":false,"token":"raw","user":{"id":"u1","name":"Sam","email":"sam@example.com","emailVerified":true}}""")
                .setHeader("set-auth-token", "raw.signature"),
        )
        token = null
        val signed = api.signIn(" sam@example.com ", "correct horse battery")
        assertEquals("raw.signature", signed.token)
        assertEquals("Sam", signed.user.name)

        val request = server.takeRequest()
        assertEquals("/api/account/auth/sign-in/email", request.path)
        assertNull(request.getHeader("Authorization"))
        assertNull(request.getHeader("Origin"))
        val body = Json.parseToJsonElement(request.body.readUtf8()) as JsonObject
        assertEquals("sam@example.com", body["email"]!!.jsonPrimitive.content)
    }

    @Test fun `wrong password and unverified email get plain messages`() = runTest {
        server.enqueue(json(401, """{"code":"INVALID_EMAIL_OR_PASSWORD","message":"Invalid email or password"}"""))
        val wrong = runCatching { api.signIn("a@b.co", "nope") }.exceptionOrNull() as ApiException
        assertEquals("That email and password don't match an account.", wrong.message)

        server.enqueue(json(403, """{"code":"EMAIL_NOT_VERIFIED","message":"Email not verified"}"""))
        val unverified = runCatching { api.signIn("a@b.co", "nope") }.exceptionOrNull() as ApiException
        assertTrue(unverified.message!!.startsWith("Confirm your email first"))
    }

    @Test fun `a server without bearer support says so instead of signing in half way`() = runTest {
        server.enqueue(json(200, """{"user":{"id":"u1"}}"""))
        val e = runCatching { api.signIn("a@b.co", "x") }.exceptionOrNull() as ApiException
        assertEquals(ApiException.Kind.SERVER, e.kind)
    }

    @Test fun `reads the project list`() = runTest {
        server.enqueue(json(200, fixture("projects-list.json")))
        val list = api.projects()
        assertEquals(1, list.size)
        val p = list[0]
        assertEquals(ProjectStatus.CHANGES_REQUESTED, p.status)
        assertTrue(p.review.hasLink)
        assertEquals("Priya", p.review.reviewerName)
        assertEquals(3, p.review.needsAttention)
        assertEquals(6, p.counts.requirements)
        assertEquals("Bearer signed.token", server.takeRequest().getHeader("Authorization"))
    }

    @Test fun `reads a project after a client check, with answers, decisions and comments`() = runTest {
        server.enqueue(json(200, fixture("project-synced.json")))
        val envelope = api.syncClient("abc-123")
        val p = envelope.project
        val sync = envelope.sync!!
        assertTrue(sync.changed)
        assertEquals(1, sync.answersAdded)
        assertEquals(1, sync.answersConflicting)
        assertTrue(sync.becameChangesRequested)

        assertEquals(ReviewOverall.CHANGES_REQUESTED, p.review.overall)
        assertEquals(listOf(ChangeRequest("req-2", "Contact form", "Only pickup orders, no delivery")), p.review.changeRequests)
        assertEquals(1, p.review.approvedCount)
        assertTrue(p.review.url!!.contains("/review/"))

        val clientAnswered = p.questions.first { it.answeredByClient }
        assertEquals("We'd like it live by 1 December", clientAnswered.answer)
        assertFalse(clientAnswered.isOpen)
        val conflict = p.questions.first { it.clientAnswer != null }
        assertEquals("Mid January", conflict.answer)
        assertEquals("End of February", conflict.clientAnswer)

        assertEquals(ClientDecisionKind.APPROVED, p.requirements.first { it.id == "req-1" }.clientDecision!!.decision)
        assertEquals("Looks good overall", p.comments.single().comment)
        assertFalse(p.isPreview)

        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/api/mobile/projects/abc-123/client-sync", request.path)
    }

    @Test fun `shows an analysis before sign-in as a read-only project`() = runTest {
        server.enqueue(json(200, fixture("analyze.json")))
        token = "should-not-be-sent"
        val view = api.analyzePreview("We run a small bakery and need a website")
        assertTrue(view.isPreview)
        assertEquals(6, view.requirements.size)
        assertEquals(8, view.questions.size)
        assertEquals(view.questions.size, view.counts.openQuestions)
        assertEquals(view.requirements.count { it.status == RequirementStatus.CONFIRMED }, view.counts.confirmed)
        assertEquals("fallback", view.analysisMode)
        assertNull(server.takeRequest().getHeader("Authorization"))
    }

    @Test fun `answer, pick and handled calls send the right bodies`() = runTest {
        repeat(3) { server.enqueue(json(200, fixture("project-synced.json"))) }
        api.answer("p1", "q-1", "  About 3,000 dollars ")
        api.pickAnswer("p1", "q-2", useClient = true)
        api.markHandled("p1", "req-2")

        val a = server.takeRequest()
        assertEquals("/api/mobile/projects/p1/answers", a.path)
        assertEquals("""{"questionId":"q-1","answer":"About 3,000 dollars"}""", a.body.readUtf8())
        assertEquals("""{"questionId":"q-2","use":"client"}""", server.takeRequest().body.readUtf8())
        val h = server.takeRequest()
        assertEquals("/api/mobile/projects/p1/changes-handled", h.path)
        assertEquals("""{"requirementId":"req-2"}""", h.body.readUtf8())
    }

    @Test fun `errors carry the server's own words and a kind`() = runTest {
        server.enqueue(json(401, """{"error":"Sign in to continue."}"""))
        server.enqueue(json(429, """{"error":"Too many analysis requests. Please try again in 40 seconds.","code":"RATE_LIMIT_EXCEEDED"}"""))
        server.enqueue(json(404, """{"error":"Accounts aren't enabled on this server."}"""))
        server.enqueue(MockResponse().setResponseCode(502).setBody("<html>bad gateway</html>"))

        suspend fun failure(block: suspend () -> Unit): ApiException = try {
            block(); fail("expected a failure"); throw IllegalStateException()
        } catch (e: ApiException) { e }

        assertEquals(ApiException.Kind.SIGNED_OUT, failure { api.projects() }.kind)
        val limited = failure { api.createProject("hello there client") }
        assertEquals(ApiException.Kind.RATE_LIMITED, limited.kind)
        assertEquals("Too many analysis requests. Please try again in 40 seconds.", limited.message)
        assertEquals(ApiException.Kind.ACCOUNTS_OFF, failure { api.projects() }.kind)
        val bad = failure { api.projects() }
        assertEquals(ApiException.Kind.SERVER, bad.kind)
        assertEquals("Something went wrong on the server. Try again.", bad.message)
    }

    @Test fun `a server that can't be reached is a network error`() = runTest {
        server.shutdown()
        val e = runCatching { api.projects() }.exceptionOrNull() as ApiException
        assertEquals(ApiException.Kind.NETWORK, e.kind)
    }

    @Test fun `a page that isn't BriefReady is reported, not crashed on`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody("<html>hello</html>"))
        val e = runCatching { api.projects() }.exceptionOrNull() as ApiException
        assertEquals(ApiException.Kind.SERVER, e.kind)
        assertTrue(e.message!!.contains("server address"))
    }

    @Test fun `unknown fields and values from a newer server are tolerated`() {
        val p = BriefReadyApi.json.decodeFromString<ProjectSummary>(
            """{"id":"x","name":"N","status":"archived","brandNewField":{"a":1},"counts":{"requirements":2}}""",
        )
        assertEquals(ProjectStatus.DRAFT, p.status)
        assertEquals(2, p.counts.requirements)
    }
}
