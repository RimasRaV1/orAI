package lt.orai.live

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.*

enum class ClockWeight {
    LIGHT, REGULAR, BOLD;

    companion object {
        fun read(value: String?) = entries.firstOrNull { it.name == value } ?: LIGHT
    }
}

data class DisplayOptions(
    val time: Boolean = true,
    val date: Boolean = true,
    val temperature: Boolean = true,
    val weight: ClockWeight = ClockWeight.LIGHT,
    val tone: TextTone = TextTone.AUTO
) {
    val enabled get() = time || date || temperature
}

enum class WeatherSymbol { SUN, MOON, CLOUD, RAIN, SNOW, STORM, FOG }

data class DialText(
    val time: String?,
    val date: String?,
    val temperature: String?,
    val symbol: WeatherSymbol?
) {
    val empty get() = time == null && date == null && temperature == null
}

private val lithuanian = Locale.forLanguageTag("lt-LT")
private val ltDay = DateTimeFormatter.ofPattern("EEEE, MMMM d 'd.'", lithuanian)
private val enDay = DateTimeFormatter.ofPattern("EEEE, MMMM d", Locale.US)
private val hours = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT)

fun Weather.symbol(day: Boolean) = when {
    code >= 95 -> WeatherSymbol.STORM
    snow > 0 -> WeatherSymbol.SNOW
    rain > 0 -> WeatherSymbol.RAIN
    code in 45..48 -> WeatherSymbol.FOG
    clouds > .35f -> WeatherSymbol.CLOUD
    day -> WeatherSymbol.SUN
    else -> WeatherSymbol.MOON
}

// Time and date always belong to the phone. The weather follows the selected place.
fun dialText(state: State, mode: Mode, now: Long, zone: ZoneId, day: Boolean, compact: Boolean = false): DialText {
    val o = state.display
    val local = Instant.ofEpochMilli(now).atZone(zone)
    val weather = (mode.sample ?: state.weather)?.takeIf {
        o.temperature && (mode != Mode.LIVE || !state.stale(now))
    }
    val date = if (compact) DateTimeFormatter.ofPattern(if(state.lt) "MMMM d 'd.'" else "MMMM d",
        if(state.lt) lithuanian else Locale.US).format(local).replaceFirstChar { it.titlecase() }
        else if (state.lt) ltDay.format(local).replaceFirstChar { it.titlecase(lithuanian) }
        else enDay.format(local)
    val temp = weather?.let {
        val value = if (abs(it.temp) < .05f) 0f else it.temp
        String.format(if (state.lt) lithuanian else Locale.US, "%.1f°", value)
    }
    return DialText(
        if (o.time) hours.format(local) else null,
        date.takeIf { o.date },
        temp,
        weather?.symbol(day)
    )
}

// Sizes are in launcher dp. Reserve line height before scaling the clock.
data class ClockSizes(val date: Float, val time: Float, val temperature: Float)

fun clockSizes(width: Float, height: Float, text: DialText): ClockSizes {
    val hasTime = text.time != null
    val date = if (text.date == null) 0f else min(width / (if(width<210f) 8.5f else 16f), if (hasTime) 18f else 25f)
    val time = if (hasTime) min(width * .36f, 160f) else 0f
    val temp = if (text.temperature == null) 0f else min(width * (if (hasTime) .085f else .16f), 56f)
    val room = height * .75f
    val scale = min(1f,room / max(1f,date+time+temp))
    val dateSize = if(date>0) max(date*scale,min(10f,room*.27f)) else 0f
    val tempSize = if(temp>0) max(temp*scale,min(12f,room*.33f)) else 0f
    return ClockSizes(dateSize,min(time,room-dateSize-tempSize),tempSize)
}

fun upcomingDays(daily: List<DayForecast>, limit: Int = 4): List<DayForecast> {
    if (daily.isEmpty() || limit <= 0) return emptyList()
    return if (daily.size > limit) daily.drop(1).take(limit) else daily.take(limit)
}

fun shortWeekday(isoDate: String, lt: Boolean): String {
    val date = runCatching { java.time.LocalDate.parse(isoDate.take(10)) }.getOrNull() ?: return isoDate.take(3)
    if (lt) {
        return when (date.dayOfWeek) {
            java.time.DayOfWeek.MONDAY -> "Pr"
            java.time.DayOfWeek.TUESDAY -> "An"
            java.time.DayOfWeek.WEDNESDAY -> "Tr"
            java.time.DayOfWeek.THURSDAY -> "Kt"
            java.time.DayOfWeek.FRIDAY -> "Pn"
            java.time.DayOfWeek.SATURDAY -> "Št"
            java.time.DayOfWeek.SUNDAY -> "Sk"
        }
    }
    return date.dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT, Locale.US)
}

fun resolveWidgetExpanded(explicitState: Boolean?, heightDp: Float, hasForecast: Boolean): Boolean {
    if (explicitState != null) return explicitState
    return hasForecast && heightDp >= 185f
}
