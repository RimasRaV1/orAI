package lt.orai.live

import android.annotation.SuppressLint
import android.app.Application
import android.app.PendingIntent
import android.app.WallpaperManager
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.*
import android.graphics.Color
import android.location.*
import android.os.Build
import android.os.CancellationSignal
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.core.location.LocationManagerCompat
import java.net.*
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale
import kotlin.coroutines.resume
import kotlin.math.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import org.json.JSONObject

private suspend fun json(url:String) = withContext(Dispatchers.IO) {
    val c = URL(url).openConnection() as HttpURLConnection
    try {
        c.connectTimeout=7000
        c.readTimeout=8000
        c.instanceFollowRedirects=false
        require(c.responseCode == 200)
        c.inputStream.bufferedReader().use { JSONObject(it.readText()) }
    } finally { c.disconnect() }
}

suspend fun findCities(term:String, lt:Boolean): List<Place> {
    val query=URLEncoder.encode(term.trim(),"UTF-8")
    val lang=if(lt) "lt" else "en"
    val hits=json("https://geocoding-api.open-meteo.com/v1/search?name=$query&count=7&language=$lang")
        .optJSONArray("results") ?: return emptyList()
    return List(hits.length()) {
        val x=hits.getJSONObject(it)
        Place(x.getString("name"), x.getDouble("latitude"), x.getDouble("longitude"),
            listOf(x.optString("admin1"),x.optString("country")).filter(String::isNotBlank).joinToString(", "))
    }
}

@SuppressLint("MissingPermission")
suspend fun locate(ctx:Context):Place? = withTimeoutOrNull(16000) {
    val lm=ctx.getSystemService(LocationManager::class.java)
    val providers=listOf(LocationManager.NETWORK_PROVIDER,LocationManager.GPS_PROVIDER).filter { lm.isProviderEnabled(it) }
    if(providers.isEmpty()) return@withTimeoutOrNull null
    val loc=suspendCancellableCoroutine<Location?> { cont ->
        val cancel=CancellationSignal()
        cont.invokeOnCancellation { cancel.cancel() }
        var pending=providers.size
        fun result(p:Location?) {
            pending--
            if(cont.isActive && (p!=null || pending==0)) {
                cont.resume(p)
                cancel.cancel()
            }
        }
        providers.forEach {
            try { LocationManagerCompat.getCurrentLocation(lm,it,cancel,ContextCompat.getMainExecutor(ctx),::result) }
            catch(_:SecurityException) { result(null) }
        }
    } ?: return@withTimeoutOrNull null
    val lat=round(loc.latitude*1000)/1000
    val lon=round(loc.longitude*1000)/1000
    Place("GPS", lat,lon, "$lat, $lon")
}

internal fun parseDailyForecast(root: JSONObject, zone: ZoneId = ZoneId.systemDefault()): List<DayForecast> {
    val daily = root.optJSONObject("daily") ?: return emptyList()
    val times = daily.optJSONArray("time") ?: return emptyList()
    val codes = daily.optJSONArray("weather_code") ?: return emptyList()
    val highs = daily.optJSONArray("temperature_2m_max") ?: return emptyList()
    val lows = daily.optJSONArray("temperature_2m_min") ?: return emptyList()
    val count = minOf(times.length(), codes.length(), highs.length(), lows.length())
    val out = ArrayList<DayForecast>(count)
    for (i in 0 until count) {
        val rawTime = times.opt(i) ?: continue
        val dateStr = when (rawTime) {
            is Number -> Instant.ofEpochSecond(rawTime.toLong()).atZone(zone).toLocalDate().toString()
            is String -> runCatching { LocalDate.parse(rawTime.take(10)).toString() }.getOrNull() ?: continue
            else -> continue
        }
        val high = highs.optDouble(i, Double.NaN).toFloat()
        val low = lows.optDouble(i, Double.NaN).toFloat()
        val code = codes.optInt(i, -1)
        if (!high.isFinite() || !low.isFinite() || code < 0) continue
        out.add(DayForecast(dateStr, code, high, low))
    }
    return out
}

internal fun encodeDailyForecast(days: List<DayForecast>): String =
    days.joinToString(";") { "${it.date},${it.code},${it.tempMax},${it.tempMin}" }

internal fun decodeDailyForecast(raw: String?): List<DayForecast> {
    if (raw.isNullOrBlank()) return emptyList()
    return raw.split(";").mapNotNull { entry ->
        val parts = entry.split(",")
        if (parts.size != 4) return@mapNotNull null
        val code = parts[1].toIntOrNull() ?: return@mapNotNull null
        val high = parts[2].toFloatOrNull()?.takeIf { it.isFinite() } ?: return@mapNotNull null
        val low = parts[3].toFloatOrNull()?.takeIf { it.isFinite() } ?: return@mapNotNull null
        DayForecast(parts[0], code, high, low)
    }
}

private suspend fun forecast(p:Place):Pair<Weather,List<DayForecast>> {
    val url="https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}"+
        "&current=temperature_2m,precipitation,snowfall,weather_code,cloud_cover,wind_speed_10m"+
        "&hourly=snow_depth&daily=weather_code,temperature_2m_max,temperature_2m_min"+
        "&forecast_days=5&timezone=auto&timeformat=unixtime"
    val root=json(url)
    val x=root.getJSONObject("current")
    val hour=((x.getLong("time")/3600)%24).toInt().coerceIn(0,23)
    val depth=root.optJSONObject("hourly")?.optJSONArray("snow_depth")?.optDouble(hour,0.0) ?: 0.0
    fun f(key:String)=x.getDouble(key).toFloat().also { require(it.isFinite()) }
    val current=Weather(f("temperature_2m"),x.getInt("weather_code"),f("cloud_cover")/100,
        f("wind_speed_10m"),f("precipitation"),f("snowfall"),depth.toFloat(),System.currentTimeMillis())
    val tzId=root.optString("timezone").takeIf { it.isNotBlank() }?.let {
        runCatching { ZoneId.of(it) }.getOrNull()
    } ?: ZoneId.systemDefault()
    val daily=parseDailyForecast(root,tzId)
    return current to daily
}

class OrAI:Application() {
    private val prefs by lazy { getSharedPreferences("scene",MODE_PRIVATE) }
    private var measuredInk:Int?=null
    private var sampledAt=0L
    val widgetInk get() = Contrast.resolve(state.value.display.tone,measuredInk)
    fun wallpaperInk(color:Int) {
        sampledAt=System.currentTimeMillis()
        if(color==measuredInk) return
        measuredInk=color
        prefs.edit { putInt("wallpaper.ink",color) }
        if(state.value.display.tone==TextTone.AUTO) WeatherWidget.paint(this)
    }

    // Other wallpapers can supply their system palette without sharing a picture.
    suspend fun refreshPalette() {
        if(Build.VERSION.SDK_INT<27 || System.currentTimeMillis()-sampledAt in 0..60000L) return
        val oldStamp=sampledAt
        val color=withContext(Dispatchers.IO) {
            runCatching { WallpaperManager.getInstance(this@OrAI)
                .getWallpaperColors(WallpaperManager.FLAG_SYSTEM)?.primaryColor?.toArgb() }.getOrNull()
        } ?: return
        if(oldStamp!=sampledAt) return
        val lum=Contrast.luminance(Color.red(color),Color.green(color),Color.blue(color))
        wallpaperInk(Contrast.choose(lum,lum,measuredInk))
    }
    private val data=MutableStateFlow(State())
    val state=data.asStateFlow()
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)
    internal val updates by lazy { Updates(this,scope) }
    private var request:Job?=null
    private var lastAttempt=0L
    override fun onCreate() {
        super.onCreate()
        val p=prefs
        measuredInk=p.getInt("wallpaper.ink",Contrast.WHITE)
        val place=Place(p.getString("city",null)?:"Šiauliai",p.getString("lat",null)?.toDoubleOrNull()?:55.9349,
            p.getString("lon",null)?.toDoubleOrNull()?:23.3137,p.getString("region","").orEmpty())
        fun f(k:String)=p.getFloat(k,0f)
        val stamp=p.getLong("updated",0L)
        data.value=State(place,if(stamp>0L) Weather(f("temp"),p.getInt("code",0),f("cloud"),f("wind"),f("rain"),f("snow"),f("depth"),stamp) else null,
            p.getBoolean("lt",Locale.getDefault().language=="lt"),p.getBoolean("eco",false),
            display=DisplayOptions(
                time=p.getBoolean("display.time",true),
                date=p.getBoolean("display.date",true),
                temperature=p.getBoolean("display.temperature",true),
                weight=ClockWeight.read(p.getString("display.weight",null)),
                tone=TextTone.read(p.getString("display.tone",null))
            ),
            parallax=p.getBoolean("parallax",true),
            daily=decodeDailyForecast(p.getString("daily",null))
        )
    }

    fun configure(lt:Boolean=data.value.lt,eco:Boolean=data.value.eco,parallax:Boolean=data.value.parallax) {
        prefs.edit { putBoolean("lt",lt).putBoolean("eco",eco).putBoolean("parallax",parallax) }
        data.value=data.value.copy(lt=lt,eco=eco,parallax=parallax)
        WeatherWidget.paint(this)
    }

    fun setSoundPlaying(playing: Boolean) {
        if (data.value.soundPlaying == playing) return
        data.value = data.value.copy(soundPlaying = playing)
        WeatherWidget.paint(this)
    }

    fun isWidgetExpanded(widgetId: Int): Boolean? {
        val key = "widget.expanded.$widgetId"
        return if (prefs.contains(key)) prefs.getBoolean(key, false) else null
    }

    fun setWidgetExpanded(widgetId: Int, expanded: Boolean) {
        prefs.edit { putBoolean("widget.expanded.$widgetId", expanded) }
        ClockWidget.paintClocks(this)
    }

    fun clearWidgetExpanded(widgetIds: IntArray) {
        prefs.edit {
            for (id in widgetIds) remove("widget.expanded.$id")
        }
    }

    fun display(options: DisplayOptions) {
        prefs.edit {
            putBoolean("display.time", options.time)
            putBoolean("display.date", options.date)
            putBoolean("display.temperature", options.temperature)
            putString("display.weight", options.weight.name)
            putString("display.tone", options.tone.name)
        }
        data.value = data.value.copy(display=options)
        WeatherWidget.paint(this)
    }

    fun select(p:Place) {
        val current=data.value.place
        if(current.lat==p.lat && current.lon==p.lon) {
            refresh(true)
            return
        }
        request?.cancel()
        prefs.edit { putString("city",p.name).putString("region",p.region).putString("lat",p.lat.toString())
            .putString("lon",p.lon.toString()).putLong("updated",0L).remove("daily") }
        data.value=data.value.copy(place=p,weather=null,daily=emptyList(),loading=false,error=false)
        WeatherWidget.paint(this)
        refresh(true)
    }

    // Only the main thread starts a request. Preview, widget and wallpaper share the result.
    fun refresh(force:Boolean=false):Job? {
        updates.check()
        val s=data.value
        val now=System.currentTimeMillis()
        if(s.loading || (!force && (now-lastAttempt in 0..59000L ||
            (now-(s.weather?.updated?:0L) in 0..899999L && s.daily.isNotEmpty())))) return request
        lastAttempt=now
        data.value=s.copy(loading=true,error=false)
        request=scope.launch {
            try {
                val (w, daily)=forecast(s.place)
                ensureActive()
                prefs.edit { putFloat("temp",w.temp).putInt("code",w.code).putFloat("cloud",w.clouds)
                    .putFloat("wind",w.wind).putFloat("rain",w.precipitation).putFloat("snow",w.snowfall)
                    .putFloat("depth",w.depth).putLong("updated",w.updated)
                    .putString("daily",encodeDailyForecast(daily)) }
                data.value=data.value.copy(weather=w,daily=daily,loading=false)
                if (data.value.soundPlaying) {
                    runCatching {
                        startService(Intent(this@OrAI, SoundService::class.java).setAction(SoundService.ACTION_UPDATE_TRACK))
                    }
                }
            } catch(e:CancellationException) { throw e }
            catch(_:Exception) { data.value=data.value.copy(loading=false,error=true) }
            WeatherWidget.paint(this@OrAI)
        }
        return request
    }
}

open class WeatherWidget:AppWidgetProvider() {
    override fun onUpdate(context:Context, manager:AppWidgetManager, ids:IntArray) {
        // The system already schedules this receiver. Scheduling another job here
        // toggles package components and can trigger a loop of widget updates.
        val app=context.applicationContext as OrAI
        val pending=goAsync()
        CoroutineScope(Dispatchers.Main.immediate).launch {
            try {
                paint(app)
                withTimeoutOrNull(8000) {
                    val update=app.updates.check()
                    val weather=app.refresh()
                    app.refreshPalette()
                    weather?.join()
                    update?.join()
                }
            } finally { pending.finish() }
        }
    }
    companion object {
        fun paint(app:OrAI) {
            ClockWidget.paintClocks(app)
            val m=AppWidgetManager.getInstance(app)
            val ids=m.getAppWidgetIds(ComponentName(app,WeatherWidget::class.java))
            if(ids.isEmpty()) return
            val s=app.state.value
            val w=s.weather
            val view=RemoteViews(app.packageName,R.layout.widget)
            for(id in intArrayOf(R.id.temperature,R.id.city,R.id.condition)) view.setTextColor(id,app.widgetInk)
            view.setTextViewText(R.id.temperature,w?.let { "${it.temp.roundToInt()}°" }?:"--°")
            view.setTextViewText(R.id.city,s.place.name)
            view.setTextViewText(R.id.condition,when {
                w==null -> s.tr("Nėra duomenų","No data")
                s.stale(System.currentTimeMillis()) || s.error -> s.tr("Išsaugota","Cached")
                else -> w.label(s.lt)
            })
            view.setOnClickPendingIntent(R.id.panel,PendingIntent.getActivity(app,0,Intent(app,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE))
            m.updateAppWidget(ids,view)
        }
    }
}
