package cloud.temestudo.finder

import android.content.Context
import android.util.Log
import com.bumptech.glide.Glide
import com.bumptech.glide.GlideBuilder
import com.bumptech.glide.Registry
import com.bumptech.glide.annotation.GlideModule
import com.bumptech.glide.load.engine.cache.DiskCache
import com.bumptech.glide.module.AppGlideModule
import expo.modules.image.blurhash.BlurhashModule
import expo.modules.image.dataurls.Base64Module
import expo.modules.image.decodedsource.DecodedModule
import expo.modules.image.okhttp.ExpoImageOkHttpClientGlideModule
import expo.modules.image.svg.SVGModule
import expo.modules.image.thumbhash.ThumbhashModule

/**
 * The app's Glide, which draws the shelves' posters on the TV through expo-image (#3480). It stands in for
 * expo-image's own, whose disk cache is 250 MB whatever the app's limit is: Glide's processor does not run there
 * (with-finder-android.cjs), so it does not list expo-image's library modules either, and they are named here. Those of
 * AVIF and of moving pictures, which expo-image does not pass on, stay out: the artwork is JPEG and PNG.
 */
@GlideModule
class PosterGlide : AppGlideModule() {
    override fun applyOptions(context: Context, builder: GlideBuilder) {
        started = true
        builder.setDiskCache(DiskCache.Factory { VideoCache.posters(context) })
        // As expo-image's: a poster that fails is not a warning with its whole trace.
        builder.setLogLevel(Log.ERROR)
    }

    /** All of expo-image's: `app-config.test.ts` checks the list against its source. */
    override fun registerComponents(context: Context, glide: Glide, registry: Registry) {
        for (theirs in listOf(
            Base64Module(),
            BlurhashModule(),
            DecodedModule(),
            ExpoImageOkHttpClientGlideModule(),
            SVGModule(),
            ThumbhashModule(),
        )) theirs.registerComponents(context, glide, registry)
    }

    override fun isManifestParsingEnabled() = false

    companion object {
        /** Whether a poster was drawn: on the phone none is, and Glide never starts. */
        @Volatile internal var started = false
            private set
    }
}
