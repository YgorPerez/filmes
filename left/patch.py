import sys
f='packages/finder/modules/finder-device/android/src/test/java/TitleMedia.kt'
s=open(f).read()
a='        var at: Long? = null\n'
assert s.count(a)==1
s=s.replace(a,a+'        /** Throwaway: the frames put on the screen. */\n        var drawn: Int? = null\n')
a='    @Implementation fun getPlaybackState(): Int = held?.state'
assert s.count(a)==1
s=s.replace(a,'''    @Implementation fun getVideoFormat(): androidx.media3.common.Format? =
        if (drawn != null) androidx.media3.common.Format.Builder().setFrameRate(24f).build() else itself("getVideoFormat")
    @Implementation fun getVideoDecoderCounters(): androidx.media3.exoplayer.DecoderCounters? =
        drawn?.let { androidx.media3.exoplayer.DecoderCounters().apply { renderedOutputBufferCount = it } } ?: itself("getVideoDecoderCounters")
'''+a)
open(f,'w').write(s)
