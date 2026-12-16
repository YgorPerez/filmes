package cloud.temestudo.finder

import android.app.Application
import android.media.MediaPlayer
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowMediaPlayer
import org.robolectric.shadows.util.DataSource
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LivePlayerTest {
    @Test fun onlyTheLatestInvitationCanStartAFilmOnce() {
        var now = 0L
        val ready = ReadyPlayer { now }
        val command = ready.state().put("type", "start").put("film", "tt9000102")
        now += 11000
        assertNull(ready.accept(command))
        val fresh = ready.state().put("type", "start").put("film", "tt9000102")
        assertEquals("tt9000102", ready.accept(fresh))
        assertNull(ready.accept(fresh))
    }
    @Test fun reportsThePlayerAfterSeekAndIgnoresRepeatedOrLateCommands() {
        val source = "file:///fixture.mp4"
        ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource(source), ShadowMediaPlayer.MediaInfo(60000, 0))
        val media = MediaPlayer()
        media.setDataSource(source)
        media.prepare()
        var now = 0L
        val player = LivePlayer(media, "tt9000102", 1, source = 3) { now }
        assertEquals(3, player.state().getInt("source"))
        val play = player.state().put("type", "play")
        player.applyCommand(play)
        assertTrue(media.isPlaying)
        media.pause()
        player.applyCommand(play)
        assertFalse(media.isPlaying)
        player.applyCommand(player.state().put("type", "seek").put("position", 15000))
        shadowOf(media).invokeSeekCompleteListener()
        assertEquals(15000, player.state().getInt("position"))
        media.start()
        val pause = player.state().put("type", "pause")
        now += 11000
        player.applyCommand(pause)
        assertTrue(media.isPlaying)
        player.applyCommand(player.state().put("type", "pause"))
        assertFalse(player.state().getBoolean("playing"))
        val saved = player.positionFor("bruno")
        assertEquals("bruno", saved.getString("person"))
        assertEquals("tt9000102", saved.getString("film"))
        assertEquals(15000, saved.getInt("position"))
        media.release()
    }
}
