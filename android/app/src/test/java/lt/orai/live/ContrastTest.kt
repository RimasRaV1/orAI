package lt.orai.live

import java.nio.ByteBuffer
import org.junit.Assert.*
import org.junit.Test

class ContrastTest {
    @Test fun contrastOnUniformSkies() {
        for(value in 0..1000) {
            val bg=value/1000.0
            for(previous in listOf(null,Contrast.WHITE,Contrast.black,Contrast.navy)) {
                val ink=Contrast.choose(bg,bg,previous)
                val fg=Contrast.luminance(ink shr 16 and 255,ink shr 8 and 255,ink and 255)
                assertTrue((maxOf(fg,bg)+.05)/(minOf(fg,bg)+.05)>=4.5)
            }
        }
    }

    @Test fun mixedBackgroundUsesBetterWorstCaseContrast() {
        assertEquals(Contrast.black,Contrast.choose(.12,.8,Contrast.WHITE))
        assertEquals(Contrast.WHITE,Contrast.choose(.01,.32,Contrast.navy))
    }

    @Test fun automaticIgnoresIsolatedFlakes() {
        val n=Contrast.COLS*Contrast.ROWS
        val dark=ByteBuffer.allocate(n*4)
        repeat(n) { dark.putInt(if(it%10==0) -1 else 0x0b1628ff) }
        assertEquals(Contrast.WHITE,Contrast.sample(dark,Contrast.navy))
        val light=ByteBuffer.allocate(n*4)
        repeat(n) { light.putInt(if(it%10==0) 0 else 0xc3cfdeff.toInt()) }
        assertEquals(Contrast.navy,Contrast.sample(light,Contrast.WHITE))
    }

    @Test fun upgradeAndOverrides() {
        assertEquals(TextTone.AUTO,TextTone.read(null))
        assertEquals(TextTone.AUTO,TextTone.read("future"))
        for(tone in TextTone.entries) assertEquals(tone,TextTone.read(tone.name))
        assertEquals(Contrast.WHITE,Contrast.resolve(TextTone.LIGHT,Contrast.navy))
        assertEquals(Contrast.navy,Contrast.resolve(TextTone.DARK,Contrast.WHITE))
        assertEquals(Contrast.black,Contrast.resolve(TextTone.AUTO,Contrast.black))
    }
}
