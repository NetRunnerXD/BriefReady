package app.briefready.core

/** Rules for the client message the user pastes or shares in. Same limits as the web (src/lib/schemas/analysis.ts). */
object RequestText {
    const val MIN_LENGTH = 10
    const val MAX_LENGTH = 15_000

    /**
     * Builds the request text from what another app shared. Mail apps put the subject in
     * EXTRA_SUBJECT and the body in EXTRA_TEXT; the subject often carries the project name,
     * so it is kept as the first line unless the body already starts with it.
     */
    fun fromShare(subject: String?, text: String?): String? {
        val body = normalize(text.orEmpty())
        val title = normalize(subject.orEmpty()).lineSequence().firstOrNull().orEmpty().trim()
        val combined = when {
            title.isEmpty() -> body
            body.isEmpty() -> title
            body.startsWith(title, ignoreCase = true) -> body
            else -> "$title\n\n$body"
        }
        return combined.ifBlank { null }?.let { if (it.length > MAX_LENGTH) it.take(MAX_LENGTH) else it }
    }

    /** Line endings unified, trailing spaces dropped, runs of blank lines kept to one. */
    fun normalize(text: String): String =
        text.replace("\r\n", "\n").replace('\r', '\n')
            .lines()
            .joinToString("\n") { it.trimEnd() }
            .replace(Regex("\n{3,}"), "\n\n")
            .trim()

    /** A message for the user when the text can't be analyzed yet, or null when it can. */
    fun problem(text: String): String? {
        val trimmed = text.trim()
        return when {
            trimmed.isEmpty() -> "Paste or share the client's message first."
            trimmed.length < MIN_LENGTH -> "That's too short to analyze. Paste the client's whole message."
            trimmed.length > MAX_LENGTH -> "That's ${"%,d".format(trimmed.length)} characters. Keep it under ${"%,d".format(MAX_LENGTH)}."
            else -> null
        }
    }

    /** Whether text the user shared in was cut to fit. */
    fun wasTrimmed(subject: String?, text: String?): Boolean =
        normalize(subject.orEmpty()).length + normalize(text.orEmpty()).length > MAX_LENGTH
}
