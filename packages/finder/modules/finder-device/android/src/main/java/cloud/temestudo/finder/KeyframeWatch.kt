package cloud.temestudo.finder

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.text.SubtitleParser

/** DIAGNOSTIC (#4809), never to be merged: where the first whole picture read since the last jump is, told to [backstage]. */
internal class KeyframeWatch(private val backstage: Backstage) : ExtractorsFactory {
    private val real = DefaultExtractorsFactory()

    override fun createExtractors() = real.createExtractors().map(::Watched).toTypedArray<Extractor>()
    override fun createExtractors(uri: Uri, responseHeaders: Map<String, List<String>>) =
        real.createExtractors(uri, responseHeaders).map(::Watched).toTypedArray<Extractor>()
    override fun setSubtitleParserFactory(factory: SubtitleParser.Factory) = apply { real.setSubtitleParserFactory(factory) }
    @Suppress("DEPRECATION") // DIAGNOSTIC: Media3 itself still calls it.
    override fun experimentalSetTextTrackTranscodingEnabled(enabled: Boolean) =
        apply { real.experimentalSetTextTrackTranscodingEnabled(enabled) }
    override fun experimentalSetCodecsToParseWithinGopSampleDependencies(codecs: Int) =
        apply { real.experimentalSetCodecsToParseWithinGopSampleDependencies(codecs) }

    private inner class Watched(private val extractor: Extractor) : Extractor by extractor {
        override fun getUnderlyingImplementation(): Extractor = extractor.underlyingImplementation
        override fun getSniffFailureDetails() = extractor.sniffFailureDetails
        override fun init(output: ExtractorOutput) = extractor.init(object : ExtractorOutput by output {
            override fun track(id: Int, type: Int) =
                output.track(id, type).let { if (type == C.TRACK_TYPE_VIDEO) Pictures(it) else it }
        })
        override fun seek(position: Long, timeUs: Long) {
            backstage.keyframeUs = C.TIME_UNSET
            extractor.seek(position, timeUs)
        }
    }

    private inner class Pictures(private val track: TrackOutput) : TrackOutput by track {
        override fun durationUs(durationUs: Long) = track.durationUs(durationUs)
        override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
            if (flags and C.BUFFER_FLAG_KEY_FRAME != 0 && backstage.keyframeUs == C.TIME_UNSET) backstage.keyframeUs = timeUs
            track.sampleMetadata(timeUs, flags, size, offset, cryptoData)
        }
    }
}
