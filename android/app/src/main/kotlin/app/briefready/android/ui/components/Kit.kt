package app.briefready.android.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import app.briefready.android.ui.theme.LocalBriefColors
import app.briefready.android.ui.theme.QuoteStyle
import app.briefready.core.Counts
import app.briefready.core.Requirement
import app.briefready.core.RequirementStatus

/**
 * The confirmed / unclear / missing split as one bar, the same proportions the web's summary
 * donut shows. Empty segments take no room.
 */
@Composable
fun ScopeBar(counts: Counts, modifier: Modifier = Modifier, height: Int = 6) {
    val colors = LocalBriefColors.current
    val total = (counts.confirmed + counts.unclear + counts.missing).coerceAtLeast(1)
    val desc = "${counts.confirmed} confirmed, ${counts.unclear} unclear, ${counts.missing} missing"
    Row(
        modifier
            .fillMaxWidth()
            .height(height.dp)
            .clip(RoundedCornerShape(50))
            .background(MaterialTheme.colorScheme.outlineVariant)
            .semantics { contentDescription = desc },
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        listOf(counts.confirmed to colors.confirmed.ink, counts.unclear to colors.unclear.fill, counts.missing to colors.missing.ink)
            .filter { it.first > 0 }
            .forEach { (n, c) -> Box(Modifier.weight(n.toFloat() / total).fillMaxWidth().height(height.dp).background(c)) }
    }
}

/** The three counts as words under the bar, coloured like the marks they stand for. */
@Composable
fun ScopeLegend(counts: Counts, modifier: Modifier = Modifier) {
    val colors = LocalBriefColors.current
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        LegendItem("${counts.confirmed} confirmed", colors.confirmed.ink)
        LegendItem("${counts.unclear} unclear", colors.unclear.ink)
        LegendItem("${counts.missing} missing", colors.missing.ink)
    }
}

@Composable
private fun LegendItem(text: String, color: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(7.dp).background(color, CircleShape))
        Spacer(Modifier.width(6.dp))
        Text(text, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/**
 * The client's message with each quoted requirement marked in highlighter: green where it's
 * confirmed, yellow where it's unclear. This is BriefReady's whole idea in one view.
 */
@Composable
fun MarkedMessage(text: String, requirements: List<Requirement>, modifier: Modifier = Modifier) {
    val colors = LocalBriefColors.current
    val marked: AnnotatedString = buildAnnotatedString {
        append(text)
        val taken = BooleanArray(text.length)
        // Longer quotes first, so a short phrase inside a long one doesn't split its mark.
        requirements
            .filter { it.evidenceVerified && !it.evidence.isNullOrBlank() && it.status != RequirementStatus.MISSING }
            .sortedByDescending { it.evidence!!.length }
            .forEach { req ->
                val quote = req.evidence!!.trim()
                val start = text.indexOf(quote, ignoreCase = true)
                if (start < 0) return@forEach
                val end = start + quote.length
                if ((start until end).any { taken[it] }) return@forEach
                for (i in start until end) taken[i] = true
                addStyle(SpanStyle(background = colors.of(req.status).fill.copy(alpha = 0.75f)), start, end)
            }
    }
    Text(marked, style = QuoteStyle, color = MaterialTheme.colorScheme.onSurface, modifier = modifier)
}

/** One stage in the five-step rail. */
data class Stage(val label: String, val badge: Int = 0, val done: Boolean = false)

/**
 * Request → Review → Questions → Brief → Share, the same order as the web workspace.
 * It is a real sequence, so the steps are numbered; a finished step shows a tick.
 */
@Composable
fun StageRail(stages: List<Stage>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        stages.forEachIndexed { i, stage ->
            val on = i == selected
            val bg by animateColorAsState(if (on) MaterialTheme.colorScheme.onBackground else Color.Transparent, label = "stage-bg")
            val ink by animateColorAsState(if (on) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.onSurfaceVariant, label = "stage-ink")
            Row(
                Modifier
                    .clip(RoundedCornerShape(50))
                    .background(bg)
                    .clickable(role = Role.Tab) { onSelect(i) }
                    .semantics { this.selected = on }
                    .padding(start = 6.dp, end = 10.dp, top = 5.dp, bottom = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier.size(18.dp).background(if (on) ink.copy(alpha = 0.16f) else MaterialTheme.colorScheme.outlineVariant, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(if (stage.done && !on) "✓" else "${i + 1}", style = MaterialTheme.typography.labelSmall, color = ink)
                }
                Spacer(Modifier.width(6.dp))
                Text(stage.label, style = MaterialTheme.typography.labelLarge, color = ink, maxLines = 1)
                if (stage.badge > 0) {
                    Spacer(Modifier.width(6.dp))
                    Box(
                        Modifier.background(LocalBriefColors.current.unclear.fill, RoundedCornerShape(50)).padding(horizontal = 6.dp),
                    ) { Text("${stage.badge}", style = MaterialTheme.typography.labelSmall, color = LocalBriefColors.current.unclear.ink) }
                }
            }
        }
    }
}

/** A section heading with an optional action on the right. Sentence case, no eyebrow. */
@Composable
fun SectionHeader(title: String, modifier: Modifier = Modifier, detail: String? = null, action: (@Composable () -> Unit)? = null) {
    Row(modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.Bottom) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleLarge)
            if (detail != null) Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        action?.invoke()
    }
}

/**
 * A list row with a coloured edge for its status. Rows sit on one sheet separated by rules,
 * instead of every item being its own card.
 */
@Composable
fun MarkRow(edge: Color, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, content: @Composable () -> Unit) {
    Row(
        modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(vertical = 11.dp),
    ) {
        Box(Modifier.width(3.dp).height(36.dp).background(edge, RoundedCornerShape(2.dp)))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) { content() }
    }
}

/** The paper sheet that groups related rows. */
@Composable
fun Sheet(modifier: Modifier = Modifier, padded: Boolean = true, content: @Composable () -> Unit) {
    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(if (padded) Modifier.padding(horizontal = 16.dp, vertical = 6.dp) else Modifier) { content() }
    }
}

@Composable
fun RowDivider() = HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant, thickness = 1.dp)

/** A big figure with its label underneath, for the proposal total and similar single facts. */
@Composable
fun Figure(value: String, label: String, modifier: Modifier = Modifier, align: TextAlign = TextAlign.Start) {
    Column(modifier) {
        Text(value, style = MaterialTheme.typography.headlineMedium, textAlign = align, modifier = Modifier.widthIn(min = 0.dp))
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = align)
    }
}

/** Highlighter-style label for a requirement's status: the word sits on its own mark. */
@Composable
fun Marked(text: String, status: RequirementStatus, modifier: Modifier = Modifier) {
    val c = LocalBriefColors.current.of(status)
    Text(
        buildAnnotatedString { withStyle(SpanStyle(background = c.fill)) { append(" $text ") } },
        style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
        color = c.ink,
        modifier = modifier,
    )
}

/** Animated 0–1 progress as a thin line, for "3 of 8 answered" kinds of facts. */
@Composable
fun ProgressLine(fraction: Float, modifier: Modifier = Modifier, color: Color = MaterialTheme.colorScheme.primary) {
    val f by animateFloatAsState(fraction.coerceIn(0f, 1f), label = "progress")
    Box(modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(50)).background(MaterialTheme.colorScheme.outlineVariant)) {
        Box(Modifier.fillMaxWidth(f).height(4.dp).background(color))
    }
}
