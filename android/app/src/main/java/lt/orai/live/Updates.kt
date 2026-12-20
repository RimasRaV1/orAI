package lt.orai.live

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.FileProvider
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import java.io.File
import java.io.InputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection

internal enum class Stage { IDLE, CHECKING, CURRENT, OFFER, DOWNLOADING, READY, FAILED }
internal class Updates(private val app: OrAI, private val scope: CoroutineScope) {
    private val prefs = app.getSharedPreferences("updates",Context.MODE_PRIVATE)
    private val notifications = app.getSystemService(NotificationManager::class.java)
    var alerts by mutableStateOf(prefs.getBoolean("alerts",false))
        private set
    private var candidate = runCatching { ReleaseInfo.parse(prefs.getString("pending","").orEmpty()) }
        .getOrNull()?.takeIf { it.build > BuildConfig.VERSION_CODE }
    val version get() = candidate?.version.orEmpty()
    val stage = MutableStateFlow(if (candidate!=null) Stage.OFFER else Stage.IDLE)
    val apk get() = File(app.cacheDir,"updates/orai.apk")
    private var interactive = false
    private var checking: Job? = null

    fun changeAlerts(value: Boolean) {
        alerts = value
        prefs.edit { putBoolean("alerts",value) }
        if (!value) notifications.cancel(41)
    }

    private fun notifyUpdate(info: ReleaseInfo) {
        if (!alerts || !notifications.areNotificationsEnabled()) return
        val s = app.state.value
        notifications.createNotificationChannel(NotificationChannel("versions",
            s.tr("Programėlės atnaujinimai","App updates"),NotificationManager.IMPORTANCE_DEFAULT))
        val intent = PendingIntent.getActivity(app,41,
            Intent(app,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE)
        notifications.notify(41,Notification.Builder(app,"versions")
            .setSmallIcon(R.drawable.i_refresh).setContentTitle("orAI " + info.version)
            .setContentText(s.tr("Yra nauja versija. Paliesk, kad atnaujintum.","An update is available. Tap to review."))
            .setContentIntent(intent).setAutoCancel(true).build())
    }

    private fun <T> read(url: String, block: (InputStream) -> T): T {
        val c = URL(url).openConnection() as HttpsURLConnection
        try {
            c.connectTimeout=10000
            c.readTimeout=20000
            c.useCaches=false
            require(c.responseCode==200 && c.url.protocol=="https")
            return c.inputStream.use(block)
        } finally { c.disconnect() }
    }

    fun check(manual: Boolean = false): Job? {
        if (stage.value==Stage.CHECKING) {
            if (manual) interactive=true
            return checking
        }
        if (stage.value!=Stage.IDLE && stage.value!=Stage.OFFER) return null
        val previous=candidate
        val age = System.currentTimeMillis()-prefs.getLong("checked",0)
        if (!manual && age in 0 until 86400000L) return null
        interactive=manual
        stage.value=Stage.CHECKING
        checking=scope.launch {
            try {
                val (text,info)=withContext(Dispatchers.IO) {
                    val text=read(ReleaseInfo.FEED) { input ->
                        val buffer=ByteArray(1025)
                        var n=0
                        while(n<buffer.size) {
                            val count=input.read(buffer,n,buffer.size-n)
                            if(count<0) break
                            n+=count
                        }
                        require(n<=1024)
                        String(buffer,0,n,Charsets.UTF_8)
                    }
                    text to ReleaseInfo.parse(text)
                }
                require(previous==null || info.build>=previous.build)
                candidate=info.takeIf { it.build>BuildConfig.VERSION_CODE }
                prefs.edit {
                    putLong("checked",System.currentTimeMillis())
                    if(candidate!=null) putString("pending",text) else remove("pending")
                }
                stage.value=when {
                    candidate!=null -> Stage.OFFER
                    interactive -> Stage.CURRENT
                    else -> Stage.IDLE
                }
                if(candidate!=null && !interactive && previous?.build!=info.build) runCatching { notifyUpdate(info) }
            } catch (e: CancellationException) { throw e }
            catch (_:Exception) {
                // Retry a failed check after an hour, never on every wallpaper frame.
                prefs.edit { putLong("checked",System.currentTimeMillis()-23*3600000L) }
                stage.value=if(previous!=null) Stage.OFFER else if(interactive) Stage.FAILED else Stage.IDLE
            }
        }
        return checking
    }

    fun dismiss() {
        prefs.edit { remove("pending") }
        notifications.cancel(41)
        candidate=null
        stage.value=Stage.IDLE
    }

    fun download() {
        val info=candidate ?: return
        if(stage.value!=Stage.OFFER) return
        notifications.cancel(41)
        stage.value=Stage.DOWNLOADING
        scope.launch {
            try {
                withContext(Dispatchers.IO) {
                    val file=apk
                    file.parentFile?.mkdirs()
                    val temp=File(file.parentFile,"orai.part")
                    try {
                        read(info.download) { input -> temp.outputStream().use { info.saveChecked(input,it) } }
                        check(temp.renameTo(file))
                    } finally { temp.delete() }
                }
                stage.value=Stage.READY
            } catch (e:CancellationException) { throw e }
            catch (_:Exception) { stage.value=Stage.FAILED }
        }
    }
}

@Composable
internal fun UpdateSettings(u: Updates,s: State) {
    val ctx=LocalContext.current
    val stage by u.stage.collectAsStateWithLifecycle()
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { u.changeAlerts(it) }
    TextButton(onClick={u.check(true)},enabled=stage==Stage.IDLE) {
        Text(if(stage==Stage.CHECKING) s.tr("Tikrinama...","Checking...")
             else s.tr("Tikrinti atnaujinimus","Check for updates")+" · "+BuildConfig.VERSION_NAME)
    }
    DisplaySwitch(R.drawable.i_refresh,s.tr("Pranešti apie naują versiją","Notify me about updates"),u.alerts) {
        if(it && Build.VERSION.SDK_INT>=33 && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
            permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        else u.changeAlerts(it)
    }
}

@Composable
internal fun UpdateDialog(u: Updates, s: State) {
    val stage by u.stage.collectAsStateWithLifecycle()
    val context=LocalContext.current
    fun install() {
        try {
            check(context.packageManager.canRequestPackageInstalls() && u.apk.isFile)
            val uri=FileProvider.getUriForFile(context,context.packageName+".updates",u.apk)
            context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            u.dismiss()
        } catch (_:Exception) { u.stage.value=Stage.FAILED }
    }
    val settings=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        if(context.packageManager.canRequestPackageInstalls()) install()
    }
    if(stage==Stage.CHECKING || stage==Stage.IDLE) return
    val later=stage==Stage.OFFER || stage==Stage.READY
    AlertDialog(
        onDismissRequest={ if(stage!=Stage.DOWNLOADING) u.dismiss() },
        title={ Text("orAI "+u.version.ifEmpty { BuildConfig.VERSION_NAME }) },
        text={ Text(when(stage) {
            Stage.OFFER -> s.tr("Yra nauja versija. Atsisiuntus failą diegimą patvirtinsi telefone. Nustatymai išliks.",
                "An update is available. Confirm installation on your phone after downloading. Your settings will be kept.")
            Stage.CURRENT -> s.tr("Įdiegta naujausia versija.","You have the latest version.")
            Stage.DOWNLOADING -> s.tr("Atsisiunčiama ir tikrinama...","Downloading and verifying...")
            Stage.READY -> s.tr("Failas patikrintas. Jei telefonas paprašys, leisk „orAI“ diegti šį atnaujinimą.",
                "Download verified. If prompted, allow orAI to install this update.")
            else -> s.tr("Atnaujinti nepavyko. Patikrink ryšį ir bandyk dar kartą.","Update failed. Check your connection and try again.")
        }) },
        confirmButton={
            if(stage!=Stage.DOWNLOADING) Button(onClick={
                when(stage) {
                    Stage.OFFER -> u.download()
                    Stage.READY -> if(context.packageManager.canRequestPackageInstalls()) install()
                        else try { settings.launch(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            ("package:"+context.packageName).toUri())) } catch(_:ActivityNotFoundException) { u.stage.value=Stage.FAILED }
                    else -> u.dismiss()
                }
            }) { Text(when(stage) {
                Stage.OFFER -> s.tr("Atnaujinti","Update")
                Stage.READY -> s.tr("Įdiegti","Install")
                else -> s.tr("Uždaryti","Close")
            }) }
        },
        dismissButton={ if(later) TextButton(onClick={u.dismiss()}) { Text(s.tr("Vėliau","Later")) } }
    )
}
