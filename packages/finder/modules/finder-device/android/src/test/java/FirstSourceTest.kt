package cloud.temestudo.finder

import android.net.NetworkCapabilities
import android.os.Looper
import androidx.media3.common.Player
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

/**
 * A film, an episode, a title she comes back to and the next episode start by the first suitable file (#6247), on the
 * phone and on the TV. The server, the links and the hosts take the time each scene gives them.
 */
class FirstSourceTest : PickScenes() {
    private val uhd = File(1, 2160)
    private val hd = File(2, 1080)
    private val other = File(3, 1080)
    private val sd = File(4, 720)

    private enum class Mode(val session: String) {
        FILM(""),
        EPISODE(""""episode":{"episode":"EPISODE","season":2,"number":1,"title":"Inverno","code":"T2E1"},"""),
        /** Continuar says the height that played last. */
        RESUME(""""resolution":2160,"""),
    }

    /** One play from its tap. The server answers its first request with [leads], or says that one did not open. */
    private inner class Start(mode: Mode, tv: Boolean, val leads: File, val refusal: Boolean = false, val server: Long = 500,
                              /** The addons that answer later, and when. None: an older server, or all of them answered. */
                              val late: List<File> = emptyList(), val lateAt: Long = 0, audio: String = "de",
                              last: Int = 2160, profile: String = "",
                              /** The server gives its first file by another link. */ val renewed: Boolean = false) {
        val viewing = plays(two = false, tv = tv, episode = mode.session.replace("EPISODE", show).replace("2160", "$last"), audio = audio,
            profile = profile).viewing
        var now = 0L
        private var heard = 0
        private val due = mutableListOf<Pair<Long, () -> Unit>>()
        /** When each file was asked for beside the first. */
        val asked = linkedMapOf<File, Long>()
        /** Every file that got the decoder, and the one whose picture moved first. */
        val loaded = mutableListOf<File>()
        var startedAt: Long? = null
        var started: File? = null
        /** The most files with a player at once before the picture. */
        var most = 0
        private val moved = PacedPlayer.moving
        /** How long there was no moving picture since the tap. */
        val waited get() = now - (PacedPlayer.moving - moved)
        private val early = files
        private val whole = (files + late).sortedBy { it.n }

        private fun answer(file: File?) = (file?.let(::source) ?: JSONObject().put("error", "no_source"))
            .put("remaining", if (file == null) 0 else files.size)
            .apply { if (late.isNotEmpty() && file != null && files.size < whole.size) put("more", true) }

        private fun refusal(file: File) = JSONObject().put("advance", source(file).apply {
            remove("url")
            put("reason", "no_source").put("remaining", files.size - 1)
        }).put("sourceDetails", source(file).getJSONArray("sourceDetails")).put("sources", source(file).getJSONArray("sources"))
            .put("originalAudio", source(file).getJSONArray("originalAudio"))
            .apply { if (late.isNotEmpty()) put("more", true) }

        private fun hear() {
            while (heard < viewing.asked.size) {
                val body = viewing.asked[heard++]
                val reply = viewing.answer
                due += if (heard == 1) now + server to { reply(if (refusal) refusal(leads) else answer(leads).apply { if (renewed) put("url", "${leads.url}/renewed") }) }
                    else { val file = chosen(body); now + 500 + (file?.let(links::get) ?: 0) to { reply(answer(file)) } }
            }
            val waiting = viewing.beside.toList()
            viewing.beside.clear()
            for ((body, reply) in waiting) {
                if (body.optBoolean("list")) due += maxOf(now, lateAt) to {
                    files = whole
                    reply(source(whole.first()).apply { remove("url") })
                }
                val file = whole.find { it.id == body.optString("expectedFile") } ?: continue
                asked.putIfAbsent(file, now)
                due += now + (links[file] ?: 300) to { reply(if (file in refused) JSONObject().put("error", "no_source") else source(file)) }
            }
            due.filter { it.first <= now }.also { due -= it.toSet() }.forEach { it.second() }
        }

        fun goesOn(ms: Long) = repeat((ms / 250).toInt()) {
            hear()
            now += 250
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(250))
            for (player in PacedPlayer.players.toList()) {
                player.full = player.held >= 60_000
                player.pass()
            }
            shadowOf(Looper.getMainLooper()).idle()
            val open = viewing.takeUnless { it.isFinishing }?.player()
            files.find { it.url == open?.url }?.let { if (loaded.lastOrNull() != it) loaded += it }
            if (startedAt == null) most = maxOf(most, PacedPlayer.players.count { !it.gone && it.opened != null })
            if (startedAt == null && PacedPlayer.moving > moved) {
                startedAt = now
                started = files.find { it.url == open?.url }
            }
        }

        fun starts(within: Long): Start {
            while (startedAt == null && now < within) goesOn(250)
            assertNotNull("No picture in $within ms: $this", startedAt)
            return this
        }
        override fun toString() = "started ${started?.n} at $startedAt, asked ${asked.map { "${it.key.n} at ${it.value}" }}, loaded ${loaded.map { it.n }}"
    }

    private fun scene(vararg listed: File) {
        // The screens of the scenes before only slow this one.
        screens.closeAll()
        reset()
        links.clear()
        refused.clear()
        originals = listOf("de")
        files = listed.toList()
        title = "tt90508${10 + scenes++}"
        files.forEach { rate(it, 4.0) }
    }
    private var scenes = 0
    /** No scene finds the file that another one kept. */
    private val show get() = title.replace("tt", "tt7")
    private fun File.silent() = rate(this, null)
    /** Each way to play on one of the two screens, for a scene whose rule asks nothing of the screen. */
    private fun eachMode(first: Boolean = false, run: (Mode, Boolean) -> Unit) { for (mode in Mode.entries) run(mode, first xor (mode.ordinal % 2 == 0)) }
    private fun each(run: (Mode, Boolean) -> Unit) { for (mode in Mode.entries) for (tv in listOf(false, true)) run(mode, tv) }

    /** The first file the server tried did not open, and the app goes on by the list: the 4K takes long, the 1080p does not. */
    @Test fun aReady1080pDoesNotWaitForThe4K() = each { mode, tv ->
        scene(other, uhd, hd)
        refused += other
        links[uhd] = 20_000
        val play = Start(mode, tv, leads = other, refusal = true).starts(8_000)
        assertEquals("$mode $play", hd, play.started)
        // The list at 0.5 s, the link, and the seconds that the player wants before the picture.
        assertTrue("$mode $play", play.startedAt!! <= if (mode == Mode.EPISODE) 5_500 else 3_000)
        assertEquals("$mode $play", listOf(hd), play.loaded)
        // The 4K answers much later: nothing moves the film from its file.
        play.goesOn(3_000)
        assertEquals("$mode $play", listOf(hd), play.loaded)
    }

    /** The file that the server opened sends nothing. Another is asked for at three seconds of the tap, and takes over by eight. */
    @Test fun aFirstFileThatSendsNothingGivesItsPlace() = each { mode, tv ->
        scene(uhd, hd, sd)
        uhd.silent()
        val play = Start(mode, tv, leads = uhd).starts(10_000)
        assertEquals("$mode $play", hd, play.started)
        assertTrue("$mode $play", play.startedAt!! <= 8_000)
        assertEquals("$mode $play", hd, play.asked.keys.first())
        assertEquals("$mode $play", listOf(uhd, hd), play.loaded)
        // One decoder, and one file with sound at a time.
        assertEquals("$mode $play", 1, play.most)
        assertEquals("$mode $play", 1, PacedPlayer.concurrent)
    }

    /** A list of one file, which sends nothing. An addon answers at three seconds with a 1080p. */
    @Test fun aLateAddonTakesPart() = each { mode, tv ->
        scene(uhd)
        uhd.silent()
        rate(hd, 4.0)
        val play = Start(mode, tv, leads = uhd, late = listOf(hd), lateAt = 3_000).starts(10_000)
        assertEquals("$mode $play", hd, play.started)
        assertTrue("$mode $play", play.startedAt!! <= 9_000)
    }

    /** A profile that only prefers the original, in a title made in German: a dub that is ready first does not take its place. */
    @Test fun aReadyDubDoesNotStartBeforeTheOriginal() = each { mode, tv ->
        val dub = File(1, 1080, "en")
        val original = File(2, 1080, "de")
        scene(other, dub, original)
        refused += other
        links[dub] = 300
        links[original] = 3_500
        val play = Start(mode, tv, leads = other, refusal = true, audio = "original").starts(10_000)
        assertEquals("$mode $play", original, play.started)
        assertEquals("$mode $play", listOf(original), play.loaded)
    }

    /** A 720p in her language is asked for before a 1080p in another, and the other waits for it. */
    @Test fun herLanguageComesBeforeTheHeight() = each { mode, tv ->
        val dub = File(1, 1080, "en")
        scene(other, dub, sd)
        refused += other
        links[sd] = 2_000
        val play = Start(mode, tv, leads = other, refusal = true).starts(10_000)
        assertEquals("$mode $play", sd, play.started)
        assertEquals("$mode $play", listOf(sd), play.loaded)
    }

    /** Every file comes as slowly: the first keeps the decoder, by what the app wants before the picture and by more. */
    @Test fun aFileWhoseDataComesKeepsItsPlace() = listOf(4_000L, PacedPlayer.APP_START_MS).forEach { wants -> eachMode(wants > 1_000) { mode, tv ->
        val all = List(6) { File(it + 1, 1080) }
        for (rate in listOf(1.2, .6)) {
            scene(*all.toTypedArray())
            PacedPlayer.startMs = wants
            all.forEach { rate(it, rate) }
            val play = Start(mode, tv, leads = all[0]).starts(10_000)
            assertEquals("$mode $rate $play", listOf(all[0]), play.loaded)
            assertTrue("$mode $rate $play", play.startedAt!! <= 1_500 + wants / rate)
        }
        // The other has a link and sends nothing.
        scene(hd, other)
        PacedPlayer.startMs = wants
        rate(hd, 1.2)
        other.silent()
        val play = Start(mode, tv, leads = hd).starts(5_000)
        assertEquals("$mode $play", listOf(hd), play.loaded)
    } }

    /** A trickle gives its place after eight seconds, and comes back when the other one sends nothing. */
    @Test fun aTrickleDoesNotKeepThePlaceAndMayReturn() = eachMode { mode, tv ->
        scene(hd, other)
        rate(hd, .3)
        val good = Start(mode, tv, leads = hd).starts(11_000)
        assertEquals("$mode $good", listOf(hd, other), good.loaded)
        scene(hd, other)
        rate(hd, .3)
        other.silent()
        val back = Start(mode, tv, leads = hd).starts(28_000)
        assertEquals("$mode $back", listOf(hd, other, hd), back.loaded)
        // By the link that it had.
        assertEquals("$mode $back", setOf(other), back.asked.keys)
        assertEquals("$mode $back", 1, back.viewing.asked.size)
    }

    /** Nobody knows the original language that she asks for: a silent first file gives its place after its three seconds. */
    @Test fun anUnknownLanguageDoesNotHoldASilentFile() = eachMode { mode, tv ->
        scene(hd, other)
        originals = emptyList()
        hd.silent()
        val play = Start(mode, tv, leads = hd, audio = "original").starts(5_500)
        assertEquals("$mode $play", listOf(hd, other), play.loaded)
        // The first did not open, and the one ahead takes long to get its link.
        scene(other, uhd, hd)
        originals = emptyList()
        refused += other
        links[uhd] = 20_000
        // A film goes on by the race of its torrents too, where a better one is waited for five seconds.
        val behind = Start(mode, tv, leads = other, refusal = true, audio = "original").starts(if (mode == Mode.EPISODE) 5_500 else 8_000)
        assertEquals("$mode $behind", listOf(hd), behind.loaded)
    }

    /** With only the original, a dub that is ready takes no place, whether or not the original is known. */
    @Test fun aDubNeverPlaysForAProfileOfTheOriginalOnly() = eachMode { mode, tv ->
        val dub = File(3, 1080, "en")
        for (known in listOf(listOf("de"), emptyList())) {
            scene(hd, dub)
            originals = known
            hd.silent()
            val play = Start(mode, tv, leads = hd, audio = "original", profile = """"audioLanguages":["original"],"onlyAudioLanguages":true,""")
            play.goesOn(20_000)
            assertFalse("$mode $known $play", dub in play.loaded)
        }
    }

    /** The network begins to count as the first file stands: no 4K is asked for, and one on its way closes. */
    @Test fun aNetworkThatBeginsToCountOpensNothingHigher() = eachMode { mode, tv ->
        for (at in listOf(1_500L, 3_500L)) {
            scene(uhd, hd)
            hd.silent()
            links[uhd] = 1_500
            val play = Start(mode, tv, leads = hd)
            play.goesOn(at)
            transport(NetworkCapabilities.TRANSPORT_CELLULAR)
            play.goesOn(9_500 - at)
            assertEquals("$mode $at $play", listOf(hd), play.loaded)
            assertEquals("$mode $at $play", at > 3_000, uhd in play.asked)
        }
    }

    /** What played last in 720p waits for a 1080p as any other play. */
    @Test fun aLastPlayIn720pStillWaitsForA1080p() = listOf(false, true).forEach { tv ->
        scene(other, hd, sd)
        refused += other
        links[hd] = 3_000
        val play = Start(Mode.RESUME, tv, leads = other, refusal = true, last = 720).starts(8_000)
        assertEquals("$play", listOf(hd), play.loaded)
    }

    /** An older server says nothing of more files to come, and the play is the same. */
    @Test fun anOlderServerStartsTheSame() = each { mode, tv ->
        scene(hd, sd)
        val play = Start(mode, tv, leads = hd).starts(3_000)
        assertEquals("$mode $play", hd, play.started)
        assertTrue("$mode $play", play.asked.isEmpty())
        // What the server opened plays, though lower than the rest of its list.
        scene(hd, sd)
        val low = Start(mode, tv, leads = sd).starts(3_000)
        assertEquals("$mode $low", sd, low.started)
    }

    /** Off Wi-Fi a film asks for no second file while its first still comes, and for one once it stands for three seconds. */
    @Test fun onAMeteredNetworkAFilmOpensOneFileUntilItIsInTrouble() = listOf(Mode.FILM, Mode.RESUME).forEach { mode ->
        scene(uhd, hd)
        transport(NetworkCapabilities.TRANSPORT_CELLULAR)
        // Slow, but it comes: four seconds of film in five.
        rate(uhd, .8)
        val slow = Start(mode, tv = false, leads = uhd).starts(8_000)
        assertEquals("$mode $slow", uhd, slow.started)
        assertTrue("$mode $slow", slow.asked.isEmpty())
        scene(uhd, hd)
        transport(NetworkCapabilities.TRANSPORT_CELLULAR)
        uhd.silent()
        val silent = Start(mode, tv = false, leads = uhd).starts(10_000)
        assertEquals("$mode $silent", hd, silent.started)
        assertTrue("$mode $silent", silent.asked.getValue(hd) >= 3_500)
    }

    /** The file she picked by hand opens alone, and no other is asked for beside it. */
    @Test fun aFileShePickedOpensAlone() = each { mode, tv ->
        scene(uhd, hd)
        uhd.silent()
        val play = Start(mode, tv, leads = uhd)
        play.viewing.store.saveLastFile("bruno", if (mode == Mode.EPISODE) show else title, uhd.id, picked = true, byHand = true)
        play.viewing.asked.clear()
        ReflectionHelpers.callInstanceMethod<Unit>(ViewingActivity::class.java, play.viewing, "retrySource")
        play.goesOn(9_000)
        assertTrue("$mode $play", play.viewing.asked.isNotEmpty() && play.viewing.asked.first().optBoolean("pickedFile"))
        assertTrue("$mode $play", play.asked.isEmpty())
    }

    /** She leaves while two files get ready: what answers later opens nothing. */
    @Test fun leavingEndsWhatWasOnItsWay() = each { mode, tv ->
        scene(uhd, hd)
        uhd.silent()
        links[hd] = 3_000
        val play = Start(mode, tv, leads = uhd)
        play.goesOn(4_500)
        assertEquals("$mode $play", setOf(hd), play.asked.keys)
        play.viewing.finish()
        play.goesOn(6_000)
        assertNull("$mode $play", play.startedAt)
        assertEquals("$mode $play", listOf(uhd), play.loaded)
    }

    /** The next episode counts from its own start. */
    @Test fun theNextEpisodeStartsTheSame() = listOf(false, true).forEach { tv ->
        scene(hd, sd)
        val play = Start(Mode.EPISODE, tv, leads = hd).starts(3_000)
        play.goesOn(2_000)
        val next = JSONObject("""{"episode":"${show}2","season":2,"number":2,"title":"Verão","code":"T2E2"}""")
        // As it does once the place of this one is saved.
        ReflectionHelpers.setField(ViewingActivity::class.java, play.viewing, "startedBy", StartIntent(StartTrigger.entries.first(), android.os.SystemClock.elapsedRealtime()))
        ReflectionHelpers.callInstanceMethod<Unit>(ViewingActivity::class.java, play.viewing, "beginTitle",
            ReflectionHelpers.ClassParameter.from(String::class.java, title), ReflectionHelpers.ClassParameter.from(JSONObject::class.java, next),
            ReflectionHelpers.ClassParameter.from(Int::class.javaObjectType, null))
        val began = play.now
        PacedPlayer.rates -= hd.url
        play.goesOn(8_500)
        assertEquals("${show}2", play.viewing.asked.last().getString("episodeId"))
        assertEquals("$play", sd, play.loaded.last())
        assertTrue("$play", play.asked.getValue(sd) - began in 2_750..3_750)
    }

    /** [film] played for a while with [listed], and she left: what the device kept of it opens the next play (#6338). */
    private fun keeps(film: File, vararg listed: File, tv: Boolean = false) {
        scene(*listed)
        Start(Mode.FILM, tv, leads = film).starts(4_000).goesOn(7_000)
        screens.closeAll()
        PacedPlayer.reset()
        listed.forEach { rate(it, 4.0) }
    }

    private fun reopens(tv: Boolean, leads: File, refusal: Boolean = false, server: Long = 500, late: List<File> = emptyList(),
                        lateAt: Long = 0, renewed: Boolean = false) =
        Start(Mode.FILM, tv, leads, refusal, server, late, lateAt, renewed = renewed).also {
            // What the server knows of her place: without it the play is not confirmed.
            ReflectionHelpers.setField(ViewingActivity::class.java, it.viewing, "checkpoint", PlaybackCheckpoint(
                JSONObject("""{"position":0,"revisions":[2]}"""), ReflectionHelpers.getField(it.viewing, "retries")))
        }

    /** The film starts from the device, sends nothing, and gives its place three seconds later to one that plays from where it was. */
    @Test fun aKeptFilmThatStandsStillGivesItsPlace() = listOf(false, true).forEach { tv ->
        keeps(uhd, uhd, hd, sd, tv = tv)
        uhd.silent()
        val play = reopens(tv, leads = uhd)
        play.goesOn(1_000)
        val place = openedAt!!
        assertEquals("$play", listOf(uhd), play.loaded)
        assertTrue("$place", place > 4_000)
        play.starts(7_000)
        assertEquals("$play", hd, play.started)
        assertEquals("$play", hd, play.asked.keys.first())
        assertTrue("$play", play.asked.getValue(hd) >= 2_750)
        assertEquals("$play", listOf(uhd, hd), play.loaded)
        assertEquals("$play", place, openedAt)
        // One decoder, and one file with sound at a time.
        assertEquals("$play", 1, play.most)
        assertEquals("$play", 1, PacedPlayer.concurrent)
    }

    @Test fun aKeptFilmThatMovesKeepsItsPicture() {
        keeps(uhd, uhd, hd)
        val play = reopens(false, leads = uhd).starts(4_000)
        play.goesOn(10_000)
        assertEquals("$play", listOf(uhd), play.loaded)
        assertTrue("$play", play.asked.isEmpty())
    }

    /** Half a second of film a second, or bytes that the player cannot use yet: the three seconds count from the last that came. */
    @Test fun aKeptFilmThatStillReceivesIsNotReplaced() {
        keeps(uhd, uhd, hd)
        rate(uhd, .4)
        val slow = reopens(false, leads = uhd).starts(15_000)
        assertEquals("$slow", uhd, slow.started)
        assertTrue("$slow", slow.startedAt!! > 9_000)
        assertTrue("$slow", slow.asked.isEmpty())
        keeps(uhd, uhd, hd)
        uhd.silent()
        val play = reopens(false, leads = uhd)
        val spec = androidx.media3.datasource.DataSpec(android.net.Uri.EMPTY)
        val stream = androidx.media3.datasource.ByteArrayDataSource(ByteArray(1))
        repeat(24) {
            openedPlayback!!.arrivals.onBytesTransferred(stream, spec, true, 500_000)
            play.goesOn(250)
        }
        assertTrue("$play", play.asked.isEmpty())
        play.goesOn(2_000)
        assertTrue("$play", play.asked.isEmpty())
        play.starts(13_000)
        assertEquals("$play", hd, play.started)
    }

    /** The file she picked stays alone, also when the server answers with another link of it. */
    @Test fun aKeptFilmShePickedIsNeverDisplaced() {
        for (renewed in listOf(false, true)) {
            keeps(uhd, uhd, hd)
            val play = reopens(false, leads = uhd, renewed = renewed)
            play.viewing.store.saveLastFile("bruno", title, uhd.id, picked = true, byHand = true)
            uhd.silent()
            play.goesOn(12_000)
            assertEquals("$play", listOf(uhd), play.loaded)
            assertTrue("$play", play.asked.isEmpty())
        }
    }

    /** A 720p may not take the place of a 4K that may still come, nor a dub that of her language: neither is asked for. */
    @Test fun aKeptFilmAsksForNoLinkThatCouldNotPlay() {
        val dub = File(5, 1080, "en")
        keeps(uhd, uhd, sd, dub)
        uhd.silent()
        val play = reopens(false, leads = uhd)
        play.goesOn(9_000)
        assertTrue("$play", play.asked.isEmpty())
    }

    /** The kept file breaks while the second one is silent, before its link or in the decoder: the third one plays. */
    @Test fun aKeptFilmThatBreaksBesideASilentFileMovesOn() {
        for (link in listOf(300L, 60_000L)) {
            keeps(uhd, uhd, hd, other)
            uhd.silent()
            hd.silent()
            links[hd] = link
            val play = reopens(false, leads = uhd)
            while (play.asked.isEmpty() && play.now < 6_000) play.goesOn(250)
            assertEquals("$play", setOf(hd), play.asked.keys)
            PacedPlayer.players.last { it.opened == uhd.url && !it.gone }.breaks()
            play.starts(13_000)
            assertEquals("$link $play", other, play.started)
        }
    }

    /** Off Wi-Fi nothing higher is asked for beside it, nor a file of unknown height. */
    @Test fun aKeptFilmOnAMeteredNetworkAsksForNothingHigher() {
        val unknown = File(5, 0)
        keeps(hd, uhd, hd, unknown)
        transport(NetworkCapabilities.TRANSPORT_CELLULAR)
        hd.silent()
        val alone = reopens(false, leads = hd)
        alone.goesOn(7_000)
        assertTrue("$alone", alone.asked.isEmpty())
        keeps(hd, uhd, hd, other, unknown)
        transport(NetworkCapabilities.TRANSPORT_CELLULAR)
        hd.silent()
        val play = reopens(false, leads = hd).starts(8_000)
        assertEquals("$play", other, play.started)
        assertEquals("$play", other, play.asked.keys.first())
        assertFalse("$play", uhd in play.asked || unknown in play.asked)
    }

    /**
     * Drawn plays: what each start takes, by mode. With a file that opens there is always a picture, and never later than the file
     * that leads would bring by itself and one wait of three seconds. `FIRST_SOURCE_OUT` names a file for the numbers, which the same draws on
     * another commit are compared with, and `FIRST_SOURCE_KEPT` leaves only the films the device kept.
     */
    @Test fun drawnPlaysStart() {
        val out = System.getenv("FIRST_SOURCE_OUT")
        val seeds = System.getenv("FIRST_SOURCE_SEEDS")?.toInt() ?: 4
        val wrong = mutableListOf<String>()
        for (kept in if (System.getenv("FIRST_SOURCE_KEPT") != null) listOf(true) else listOf(false, true)) for (mode in if (kept) listOf(Mode.FILM) else Mode.entries) for (seed in 1..seeds) {
            val random = java.util.Random(seed * 7919L + mode.ordinal)
            fun <T> one(vararg of: T) = of[random.nextInt(of.size)]
            val all = List(2 + random.nextInt(4)) { one(2160, 1080, 1080, 720, 0) }.sortedDescending().mapIndexed { i, height -> File(i + 1, height) }
            scene(*all.toTypedArray())
            // Media3 wants one second of film before the picture.
            val wants = one(4_000L, PacedPlayer.APP_START_MS)
            PacedPlayer.startMs = wants
            val unknown = random.nextInt(4) == 0
            if (unknown) originals = emptyList()
            val cellular = random.nextInt(3) == 0
            if (cellular) transport(NetworkCapabilities.TRANSPORT_CELLULAR)
            for (file in all) {
                links[file] = one(300L, 600L, 1_500L, 4_000L, 9_000L)
                when (random.nextInt(10)) {
                    in 0..1 -> file.silent()
                    2 -> refused += file
                    else -> rate(file, one(4.0, 2.0, 1.3, 1.2, 1.0, .6))
                }
            }
            val later = if (all.size > 2 && random.nextInt(3) == 0) listOf(all[random.nextInt(all.size)]) else emptyList()
            files = all - later.toSet()
            val refusal = random.nextInt(3) == 0
            // As the server: a file at 1080p or more that opened, or the best of the rest.
            val leads = if (refusal) files.random(kotlin.random.Random(seed)).also { refused += it }
                else (files - refused).let { left -> left.filter { it.height >= 1080 }.ifEmpty { left }.randomOrNull(kotlin.random.Random(seed)) }
            if (leads == null || kept && leads in refused) continue
            if (kept) {
                // It played well the last time, and now each file is as drawn.
                val rates = PacedPlayer.rates.toMap()
                rate(leads, 4.0)
                Start(mode, false, leads).goesOn(12_000)
                screens.closeAll()
                PacedPlayer.reset()
                PacedPlayer.rates += rates
                PacedPlayer.startMs = wants
                if (cellular) transport(NetworkCapabilities.TRANSPORT_CELLULAR)
            }
            val server = one(500L, 1_500L, 3_000L)
            val tv = random.nextBoolean()
            val lateAt = one(2_000L, 5_000L)
            val audio = if (unknown) "original" else "de"
            // The file that leads with nothing beside it.
            val alone = if (kept || refusal || PacedPlayer.rates[leads.url] == null) null else {
                val listed = files
                files = listOf(leads)
                Start(mode, tv, leads, server = server, audio = audio).starts(20_000).startedAt.also {
                    screens.closeAll()
                    PacedPlayer.players.clear()
                    files = listed
                    // No scene finds what that one kept.
                    title += "9"
                }
            }
            val play = if (kept) reopens(tv, leads, false, server, later, lateAt) else Start(mode, tv, leads, refusal, server, later, lateAt, audio)
            val opens = all.any { it !in refused && PacedPlayer.rates[it.url] != null }
            while (play.startedAt == null && play.now < 60_000) play.goesOn(250)
            play.goesOn(5_000)
            if (out != null) java.io.File(out).appendText(JSONObject().put("mode", if (kept) "KEPT" else "$mode").put("seed", seed).put("cellular", cellular)
                .put("wants", wants).put("unknown", unknown).put("alone", alone ?: JSONObject.NULL)
                .put("start", play.startedAt ?: JSONObject.NULL).put("height", play.started?.height ?: 0).put("waited", play.waited)
                .put("asked", play.asked.size).put("most", play.most).toString() + "\n")
            if (play.most > 1 || opens && play.startedAt == null ||
                alone != null && (play.startedAt ?: Long.MAX_VALUE) > alone + StallWatch.TROUBLE_MS) wrong += "$mode $seed: alone $alone, $play, ${play.most} at once"
            screens.closeAll()
        }
        assertEquals(emptyList<String>(), wrong)
    }
}
