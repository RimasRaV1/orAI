package lt.orai.live

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.abs

class ParallaxAndWidgetTest {
    @Test
    fun parallaxCentersOnInitialPostureAndRespondsSmoothly() {
        val smoother = ParallaxSmoother()
        // First sample sets neutral posture at typical 45-degree holding angle
        smoother.updateAngles(0.0f, 0.8f)
        assertEquals(0f, smoother.x, 0.0001f)
        assertEquals(0f, smoother.y, 0.0001f)

        // Tilt phone 18 degrees to the right (~0.31 rad)
        repeat(15) { smoother.updateAngles(0.31f, 0.8f) }
        assertTrue("Expected positive horizontal parallax, got ${smoother.x}", smoother.x > 0.35f)
        assertTrue("Expected clamped parallax <= 1.0", smoother.x <= 1f)
        assertTrue("Expected near-zero vertical drift, got ${smoother.y}", abs(smoother.y) < 0.05f)

        // Extreme tilt stays strictly within [-1, 1]
        repeat(30) { smoother.updateAngles(2.5f, -2.5f) }
        assertTrue(smoother.x in -1f..1f)
        assertTrue(smoother.y in -1f..1f)

        smoother.reset()
        assertEquals(0f, smoother.x, 0.0001f)
        assertEquals(0f, smoother.y, 0.0001f)
    }

    @Test
    fun parallaxAngleWrapHandlesPiBoundary() {
        val pi = Math.PI.toFloat()
        val delta = ParallaxSmoother.wrapDelta(-pi + 0.05f - (pi - 0.05f))
        assertEquals(0.10f, delta, 0.001f)
    }

    @Test
    fun dailyForecastRoundTripAndUpcomingSlice() {
        val days = listOf(
            DayForecast("2026-06-01", 0, 22.4f, 11.2f),
            DayForecast("2026-06-02", 3, 19.8f, 10.5f),
            DayForecast("2026-06-03", 61, 15.1f, 9.0f),
            DayForecast("2026-06-04", 95, 17.6f, 11.4f),
            DayForecast("2026-06-05", 73, 1.2f, -3.5f)
        )
        val encoded = encodeDailyForecast(days)
        val decoded = decodeDailyForecast(encoded)
        assertEquals(days, decoded)

        // With 5 days available, upcomingDays(4) shows tomorrow + 3 following days
        val upcoming = upcomingDays(decoded, 4)
        assertEquals(4, upcoming.size)
        assertEquals("2026-06-02", upcoming[0].date)
        assertEquals(WeatherSymbol.CLOUD, upcoming[0].symbol())
        assertEquals(WeatherSymbol.RAIN, upcoming[1].symbol())
        assertEquals(WeatherSymbol.STORM, upcoming[2].symbol())
        assertEquals(WeatherSymbol.SNOW, upcoming[3].symbol())
    }

    @Test
    fun weekdayShortLabelsSupportLithuanianAndEnglish() {
        // 2026-06-01 is a Monday
        assertEquals("Pr", shortWeekday("2026-06-01", lt = true))
        assertEquals("Mon", shortWeekday("2026-06-01", lt = false))
        // 2026-06-07 is a Sunday
        assertEquals("Sk", shortWeekday("2026-06-07", lt = true))
        assertEquals("Sun", shortWeekday("2026-06-07", lt = false))
    }

    @Test
    fun widgetExpandResolutionRespectsUserToggleAndHeight() {
        assertFalse(resolveWidgetExpanded(explicitState = null, heightDp = 120f, hasForecast = true))
        assertTrue(resolveWidgetExpanded(explicitState = null, heightDp = 210f, hasForecast = true))
        assertFalse(resolveWidgetExpanded(explicitState = null, heightDp = 210f, hasForecast = false))
        assertTrue(resolveWidgetExpanded(explicitState = true, heightDp = 120f, hasForecast = true))
        assertFalse(resolveWidgetExpanded(explicitState = false, heightDp = 260f, hasForecast = true))
    }
}
