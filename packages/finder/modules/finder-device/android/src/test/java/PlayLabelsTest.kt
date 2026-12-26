package cloud.temestudo.finder

import android.app.Application
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The labels of packages/finder/play-labels-golden.json, which the web's play-labels.test.ts reads
 * too (#2097): the sources, the audio tracks and the notices after a switch say the same on both.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PlayLabelsTest {
    private val golden: JSONObject by lazy {
        val file = listOf("../../../play-labels-golden.json", "packages/finder/play-labels-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }

    private fun JSONObject.text(key: String) = if (has(key) && !isNull(key)) getString(key) else null
    private fun JSONArray.objects() = List(length()) { getJSONObject(it) }
    private fun JSONArray.texts() = List(length()) { getString(it) }

    @Test fun eachSourceIsNumberedWithItsPictureSizeAndProvider() {
        for (case in golden.getJSONArray("sources").objects()) {
            val detail = SourceDetail.list(JSONArray().put(case.getJSONObject("detail"))).single()
            assertEquals(case.getString("summary"), sourceSummary(detail))
            assertEquals(case.getString("label"), sourceLabel(detail))
            assertEquals(case.getJSONArray("badges").texts(), sourceGroups(listOf(detail), 0).single().rows.single().badges)
            val playing = case.getJSONObject("playing")
            assertEquals(PlayingDetails(playing.getString("picture"), playing.text("provider"), playing.text("release"),
                playing.text("audio")), playingDetails(JSONArray().put(case.getJSONObject("detail")), detail.next))
        }
    }

    @Test fun aSourceSpeaksItsLanguagesByName() {
        for (case in golden.getJSONArray("spoken").objects())
            assertEquals(case.getString("label"), spokenLabel(case.getJSONArray("audio").texts(), case.text("channels")))
    }

    @Test fun anAudioTrackSaysItsNumberLanguageChannelsAndCodec() {
        for (case in golden.getJSONArray("audioTracks").objects()) {
            val track = case.getJSONObject("track")
            assertEquals(case.getString("label"), audioTrackLabel(track.getInt("position"), track.text("language"),
                track.text("label"), if (track.has("channels")) track.getInt("channels") else null, track.text("codec")))
        }
    }

    @Test fun aRowOfVozSaysItsLanguageAndWhatDiffersOnlyWhenTwoReadTheSame() {
        for (case in golden.getJSONArray("voice").objects()) {
            val tracks = case.getJSONArray("tracks").objects().map {
                VoiceTrack(it.getInt("position"), it.text("language"), if (it.has("channels")) it.getInt("channels") else null,
                    audioRole(it.text("label")))
            }
            assertEquals(case.getJSONArray("rows").objects().map { VoiceRow(it.getString("label"), it.text("note")) }, voiceRows(tracks))
        }
    }

    @Test fun aSwitchIsToldInAShortNotice() {
        for (case in golden.getJSONArray("notices").objects()) {
            val change = case.getJSONObject("change")
            val switch = when (change.getString("kind")) {
                "source" -> Switch.Source(change.getString("label"), 
                    change.text("previous")?.let { PlaybackRecovery.LeftSource.valueOf(it.uppercase()) })
                "audio" -> Switch.Audio(change.getString("label"))
                else -> Switch.Subtitle(change.text("label"))
            }
            assertEquals(case.getString("notice"), switchNotice(switch))
        }
    }
}
