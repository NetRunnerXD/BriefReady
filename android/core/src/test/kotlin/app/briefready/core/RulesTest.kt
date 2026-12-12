package app.briefready.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

class RequestTextTest {
    @Test fun `mail subject becomes the first line unless the body already starts with it`() {
        assertEquals("Bakery website\n\nHi, we need a site.", RequestText.fromShare("Bakery website", "Hi, we need a site."))
        assertEquals("Bakery website: we need a site.", RequestText.fromShare("Bakery website", "Bakery website: we need a site."))
        assertEquals("Only a body", RequestText.fromShare(null, "  Only a body \r\n"))
        assertEquals("Only a subject", RequestText.fromShare("Only a subject", "   "))
        assertNull(RequestText.fromShare("  ", null))
    }

    @Test fun `line endings and blank runs are tidied`() {
        assertEquals("a\n\nb\nc", RequestText.normalize("a  \r\n\r\n\r\n\r\nb\rc   "))
    }

    @Test fun `very long shared text is cut to the limit and reported`() {
        val long = "x".repeat(RequestText.MAX_LENGTH + 50)
        assertEquals(RequestText.MAX_LENGTH, RequestText.fromShare(null, long)!!.length)
        assertTrue(RequestText.wasTrimmed(null, long))
        assertFalse(RequestText.wasTrimmed("Subject", "short"))
    }

    @Test fun `problems are explained in plain words`() {
        assertEquals("Paste or share the client's message first.", RequestText.problem("   "))
        assertTrue(RequestText.problem("too short")!!.startsWith("That's too short"))
        assertNull(RequestText.problem("We need a bakery website with a menu."))
        assertTrue(RequestText.problem("y".repeat(15_001))!!.contains("15,001"))
    }
}

class ServerAddressTest {
    private fun ok(input: String) = (ServerAddress.parse(input) as ServerAddress.Result.Ok).url.toString()

    @Test fun `adds https and keeps only the origin`() {
        assertEquals("https://brief-ready-sooty.vercel.app/", ok("brief-ready-sooty.vercel.app"))
        assertEquals("https://example.com/", ok("https://example.com/workspace?x=1#y"))
    }

    @Test fun `plain http only for the emulator and localhost`() {
        assertEquals("http://10.0.2.2:3000/", ok("10.0.2.2:3000"))
        assertEquals("http://localhost:3000/", ok("http://localhost:3000"))
        assertTrue(ServerAddress.parse("http://example.com") is ServerAddress.Result.Invalid)
        assertTrue(ServerAddress.parse("") is ServerAddress.Result.Invalid)
        assertTrue(ServerAddress.parse("not a url at all ::") is ServerAddress.Result.Invalid)
    }
}

class ClientActivityTest {
    @Test fun `describes what the client did`() {
        val sync = SyncInfo(linkStatus = "active", changed = true, answersAdded = 2, answersConflicting = 1, newChangeRequests = 2, becameChangesRequested = true, newComments = 1)
        assertEquals("Priya asked for changes on 2 items, answered 3 questions and left 1 comment.", ClientActivity.describe(sync, "Priya"))
        assertEquals("Your client approved the brief.", ClientActivity.describe(SyncInfo(changed = true, becameApproved = true), " "))
        assertEquals("Your client asked for changes.", ClientActivity.describe(SyncInfo(changed = true, becameChangesRequested = true), null))
        assertEquals("Sam updated the review.", ClientActivity.describe(SyncInfo(changed = true), "Sam"))
        assertNull(ClientActivity.describe(SyncInfo(changed = false, answersAdded = 3), "Sam"))
    }

    @Test fun `conflict line`() {
        assertEquals("1 answer from the client differs from yours. Pick which to keep in Questions.", ClientActivity.conflictLine(SyncInfo(answersConflicting = 1)))
        assertNull(ClientActivity.conflictLine(SyncInfo()))
    }
}

class WhenTest {
    private val zone = ZoneId.of("Asia/Kolkata")
    private val now = Instant.parse("2026-12-11T12:00:00Z") // 17:30 in Kolkata

    @Test fun `relative times`() {
        fun r(iso: String) = When.relative(iso, now, zone, Locale.UK)
        assertEquals("just now", r("2026-12-11T11:59:30Z"))
        assertEquals("12 min ago", r("2026-12-11T11:48:00Z"))
        assertEquals("3 h ago", r("2026-12-11T09:00:00Z"))
        assertEquals("yesterday", r("2026-12-10T09:00:00Z"))
        assertEquals("2 Dec", r("2026-12-02T09:00:00Z"))
        assertEquals("2 Dec 2025", r("2025-12-02T09:00:00Z"))
        assertEquals("", r("not a date"))
        assertEquals("18 Dec 2026", When.date("2026-12-18T12:00:00Z", zone, Locale.UK))
    }
}
