package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.exoplayer.audio.AudioSink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** Only TrueHD starts before its buffer is full (#5292). The TV itself was measured: a test's device has no such output. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28, 35], application = Application::class)
class EarlyTrueHdTest {
    @Test fun trueHdWaitsForAQuarterOfItsBuffer() {
        assertEquals(191_406, EarlyTrueHd.startOf(C.ENCODING_DOLBY_TRUEHD, 765_625))
    }

    @Test fun everyOtherSoundStartsAsAndroidSays() {
        for (encoding in listOf(C.ENCODING_AC3, C.ENCODING_E_AC3_JOC, C.ENCODING_DTS, C.ENCODING_DTS_HD, C.ENCODING_PCM_16BIT))
            assertNull(EarlyTrueHd.startOf(encoding, 40_000))
    }

    @Test fun theTrackIsStillMedia3s() {
        val config = AudioSink.AudioTrackConfig(C.ENCODING_PCM_16BIT, 48_000, android.media.AudioFormat.CHANNEL_OUT_STEREO, false, false, 40_000)
        val track = EarlyTrueHd.getAudioTrack(config, AudioAttributes.DEFAULT, C.AUDIO_SESSION_ID_UNSET.coerceAtLeast(0), RuntimeEnvironment.getApplication())
        assertEquals(48_000, track.sampleRate)
        track.release()
    }
}
