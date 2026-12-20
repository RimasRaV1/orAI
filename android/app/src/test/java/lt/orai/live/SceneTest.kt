package lt.orai.live

import java.time.Instant
import org.junit.Assert.*
import org.junit.Test

class SceneTest {
    private val t=Instant.parse("2026-06-21T10:00:00Z").toEpochMilli()
    private val fair=Weather(19f,0,.03f,8f,0f,0f,0f,t)

    @Test fun clear() { assertEquals("Giedra",fair.label(true)); assertEquals(0f,fair.rain,0f) }
    @Test fun snowWithoutRain() {
        val w=fair.copy(code=73,snowfall=.31f,precipitation=1.2f)
        assertTrue(w.snow>0); assertEquals(0f,w.rain,0f); assertEquals("Snow",w.label(false))
    }
    @Test fun rainLimits() {
        assertTrue(fair.copy(code=51).rain>0)
        assertEquals(1f,fair.copy(code=95,precipitation=30f).rain,0f)
    }
    @Test fun snowPackSurvives() {
        val w=fair.copy(depth=.08f)
        assertTrue(w.pack>.8f); assertEquals(0f,w.snow,0f)
    }
    @Test fun fog() { assertEquals("Rūkas",fair.copy(code=45,clouds=1f).label(true)) }
    @Test fun skyByPosition() {
        assertEquals(1f,sky(Place(),t,Mode.LIVE).day,0f)
        assertEquals(0f,sky(Place("Other",0.0,-150.0),t,Mode.LIVE).day,0f)
    }
    @Test fun hemispheres() {
        assertEquals(2,sky(Place(),t,Mode.LIVE).season)
        assertEquals(0,sky(Place("Sydney",-33.86,151.2),t,Mode.LIVE).season)
    }
    @Test fun modes() {
        assertNull(Mode.LIVE.sample)
        assertEquals(4,Mode.entries.count { it.sample!=null })
        assertEquals(0f,sky(Place(),t,Mode.NIGHT).day,0f)
    }
    @Test fun paused() { assertNull(delayMs(false,false,false)); assertNull(delayMs(false,true,true)) }
    @Test fun limited() {
        assertEquals(42L,delayMs(true,false,false))
        assertEquals(100L,delayMs(true,false,true))
        assertEquals(200L,delayMs(true,true,false))
    }
    @Test fun cache() {
        assertTrue(State().stale(t))
        val s=State(weather=fair)
        assertFalse(s.stale(t+900000)); assertTrue(s.stale(t+3600001)); assertTrue(s.stale(t-42))
    }
}
