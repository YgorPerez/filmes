package cloud.temestudo.finder

import android.app.Application
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.core.view.allViews
import java.net.SocketException
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowNetworkCapabilities

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class DownloadTest {
    @get:Rule val screens = Screens()

    private val app get() = RuntimeEnvironment.getApplication()
    private val film = Download("bruno", "Bruno", "tt9000102", "Sal e Ferrugem", 720)

    private fun DownloadStore.save(film: Download, input: java.io.InputStream, length: Long, progress: (Long) -> Unit) {
        Pending(film) { true }.use {
            it.copy(input, length, progress)
            it.publish()
        }
    }

    private val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
    private fun device() = FinderStore(app) { key }

    @Test fun firstTransferCannotPublishAfterPairingChanges() {
        val device = device()
        device.pair("first.grant")
        device.beginDownload("first.grant", film).use { pending ->
            pending.copy("clip".byteInputStream(), 4) {}
            val replacement = org.json.JSONObject().put("deviceToken", "another.grant")
            assertThrows(IllegalStateException::class.java) { device().acceptGrant(replacement) }
            val revoked = mutableListOf<String>()
            device().logout { revoked.add(it) }
            assertEquals(listOf("first.grant"), revoked)
            assertEquals("{}", device().acceptGrant(replacement))
            assertThrows(IllegalStateException::class.java) { pending.publish() }
        }
        assertEquals("another.grant", device.deviceToken())
        assertTrue(DownloadStore(app).profiles().isEmpty())
        assertThrows(IllegalStateException::class.java) { device.beginDownload("first.grant", film) }
    }

    @Test fun revokedFirstTransferCannotFollowTheNextPairing() {
        val device = device()
        device.pair("first.grant")
        device.beginDownload("first.grant", film).use { pending ->
            pending.copy("clip".byteInputStream(), 4) {}
            device.revoke("first.grant")
            assertTrue(DownloadStore(app).profiles().isEmpty())
            device.pair("another.grant")
            assertThrows(IllegalStateException::class.java) { pending.publish() }
        }
        assertTrue(DownloadStore(app).profiles().isEmpty())
    }

    @Test fun revocationStopsPublicationButKeepsCompletedFilms() {
        val device = device()
        device.pair("first.grant")
        val store = DownloadStore(app)
        store.save(film, "clip".byteInputStream(), 4) {}
        device.beginDownload("first.grant", film).use { pending ->
            pending.copy("new".byteInputStream(), 3) {}
            device.revoke("first.grant")
            assertThrows(IllegalStateException::class.java) { pending.publish() }
        }
        assertNull(device.deviceToken())
        assertEquals("clip", store.file(film.person, film.id)!!.readText())
        val grant = org.json.JSONObject().put("deviceToken", "another.grant")
        assertThrows(IllegalStateException::class.java) { device().acceptGrant(grant) }
        device().logout { fail("Already revoked") }
        assertNull(store.file(film.person, film.id))
        assertEquals("{}", device().acceptGrant(grant))
    }

    @Test fun signingOutJustBeforePublicationLeavesNoFiles() {
        val device = device()
        device.pair("first.grant")
        device.beginDownload("first.grant", film).use { pending ->
            pending.copy("clip".byteInputStream(), 4) {}
            device().signOut()
            assertThrows(IllegalStateException::class.java) { pending.publish() }
        }
        assertNull(device.deviceToken())
        assertFalse(java.io.File(app.filesDir, "downloads").exists())
    }

    @Test fun cellularRequiresConsentAndWifiUsesOnlyItsOwnSockets() {
        val network = requireNotNull(app.getSystemService(ConnectivityManager::class.java).activeNetwork)
        val cellular = shadowOf(ShadowNetworkCapabilities.newInstance()).addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR)
        val wifi = shadowOf(ShadowNetworkCapabilities.newInstance()).addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
        assertNull(network.downloadClient(cellular, false))
        assertNull(network.downloadClient(null, false))
        assertNotNull(network.downloadClient(cellular, true))
        assertSame(network.socketFactory, network.downloadClient(wifi, false)!!.socketFactory)
    }

    @Test fun interruptedFirstCopyAndRetrySurviveOfflineRestartForEachViewer() {
        val other = film.copy(person = "iara", name = "Iara")
        DownloadStore(app).save(other, "hers".byteInputStream(), 4) {}
        assertThrows(SocketException::class.java) {
            DownloadStore(app).save(film, "half".byteInputStream(), 8) {
                throw SocketException("Wi-Fi lost")
            }
        }
        val offline = DownloadStore(app)
        assertEquals(mapOf("iara" to "Iara"), offline.profiles())
        assertNull(offline.file(film.person, film.id))
        assertEquals("hers", offline.file(other.person, other.id)!!.readText())
        offline.save(film, "complete".byteInputStream(), 8) {}
        val restarted = DownloadStore(app)
        assertEquals(mapOf("iara" to "Iara", "bruno" to "Bruno"), restarted.profiles())
        assertEquals("complete", restarted.file(film.person, film.id)!!.readText())
        assertEquals("hers", restarted.file(other.person, other.id)!!.readText())
    }

    @Test fun losingTheBoundSocketMidTransferKeepsThePreviousFilm() {
        val store = DownloadStore(app)
        store.save(film, "clip".byteInputStream(), 4) {}
        val disconnected = object : java.io.ByteArrayInputStream("cl".toByteArray()) {
            override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                if (available() == 0) throw SocketException("Wi-Fi lost")
                return super.read(buffer, offset, length)
            }
        }
        assertThrows(SocketException::class.java) { store.save(film, disconnected, 4) {} }
        assertEquals("clip", store.file(film.person, film.id)!!.readText())
        assertTrue(java.io.File(app.filesDir, "downloads").listFiles()!!.none { it.name.endsWith(".part") })
    }

    @Test fun unknownLengthCannotReplaceACompleteCopy() {
        val store = DownloadStore(app)
        store.save(film, "clip".byteInputStream(), 4) {}
        assertThrows(IllegalStateException::class.java) {
            store.save(film, "cl".byteInputStream(), -1) {}
        }
        assertEquals("clip", store.file(film.person, film.id)!!.readText())
    }

    @Test fun anotherPairingCannotInheritThePreviousAccountsFiles() {
        val device = device()
        device.pair("first.grant")
        val store = DownloadStore(app)
        store.save(film, "clip".byteInputStream(), 4) {}
        assertThrows(IllegalStateException::class.java) { device.pair("another.grant") }
        assertEquals("first.grant", device.deviceToken())
        val sent = mutableListOf<String>()
        device.logout {
            assertNull(device().deviceToken())
            assertTrue(store.profiles().isEmpty())
            sent.add(it)
        }
        assertEquals(listOf("first.grant"), sent)
        device.pair("another.grant")
        assertTrue(store.profiles().isEmpty())
    }

    class OfflinePhone : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override fun requestSource(body: org.json.JSONObject, done: (org.json.JSONObject?) -> Unit) {
            fail("Local playback must never resolve a remote source")
        }
    }

    @org.robolectric.annotation.Implements(DeviceRecords::class)
    internal class UnprotectedProfile {
        @org.robolectric.annotation.Implementation
        fun read(record: DeviceRecord): String? = if (record == DeviceRecord.LOCKS) """{"bruno":false}""" else null
    }

    @org.robolectric.annotation.Implements(PlaybackStarts::class)
    internal class Interruptions {
        companion object { var seeks = 0 }
        @org.robolectric.annotation.Implementation
        fun interrupted(how: StartInterruption) {
            if (how == StartInterruption.SEEK) seeks++
        }
    }

    @Config(shadows = [UnprotectedProfile::class, PausedTitle::class, PlayerEvents::class, Interruptions::class])
    @Test fun phoneSkipsWithinTheDownload() = checkDownloadSkips()

    @Config(shadows = [UnprotectedProfile::class, PausedTitle::class, PlayerEvents::class, Interruptions::class])
    @Test fun tvSkipsWithinTheDownload() {
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        checkDownloadSkips()
    }

    private fun checkDownloadSkips() {
        DownloadStore(app).save(film, "clip".byteInputStream(), 4) {}
        val intent = android.content.Intent(app, OfflinePhone::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9000102","position":5000}""")
        val screen = screens.open(OfflinePhone::class.java, intent).get().window.decorView
        val player = screen.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single().player!!
        val bar = screen.allViews.filterIsInstance<android.widget.SeekBar>().first()
        fun press(label: String) = screen.allViews.single { it.contentDescription == label }.performClick()
        Interruptions.seeks = 0
        press("Avançar 10 segundos")
        assertEquals(5_000L, player.currentPosition)
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        assertTrue(bar.isEnabled)
        PlayerEvents.listener.onPlayerError(androidx.media3.common.PlaybackException("unplayable", null,
            androidx.media3.common.PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND))
        press("Avançar 10 segundos")
        assertEquals(5_000L, player.currentPosition)
        press("Voltar 10 segundos")
        assertEquals(5_000L, player.currentPosition)
        assertEquals(0, Interruptions.seeks)
        assertFalse(bar.isEnabled)
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        press("Avançar 10 segundos")
        assertEquals(1, Interruptions.seeks)
        assertEquals(15_000L, player.currentPosition)
        assertEquals(15_000, bar.progress)
        press("Voltar 10 segundos")
        assertEquals(5_000, bar.progress)
        press("Voltar 10 segundos")
        assertEquals(0L, player.currentPosition)
        player.seekTo(player.duration - 3_000)
        press("Avançar 10 segundos")
        // Media3 can report the last playable millisecond for a seek to the end.
        assertTrue(player.currentPosition in (player.duration - 1)..player.duration)
        assertEquals(player.currentPosition.toInt(), bar.progress)
    }

    @Config(shadows = [UnprotectedProfile::class, PausedTitle::class, PlayerEvents::class])
    @Test fun downloadResumesAfterPlaybackFailure() {
        DownloadStore(app).save(film, "clip".byteInputStream(), 4) {}
        val intent = android.content.Intent(app, OfflinePhone::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9000102","position":5000}""")
        fun open() = screens.open(OfflinePhone::class.java, intent).get()
        fun OfflinePhone.player() = window.decorView.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single().player!!
        var activity = open()
        for (position in listOf(23_000L, 0L, androidx.media3.common.C.TIME_UNSET, 61_000L)) {
            PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
            PlayerEvents.at = position
            try {
                PlayerEvents.listener.onPlayerError(androidx.media3.common.PlaybackException("unplayable", null,
                    androidx.media3.common.PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND))
                screens.close(activity)
            } finally {
                PlayerEvents.at = null
            }
            activity = open()
            assertEquals(23_000L, activity.player().currentPosition)
        }
    }

    @Config(shadows = [UnprotectedProfile::class, SilentTitle::class, PlayerEvents::class])
    @Test fun aTelevisionReopensAnEpisodeWithoutResolvingItOnline() {
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val episode = film.copy(id = "tt9050713", title = "Vila Serena · T2E1 · Inverno", show = "tt9050701", season = 2, number = 1)
        DownloadStore(app).save(episode, "clip".byteInputStream(), 4) {}
        // The level she left the série at, online.
        TitleVolume(app, "bruno", "tt9050701").move(60)
        val intent = android.content.Intent(app, OfflinePhone::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9050713"}""")
        val activity = screens.open(OfflinePhone::class.java, intent).get()
        assertFalse(activity.isFinishing)
        val content = activity.findViewById<android.view.ViewGroup>(android.R.id.content)
        val player = content.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single().player!!
        assertEquals(DownloadStore(app).file("bruno", episode.id)!!.absolutePath, player.url)
        assertTrue(player.playWhenReady)
        assertEquals(.6f, player.volume)
    }

    @Config(shadows = [UnprotectedProfile::class, SilentTitle::class, PlayerEvents::class])
    @Test fun aYearLaterThePhoneStartsOnlyTheLocalFileWithNoGrant() {
        val store = DownloadStore(app)
        store.save(film, "clip".byteInputStream(), 4) {}
        org.robolectric.shadows.ShadowSystemClock.advanceBy(java.time.Duration.ofDays(365))
        val intent = android.content.Intent(app, OfflinePhone::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9000102"}""")
        val activity = screens.open(OfflinePhone::class.java, intent).get()
        assertFalse(activity.isFinishing)
        val content = activity.findViewById<android.view.ViewGroup>(android.R.id.content)
        val video = content.allViews.filterIsInstance<PhoneVideo>().single()
        assertTrue(content.allViews.none { it is android.widget.VideoView })
        val player = video.view!!.player!!
        val path = store.file("bruno", film.id)!!.absolutePath
        assertEquals(path, player.url)
        assertTrue(player.playWhenReady)
        assertTrue(content.allViews.filterIsInstance<android.widget.TextView>().any { it.text == film.title })
        assertTrue(content.allViews.none { it is android.widget.Button && it.isShown && it.text.contains("Fonte") })
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        player.seekTo(13000)
        activity.finish()
        assertNull(shadowOf(activity).resultIntent)
        PlayerEvents.listener.onPlayerError(androidx.media3.common.PlaybackException("unplayable", null,
            androidx.media3.common.PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND))
        shadowOf(android.os.Looper.getMainLooper()).idle()
        assertEquals(path, player.url)
        assertTrue(content.allViews.filterIsInstance<android.widget.TextView>()
            .any { it.visibility == android.view.View.VISIBLE && it.text == "Não foi possível reproduzir o título baixado." })
    }

    @Config(shadows = [UnprotectedProfile::class, SilentTitle::class, PlayerEvents::class])
    @Test fun aDownloadThisDeviceDoesNotDecodeSaysSoInPlaceOfPlayingItsSound() {
        DownloadStore(app).save(film, "clip".byteInputStream(), 4) {}
        val intent = android.content.Intent(app, OfflinePhone::class.java)
            .putExtra("viewing", """{"offline":true,"person":"bruno","film":"tt9000102"}""")
        val activity = screens.open(OfflinePhone::class.java, intent).get()
        val theora = androidx.media3.common.Format.Builder().setId("0").setSampleMimeType("video/theora").build()
        PlayerEvents.listener.onTracksChanged(androidx.media3.common.Tracks(listOf(androidx.media3.common.Tracks.Group(
            androidx.media3.common.TrackGroup(theora), false,
            intArrayOf(androidx.media3.common.C.FORMAT_UNSUPPORTED_SUBTYPE), booleanArrayOf(false)))))
        PlayerEvents.listener.onPlaybackStateChanged(androidx.media3.common.Player.STATE_READY)
        shadowOf(android.os.Looper.getMainLooper()).idle()
        assertTrue(activity.findViewById<android.view.ViewGroup>(android.R.id.content).allViews.filterIsInstance<android.widget.TextView>()
            .any { it.isShown && it.text == "Não foi possível reproduzir o título baixado." })
        activity.finish()
    }

    @Test fun onlyCompleteFilmsSurviveRestartForTheirProfile() {
        val store = DownloadStore(app)
        val progress = mutableListOf<Long>()
        store.save(film, "clip".byteInputStream(), 4) { progress.add(it) }
        assertEquals(4L, progress.last())
        assertThrows(IllegalStateException::class.java) {
            store.save(film, "short".byteInputStream(), 100) {}
        }
        val reopened = DownloadStore(app)
        assertEquals(listOf(film), reopened.library("bruno"))
        assertTrue(reopened.library("iara").isEmpty())
        assertNull(reopened.file("iara", film.id))
        assertEquals("clip", reopened.file("bruno", film.id)!!.readText())
        FinderStore(app).signOut()
        assertNull(reopened.file("bruno", film.id))
    }
}
