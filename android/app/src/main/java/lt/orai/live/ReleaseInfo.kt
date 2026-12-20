package lt.orai.live

import java.io.InputStream
import java.io.OutputStream
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.Base64

internal data class ReleaseInfo(val build: Int, val version: String, val size: Int, val hash: String) {
    val download get() = "https://github.com/gedasmeskunas-AI/orAI/releases/download/android-v$version/orAI-Live-Wallpaper.apk"

    fun saveChecked(input: InputStream, output: OutputStream) {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(65536)
        var copied = 0
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            copied += n
            require(copied <= size)
            output.write(buffer,0,n)
            digest.update(buffer,0,n)
        }
        require(copied == size && digest.digest().joinToString("") { "%02x".format(it) } == hash)
    }

    companion object {
        const val FEED = "https://raw.githubusercontent.com/gedasmeskunas-AI/orAI/main/updates/android.txt"
        const val KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEBiG8kyXdVW4L6t9yCyx1JWmUc3P1x5DNjzso87CPB4LOIErmMJjPRviXlN3okx7VZ+fQSDVOlP9wVwLgT4ehSg=="
        fun parse(text: String, key: String = KEY): ReleaseInfo {
            require(text.length <= 1024)
            val lines = text.trimEnd('\n').split('\n')
            require(lines.size == 2)
            val decoder = Base64.getDecoder()
            val verifier = Signature.getInstance("SHA256withECDSA")
            verifier.initVerify(KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(decoder.decode(key))))
            verifier.update(lines[0].toByteArray())
            require(verifier.verify(decoder.decode(lines[1])))
            val parts = lines[0].split('|')
            require(parts.size == 6 && parts[0] == "orAI" && parts[1] == "android")
            require(parts[2].matches(Regex("[1-9][0-9]{0,8}")))
            require(parts[3].matches(Regex("[0-9]+\\.[0-9]+\\.[0-9]+(-beta\\.[0-9]+)?")))
            require(parts[4].toInt() in 1..200000000 && parts[5].matches(Regex("[0-9a-f]{64}")))
            return ReleaseInfo(parts[2].toInt(),parts[3],parts[4].toInt(),parts[5])
        }
    }
}
