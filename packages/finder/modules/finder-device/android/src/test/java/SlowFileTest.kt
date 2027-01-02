package cloud.temestudo.finder

import android.app.Application
import androidx.media3.common.Player
import java.io.File
import java.time.Duration
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock

/** When a file is left for being slower than the film (#4999), by packages/finder/slow-arrival-golden.json. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SlowFileTest {
    @Test fun aFilmArrivesWellUntilAWholeWindowSaysOtherwise() {
        val film = FilmArrival()
        var held = 0.0
        var at = 0.0
        fun goes(from: Int, to: Int, pace: Double) {
            for (tick in from until to) {
                val played = minOf(500.0, held + pace * 500)
                held += pace * 500 - played
                at += played
                film.look(tick * 500L, at.toLong(), held.toLong(), 1f, true)
            }
        }
        goes(0, 40, 1.3)
        assertFalse("too little held", film.well)
        goes(40, 100, 1.3)
        assertTrue(film.well)
        film.jumped()
        held = 0.0
        goes(100, 110, 0.5)
        assertTrue("a jump is no news", film.well)
        goes(110, 140, 0.5)
        assertFalse(film.well)
    }

    @Test fun onlyAFreshJumpIsSpared() {
        val watch = StallWatch()
        assertFalse(watch.justJumped(1_000, 4_000))
        watch.jumped(1_000)
        assertTrue(watch.justJumped(4_999, 4_000))
        assertFalse(watch.justJumped(5_000, 4_000))
    }

    @Test fun aSlowReturnRequiresFreshSustainedRecovery() {
        val watch = SlowFileWatch()
        fun recovered(ms: Long): Boolean {
            val held = OTHER_READY_MS + ms
            watch.slow(ms, ms, held, null, 1f, true)
            return watch.headroom(ms, held, null, 1f)
        }
        for (tick in 0..31) assertFalse(recovered(tick * 500L))
        assertEquals(true, recovered(16_000))
        watch.delayedReturn()
        watch.again()
        for (tick in 33..74) assertFalse(recovered(tick * 500L))
        watch.again()
        for (tick in 75..122) assertFalse(recovered(tick * 500L))
        assertEquals(true, recovered(61_500))
    }

    @Test fun onlyACompleteEditionWithAnIdentifierCanMatch() {
        val head = "18538067931043a7708e45b98b45bc8101b6859181009280".hexToByteArray()
        assertEquals("1/[0]", previewEdition(head))
        assertEquals(null, previewEdition(head.dropLast(1).toByteArray()))
        assertEquals(null, previewEdition(head.copyOf().also { it[15] = 0 }))
    }

    @Test fun renderedFileChangesInBothDirections() {
        val file = listOf("../../../alignment-golden.json", "packages/finder/alignment-golden.json").map(::File).first { it.exists() }
        val controls = JSONObject(file.readText())
        val film = controls.getJSONObject("film").evidence()
        val other = controls.getJSONObject("aligned").evidence()
        val place = PreviewPlace(250, 1, "jpn", "wifi", 0)
        val change = RenderedChange(place, film, other)
        assertEquals("aligned", change.check(place, 720, 1080, 1080, true))
        assertEquals("aligned", RenderedChange(place, other, film).check(place, 1080, 720, 720, true))
        assertEquals("output", change.check(place, 720, 1080, 720, true))
        assertEquals("renderer", change.check(place, 720, 1080, 1080, false))
        assertEquals("stale", change.check(place.copy(revision = 2), 720, 1080, 1080, true))
        assertEquals("network", change.check(place.copy(network = "cellular"), 720, 1080, 1080, true))
        for ((key, reason) in mapOf("cut" to "scene", "audio" to "audio", "shifted" to "audio", "captions" to "captions")) {
            val wrong = controls.getJSONObject(key).evidence()
            assertEquals(reason, RenderedChange(place, film, wrong).check(place, 1080, 720, 1080, true))
        }
        assertEquals("audio", RenderedChange(place, film, other.copy(role = "dub")).check(place, 720, 1080, 1080, true))
        assertEquals("aligned", RenderedChange(place, film.copy(captions = null), other.copy(captions = null))
            .check(place, 720, 1080, 1080, true))
    }

    @Test fun decodedPreview() {
        val file = listOf("../../../alignment-golden.json", "packages/finder/alignment-golden.json").map(::File).first { it.exists() }
        val controls = JSONObject(file.readText())
        val place = PreviewPlace(250, 1, "jpn", "wifi", 0)
        val pace = CandidatePace()
        val preview = pace.preview(place)
        val film = controls.getJSONObject("film").evidence()
        for ((name, reason) in mapOf("aligned" to "aligned", "cut" to "scene", "audio" to "audio", "shifted" to "audio", "captions" to "captions")) {
            assertEquals(name, reason, preview(place, film, controls.getJSONObject(name).evidence()))
        }
        val gap = film.copy(captions = film.captions!!.copy(cues = emptyList()))
        val silent = film.copy(samples = film.samples.map { it.copy(pcm = "0".repeat(128)) })
        val still = film.copy(samples = film.samples.map { it.copy(luma = film.samples.first().luma) })
        for (uncertain in listOf(gap, silent, still)) {
            assertEquals("unknown", preview(place, uncertain, uncertain))
            assertEquals("aligned", pace.preview(place)(place, film, film))
        }
        assertEquals("audio", preview(place, silent, film))
        assertEquals("scene", preview(place, still, film))
        assertEquals("captions", preview(place, gap, film))
        val shifted = controls.getJSONObject("shifted").evidence()
        assertEquals(film.samples.map { it.pcm }, shifted.samples.map { it.pcm })
        assertEquals("audio", preview(place, film, film.copy(samples = film.samples.map { it.copy(audioMs = null) })))
        val here = place.copy(atMs = 10000)
        val compare = pace.preview(here)
        fun window(before: Long, after: Long): PreviewEvidence {
            val times = listOf(10000 - before, 10000L, 10000 + after)
            return film.copy(captions = null, samples = film.samples.take(3).mapIndexed { i, frame ->
                frame.copy(ms = times[i], audioMs = times[i])
            })
        }
        val local = window(250, 250)
        assertEquals("aligned", compare(here, local, local))
        for (remote in listOf(window(251, 250), window(250, 251), window(9000, 9000))) {
            assertEquals("scene", compare(here, remote, remote))
        }
        val aligned = controls.getJSONObject("aligned").evidence()
        assertEquals("aligned", preview(place, aligned, film))
        assertEquals("unknown", preview(place, film, null))
        assertEquals("unknown", preview(place, null, aligned))
        assertEquals("edition", preview(place, film, aligned.copy(edition = "extended")))
        assertEquals("audio", preview(place, film, aligned.copy(role = "dub")))
        assertEquals("audio", preview(place, film, aligned.copy(role = "commentary")))
        assertEquals("audio", preview(place, film, aligned.copy(language = "eng")))
        assertEquals("scene", preview(place, film, aligned.copy(samples = emptyList())))
        assertEquals("scene", preview(place, film, aligned.copy(samples = aligned.samples.map { it.copy(ms = it.ms + 1) })))
        assertEquals("captions", preview(place, film, aligned.copy(captions = null)))
        assertEquals("aligned", preview(place, film.copy(captions = null), aligned.copy(captions = null)))
        val mobile = place.copy(network = "cellular")
        assertEquals("aligned", preview(mobile, film, aligned))
        val download = mobile.copy(extraBytes = 1)
        assertFalse(pace.canPreview(download))
        assertEquals("network", preview(download, film, aligned))
        assertEquals("network", pace.preview(download)(place, film, aligned))
        assertEquals("stale", preview(place.copy(revision = 2), film, aligned))
        pace.sent()
        assertEquals("stale", preview(place, film, aligned))
    }

    private val golden: JSONObject by lazy {
        val file = listOf("../../../slow-arrival-golden.json", "packages/finder/slow-arrival-golden.json").map(::File).first { it.exists() }
        JSONObject(file.readText())
    }

    private fun JSONObject.time(key: String) = if (isNull(key)) null else getLong(key)


    /** The film of [case] by its clock: [at] is where it is, and [held] what is ahead of it. */
    private class Film(val case: JSONObject) {
        var now = 0L
        var at = 0.0
        var held = case.optDouble("heldMs", 0.0)
        val speed = case.optDouble("speed", 1.0)
        fun left() = if (case.has("leftMs")) case.getLong("leftMs") - at.toLong() else null
        fun moves(step: JSONObject, plays: Boolean): Boolean {
            now += LOOK_MS
            val came = step.getDouble("rate") * LOOK_MS
            val moved = if (plays) minOf(LOOK_MS * speed, held + came) else 0.0
            at += moved
            held += came - moved
            return moved > 0
        }
    }

    private fun Film.each(look: (JSONObject) -> Unit) {
        for (step in case.getJSONArray("steps").let { list -> List(list.length()) { list.getJSONObject(it) } })
            repeat((step.getLong("forMs") / LOOK_MS).toInt()) {
                if (it == 0) now += step.optLong("gapMs", 0L)
                look(step)
            }
    }

    @Test fun aFileSlowerThanTheFilmIsFoundBeforeItRunsDry() {
        for (case in golden.objects("slow")) {
            val watch = SlowFileWatch(case.optBoolean("constrained"))
            case.time("preparedMs")?.let(watch::prepared)
            val film = Film(case)
            val warnings = mutableListOf<Long>()
            fun look(step: JSONObject) {
                val counts = !step.optBoolean("paused") && !step.optBoolean("spared") && step.optBoolean("reads", true)
                if (watch.slow(film.now, film.at.toLong(), film.held.toLong(), film.left(), film.speed.toFloat(), counts,
                        defer = step.optBoolean("defer")))
                    warnings += film.now
            }
            look(case.objects("steps").first())
            film.each { step ->
                film.moves(step, plays = !step.optBoolean("paused"))
                look(step)
            }
            assertEquals(case.getString("name"), case.time("slowAtMs"), warnings.firstOrNull())
            case.optJSONArray("warnings")?.let { times ->
                assertEquals(case.getString("name"), List(times.length()) { times.getLong(it) }, warnings)
            }
        }
    }

    /** Media3 guesses the place between two answers of its own, so what is held may seem to end a little sooner (#5290). */
    @Test fun aFileThatStoppedArrivingIsSlowThoughItsPlaceIsAGuess() {
        val watch = SlowFileWatch()
        val slowAt = (0L..12_000 step LOOK_MS).firstOrNull { now ->
            val guess = if (now / LOOK_MS % 2 == 0L) 60 else 0
            watch.slow(now, now + guess, 24_000 - now, 7_200_000 - now, 1f, counts = true)
        }
        assertEquals(SLOW_WINDOW_MS, slowAt)
    }

    @Test fun theOtherFileTakesOverOnlyIfItKeepsUp() {
        for (case in golden.objects("candidates")) {
            val pace = CandidatePace()
            val film = Film(case)
            var said: Pair<String, Long>? = null
            var behindAt: Long? = null
            film.each { step ->
                film.moves(step, plays = false)
                pace.look(film.now, film.held.toLong(), film.speed.toFloat(),
                    waits = step.optBoolean("waits"), full = step.optBoolean("full"),
                    foregroundMs = step.optLong("foregroundMs", case.optLong("foregroundMs", Long.MAX_VALUE)))
                if (pace.behind && behindAt == null) behindAt = film.now
                if (said == null) pace.keeps?.let { said = (if (it) "keeps" else "slow") to film.now }
            }
            assertEquals(case.getString("name"), if (case.isNull("verdict")) null else case.getString("verdict") to case.getLong("atMs"), said)
            assertEquals(case.getString("name"), if (case.has("behindAtMs")) case.getLong("behindAtMs") else null, behindAt)
        }
    }

    @Test fun onlyCurrentProgressQualifiesTheFileWhileItsPictureOpens() {
        val pace = CandidatePace()
        for (step in golden.objects("freshness")) {
            if (step.optBoolean("seek")) pace.sent()
            val now = step.getLong("now")
            pace.look(now, step.getLong("held"), 1f, waits = step.optBoolean("waits"), full = false)
            if (step.has("left")) assertEquals(step.getLong("left"), pace.left)
            assertEquals(now.toString(), if (step.isNull("keeps")) null else step.getBoolean("keeps"), pace.keeps)
        }
    }

    @Test fun aFileThatArrivesWellNeedsToReadUntilItProvedItself() {
        val pace = CandidatePace()
        for (step in golden.objects("proofs")) {
            if (step.optBoolean("seek")) pace.sent()
            pace.look(step.getLong("now"), step.getLong("held"), 1f, waits = false, full = false)
            assertEquals(step.getLong("now").toString(), step.getBoolean("needs"), pace.needsProof)
        }
    }

    @Test fun theFilmsOwnReadingComesFirstWhenLittleIsHeld() {
        for (case in golden.objects("filmFirst")) {
            val first = FilmFirst(case.getDouble("before"))
            val film = Film(case)
            var from: Long? = null
            var on: Long? = null
            fun look(stands: Boolean, needsProof: Boolean = false) {
                first.look(film.now, film.at.toLong(), film.held.toLong(), stands, needsProof)
                if (first.waits && from == null) from = film.now
                if (!first.waits && from != null && on == null) on = film.now
            }
            look(stands = film.held == 0.0)
            film.each { step ->
                film.moves(step, plays = true)
                look(stands = film.held == 0.0, step.optBoolean("needsProof"))
            }
            assertEquals(case.getString("name"), case.time("waitsFromMs"), from)
            assertEquals(case.getString("name"), if (case.has("goesOnFromMs")) case.getLong("goesOnFromMs") else null, on)
        }
    }

    /** What the TCL saw as the quality below opened, by its clock: what the film held, and the other file. It read at six times
     * the pace of the film when it was held back, for the rest of the film (#5886). */
    @Test fun aFileThatOpensAsTheFilmLosesPaceReadsOn() {
        val first = FilmFirst(.572)
        val pace = CandidatePace()
        for ((now, film, other) in listOf(Triple(11_930L, 6_944L, 0L), Triple(12_470L, 6_739L, 0L), Triple(13_340L, 6_030L, 0L),
            Triple(13_840L, 5_780L, 0L), Triple(14_340L, 5_590L, 0L), Triple(14_850L, 5_083L, 0L), Triple(15_100L, 4_900L, 646L),
            Triple(15_350L, 4_788L, 1_008L), Triple(15_850L, 4_458L, 1_008L), Triple(16_350L, 4_073L, 3_888L), Triple(16_850L, 3_736L, 3_888L))) {
            val opened = !pace.silent
            first.look(now, now, film, stands = false, pace.needsProof)
            assertFalse("$now", first.waits && opened)
            pace.look(now, other, 1f, first.waits, full = false, first.foregroundMs)
        }
    }

    /** After a jump to where the film is, it holds all it may while its decoder gets to the picture (#5886). */
    @Test fun aFileThatHoldsAllItMayIsNotSlowBeforeItsPicture() {
        var held = 0L
        val player = java.lang.reflect.Proxy.newProxyInstance(javaClass.classLoader, arrayOf(Player::class.java)) { _, method, _ ->
            when (method.name) {
                "getTotalBufferedDuration" -> held
                "isLoading" -> true
                "getPlaybackState" -> Player.STATE_BUFFERING
                else -> error(method.name)
            }
        } as Player
        val first = FilmFirst(.5).apply { look(0, 0, 287, stands = false) }
        val slow = SlowTrial(first) { 1f }
        for (at in listOf(8_818L, 11_645L, 11_693L, 11_693L, 11_693L)) {
            held = at
            slow.look(player)
            assertNotEquals("$at held", false, slow.keeps)
            ShadowSystemClock.advanceBy(Duration.ofMillis(SlowTrial.LOOK_MS))
        }
    }

    @Test fun theQualityHasAnotherTryOnlyWhileTheFilmLastsForIt() {
        for (case in golden.objects("tries")) {
            val time = FilmTime(case.getDouble("before"))
            val film = Film(case)
            fun look() = time.look(film.now, film.at.toLong(), film.held.toLong(), film.speed.toFloat(), stands = film.held == 0.0)
            look()
            film.each { step ->
                film.moves(step, plays = true)
                look()
            }
            assertEquals(case.getString("name"), case.getBoolean("fits"), time.fits(case.optLong("afterMs")))
            assertEquals(case.getString("name"), case.getBoolean("opens"), time.lasts(OTHER_OPENS_MS))
            assertEquals(case.getString("name"), case.optBoolean("stopped"), time.stopped)
        }
    }

    @Test fun anotherFileIsOfTheSameQualityOrTheNextOneDownAndInHerLanguage() {
        for (case in golden.objects("places")) {
            val name = case.getString("name")
            val files = case.objects("files")
            val height = if (case.isNull("playing")) null else case.getInt("playing")
            val voice = if (case.isNull("voice")) null else case.getString("voice")
            fun of(quality: Int?) = ofQuality(files, quality, voice).map { it.getInt("next") }
            fun numbers(key: String) = case.getJSONArray(key).let { list -> List(list.length()) { list.getInt(it) } }
            val down = nextDown(files, height, voice)
            assertEquals(name, numbers("same"), of(height))
            assertEquals(name, if (case.isNull("down")) null else case.getInt("down"), down)
            assertEquals(name, numbers("lower"), of(down))
        }
    }

    @Test fun aFileThatStayedIsLookedAtAgainOnceTheListHasAnother() {
        for (case in golden.objects("kept")) {
            fun files(key: String, fetch: String): List<SourceDetail> {
                val pending = case.optJSONArray(fetch)?.let { list -> List(list.length(), list::getString) }.orEmpty()
                val list = case.getJSONArray(key)
                return List(list.length()) { SourceDetail(it + 1, fileId = list.getString(it), toFetch = list.getString(it) in pending) }
            }
            assertEquals(case.getString("name"), case.getBoolean("stays"),
                KeptFile(case.getString("file"), files("before", "fetchBefore")).stays(case.getString("playing")) { files("now", "fetchNow") })
        }
    }

    @Test fun aFileThatIsNotAsLongAsTheFilmInPlayIsNotTheFilm() {
        for (case in golden.objects("lengths"))
            assertEquals(case.getString("name"), case.getBoolean("other"),
                lastsOther(case.time("lastsMs") ?: androidx.media3.common.C.TIME_UNSET, case.time("filmMs"), case.getLong("atMs")))
    }

    @Test fun theNumbersAreTheSites() {
        assertEquals(golden.getDouble("lengthShare"), FILM_LENGTH_SHARE, 0.0)
        assertEquals(golden.getLong("windowMs"), SLOW_WINDOW_MS)
        assertEquals(golden.getLong("readyMs"), OTHER_READY_MS)
        assertEquals(golden.getLong("enoughMs"), CANDIDATE_HELD_MS)
        assertEquals("Counted with the changes for many short stops", golden.getInt("changes"), Stops.MOVES)
        assertEquals(golden.getInt("files"), SLOW_FILES_TRIED)
        assertEquals(golden.getLong("limitMs"), SLOW_LIMIT_MS)
        assertEquals(golden.getLong("behindMs"), SLOW_BEHIND_MS)
        assertEquals(golden.getInt("belowReady"), SLOW_BELOW_READY)
        assertEquals(golden.getInt("belowAsked"), SLOW_BELOW_ASKED)
        val first = golden.getJSONObject("first")
        assertEquals(first.getLong("littleMs"), FILM_LITTLE_MS)
        assertEquals(first.getLong("windowMs"), FILM_FIRST_WINDOW_MS)
        assertEquals(first.getDouble("share"), FILM_FIRST_SHARE, 0.0)
    }

    private companion object {
        const val LOOK_MS = 500L
    }

    @Test fun aReturnThatFellWaitsTwiceAsLongUntilOneLasts() {
        val returns = SlowReturns()
        assertFalse(returns.waits(0))
        returns.rose(0, 1080)
        assertFalse(returns.look(30_000, 1080))
        assertFalse(returns.look(60_000, 720))
        assertTrue(returns.waits(60_000 + RETURN_STEADY_MS - 1))
        assertFalse(returns.waits(60_000 + RETURN_STEADY_MS))
        returns.rose(1_000_000, 1080)
        returns.look(1_010_000, 720)
        assertTrue(returns.waits(1_010_000 + 2 * RETURN_STEADY_MS - 1))
        returns.rose(3_000_000, 1080)
        returns.look(3_010_000, 720)
        assertFalse("A long film still has another", returns.waits(3_010_000 + RETURN_MOST_MS))
        returns.rose(5_000_000, 1080)
        assertTrue("It lasted", returns.look(5_000_000 + RETURN_STEADY_MS, 1080))
        returns.rose(6_000_000, 1080)
        returns.look(6_010_000, 720)
        assertFalse("From the start again", returns.waits(6_010_000 + RETURN_STEADY_MS))
    }

    /** Her own file is gone back to sooner than a better one the player chose (#6253). */
    @Test fun aReturnToHerFileThatFellWaitsLess() {
        val returns = SlowReturns()
        returns.rose(0, 1080, "hers")
        assertFalse("It is another file", returns.look(30_000, 1080, "other"))
        assertTrue(returns.waits(30_000 + HERS_MS - 1))
        assertFalse(returns.waits(30_000 + HERS_MS))
        returns.rose(200_000, 1080, "hers")
        returns.look(210_000, 720, "low")
        assertTrue(returns.waits(210_000 + 2 * HERS_MS - 1))
        assertFalse(returns.waits(210_000 + 2 * HERS_MS))
    }

    @Test fun aPlayerThatHoldsAllItMayShowsAFileThatKeepsUp() {
        fun look(left: Long? = null, held: (Long) -> Long): Boolean {
            val full = FullFilm()
            return (0..20_000L step LOOK_MS).map { full.look(it, held(it), left, 1f) }.last()
        }
        assertTrue("It rests and fills up again", look { 50_000 - it % 4_000 })
        assertFalse("It goes down", look { 50_000 - it / 2 })
        assertFalse("That is little to hold", look { 20_000 })
        assertFalse("The film ends there", look(50_000) { 50_000 - it % 4_000 })
    }

    @Test fun aPlayerWithPlentyAheadMayRestBesideAComparison() {
        val plays = ComparisonBudget()
        plays.look(0, 0, 50_000, 1f)
        assertEquals(1, plays.look(500, 500, 49_500, 1f, mayRest = true))
        val little = ComparisonBudget()
        little.look(0, 0, 25_000, 1f)
        assertEquals(0, little.look(500, 500, 24_500, 1f, mayRest = true))
        assertEquals(0, ComparisonBudget().run { look(0, 0, 50_000, 1f); look(500, 500, 49_500, 1f) })
    }

    @Test fun onlyTheTimeTheFilmPlaysCounts() {
        val time = PlayTime()
        time.look(0, true)
        assertEquals(500L, time.look(500, true))
        assertEquals("Paused", 500L, time.look(900_000, false))
        assertEquals(500L, time.look(901_000, true))
        assertEquals(1_000L, time.look(901_500, true))
        assertEquals("Nobody looked", 1_000L, time.look(2_000_000, true))
    }

    @Test fun eachCopyAboveTheFilmHasTurnsEverMoreApart() {
        val rises = RiseRetries()
        rises.failed("a", 0)
        assertTrue(rises.waits("a", COMPARE_AGAIN_MS - 1))
        assertFalse(rises.waits("a", COMPARE_AGAIN_MS))
        assertFalse("Another has its turn at once", rises.waits("b", 0))
        rises.failed("a", 30_000)
        assertTrue(rises.waits("a", 30_000 + 2 * COMPARE_AGAIN_MS - 1))
        rises.failed("a", 100_000)
        assertTrue(rises.waits("a", 100_000 + 4 * COMPARE_AGAIN_MS - 1))
        assertFalse(rises.waits("a", 100_000 + 4 * COMPARE_AGAIN_MS))
        assertTrue("The others wait too", rises.waits("b", 100_000 + COMPARE_AGAIN_MS - 1))
        assertFalse(rises.waits("b", 100_000 + COMPARE_AGAIN_MS))
        rises.failed("b", 200_000)
        assertTrue(rises.rests(200_000 + 2 * COMPARE_AGAIN_MS - 1))
        rises.forget()
        assertFalse(rises.waits("a", 200_000))
    }

    @Test fun onlyAnotherNetworkForgetsWhatFailed() {
        val rises = RiseRetries()
        rises.on("wifi:a")
        rises.neverProves()
        rises.on("wifi:a")
        rises.on(null)
        // The last look was on the mobile data she came back from.
        rises.on("cellular")
        assertTrue(rises.waits("a", Long.MAX_VALUE - 1))
        rises.on("wifi:b")
        assertFalse(rises.waits("a", 0))
    }

    @Test fun copiesWithNoProofAreOpenedAgainEverLater() {
        val wait = ComparisonWait(this)
        wait.failed(0, again = true)
        assertTrue(wait.waits(COMPARE_AGAIN_MS - 1))
        assertFalse(wait.waits(COMPARE_AGAIN_MS))
        wait.failed(50_000, again = true)
        assertTrue(wait.waits(50_000 + 2 * COMPARE_AGAIN_MS - 1))
        assertFalse(wait.waits(50_000 + 2 * COMPARE_AGAIN_MS))
        repeat(20) { wait.failed(200_000, again = true) }
        assertTrue(wait.waits(200_000 + RETURN_STEADY_MS - 1))
        assertFalse("Never for good", wait.waits(200_000 + RETURN_STEADY_MS))
        wait.failed(200_000, again = false)
        assertTrue(wait.waits(Long.MAX_VALUE - 1))
    }
}

internal class SimulatedWindow {
    var key = "aligned"
    var betweenCues = false
    fun check(up: Boolean): String {
        val controls = JSONObject(File("../../../alignment-golden.json").readText())
        val place = PreviewPlace(250, 1, "jpn", "wifi", 0)
        fun read(name: String) = controls.getJSONObject(name).evidence().let {
            if (betweenCues) it.copy(captions = it.captions!!.copy(cues = emptyList())) else it
        }
        val change = RenderedChange(place, read("film"), read(key))
        return change.check(place, if (up) 720 else 1080, if (up) 1080 else 720, 1080, true)
    }
}

private fun JSONObject.evidence(): PreviewEvidence {
    val captions = getJSONObject("captions")
    return PreviewEvidence(getString("edition"), getString("language"), getString("role"),
        PreviewCaptions(captions.getString("language"), captions.objects("cues").map {
            PreviewCue(it.getLong("start"), it.getLong("end"), it.getString("text"))
        }), objects("samples").map { PreviewSample(it.getLong("ms"), it.getLong("audioMs"), it.getString("luma"), it.getString("pcm")) })
}

private fun JSONObject.objects(key: String) = getJSONArray(key).let { list -> List(list.length()) { list.getJSONObject(it) } }
    .also { check(it.isNotEmpty()) }
