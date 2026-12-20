package lt.orai.live

import kotlin.math.*
import java.time.*

data class Place(val name: String = "Šiauliai", val lat: Double = 55.9349, val lon: Double = 23.3137, val region: String = "")
data class Weather(val temp: Float, val code: Int, val clouds: Float, val wind: Float,
                   val precipitation: Float, val snowfall: Float, val depth: Float, val updated: Long) {
    val snow get() = if (snowfall > 0 || code in 71..77 || code in 85..86)
        (.24f + snowfall * 2.8f + precipitation * .28f).coerceAtMost(1f) else 0f
    val rain get() = if (snow > 0) 0f else if (precipitation > 0 || code in 51..67 || code in 80..82 || code >= 95)
        (.14f + sqrt(precipitation.coerceAtLeast(0f)) * .72f + if(code>=95) .32f else 0f).coerceAtMost(1f) else 0f
    val pack get() = (depth * 12f + snow * .24f).coerceIn(0f,1f)
    fun label(lt: Boolean) = when {
        code >= 95 -> if(lt) "Perkūnija" else "Thunderstorm"
        snow > 0 -> if(lt) "Sninga" else "Snow"
        rain > 0 -> if(lt) "Lyja" else "Rain"
        code in 45..48 -> if(lt) "Rūkas" else "Fog"
        clouds > .84f -> if(lt) "Apsiniaukę" else "Overcast"
        clouds > .2f -> if(lt) "Debesuota" else "Partly cloudy"
        else -> if(lt) "Giedra" else "Clear"
    }
}

enum class Mode(val ltName: String, val enName: String, val sample: Weather?, val elevation: Double) {
    LIVE("Dabar","Live",null,0.0),
    SUNSET("Saulėlydis","Sunset", Weather(17f,1,.23f,6f,0f,0f,0f,0),5.2),
    RAIN("Lietus","Rain", Weather(9f,63,.89f,22f,1.4f,0f,0f,0),27.0),
    SNOW("Sniegas","Snow", Weather(-3f,73,.67f,9f,.6f,.24f,.1f,0),21.0),
    NIGHT("Naktis","Night", Weather(11f,0,.03f,5f,0f,0f,0f,0),-24.0)
}

data class DayForecast(
    val date: String,
    val code: Int,
    val tempMax: Float,
    val tempMin: Float
) {
    fun symbol(): WeatherSymbol = when {
        code >= 95 -> WeatherSymbol.STORM
        code in 71..77 || code in 85..86 -> WeatherSymbol.SNOW
        code in 51..67 || code in 80..82 -> WeatherSymbol.RAIN
        code in 45..48 -> WeatherSymbol.FOG
        code in 2..3 -> WeatherSymbol.CLOUD
        else -> WeatherSymbol.SUN
    }
}

data class State(val place: Place = Place(), val weather: Weather? = null, val lt: Boolean = false,
                 val eco: Boolean = false, val loading: Boolean = false, val error: Boolean = false,
                 val display: DisplayOptions = DisplayOptions(),
                 val parallax: Boolean = true,
                 val daily: List<DayForecast> = emptyList(),
                 val soundPlaying: Boolean = false) {
    fun tr(ltText:String, enText:String) = if(lt) ltText else enText
    fun stale(now:Long) = weather == null || now - weather.updated !in 0L..3600000L
}
data class Sky(val day:Float, val height:Float, val x:Float, val phase:Float, val moonX:Float, val moonY:Float, val season:Int)

fun sky(place:Place, time:Long, mode:Mode):Sky {
    val d = time / 86400000.0 - 10957.5
    val rad = PI/180
    val m = (357.529 + .98560028*d)*rad
    val lon = (280.459 + .98564736*d + 1.915*sin(m) + .02*sin(2*m))*rad
    val ob = 23.439*rad
    val lat = place.lat*rad
    fun angle(l:Double) = (280.46 + 360.98564737*d + place.lon)*rad - atan2(cos(ob)*sin(l),cos(l))
    fun altitude(l:Double):Double {
        val dec = asin(sin(ob)*sin(l))
        return asin((sin(lat)*sin(dec)+cos(lat)*cos(dec)*cos(angle(l))).coerceIn(-1.0,1.0))/rad
    }
    val live = mode == Mode.LIVE
    val elevation = if(live) altitude(lon) else mode.elevation
    val a = ((elevation+10)/16).coerceIn(0.0,1.0)
    val phase = if(live) ((d-5.26)/29.53059).mod(1.0) else .38
    val moon = lon+phase*2*PI
    val month = Instant.ofEpochMilli(time).atZone(ZoneOffset.UTC).monthValue
    val season = if(live) ((month%12)/3 + if(place.lat<0) 2 else 0)%4 else if(mode==Mode.SNOW) 0 else 2
    return Sky((a*a*(3-2*a)).toFloat(),(elevation*.0159).coerceAtMost(.565).toFloat(),
        if(live) .65f+.17f*sin(angle(lon)).toFloat() else .73f,phase.toFloat(),
        .2f+.068f*sin(angle(moon)).toFloat(),if(live) (altitude(moon)*.0135).coerceIn(-.13,.568).toFloat() else .37f,season)
}

fun delayMs(visible:Boolean, saver:Boolean, eco:Boolean):Long? = when {
    !visible -> null
    saver -> 200L
    eco -> 100L
    else -> 42L
}
