package lt.orai.live

import android.content.res.Resources
import android.graphics.BitmapFactory
import android.opengl.EGL14.*
import android.opengl.EGLConfig
import android.opengl.GLES30.*
import android.opengl.GLUtils
import android.view.Surface
import java.nio.ByteBuffer
import kotlin.math.*

// One EGL context per visible surface. All GL calls stay on its render thread.
class Lake(resources: Resources) {
    private val assets=resources.assets
    private val display=eglGetDisplay(EGL_DEFAULT_DISPLAY)
    private var context=EGL_NO_CONTEXT
    private var surface=EGL_NO_SURFACE
    private val textures=IntArray(7)
    private val fb=IntArray(8)
    private val sample=ByteBuffer.allocateDirect(Contrast.COLS*Contrast.ROWS*4)
    private var previousInk:Int?=null
    private val passes=IntArray(3)
    private val locations=Array(3){mutableMapOf<String,Int>()}
    private var width=0
    private var height=0
    private var coastH=0
    private var cloudW=0
    private var cloudH=0
    private var lastCloud=-1f
    private var lastCoast=-1f
    private var lastWeather:Weather?=null
    private var lastParallaxX=0f
    private var lastParallaxY=0f
    private var lastParallaxActive=false
    private val ripples=FloatArray(48)
    private fun source(name:String)=assets.open("$name.glsl").bufferedReader().use { it.readText() }

    fun open(window:Surface) {
        check(eglInitialize(display,null,0,null,0))
        val config=arrayOfNulls<EGLConfig>(1)
        val attrs=intArrayOf(EGL_RENDERABLE_TYPE,0x40,EGL_SURFACE_TYPE,EGL_WINDOW_BIT,
            EGL_RED_SIZE,8,EGL_GREEN_SIZE,8,EGL_BLUE_SIZE,8,EGL_ALPHA_SIZE,0,EGL_NONE)
        check(eglChooseConfig(display,attrs,0,config,0,1,IntArray(1),0) && config[0]!=null)
        context=eglCreateContext(display,config[0],EGL_NO_CONTEXT,intArrayOf(EGL_CONTEXT_CLIENT_VERSION,3,EGL_NONE),0)
        surface=eglCreateWindowSurface(display,config[0],window,intArrayOf(EGL_NONE),0)
        check(context!=EGL_NO_CONTEXT && surface!=EGL_NO_SURFACE && eglMakeCurrent(display,surface,surface,context))
        val shared=source("shared")
        val vertex=source("vertex")
        val optics=source("optics")
        val status=IntArray(1)
        listOf("clouds","coast","lake").forEachIndexed { index,name ->
            val program=glCreateProgram()
            passes[index]=program
            fun compile(type:Int,code:String) {
                val shader=glCreateShader(type)
                glShaderSource(shader,code)
                glCompileShader(shader)
                glGetShaderiv(shader,GL_COMPILE_STATUS,status,0)
                check(status[0]!=0) { "$name: "+glGetShaderInfoLog(shader) }
                glAttachShader(program,shader)
                glDeleteShader(shader)
            }
            compile(GL_VERTEX_SHADER,vertex)
            val prefix=when (name) {
                "clouds" -> shared
                else -> shared+optics
            }
            compile(GL_FRAGMENT_SHADER,prefix+source(name))
            glLinkProgram(program)
            glGetProgramiv(program,GL_LINK_STATUS,status,0)
            check(status[0]!=0) { glGetProgramInfoLog(program) }
            glUseProgram(program)
            listOf("uVolume","uSummer","uWinter","uDepth","uClouds","uCoast").forEachIndexed { i,k ->
                glUniform1i(glGetUniformLocation(program,k),i)
            }
        }
        glGenTextures(textures.size,textures,0)
        glGenFramebuffers(fb.size,fb,0)
        val small=IntArray(1)
        glGenRenderbuffers(1,small,0)
        glBindRenderbuffer(GL_RENDERBUFFER,small[0])
        glRenderbufferStorage(GL_RENDERBUFFER,GL_RGBA8,Contrast.COLS,Contrast.ROWS)
        glBindFramebuffer(GL_FRAMEBUFFER,fb[7])
        glFramebufferRenderbuffer(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_RENDERBUFFER,small[0])
        check(glCheckFramebufferStatus(GL_FRAMEBUFFER)==GL_FRAMEBUFFER_COMPLETE)
        glBindFramebuffer(GL_FRAMEBUFFER,0)
        glActiveTexture(GL_TEXTURE0)
        glBindTexture(GL_TEXTURE_3D,textures[0])
        glTexParameteri(GL_TEXTURE_3D,GL_TEXTURE_MIN_FILTER,GL_LINEAR)
        val noise=assets.open("volume.bin").use { it.readBytes() }
        val buffer=ByteBuffer.allocateDirect(noise.size).apply { put(noise); rewind() }
        glTexImage3D(GL_TEXTURE_3D,0,GL_RG8,96,96,96,0,GL_RG,GL_UNSIGNED_BYTE,buffer)
        val maps=listOf("alpine","snowpack","depth")
        for(i in 1 until textures.size) {
            glActiveTexture(GL_TEXTURE0+i)
            glBindTexture(GL_TEXTURE_2D,textures[i])
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,if(i==4 || i>=6) GL_LINEAR else GL_LINEAR_MIPMAP_LINEAR)
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE)
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE)
            if(i<=3) {
                val map=assets.open(maps[i-1]+".png").use { BitmapFactory.decodeStream(it) }
                GLUtils.texImage2D(GL_TEXTURE_2D,0,map,0)
                glGenerateMipmap(GL_TEXTURE_2D)
                map.recycle()
            }
        }
        validate()
    }

    private fun validate() {
        val err=glGetError()
        check(err==GL_NO_ERROR) { "GL $err" }
    }
    private fun target(i:Int,w:Int,h:Int) {
        glActiveTexture(GL_TEXTURE0+i)
        glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA8,w,h,0,GL_RGBA,GL_UNSIGNED_BYTE,null as java.nio.Buffer?)
        glBindFramebuffer(GL_FRAMEBUFFER,fb[i])
        glFramebufferTexture2D(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_TEXTURE_2D,textures[i],0)
        check(glCheckFramebufferStatus(GL_FRAMEBUFFER)==GL_FRAMEBUFFER_COMPLETE)
    }
    private fun resize(w:Int,h:Int,eco:Boolean) {
        val ratio=min(1f,(if(eco) 920f else 1512f)/max(w,h))
        val newW=max(1,(w*ratio).roundToInt())
        val newH=max(1,(h*ratio).roundToInt())
        if(newW==width && newH==height) return
        width=newW
        height=newH
        coastH=ceil(height*.7).toInt()
        cloudW=max(1,width/3)
        cloudH=max(1,coastH/3)
        target(4,cloudW,cloudH)
        target(5,width,coastH)
        target(6,width,height)
        lastCloud=-1f
        lastCoast=-1f
    }

    fun draw(
        w:Int,
        h:Int,
        state:State,
        mode:Mode,
        time:Float,
        eco:Boolean,
        sampleY:Float?,
        parallaxX:Float=0f,
        parallaxY:Float=0f
    ):Int? {
        resize(w,h,eco)
        val p=mode.sample ?: state.weather ?: neutral
        val now=System.currentTimeMillis()
        val sky=sky(state.place,now,mode)
        val wind=(p.wind/55f).coerceIn(0f,1f)
        val rain=p.rain
        val snow=p.snow
        val px=if(state.parallax) parallaxX.coerceIn(-1f,1f) else 0f
        val py=if(state.parallax) parallaxY.coerceIn(-1f,1f) else 0f
        val pz=if(state.parallax) 1f else 0f
        fun pass(i:Int,tw:Int,th:Int) {
            val program=passes[i]
            glBindFramebuffer(GL_FRAMEBUFFER,fb[i+4])
            glViewport(0,0,tw,th)
            glUseProgram(program)
            fun u(key:String)=locations[i].getOrPut(key){glGetUniformLocation(program,key)}
            glUniform1f(u("uTime"),time)
            glUniform1f(u("uWindScroll"),time*(.05f+wind*.65f))
            glUniform1f(u("uCloud"),p.clouds.coerceIn(0f,1f))
            glUniform1f(u("uRain"),rain)
            glUniform1f(u("uSnow"),snow)
            glUniform1f(u("uAspect"),min(2f,width.toFloat()/height))
            glUniform2f(u("uSun"),sky.x,sky.height)
            glUniform3f(u("uParallax"),px,py,pz)
            if(i>0) {
                glUniform2f(u("uResolution"),width.toFloat(),height.toFloat())
                glUniform1f(u("uFrame"),coastH.toFloat()/height)
                glUniform1f(u("uWind"),wind)
                glUniform1f(u("uLight"),sky.day)
                glUniform3f(u("uMoon"),sky.phase,sky.moonX,sky.moonY)
                glUniform4fv(u("uSeason"),1,seasons,4*sky.season)
                glUniform4f(u("uWeather"),if(p.code in 45..48) .75f else .02f,
                    if(p.code>=95) .72f else 0f,((p.temp-21)/16).coerceIn(0f,1f),p.pack)
                glUniform4f(u("uSurface"),rain,0f,0f,(-p.temp/15).coerceIn(0f,1f))
                glUniform4f(u("uLand"),rain,0f,if(sky.season in 1..2) .73f else .09f,0f)
                val ice=((-p.temp-4)/16).coerceIn(0f,1f)
                glUniform3f(u("uLake"),ice,0f,p.pack*ice)
                glUniform3f(u("uReady"),1f,1f,1f)
                if(i==2 && rain>0f) {
                    for(n in 0..11) {
                        val cycle=time*1.72f+n*.677f
                        val k=n*4
                        ripples[k]=(floor(cycle)*.38197f+.769f*n)%1
                        ripples[k+1]=.055f+((floor(cycle)*.1847f+.089f*n)%.26f)
                        ripples[k+2]=cycle%1
                        ripples[k+3]=rain
                    }
                    glUniform4fv(u("uRipples[0]"),12,ripples,0)
                }
            }
            glDrawArrays(GL_TRIANGLES,0,3)
        }
        val tiltDelta=hypot((px-lastParallaxX).toDouble(),(py-lastParallaxY).toDouble()).toFloat()
        val parallaxToggled=state.parallax!=lastParallaxActive
        if(time-lastCloud>= (if(eco) .46f else .22f) || p!=lastWeather || parallaxToggled || tiltDelta>.022f) {
            pass(0,cloudW,cloudH)
            lastCloud=time
        }
        if(time-lastCoast>= (if(eco) .23f else .113f) || p!=lastWeather || lastCloud==time || parallaxToggled || tiltDelta>.004f) {
            pass(1,width,coastH)
            glActiveTexture(GL_TEXTURE5)
            glGenerateMipmap(GL_TEXTURE_2D)
            lastCoast=time
            lastParallaxX=px
            lastParallaxY=py
            lastParallaxActive=state.parallax
        }
        lastWeather=p
        pass(2,width,height)
        // Downsample only our own scene. No launcher or screen capture.
        val measured=sampleY?.let {
            val center=(1f-it).coerceIn(.1f,.9f)
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER,fb[7])
            glBlitFramebuffer((width*.2f).toInt(),((center-.08f)*height).toInt(),
                (width*.8f).toInt(),((center+.08f)*height).toInt(),
                0,0,Contrast.COLS,Contrast.ROWS,GL_COLOR_BUFFER_BIT,GL_LINEAR)
            glBindFramebuffer(GL_READ_FRAMEBUFFER,fb[7])
            sample.clear()
            glReadPixels(0,0,Contrast.COLS,Contrast.ROWS,GL_RGBA,GL_UNSIGNED_BYTE,sample)
            glBindFramebuffer(GL_READ_FRAMEBUFFER,fb[6])
            Contrast.sample(sample,previousInk).also { color -> previousInk=color }
        }
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER,0)
        glBlitFramebuffer(0,0,width,height,0,0,w,h,GL_COLOR_BUFFER_BIT,GL_LINEAR)
        validate()
        check(eglSwapBuffers(display,surface)) { "EGL "+eglGetError() }
        return measured
    }

    fun close() {
        eglMakeCurrent(display,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT)
        if(surface!=EGL_NO_SURFACE) eglDestroySurface(display,surface)
        if(context!=EGL_NO_CONTEXT) eglDestroyContext(display,context)
        eglReleaseThread()
        eglTerminate(display)
    }
    companion object {
        private val neutral=Weather(12f,1,.25f,7f,0f,0f,0f,0)
        private val seasons=FloatArray(16){if(it%5==0) 1f else 0f}
    }
}
