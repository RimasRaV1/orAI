package lt.orai.live

import android.Manifest
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.app.WallpaperManager
import android.appwidget.AppWidgetManager
import android.content.*
import android.content.pm.PackageManager
import androidx.core.net.toUri
import android.os.Bundle
import android.widget.Toast
import androidx.activity.*
import androidx.activity.compose.*
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.*
import androidx.lifecycle.compose.*
import kotlinx.coroutines.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.boundsInRoot

private val ink=Color(0xFF10253A)
private val frost=Color(0xFFBDEAFF)
private val glass=Color(0x80112238)
private val edge=Color(0x45FFFFFF)
private val panel=Color(0xFF152A3E)
private val oraiTheme=darkColorScheme(primary=frost,onPrimary=ink,surface=panel,onSurface=Color.White)

class MainActivity:ComponentActivity() {
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(statusBarStyle=SystemBarStyle.dark(0),navigationBarStyle=SystemBarStyle.dark(0))
        setContent { MaterialTheme(colorScheme=oraiTheme) { Home(application as OrAI, intent.action==ClockWidget.EDIT) } }
    }
}

private fun setWallpaper(ctx:Context,s:State) {
    val intent=Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER)
        .putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT,ComponentName(ctx,LiveWallpaper::class.java))
    try { ctx.startActivity(intent) }
    catch(_:RuntimeException) {
        try { ctx.startActivity(Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER)) }
        catch(_:RuntimeException) {
            Toast.makeText(ctx,s.tr("Fono nustatymuose pasirink „orAI Live Wallpaper“.","Choose orAI Live Wallpaper in wallpaper settings."),Toast.LENGTH_LONG).show()
        }
    }
}

@Composable
private fun Glyph(icon:Int,label:String?=null,size:Int=21,color:Color=Color.White) {
    Icon(painterResource(icon),label,Modifier.size(size.dp),tint=color)
}
private fun Modifier.pill()=clip(CircleShape).background(glass).border(1.dp,edge,CircleShape)

@Composable
private fun Home(app:OrAI, editClock:Boolean) {
    val ctx=LocalContext.current
    val s by app.state.collectAsStateWithLifecycle()
    var sheet by rememberSaveable { mutableStateOf(if(editClock) "options" else "") }
    var mode by rememberSaveable { mutableStateOf(Mode.LIVE) }
    var clean by remember { mutableStateOf(false) }
    var previewSound by remember { mutableStateOf(false) }
    var editorHeight by remember { mutableIntStateOf(0) }
    val view=remember { SceneView(ctx) }
    val measured by view.ink.collectAsStateWithLifecycle()
    val audio=remember { Sound(app) }
    val live=mode==Mode.LIVE
    val w=mode.sample ?: s.weather
    val track=soundTrackFor(w,mode)
    val soundActive=if(live) s.soundPlaying else previewSound
    LifecycleResumeEffect(view) {
        app.updates.check()
        view.show(true)
        onPauseOrDispose { view.show(false); previewSound=false; audio.stop() }
    }
    LaunchedEffect(live,previewSound,track) {
        if(!live && previewSound) {
            if(s.soundPlaying) SoundService.stop(ctx)
            audio.play(track){ previewSound=false }
        } else {
            audio.stop()
        }
    }
    DisposableEffect(clean,ctx) {
        val window=(ctx as ComponentActivity).window
        val system=WindowCompat.getInsetsController(window,window.decorView)
        val bars=WindowInsetsCompat.Type.systemBars()
        if(clean) {
            system.systemBarsBehavior=WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            system.hide(bars)
        }
        onDispose { system.show(bars) }
    }
    BackHandler(clean || !live) { if(clean) clean=false else mode=Mode.LIVE }
    BoxWithConstraints(Modifier.fillMaxSize().background(ink).pointerInput(Unit){detectTapGestures { clean=!clean }}) {
        val sceneHeight=constraints.maxHeight.coerceAtLeast(1)
        AndroidView(factory={view},modifier=Modifier.fillMaxSize(),onRelease={ it.release() },update={ it.setMode(mode) })
        if(sheet=="options" && editorHeight>0) {
            val bottom = with(androidx.compose.ui.platform.LocalDensity.current) { editorHeight.toDp() }
            BoxWithConstraints(Modifier.fillMaxSize().padding(bottom=bottom+48.dp).statusBarsPadding(),
                contentAlignment=Alignment.Center) {
                val w = minOf(maxWidth-32.dp,360.dp)
                val h = minOf(maxHeight,200.dp)
                if(h>40.dp && w>0.dp) {
                    DisposableEffect(view) { onDispose { view.setSamplePosition(null) } }
                    AndroidView(factory={android.widget.FrameLayout(it)},modifier=Modifier.size(w,h)
                        .onGloballyPositioned { view.setSamplePosition(it.boundsInRoot().center.y / sceneHeight) },update={ host ->
                        val preview=ClockWidget.views(ctx,s,w.value,h.value,mode,measured)
                        if (host.childCount==0) host.addView(preview.apply(ctx,host))
                        else preview.reapply(ctx,host.getChildAt(0))
                    })
                }
            }
        }
        val compact = maxHeight < 580.dp && maxWidth > 520.dp
        val short = maxHeight < 755.dp
        val narrow = maxWidth < 380.dp
        val icons = listOf(R.drawable.i_activity,R.drawable.i_sunset2,R.drawable.i_cloudrain,
            R.drawable.i_snowflake,R.drawable.i_moonstars)
        if (!clean && sheet.isEmpty()) {
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(
                0f to Color(0x90071829),.23f to Color.Transparent,
                .70f to Color.Transparent,1f to Color(0xCA091D30))))
            Column(Modifier.fillMaxSize().safeDrawingPadding()
                .padding(horizontal=if(narrow) 10.dp else 18.dp,vertical=if(short) 4.dp else 10.dp),
                horizontalAlignment=Alignment.CenterHorizontally) {
                val info=when {
                    !live -> s.tr("Orų peržiūra","Weather preview")
                    s.loading -> s.tr("Atnaujinama...","Updating...")
                    w==null -> s.tr("Nėra duomenų. Bandyti dar kartą","No data. Tap to retry")
                    s.error || s.stale(System.currentTimeMillis()) -> s.tr("Išsaugoti duomenys","Saved weather")
                    else -> String.format(if(s.lt) java.util.Locale.forLanguageTag("lt") else java.util.Locale.US,
                        "%.1f°  ·  %s  ·  %d km/h", w.temp,w.label(s.lt),w.wind.toInt())
                }
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,
                    horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.width(if (narrow) 40.dp else 92.dp),verticalAlignment=Alignment.CenterVertically) {
                        Glyph(R.drawable.i_activity,size=26,color=frost)
                        if (!narrow) Text(" orAI",fontWeight=FontWeight.SemiBold,fontSize=21.sp,color=Color.White)
                    }
                    Box(Modifier.weight(1f),contentAlignment=Alignment.Center) {
                        Row(Modifier.pill().clickable { sheet="place" }.padding(horizontal=13.dp).heightIn(min=46.dp),
                            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                            Glyph(R.drawable.i_mappin,size=17)
                            Text(s.place.name,Modifier.weight(1f,fill=false),fontSize=16.sp,fontWeight=FontWeight.Medium,
                                color=Color.White,maxLines=1,overflow=TextOverflow.Ellipsis)
                            Glyph(R.drawable.i_chevrondown,s.tr("Keisti vietą","Change location"),16)
                        }
                    }
                    if(compact) Status(s,info,live) { app.refresh(true) }
                    IconButton(onClick={
                        if(live) SoundService.toggle(ctx) else previewSound=!previewSound
                    },modifier=Modifier.pill()) {
                        Glyph(if(soundActive) R.drawable.i_volume else R.drawable.i_volumeoff,
                            if(soundActive) s.tr("Išjungti garsą","Mute") else s.tr("Gamtos garsai","Nature sounds"),color=if(soundActive) frost else Color.White)
                    }
                    IconButton(onClick={sheet="options"},modifier=Modifier.pill()) {
                        Glyph(R.drawable.i_settings,s.tr("Nustatymai","Settings"))
                    }
                }
                if (!compact) Status(s,info,live) { app.refresh(true) }
                Spacer(Modifier.weight(1f).fillMaxWidth())
                val condensed = short
                val selectMode: @Composable (Modifier)->Unit = { bar ->
                    Row(bar.clip(RoundedCornerShape(24.dp)).background(Color(0xA811253A))
                        .border(1.dp,edge,RoundedCornerShape(24.dp)).padding(5.dp)) {
                        Mode.entries.forEach { option ->
                            val active=option==mode
                            val tint=if(active) frost else Color.White
                            Column(Modifier.weight(1f).clip(RoundedCornerShape(19.dp))
                                .background(if(active) Color(0x403FA9CC) else Color.Transparent)
                                .clickable { mode=option }.padding(vertical=if(condensed) 8.dp else 11.dp),
                                horizontalAlignment=Alignment.CenterHorizontally) {
                                val name=if(s.lt) option.ltName else option.enName
                                Glyph(icons[option.ordinal],if(compact || narrow) name else null,size=23,color=tint)
                                if(!compact && !narrow) {
                                    Spacer(Modifier.height(if(condensed) 3.dp else 6.dp))
                                    Text(name,fontSize=11.sp,lineHeight=14.sp,maxLines=1,
                                        overflow=TextOverflow.Ellipsis,color=tint)
                                }
                            }
                        }
                    }
                }
                val applyButton: @Composable (Modifier)->Unit = { button ->
                    Button(onClick={ if(live) setWallpaper(ctx,s) else mode=Mode.LIVE },
                        modifier=button.heightIn(min=if(condensed) 48.dp else 56.dp),
                        colors=ButtonDefaults.buttonColors(containerColor=Color(0xFFD8F3FF),contentColor=ink)) {
                        Glyph(if(live) R.drawable.i_wallpaper else R.drawable.i_activity,color=ink)
                        Spacer(Modifier.width(10.dp))
                        Text(if(live) s.tr("Nustatyti gyvą foną","Set live wallpaper") else s.tr("Grįžti į dabartinius orus","Back to live weather"),
                            fontSize=if(compact) 14.sp else 16.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                    }
                }
                if(compact) {
                    Row(Modifier.widthIn(max=640.dp).fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp),
                        verticalAlignment=Alignment.CenterVertically) {
                        selectMode(Modifier.weight(1f))
                        applyButton(Modifier.weight(1f))
                    }
                } else {
                    Column(Modifier.widthIn(max=500.dp).fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally) {
                        selectMode(Modifier.fillMaxWidth())
                        Spacer(Modifier.height(if(condensed) 8.dp else 14.dp))
                        applyButton(Modifier.fillMaxWidth())
                        if(!condensed) Text("Open-Meteo  ·  GeoNames",Modifier.clickable { sheet="general" }.padding(top=12.dp,bottom=3.dp),
                            color=Color(0xD6FFFFFF),fontSize=11.sp)
                    }
                }
            }
        }
        UpdateDialog(app.updates,s)
        if(sheet.isNotEmpty()) Sheet(s,app,sheet, { sheet=it }, {sheet=""}, { editorHeight=it }) {
            p -> app.select(p);mode=Mode.LIVE;sheet=""
        }
    }
}

@Composable
private fun Status(s:State, info:String, live:Boolean, refresh:()->Unit) {
    Row(Modifier.clip(CircleShape).clickable(enabled=live,onClick=refresh).padding(10.dp),
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        Text(info,fontSize=14.sp,color=Color.White,style=LocalTextStyle.current.copy(shadow=Shadow(Color.Black,blurRadius=8f)),
            maxLines=1,overflow=TextOverflow.Ellipsis)
        if(live) Glyph(R.drawable.i_refresh,s.tr("Atnaujinti","Refresh"),15)
    }
}

@Composable
private fun DisplaySettings(s: State, app: OrAI) {
    val o = s.display
    Column {
        DisplaySwitch(R.drawable.i_clock, s.tr("Laikas","Time"),o.time) { app.display(o.copy(time=it)) }
        DisplaySwitch(R.drawable.i_calendar, s.tr("Data","Date"),o.date) { app.display(o.copy(date=it)) }
        DisplaySwitch(R.drawable.i_temperature, s.tr("Temperatūra","Temperature"),o.temperature) {
            app.display(o.copy(temperature=it))
        }
    }
    HorizontalDivider(color=edge)
    if (o.time) {
        Text(s.tr("Laikrodžio šriftas","Clock weight"), color=frost, fontSize=14.sp)
        Choices(listOf(s.tr("Plonas","Light"),s.tr("Įprastas","Regular"),s.tr("Storas","Bold")),o.weight.ordinal) {
            app.display(o.copy(weight=ClockWeight.entries[it]))
        }
    }
    Text(s.tr("Teksto spalva","Text color"),color=frost,fontSize=14.sp)
    Choices(listOf(s.tr("Auto","Auto"),s.tr("Šviesi","Light"),s.tr("Tamsi","Dark")),o.tone.ordinal) {
        app.display(o.copy(tone=TextTone.entries[it]))
    }
    val widgets=remember { AppWidgetManager.getInstance(app) }
    val provider=remember { ComponentName(app,ClockWidget::class.java) }
    val installed=widgets.getAppWidgetIds(provider).isNotEmpty()
    if (!installed && widgets.isRequestPinAppWidgetSupported) {
        Button(modifier=Modifier.fillMaxWidth(),enabled=o.enabled,onClick={
            if(!runCatching { widgets.requestPinAppWidget(provider,null,null) }.getOrDefault(false))
                Toast.makeText(app,s.tr("Valdiklių sąraše pasirink „orAI Clock“.","Choose orAI Clock in Widgets."),Toast.LENGTH_LONG).show()
        }) { Text(s.tr("Pridėti į pradžios ekraną","Add to home screen")) }
    }
    Hint(when {
        !o.enabled -> s.tr("Įjunk bent vieną eilutę. Kol kas matysi tik „Redaguoti“.","Enable a row. Until then only Edit is shown.")
        !installed && !widgets.isRequestPinAppWidgetSupported -> s.tr("Pradžios ekrano valdiklių sąraše pasirink „orAI Clock & Weather“.","Choose orAI Clock & Weather in your home screen widgets.")
        else -> s.tr("Paliesk laikrodį žadintuvui atverti, orus – fono valdymui, garsiakalbį – gamtos garsui, o rodyklę – kelių dienų prognozei išskleisti.",
            "Tap the clock for alarms, weather for wallpaper controls, speaker for nature audio, and chevron to expand multi-day forecast.")
    })
}

@Composable
internal fun DisplaySwitch(icon:Int,title:String,show:Boolean,onChange:(Boolean)->Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min=51.dp).toggleable(value=show,role=Role.Switch,onValueChange=onChange),
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(14.dp)) {
        Glyph(icon,size=22,color=if(show) frost else Color(0xFF9AACBF))
        Text(title,Modifier.weight(1f),fontSize=17.sp)
        Switch(checked=show,onCheckedChange=null)
    }
}

@Composable
private fun Choices(labels:List<String>, index:Int, modifier:Modifier=Modifier, choose:(Int)->Unit) {
    Row(modifier.clip(CircleShape).background(Color(0x59061626)).padding(4.dp)) {
        labels.forEachIndexed { i,title ->
            val selected = index==i
            Box(Modifier.weight(1f).clip(CircleShape)
                .background(if(selected) Color(0xFF375570) else Color.Transparent)
                .selectable(selected=selected, role=Role.Tab) { choose(i) }
                .heightIn(min=40.dp),contentAlignment=Alignment.Center) {
                Text(title,color=if(selected) Color.White else Color(0xFFBED2E4),
                    fontWeight=FontWeight.Medium,fontSize=14.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Sheet(s:State,app:OrAI,sheet:String,change:(String)->Unit,close:()->Unit,measure:(Int)->Unit,pick:(Place)->Unit) {
    val ctx=LocalContext.current
    val location=sheet=="place"
    val display=sheet=="options"
    ModalBottomSheet(onDismissRequest=close,sheetState=rememberModalBottomSheetState(skipPartiallyExpanded=true),
        containerColor=panel,contentColor=Color.White,scrimColor=if(display) Color.Transparent else Color(0x67000C18)) {
        Column(Modifier.fillMaxWidth().onSizeChanged { measure(it.height) }.verticalScroll(rememberScrollState()).imePadding().padding(horizontal=22.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(14.dp)) {
                if(location) Text(s.tr("Vietovė","Location"),fontSize=26.sp,modifier=Modifier.weight(1f))
                else Choices(listOf(s.tr("Valdiklis","Widget"),s.tr("Bendrieji","General")),if(display) 0 else 1,Modifier.weight(1f)) {
                    change(if(it==0) "options" else "general")
                }
                IconButton(onClick=close){ Glyph(R.drawable.i_x,s.tr("Uždaryti","Close")) }
            }
            if(location) Places(s,pick) else if(display) DisplaySettings(s,app) else {
                Text(s.tr("Kalba","Language"),color=frost)
                Row(horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                    listOf(true,false).forEach { lt ->
                        FilterChip(selected=s.lt==lt,onClick={app.configure(lt=lt)},label={Text(if(lt)"Lietuvių" else "English")})
                    }
                }
                HorizontalDivider(color=edge)
                Row(verticalAlignment=Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(end=20.dp)) {
                        Text(s.tr("Gylio paralaksas (3D)","3D depth parallax"),fontSize=18.sp)
                        Hint(s.tr("Kreipiant telefoną kalnai, miškas ir debesys juda skirtingame gylyje.","Mountains, forest and clouds shift by depth as you tilt your phone."))
                    }
                    Switch(checked=s.parallax,onCheckedChange={app.configure(parallax=it)})
                }
                HorizontalDivider(color=edge)
                Row(verticalAlignment=Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(end=20.dp)) {
                        Text(s.tr("Taupyti bateriją","Save battery"),fontSize=18.sp)
                        Hint(s.tr("Mažesnė raiška ir iki 10 kadrų per sekundę.","Lower resolution and up to 10 frames per second."))
                    }
                    Switch(checked=s.eco,onCheckedChange={app.configure(eco=it)})
                }
                HorizontalDivider(color=edge)
                UpdateSettings(app.updates,s)
                HorizontalDivider(color=edge)
                Hint(s.tr("Paliesk peizažą, kad paslėptum arba parodytum valdiklius. Gamtos garsą galima paleisti ir tiesiai iš pradžios ekrano valdiklio.",
                    "Tap the landscape to hide or show controls. Nature sounds can also be toggled directly from the home screen widget."))
                Hint(s.tr("Jei nori kompaktiškos orų kortelės be laikrodžio, pradžios ekrano valdiklių sąraše pasirink „orAI“.",
                    "For a compact weather-only card, choose orAI from your home screen widgets."))
                val widgets=remember { AppWidgetManager.getInstance(ctx) }
                if(widgets.isRequestPinAppWidgetSupported) {
                    OutlinedButton(onClick={
                        val result=runCatching {
                            widgets.requestPinAppWidget(ComponentName(ctx,WeatherWidget::class.java),null,null)
                        }.getOrDefault(false)
                        if(!result) Toast.makeText(ctx,s.tr("Pridėk valdiklį pradžios ekrane.","Add the widget from the home screen."),Toast.LENGTH_LONG).show()
                    }) { Text(s.tr("Pridėti orų valdiklį","Add weather widget")) }
                }
                Hint(s.tr("Orams gauti pasirinktos vietos koordinatės perduodamos „Open-Meteo“. GPS naudojamas tik tavo prašymu.",
                    "Coordinates are shared with Open-Meteo for weather updates. GPS is only used on request."))
                Row(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                    listOf("Open-Meteo" to "https://open-meteo.com/","GeoNames" to "https://www.geonames.org/").forEach { (name,url) ->
                        TextButton(onClick={
                            try { ctx.startActivity(Intent(Intent.ACTION_VIEW,url.toUri())) }
                            catch(_:ActivityNotFoundException) { Toast.makeText(ctx,url,Toast.LENGTH_LONG).show() }
                        }) { Text(name) }
                    }
                }
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}

@Composable
private fun Hint(text:String) {
    Text(text,fontSize=14.sp,lineHeight=20.sp,color=Color(0xFFBCD2E2))
}

@Composable
private fun Places(s:State,pick:(Place)->Unit) {
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Place>>(emptyList()) }
    var message by remember { mutableStateOf("") }
    var locating by remember { mutableStateOf(false) }
    val scope=rememberCoroutineScope()
    val ctx=LocalContext.current
    LaunchedEffect(query) {
        results=emptyList()
        message=""
        if(query.trim().length<2) return@LaunchedEffect
        delay(400)
        message=s.tr("Ieškoma...","Searching...")
        try {
            results=findCities(query,s.lt)
            message=if(results.isEmpty()) s.tr("Vietovių nerasta.","No places found.") else ""
        } catch(e:CancellationException) { throw e }
        catch(_:Exception) { message=s.tr("Paieška nepavyko. Patikrink ryšį.","Search failed. Check your connection.") }
    }
    fun gps() {
        scope.launch {
            locating=true
            val place=try { locate(ctx) } catch(e:CancellationException){throw e} catch(_:Exception){null}
            locating=false
            if(place!=null) pick(place)
            else message=s.tr("Nepavyko nustatyti vietos. Patikrink GPS arba įvesk miestą.","Location unavailable. Check GPS or enter a city.")
        }
    }
    val permissions=rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if(it.values.any { allowed->allowed }) gps()
        else message=s.tr("Vietos leidimas nesuteiktas. Gali įvesti miestą.","Location permission denied. Enter a city instead.")
    }
    OutlinedTextField(value=query,onValueChange={query=it.take(96)},singleLine=true,
        leadingIcon={Glyph(R.drawable.i_search)},label={Text(s.tr("Miesto pavadinimas","City name"))},
        shape=RoundedCornerShape(18.dp),modifier=Modifier.fillMaxWidth())
    if(query.isBlank()) {
        FilledTonalButton(onClick={
            val coarse=Manifest.permission.ACCESS_COARSE_LOCATION
            if(ctx.checkSelfPermission(coarse)==PackageManager.PERMISSION_GRANTED) gps()
            else permissions.launch(arrayOf(coarse,Manifest.permission.ACCESS_FINE_LOCATION))
        },enabled=!locating,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)) {
            Glyph(R.drawable.i_currentlocation)
            Spacer(Modifier.width(10.dp))
            Text(if(locating) s.tr("Nustatoma...","Locating...") else s.tr("Nustatyti vietą pagal GPS","Use GPS location"))
        }
        Hint(s.tr("Vieta nustatoma vieną kartą. Koordinatės perduodamos „Open-Meteo“.","A one-time location check. Coordinates are shared with Open-Meteo."))
    }
    if(message.isNotEmpty()) Hint(message)
    val choices=if(query.isBlank()) listOf(Place(),Place("Vilnius",54.6872,25.2797),Place("Kaunas",54.8985,23.9036),Place("Klaipėda",55.7033,21.1443)) else results
    choices.forEach { p ->
        Row(Modifier.fillMaxWidth().clickable { pick(p) }.heightIn(min=48.dp),verticalAlignment=Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(p.name,fontSize=17.sp)
                if(p.region.isNotEmpty()) Hint(p.region)
            }
            if(p.name==s.place.name && absDistance(p,s.place)<.05) Glyph(R.drawable.i_check,color=frost)
        }
    }
}
private fun absDistance(a:Place,b:Place)=kotlin.math.abs(a.lat-b.lat)+kotlin.math.abs(a.lon-b.lon)
