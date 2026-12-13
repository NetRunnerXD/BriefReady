package app.briefready.android.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import app.briefready.core.RequirementStatus

// The web app's palette (src/app/globals.css), so the phone and the browser look like one product.
private val Light = lightColorScheme(
    primary = Color(0xFF2440A8),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE4E9F8),
    onPrimaryContainer = Color(0xFF1B3289),
    secondary = Color(0xFF555B6A),
    background = Color(0xFFF4F5F2),
    onBackground = Color(0xFF1A1F2B),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF1A1F2B),
    surfaceVariant = Color(0xFFECEEE9),
    onSurfaceVariant = Color(0xFF555B6A),
    surfaceContainer = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFFFFFFF),
    surfaceContainerHigh = Color(0xFFECEEE9),
    outline = Color(0xFFB9BDB4),
    outlineVariant = Color(0xFFD8DBD4),
    error = Color(0xFFA3321B),
    errorContainer = Color(0xFFFBEBE6),
    onErrorContainer = Color(0xFFA3321B),
)

private val Dark = darkColorScheme(
    primary = Color(0xFF8AA0F2),
    onPrimary = Color(0xFF11162A),
    primaryContainer = Color(0xFF232B45),
    onPrimaryContainer = Color(0xFFA5B6F6),
    secondary = Color(0xFFA0A6B1),
    background = Color(0xFF14171D),
    onBackground = Color(0xFFE7E9E3),
    surface = Color(0xFF1C2028),
    onSurface = Color(0xFFE7E9E3),
    surfaceVariant = Color(0xFF181B22),
    onSurfaceVariant = Color(0xFFA0A6B1),
    surfaceContainer = Color(0xFF1C2028),
    surfaceContainerLow = Color(0xFF1C2028),
    surfaceContainerHigh = Color(0xFF232833),
    outline = Color(0xFF3D4350),
    outlineVariant = Color(0xFF2C313B),
    error = Color(0xFFF39A84),
    errorContainer = Color(0xFF3A231E),
    onErrorContainer = Color(0xFFF39A84),
)

/** Confirmed / unclear / missing colours, the same three the web uses everywhere. */
@Immutable
data class StatusColors(val fill: Color, val ink: Color, val wash: Color)

@Immutable
data class BriefColors(val confirmed: StatusColors, val unclear: StatusColors, val missing: StatusColors) {
    fun of(status: RequirementStatus) = when (status) {
        RequirementStatus.CONFIRMED -> confirmed
        RequirementStatus.UNCLEAR -> unclear
        RequirementStatus.MISSING -> missing
    }
}

private val LightBrief = BriefColors(
    confirmed = StatusColors(Color(0xFFBFE8CB), Color(0xFF1D6B3F), Color(0xFFEAF6EE)),
    unclear = StatusColors(Color(0xFFF6E27C), Color(0xFF6E5400), Color(0xFFFBF5D6)),
    missing = StatusColors(Color(0xFFF5BBAE), Color(0xFFA3321B), Color(0xFFFBEBE6)),
)

private val DarkBrief = BriefColors(
    confirmed = StatusColors(Color(0x5C60C887), Color(0xFF86DBA6), Color(0x1A60C887)),
    unclear = StatusColors(Color(0x57E9CF5A), Color(0xFFECD46A), Color(0x1AE9CF5A)),
    missing = StatusColors(Color(0x5CF08A72), Color(0xFFF39A84), Color(0x1AF08A72)),
)

val LocalBriefColors = staticCompositionLocalOf { LightBrief }

/*
 * Type: the web pairs Newsreader (the client's words, headings) with Instrument Sans (the interface).
 * Until those files are bundled, the phone's own serif and sans take the same two roles.
 */
val Serif: FontFamily = FontFamily.Serif
val Sans: FontFamily = FontFamily.SansSerif

private fun serif(size: Int, line: Int, weight: FontWeight = FontWeight.Normal, tracking: Double = -0.01) =
    TextStyle(fontFamily = Serif, fontWeight = weight, fontSize = size.sp, lineHeight = line.sp, letterSpacing = tracking.em)

private fun sans(size: Int, line: Int, weight: FontWeight = FontWeight.Normal, tracking: Double = 0.0) =
    TextStyle(fontFamily = Sans, fontWeight = weight, fontSize = size.sp, lineHeight = line.sp, letterSpacing = tracking.em)

private val BriefTypography = Typography(
    displaySmall = serif(34, 40, FontWeight.Medium, -0.02),
    headlineLarge = serif(30, 36, FontWeight.Medium, -0.02),
    headlineMedium = serif(26, 32, FontWeight.Medium, -0.015),
    headlineSmall = serif(21, 27, FontWeight.Medium),
    titleLarge = serif(19, 25, FontWeight.Medium),
    titleMedium = sans(15, 21, FontWeight.SemiBold),
    titleSmall = sans(14, 19, FontWeight.SemiBold),
    bodyLarge = sans(15, 23),
    bodyMedium = sans(14, 20),
    bodySmall = sans(12, 17),
    labelLarge = sans(14, 20, FontWeight.Medium),
    labelMedium = sans(12, 16, FontWeight.Medium),
    labelSmall = sans(11, 15, FontWeight.Medium, 0.01),
)

/** The client's own words: serif, a little roomier than the interface text. */
val QuoteStyle = serif(16, 25, tracking = 0.0)

// Small controls are tight, containers softer, sheets softest: the radius says what kind of thing it is.
private val BriefShapes = Shapes(
    extraSmall = RoundedCornerShape(4.dp),
    small = RoundedCornerShape(6.dp),
    medium = RoundedCornerShape(10.dp),
    large = RoundedCornerShape(16.dp),
    extraLarge = RoundedCornerShape(24.dp),
)

@Composable
fun BriefReadyTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    androidx.compose.runtime.CompositionLocalProvider(LocalBriefColors provides if (dark) DarkBrief else LightBrief) {
        MaterialTheme(colorScheme = if (dark) Dark else Light, typography = BriefTypography, shapes = BriefShapes, content = content)
    }
}
