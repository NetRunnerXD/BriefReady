package app.briefready.core

import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Locale

/** Words for what the client did on the review link, for notifications and the Client tab. */
object ClientActivity {

    /**
     * One line saying what's new from the client after a check, or null when nothing is.
     * Example: "Priya asked for changes on 2 items and answered 3 questions."
     */
    fun describe(sync: SyncInfo, reviewerName: String?): String? {
        if (!sync.changed) return null
        val who = reviewerName?.trim()?.takeIf { it.isNotEmpty() } ?: "Your client"
        val parts = buildList {
            if (sync.becameApproved) add("approved the brief")
            if (sync.becameChangesRequested && sync.newChangeRequests == 0) add("asked for changes")
            if (sync.newChangeRequests > 0) add("asked for changes on ${plural(sync.newChangeRequests, "item")}")
            val answered = sync.answersAdded + sync.answersConflicting
            if (answered > 0) add("answered ${plural(answered, "question")}")
            if (sync.newComments > 0) add("left ${plural(sync.newComments, "comment")}")
        }
        if (parts.isEmpty()) return "$who updated the review."
        return "$who ${joinWithAnd(parts)}."
    }

    /** A short line for a client answer that differs from the user's own. */
    fun conflictLine(sync: SyncInfo): String? =
        if (sync.answersConflicting > 0) {
            "${plural(sync.answersConflicting, "answer")} from the client ${if (sync.answersConflicting == 1) "differs" else "differ"} from yours. Pick which to keep in Questions."
        } else null

    fun plural(n: Int, word: String): String = if (n == 1) "1 $word" else "$n ${word}s"

    private fun joinWithAnd(parts: List<String>): String = when (parts.size) {
        1 -> parts[0]
        2 -> "${parts[0]} and ${parts[1]}"
        else -> parts.dropLast(1).joinToString(", ") + " and " + parts.last()
    }
}

/** Dates from the server (ISO-8601, UTC) as people say them. */
object When {
    fun parse(iso: String?): Instant? = try {
        if (iso.isNullOrBlank()) null else Instant.parse(iso)
    } catch (e: DateTimeParseException) {
        null
    }

    /** "just now", "5 min ago", "3 h ago", "yesterday", or a date such as "12 Dec". */
    fun relative(iso: String?, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String {
        val then = parse(iso) ?: return ""
        val ago = Duration.between(then, now)
        return when {
            ago.isNegative || ago.toMinutes() < 1 -> "just now"
            ago.toMinutes() < 60 -> "${ago.toMinutes()} min ago"
            ago.toHours() < 24 && sameDay(then, now, zone) -> "${ago.toHours()} h ago"
            sameDay(then.plus(Duration.ofDays(1)), now, zone) -> "yesterday"
            then.atZone(zone).year == now.atZone(zone).year ->
                DateTimeFormatter.ofPattern("d MMM", locale).format(then.atZone(zone))
            else -> DateTimeFormatter.ofPattern("d MMM yyyy", locale).format(then.atZone(zone))
        }
    }

    /** A plain date such as "18 Dec 2026", for dates in the future like a link's expiry. */
    fun date(iso: String?, zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String {
        val then = parse(iso) ?: return ""
        return DateTimeFormatter.ofPattern("d MMM yyyy", locale).format(then.atZone(zone))
    }

    private fun sameDay(a: Instant, b: Instant, zone: ZoneId) = a.atZone(zone).toLocalDate().isEqual(b.atZone(zone).toLocalDate())
}
