package lt.orai.live

import java.time.*
import kotlin.math.*
import org.junit.Assert.*
import org.junit.Test

class DialTest {
    private val zone = ZoneId.of("Europe/Vilnius")
    private val t = Instant.parse("2026-12-17T15:43:59.999Z").toEpochMilli()
    private val weather = Weather(4.3f,3,1f,18f,0f,0f,0f,t)
    private val s = State(weather=weather,lt=true)
    private fun text(state: State=s, ms:Long=t, tz:ZoneId=zone, mode:Mode=Mode.LIVE) =
        dialText(state,mode,ms,tz,false)

    @Test fun defaultsForUpgrade() {
        assertTrue(s.display.time && s.display.date && s.display.temperature)
        assertEquals(ClockWeight.LIGHT,ClockWeight.read(null))
        assertEquals(ClockWeight.LIGHT,ClockWeight.read("unknown"))
        for(position in ClockWeight.entries) assertEquals(position,ClockWeight.read(position.name))
    }

    @Test fun localCalendarAndDecimal() {
        val lt=text()
        assertEquals("17:43",lt.time)
        assertEquals("Ketvirtadienis, gruodžio 17 d.",lt.date)
        assertEquals("4,3°",lt.temperature)
        assertEquals(WeatherSymbol.CLOUD,lt.symbol)
        val us=text(s.copy(lt=false))
        assertEquals("Thursday, December 17",us.date)
        assertEquals("4.3°",us.temperature)
    }

    @Test fun minuteAndLocalMidnight() {
        assertEquals("17:44",text(ms=t+1).time)
        val midnight=Instant.parse("2026-12-17T22:00:00Z").toEpochMilli()
        assertEquals("23:59", text(ms=midnight-1).time)
        assertEquals("00:00", text(ms=midnight).time)
        assertEquals("Penktadienis, gruodžio 18 d.",text(ms=midnight).date)
    }

    @Test fun phoneTimeDoesNotFollowCity() {
        assertEquals(text().time, text(s.copy(place=Place("Tokyo",35.68,139.65))).time)
        assertEquals("00:43", text(tz=ZoneId.of("Asia/Tokyo")).time)
        assertEquals("Penktadienis, gruodžio 18 d.",text(tz=ZoneId.of("Asia/Tokyo")).date)
    }

    @Test fun summerTimeBoundary() {
        val change=Instant.parse("2026-03-29T01:00:00Z").toEpochMilli()
        assertEquals("02:59",text(ms=change-1).time)
        assertEquals("04:00",text(ms=change).time)
    }

    @Test fun missingWeatherDoesNotInventTemperature() {
        assertNull(text(s.copy(weather=null)).temperature)
        val stale=text(ms=t+3600001L)
        assertNull(stale.symbol)
        assertNull(stale.temperature)
        assertNotNull(stale.time)
        assertNotNull(stale.date)
        assertTrue(text(s.copy(weather=null,display=DisplayOptions(false,false,true))).empty)
    }

    @Test fun samplesHaveTheirOwnIcons() {
        assertEquals(WeatherSymbol.RAIN,text(mode=Mode.RAIN).symbol)
        assertEquals(WeatherSymbol.SNOW,text(mode=Mode.SNOW).symbol)
        assertEquals(WeatherSymbol.MOON,text(mode=Mode.NIGHT).symbol)
        assertEquals("-3,0°",text(mode=Mode.SNOW).temperature)
        assertEquals("0,0°",text(s.copy(weather=weather.copy(temp=-.01f))).temperature)
        assertEquals(WeatherSymbol.SUN,weather.copy(clouds=0f).symbol(true))
    }

    @Test fun everyCombinationAtMultipleSizes() {
        for(mask in 0..7) {
            val o=DisplayOptions(mask and 1 != 0,mask and 2 != 0,mask and 4 != 0)
            val label=text(s.copy(display=o))
            assertEquals(!o.enabled,label.empty)
            assertEquals(o.time,label.time!=null)
            assertEquals(o.date,label.date!=null)
            assertEquals(o.temperature,label.temperature!=null)
            assertEquals(o.temperature,label.symbol!=null)
            for ((w,h) in listOf(110f to 48f, 240f to 100f, 320f to 180f, 500f to 280f)) {
                val sizes = clockSizes(w,h,label)
                assertEquals(o.time,sizes.time>0)
                assertEquals(o.date,sizes.date>0)
                assertEquals(o.temperature,sizes.temperature>0)
                assertTrue((sizes.time+sizes.date+sizes.temperature)*1.28f <= h)
                assertTrue(sizes.time*2.7f <= w)
            }
        }
    }

    @Test fun clockGrowsWithSpaceAndHiddenRows() {
        val small=clockSizes(240f,120f,text())
        assertTrue(clockSizes(360f,210f,text()).time>small.time)
        assertTrue(clockSizes(240f,120f,text().copy(date=null,temperature=null)).time>small.time)
    }

    @Test fun smallWidgetRetainsLegibleSupportingRows() {
        val compact=dialText(s,Mode.LIVE,t,zone,false,compact=true)
        assertEquals("Gruodžio 17 d.",compact.date)
        val sizes=clockSizes(110f,52f,compact)
        assertTrue(sizes.date>=10f && sizes.temperature>=12f && sizes.time>=16f)
    }
}
