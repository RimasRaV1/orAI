package lt.orai.live

import java.nio.ByteBuffer
import kotlin.math.pow

enum class TextTone { AUTO, LIGHT, DARK;
    companion object {
        fun read(value:String?) = entries.firstOrNull { it.name==value } ?: AUTO
    }
}

object Contrast {
    const val WHITE = -1
    val navy = 0xff0c1f2f.toInt()
    val black = 0xff000000.toInt()
    const val COLS = 17
    const val ROWS = 9

    private val linear = DoubleArray(256) {
        val x=it/255.0
        if(x<=.04045) x/12.92 else ((x+.055)/1.055).pow(2.4)
    }
    fun luminance(r:Int,g:Int,b:Int) = .2126*linear[r]+.7152*linear[g]+.0722*linear[b]

    fun choose(low:Double, high:Double, previous:Int?):Int {
        val white=1.05/(high+.05)
        val dark=(low+.05)/.05
        if(previous==WHITE && white>=4.5 && white>=.88*dark) return WHITE
        if(white>=dark && !(previous!=null && previous!=WHITE && dark>=4.5 && dark>=.88*white)) return WHITE
        val blue=(low+.05)/(luminance(12,31,47)+.05)
        return if(blue >= (if(previous==navy) 4.5 else 5.0)) navy else black
    }

    fun sample(pixels:ByteBuffer, previous:Int?):Int {
        val values=DoubleArray(COLS*ROWS) { i ->
            fun byte(n:Int)=pixels.get(4*i+n).toInt() and 255
            luminance(byte(0),byte(1),byte(2))
        }
        values.sort()
        return choose(values[values.size*15/100],values[values.size*85/100],previous)
    }

    fun resolve(tone:TextTone, measured:Int?) = when(tone) {
        TextTone.LIGHT -> WHITE
        TextTone.DARK -> navy
        TextTone.AUTO -> measured ?: WHITE
    }
}
