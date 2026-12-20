package lt.orai.live

import java.io.ByteArrayOutputStream
import java.security.*
import java.security.spec.ECGenParameterSpec
import java.util.Base64
import org.junit.Assert.*
import org.junit.Test

class ReleaseInfoTest {
    private val pair=KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    private val pub=Base64.getEncoder().encodeToString(pair.public.encoded)
    private fun sign(platform:String):String {
        val hash=MessageDigest.getInstance("SHA-256").digest("abc".toByteArray()).joinToString("") { "%02x".format(it) }
        val text="orAI|$platform|10|0.1.0-beta.10|3|$hash"
        val signature=Signature.getInstance("SHA256withECDSA").run {
            initSign(pair.private)
            update(text.toByteArray())
            sign()
        }
        return text+"\n"+Base64.getEncoder().encodeToString(signature)+"\n"
    }
    @Test fun signedVersionAndPlatform() {
        val text=sign("android")
        val info=ReleaseInfo.parse(text,pub)
        assertEquals(10,info.build)
        assertTrue(info.download.endsWith("android-v0.1.0-beta.10/orAI-Live-Wallpaper.apk"))
        assertTrue(runCatching { ReleaseInfo.parse(text) }.isFailure)
        assertTrue(runCatching { ReleaseInfo.parse(sign("mac"),pub) }.isFailure)
        assertTrue(runCatching { ReleaseInfo.parse(text.replace("|10|","|11|"),pub) }.isFailure)
    }
    @Test fun onlyCompleteVerifiedApk() {
        val info=ReleaseInfo.parse(sign("android"),pub)
        val good=ByteArrayOutputStream()
        info.saveChecked("abc".byteInputStream(),good)
        assertEquals("abc",good.toString())
        for(bad in listOf("ab","abcd","abd")) {
            assertTrue(runCatching { info.saveChecked(bad.byteInputStream(),ByteArrayOutputStream()) }.isFailure)
        }
    }
}
