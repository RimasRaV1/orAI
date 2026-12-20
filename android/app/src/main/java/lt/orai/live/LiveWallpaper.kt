package lt.orai.live

import android.content.Context
import android.os.*
import android.service.wallpaper.WallpaperService
import android.util.Log
import android.view.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class LiveWallpaper:WallpaperService() {
    override fun onCreateEngine():Engine = object:Engine() {
        private val scene=SceneLoop(application as OrAI,"Wallpaper")
        override fun onCreate(holder:SurfaceHolder) {
            super.onCreate(holder)
            setTouchEventsEnabled(false)
            setOffsetNotificationsEnabled(false)
        }
        override fun onSurfaceChanged(holder:SurfaceHolder,format:Int,width:Int,height:Int) {
            scene.attach(holder,width,height)
        }
        override fun onVisibilityChanged(visible:Boolean) {
            scene.sampleY=if (!isPreview && visible) .5f else null
            scene.show(visible)
        }
        override fun onSurfaceDestroyed(holder:SurfaceHolder) { scene.detach() }
        override fun onDestroy() { scene.close(); super.onDestroy() }
    }
}

class SceneView(ctx:Context):SurfaceView(ctx),SurfaceHolder.Callback {
    private val scene=SceneLoop(ctx.applicationContext as OrAI,"Preview")
    init { holder.addCallback(this) }
    val ink = kotlinx.coroutines.flow.MutableStateFlow<Int?>(null)
    init { scene.previewInk={ ink.value=it } }
    fun setSamplePosition(value:Float?) { scene.sampleY=value }
    fun setMode(value:Mode) { scene.mode=value }
    fun show(value:Boolean) { scene.show(value) }
    fun release() { holder.removeCallback(this); scene.close() }
    override fun surfaceCreated(holder:SurfaceHolder) {}
    override fun surfaceChanged(holder:SurfaceHolder,format:Int,w:Int,h:Int) { scene.attach(holder,w,h) }
    override fun surfaceDestroyed(holder:SurfaceHolder) { scene.detach() }
}

private class SceneLoop(val app:OrAI,val tag:String) {
    private val thread=HandlerThread("orAI-$tag").apply { start() }
    private val gl=Handler(thread.looper)
    private val main=Handler(Looper.getMainLooper())
    private val power=app.getSystemService(PowerManager::class.java)
    private val tilt=TiltSensor(app)
    @Volatile var mode=Mode.LIVE
    @Volatile var sampleY:Float?=null
    var previewInk:((Int)->Unit)?=null
    private var sampledY:Float?=null
    private var sampledMode:Mode?=null
    private var nextSample=0L
    @Volatile private var visible=false
    @Volatile private var attached=false
    private var closed=false
    private var surface:Surface?=null
    private var lake:Lake?=null
    private var w=0
    private var h=0
    private var started=0L
    private var attempts=0
    private var frames=0
    private var nextPowerCheck=0L
    private var saver=false
    private val refresh=object:Runnable {
        override fun run() {
            if(!visible || closed) return
            app.refresh()
            main.postDelayed(this,60000)
        }
    }
    private fun releaseGL() {
        lake?.close()
        lake=null
    }
    private val cleanup=Runnable { if(!visible) releaseGL() }
    private val frame=object:Runnable {
        override fun run() {
            val window=surface ?: return
            if(!attached || !visible || !window.isValid || w<=0 || h<=0) return
            val start=SystemClock.uptimeMillis()
            if(start>=nextPowerCheck) {
                saver=power.isPowerSaveMode
                nextPowerCheck=start+3000
            }
            val state=app.state.value
            val period=delayMs(visible,saver,state.eco) ?: return
            if(state.parallax && !saver) tilt.start() else tilt.stop()
            try {
                if(lake==null) {
                    lake=Lake(app.resources)
                    lake!!.open(window)
                    started=SystemClock.uptimeMillis()
                }
                if(!visible || !attached) return
                val elapsed=(SystemClock.uptimeMillis()-started)/1000f
                val current=mode
                val y=sampleY
                val sample=y!=null && (y!=sampledY || current!=sampledMode || start>=nextSample)
                val px=if(state.parallax && !saver) tilt.x else 0f
                val py=if(state.parallax && !saver) tilt.y else 0f
                val color=lake!!.draw(w,h,state,current,elapsed,saver || state.eco,if(sample) y else null,px,py)
                sampledY=y
                if(color!=null) {
                    sampledMode=current
                    nextSample=start+if(tag=="Wallpaper") 15000L else 1000L
                    main.post {
                        if(visible && attached && !closed && sampleY==y && mode==current) {
                            if(tag=="Wallpaper") app.wallpaperInk(color) else previewInk?.invoke(color)
                        }
                    }
                }
                if(frames++==0) Log.i("orAI","$tag first frame ${w}x$h $mode")
                attempts=0
                if(visible && attached) gl.postDelayed(this,(start+period-SystemClock.uptimeMillis()).coerceAtLeast(1L))
            } catch(e:Exception) {
                Log.e("orAI","$tag renderer",e)
                releaseGL()
                if(visible && attached && ++attempts<=2) gl.postDelayed(this,600)
            }
        }
    }
    fun attach(holder:SurfaceHolder,width:Int,height:Int) {
        if(closed) return
        val s=holder.surface
        attached=true
        gl.post {
            if(surface!==s) releaseGL()
            surface=s
            nextSample=0L
            w=width
            h=height
            attempts=0
            gl.removeCallbacks(frame)
            if(visible) gl.post(frame)
        }
    }
    fun show(value:Boolean) {
        if(visible==value || closed) return
        visible=value
        main.removeCallbacks(refresh)
        if(value) main.post(refresh)
        gl.post {
            gl.removeCallbacks(frame)
            gl.removeCallbacks(cleanup)
            Log.i("orAI","$tag visible=$value frames=$frames")
            if(value) {
                if(app.state.value.parallax && !saver) tilt.start()
                nextSample=0L
                attempts=0
                if(attached) gl.post(frame)
            } else {
                tilt.stop()
                gl.postDelayed(cleanup,10000)
            }
        }
    }
    fun detach() {
        if(closed || !attached) return
        attached=false
        val latch=CountDownLatch(1)
        gl.post {
            gl.removeCallbacks(frame)
            tilt.stop()
            releaseGL()
            surface=null
            latch.countDown()
        }
        latch.await(1500,TimeUnit.MILLISECONDS)
    }
    fun close() {
        if(closed) return
        show(false)
        detach()
        closed=true
        thread.quitSafely()
    }
}
