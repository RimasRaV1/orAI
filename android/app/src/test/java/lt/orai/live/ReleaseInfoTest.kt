package lt.orai.live

import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import org.junit.Assert.*
import org.junit.Test

class ReleaseInfoTest {
    private val sampleHash = MessageDigest.getInstance("SHA-256")
        .digest("abc".toByteArray())
        .joinToString("") { "%02x".format(it) }

    @Test
    fun comparesAndroidSemverAndBetaVersions() {
        assertTrue(ReleaseInfo.isNewerVersion("android-v0.1.0-beta.7", "0.1.0-beta.6"))
        assertTrue(ReleaseInfo.isNewerVersion("v0.1.0", "0.1.0-beta.6"))
        assertTrue(ReleaseInfo.isNewerVersion("v0.2.0", "0.1.0"))
        assertFalse(ReleaseInfo.isNewerVersion("android-v0.1.0-beta.6", "0.1.0-beta.6"))
        assertFalse(ReleaseInfo.isNewerVersion("android-v0.1.0-beta.5", "0.1.0-beta.6"))
    }

    @Test
    fun selectsNewestAndroidReleaseFromRimasForkAndRejectsOtherHosts() {
        val entries = listOf(
            ReleaseEntry(
                tagName = "v1.0.0-beta.9",
                draft = false,
                htmlUrl = "https://github.com/RimasRaV1/orAI/releases/tag/v1.0.0-beta.9",
                assets = listOf(
                    ReleaseAsset(
                        "orAI_1.0.0_x64_en-US.msi",
                        9_000_000,
                        "https://github.com/RimasRaV1/orAI/releases/download/v1.0.0-beta.9/orAI_1.0.0_x64_en-US.msi"
                    )
                )
            ),
            ReleaseEntry(
                tagName = "android-v0.1.0-beta.8",
                draft = false,
                htmlUrl = "https://github.com/RimasRaV1/orAI/releases/tag/android-v0.1.0-beta.8",
                assets = listOf(
                    ReleaseAsset(
                        "orAI-Live-Wallpaper.apk",
                        19_500_000,
                        "https://github.com/RimasRaV1/orAI/releases/download/android-v0.1.0-beta.8/orAI-Live-Wallpaper.apk"
                    ),
                    ReleaseAsset(
                        "SHA256SUMS.txt",
                        96,
                        "https://github.com/RimasRaV1/orAI/releases/download/android-v0.1.0-beta.8/SHA256SUMS.txt"
                    )
                )
            ),
            ReleaseEntry(
                tagName = "android-v0.9.9",
                draft = false,
                htmlUrl = "https://evil.example/release",
                assets = listOf(
                    ReleaseAsset("orAI-Live-Wallpaper.apk", 1000, "https://evil.example/orAI.apk")
                )
            )
        )

        val picked = ReleaseInfo.selectAndroidRelease(entries, "0.1.0-beta.6")
        assertNotNull(picked)
        assertEquals("0.1.0-beta.8", picked!!.version)
        assertTrue(picked.download.startsWith("https://github.com/RimasRaV1/orAI/"))
        assertNotNull(picked.sha256Url)
    }

    @Test
    fun parsesSha256SumsAndVerifiesDownloadedApk() {
        val sums = "$sampleHash  orAI-Live-Wallpaper.apk\n"
        val parsed = ReleaseInfo.parseSha256Sums(sums, "orAI-Live-Wallpaper.apk")
        assertEquals(sampleHash, parsed)

        val info = ReleaseInfo(
            version = "0.1.0-beta.7",
            apkName = "orAI-Live-Wallpaper.apk",
            download = "https://github.com/RimasRaV1/orAI/releases/download/android-v0.1.0-beta.7/orAI-Live-Wallpaper.apk",
            size = 3,
            hash = parsed
        )
        val good = ByteArrayOutputStream()
        info.saveChecked("abc".byteInputStream(), good)
        assertEquals("abc", good.toString())

        for (bad in listOf("ab", "abcd", "abd")) {
            assertTrue(runCatching { info.saveChecked(bad.byteInputStream(), ByteArrayOutputStream()) }.isFailure)
        }
    }
}
