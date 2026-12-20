package lt.orai.live

import android.content.Context
import android.media.*

class Sound(private val context:Context) {
    private val manager=context.getSystemService(AudioManager::class.java)
    private var player:MediaPlayer?=null
    private val attr=AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
    private var focus:AudioFocusRequest?=null
    fun play(track:Int,stopped:()->Unit) {
        stop()
        val f=AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(attr)
            .setOnAudioFocusChangeListener { change -> if(change<0) { stop(); stopped() } }.build()
        if(manager.requestAudioFocus(f)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { stopped(); return }
        focus=f
        try {
            player=MediaPlayer.create(context,track,attr,AudioManager.AUDIO_SESSION_ID_GENERATE)
            checkNotNull(player).apply {
                setOnErrorListener { _,_,_ -> stopPlayback(); stopped(); true }
                setVolume(.4f,.4f)
                isLooping=true
                start()
            }
        } catch(_:Exception) { stop(); stopped() }
    }
    private fun stopPlayback()=stop()
    fun stop() {
        player?.release()
        player=null
        focus?.let { manager.abandonAudioFocusRequest(it) }
        focus=null
    }
}
