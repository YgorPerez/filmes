package cloud.temestudo.finder

import android.content.Context
import android.util.Log
import com.bumptech.glide.GlideBuilder
import com.bumptech.glide.annotation.GlideModule
import com.bumptech.glide.load.engine.cache.DiskCache
import com.bumptech.glide.module.AppGlideModule

/**
 * The app's Glide, which draws the shelves' posters on the TV through expo-image (#3480). It stands in for
 * expo-image's own, whose disk cache is 250 MB whatever the app's limit is (`excludeAppGlideModule` in
 * with-finder-android.cjs). Glide's processor finds expo-image's library modules; those of AVIF and of moving
 * pictures, which expo-image does not pass on, stay out: the artwork is JPEG and PNG.
 */
@GlideModule
class PosterGlide : AppGlideModule() {
    override fun applyOptions(context: Context, builder: GlideBuilder) {
        started = true
        builder.setDiskCache(DiskCache.Factory { VideoCache.posters(context) })
        // As expo-image's: a poster that fails is not a warning with its whole trace.
        builder.setLogLevel(Log.ERROR)
    }

    override fun isManifestParsingEnabled() = false

    companion object {
        /** Whether a poster was drawn: on the phone none is, and Glide never starts. */
        @Volatile internal var started = false
            private set
    }
}
