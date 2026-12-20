package cloud.temestudo.finder

import android.content.Context
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import com.facebook.cache.disk.DiskCacheConfig
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.modules.fresco.FrescoModule
import com.facebook.react.shell.MainPackageConfig
import java.io.File
import org.json.JSONObject

/** Only immutable, locally resolved torrent files. The engine's port changes
 * between sessions. Signed links, relays and downloads never enter this cache. */
internal object VideoCache {
    private const val MB = 1024L * 1024
    private val file = Regex("http://127[.]0[.]0[.]1:[0-9]+/([a-f0-9]{40}/[0-9]+)")
    internal fun identity(url: String) = file.matchEntire(url)?.groupValues?.get(1)
    internal fun budget(available: Long, limit: Int) =
        minOf(available.coerceAtLeast(0) / 10, limit.coerceIn(0, 4096) * MB)
    private var current: SimpleCache? = null
    private var capacity = 0L
    private fun settings(context: Context) = context.getSharedPreferences("video-cache", Context.MODE_PRIVATE)
    private fun limit(context: Context) = settings(context).getInt("limit", 4096)

    internal fun pageBudget(context: Context) =
        minOf(32 * MB, budget(context.cacheDir.usableSpace, limit(context)) / 10)

    private fun artworkBudget(context: Context) =
        minOf(64 * MB, budget(context.cacheDir.usableSpace, limit(context)) / 5)

    fun images(context: Context): MainPackageConfig {
        val bytes = artworkBudget(context)
        val disk = DiskCacheConfig.newBuilder(context)
            .setMaxCacheSize(bytes)
            .setMaxCacheSizeOnLowDiskSpace(bytes / 2)
            .setMaxCacheSizeOnVeryLowDiskSpace(bytes / 4)
            .build()
        val config = FrescoModule.getDefaultConfigBuilder(BridgeReactContext(context))
            .setMainDiskCacheConfig(disk).setDiskCacheEnabled(bytes > 0).build()
        return MainPackageConfig(config)
    }

    @Synchronized fun clear(context: Context) {
        if (Fresco.hasBeenInitialized()) Fresco.getImagePipeline().clearCaches()
        current?.release()
        current = null
        SimpleCache.delete(File(context.cacheDir, "video"), StandaloneDatabaseProvider(context.applicationContext))
    }

    @Synchronized fun configure(context: Context, input: JSONObject): JSONObject {
        if (input.has("limit")) {
            val limit = input.getInt("limit")
            require(limit in listOf(0, 512, 1024, 2048, 4096))
            settings(context).edit().putInt("limit", limit).apply()
            clear(context)
        }
        if (input.optBoolean("clear")) clear(context)
        return JSONObject().put("limit", limit(context)).put("available", budget(context.cacheDir.usableSpace, limit(context)) / MB)
    }

    @Synchronized fun factory(context: Context, url: String): DefaultMediaSourceFactory? {
        val key = identity(url) ?: return null
        val app = context.applicationContext
        val bytes = budget(app.cacheDir.usableSpace, limit(app)) - pageBudget(app) - artworkBudget(app)
        if (bytes < 8 * MB) return null
        if (current == null || bytes < capacity) {
            current?.release()
            capacity = bytes
            current = SimpleCache(File(app.cacheDir, "video"), LeastRecentlyUsedCacheEvictor(bytes),
                StandaloneDatabaseProvider(app))
        }
        val upstream = DefaultDataSource.Factory(app)
        val cached = CacheDataSource.Factory().setCache(requireNotNull(current))
            .setUpstreamDataSourceFactory(upstream)
            .setCacheKeyFactory { spec -> if (spec.uri.toString() == url) key else android.util.Base64.encodeToString(java.security.MessageDigest.getInstance("SHA-256").digest(spec.uri.toString().encodeToByteArray()), android.util.Base64.NO_WRAP) }
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
        return DefaultMediaSourceFactory(cached)
    }
}
