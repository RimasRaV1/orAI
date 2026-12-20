package lt.orai.live

import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest

internal data class ReleaseAsset(
    val name: String,
    val size: Int,
    val downloadUrl: String
)

internal data class ReleaseEntry(
    val tagName: String,
    val draft: Boolean,
    val htmlUrl: String,
    val assets: List<ReleaseAsset>
)

internal data class ParsedSemVer(
    val major: Int,
    val minor: Int,
    val patch: Int,
    val beta: Int? // null = stable release (> any beta of same core version)
) : Comparable<ParsedSemVer> {
    override fun compareTo(other: ParsedSemVer): Int {
        if (major != other.major) return major.compareTo(other.major)
        if (minor != other.minor) return minor.compareTo(other.minor)
        if (patch != other.patch) return patch.compareTo(other.patch)
        return when {
            beta == null && other.beta == null -> 0
            beta == null -> 1
            other.beta == null -> -1
            else -> beta.compareTo(other.beta)
        }
    }

    companion object {
        fun parse(raw: String): ParsedSemVer? {
            var s = raw.trim()
            if (s.startsWith("android-", ignoreCase = true)) s = s.substring(8)
            if (s.startsWith("v", ignoreCase = true)) s = s.substring(1)
            val dash = s.indexOf('-')
            val core = if (dash >= 0) s.substring(0, dash) else s
            val pre = if (dash >= 0) s.substring(dash + 1) else null
            val parts = core.split('.')
            if (parts.size != 3) return null
            val major = parts[0].toIntOrNull() ?: return null
            val minor = parts[1].toIntOrNull() ?: return null
            val patch = parts[2].toIntOrNull() ?: return null
            val beta = if (pre == null) null else {
                val stripped = pre.removePrefix("beta.").removePrefix("Beta.").removePrefix("rc.")
                val digits = stripped.takeWhile { it.isDigit() }
                digits.toIntOrNull() ?: return null
            }
            return ParsedSemVer(major, minor, patch, beta)
        }
    }
}

internal data class ReleaseInfo(
    val version: String,
    val apkName: String,
    val download: String,
    val size: Int,
    val sha256Url: String? = null,
    val hash: String? = null
) {
    fun saveChecked(input: InputStream, output: OutputStream) {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(65536)
        var copied = 0
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            copied += n
            require(copied <= size)
            output.write(buffer, 0, n)
            digest.update(buffer, 0, n)
        }
        require(copied == size)
        if (!hash.isNullOrBlank()) {
            val actual = digest.digest().joinToString("") { "%02x".format(it) }
            require(actual.equals(hash, ignoreCase = true))
        }
    }

    companion object {
        const val REPO = "RimasRaV1/orAI"
        const val RELEASES_API = "https://api.github.com/repos/$REPO/releases?per_page=10"
        const val RELEASES_PAGE = "https://github.com/$REPO/releases"
        private const val MAX_APK_BYTES = 200_000_000

        fun isAllowedUrl(url: String): Boolean =
            url.startsWith("https://github.com/$REPO/") ||
                url.startsWith("https://api.github.com/repos/$REPO/")

        fun isNewerVersion(remote: String, current: String): Boolean {
            val r = ParsedSemVer.parse(remote) ?: return false
            val c = ParsedSemVer.parse(current) ?: return false
            return r > c
        }

        fun normalizeVersionLabel(tagName: String): String {
            var s = tagName.trim()
            if (s.startsWith("android-", ignoreCase = true)) s = s.substring(8)
            if (s.startsWith("v", ignoreCase = true)) s = s.substring(1)
            return s
        }

        fun parseSha256Sums(text: String, fileName: String): String? {
            val hex = Regex("^[0-9a-fA-F]{64}$")
            for (line in text.lineSequence()) {
                val trimmed = line.trim()
                if (trimmed.isEmpty()) continue
                val parts = trimmed.split(Regex("\\s+"), limit = 2)
                if (parts.size == 2 && hex.matches(parts[0])) {
                    val name = parts[1].removePrefix("*").trim()
                    if (name.equals(fileName, ignoreCase = true)) {
                        return parts[0].lowercase()
                    }
                }
            }
            return null
        }

        fun selectAndroidRelease(entries: List<ReleaseEntry>, currentVersion: String): ReleaseInfo? {
            var bestVer: ParsedSemVer? = null
            var bestInfo: ReleaseInfo? = null
            for (entry in entries) {
                if (entry.draft) continue
                val apk = entry.assets.firstOrNull {
                    it.name.endsWith(".apk", ignoreCase = true) &&
                        it.size in 1..MAX_APK_BYTES &&
                        isAllowedUrl(it.downloadUrl)
                } ?: continue
                val parsed = ParsedSemVer.parse(entry.tagName) ?: continue
                if (!isNewerVersion(entry.tagName, currentVersion)) continue
                val sums = entry.assets.firstOrNull {
                    (it.name.equals("SHA256SUMS.txt", ignoreCase = true) ||
                        it.name.equals("SHA256.txt", ignoreCase = true)) &&
                        isAllowedUrl(it.downloadUrl)
                }
                if (bestVer == null || parsed > bestVer) {
                    bestVer = parsed
                    bestInfo = ReleaseInfo(
                        version = normalizeVersionLabel(entry.tagName),
                        apkName = apk.name,
                        download = apk.downloadUrl,
                        size = apk.size,
                        sha256Url = sums?.downloadUrl
                    )
                }
            }
            return bestInfo
        }
    }
}
