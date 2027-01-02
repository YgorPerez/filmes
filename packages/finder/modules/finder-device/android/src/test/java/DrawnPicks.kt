package cloud.temestudo.finder

import android.app.Application
import android.net.NetworkCapabilities
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Ten minutes of film with something she picked, on a network that comes and goes, each with its own seed (#6253). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PacedPlayer::class])
abstract class DrawnPicks : PickScenes() {
    /** How a play of ten minutes went, with what she picked and a network that comes and goes. */
    protected data class Went(val lost: Long, val changes: Int, val openings: Int, val onHers: Boolean, val above: Boolean, val kept: Boolean, val story: String)

    protected fun drawn(seed: Int): Went {
        title = "tt${9_100_000 + seed}"
        val lot = java.util.Random(seed * 7_919L)
        fun <T> one(vararg of: T) = of[lot.nextInt(of.size)]
        val two = seed % 2 == 0
        val tv = lot.nextInt(3) > 0
        val pick = Pick.entries[seed / 2 % 3]
        files = one(listOf(first, hers, low, lowToo, least), listOf(hers, low, least), listOf(best, first, hers, low))
        val play = picked(two, pick, tv, scene = one("aligned", "aligned", "aligned", null))
        val host = files.associateWith { one(1.0, 1.0, .8, 1.3) }
        for (file in files - hers) {
            links[file] = 1_000L * one(0, 0, 2, 5, 14)
            when (lot.nextInt(12)) { 0 -> refused += file; 1 -> gone += file; 2 -> rates[file] = 0.0 }
        }
        var wantsFile = hers.takeIf { pick != Pick.QUALITY }
        var wantsHeight = hers.height
        var carries = 4.0
        fun network(now: Double) {
            carries = now
            for (file in files) rate(file, if (rates[file] == 0.0) null else
                minOf(8.0, now * host.getValue(file) * when (file.height) { 2160 -> .35; 1080 -> 1.0; 720 -> 2.2; else -> 4.5 }))
        }
        val doing = sortedMapOf<Long, () -> Unit>()
        var at = play.now + 5_000
        var good = false
        while (at < play.now + LASTS_MS - 120_000) {
            val now = if (good) one(1.6, 2.5, 4.0) else one(.25, .4, .55)
            doing[at] = { network(now) }
            at += 1_000L * if (good) one(60, 90, 150) else one(60, 120, 200)
            good = !good
        }
        doing[at] = { network(4.0) }
        var late = play.now
        var onSearch: (() -> Unit)? = null
        fun repick() {
            // A tap on what plays already is no change.
            val file = files.filter { it !in refused && it !in gone && it.height <= 1080 && rates[it] != 0.0 && it != play.film }
                .let { if (it.isEmpty()) return else it[lot.nextInt(it.size)] }
            late = play.now
            if (lot.nextBoolean()) {
                wantsFile = file
                wantsHeight = file.height
                play.pick(file)
            } else {
                wantsFile = null
                wantsHeight = file.height
                play.pick(file.height)
            }
        }
        repeat(2) {
            val from = play.now + 10_500 + 500L * lot.nextInt(600)
            when (lot.nextInt(7)) {
                0 -> { doing[from + 100] = { play.pause(true) }; doing[from + 20_100] = { play.pause(false) } }
                1 -> doing[from + 200] = { play.jump(60_000) }
                2 -> doing[from + 200] = { play.jump(-30_000) }
                3 -> { doing[from + 300] = { transport(NetworkCapabilities.TRANSPORT_CELLULAR) }; doing[from + 60_300] = { transport(NetworkCapabilities.TRANSPORT_WIFI) } }
                4 -> doing[from + 400] = ::repick
                5 -> onSearch = ::repick
            }
        }
        val before = play.openings
        val waited = play.lost
        var above = false
        play.goesOn(LASTS_MS) {
            while (doing.isNotEmpty() && doing.firstKey() <= play.now) doing.remove(doing.firstKey())!!()
            if (play.searches && play.now > late + 60_000) onSearch?.let { onSearch = null; it() }
            val film = play.film
            if (film != null && play.now > late + 60_000 && film.height > wantsHeight) above = true
        }
        val story = "two=$two tv=$tv pick=$pick wants=${wantsFile?.n}/$wantsHeight files=${files.map { it.n }} refused=${refused.map { it.n }} gone=${gone.map { it.n }} $play"
        val film = play.film
        val last = play.keptFile()
        return Went(play.lost - waited, play.shown.size - 1, play.openings - before, film != null && if (wantsFile != null) film == wantsFile else film.height == wantsHeight,
            above, wantsFile == null || last?.file == wantsFile?.id && last?.byHand == true, story)
    }

    /** [lost] is the most the film may stand, which is less than it stood before #6253. */
    protected fun goes(seed: Int, lost: Long, openings: Int, onHers: Boolean = true) {
        val went = drawn(seed)
        assertFalse("Above what she picked: $went", went.above)
        assertTrue("Her pick is kept: $went", went.kept)
        assertTrue("$went", went.lost <= lost)
        assertTrue("$went", went.openings <= openings)
        assertEquals("$went", onHers, went.onHers)
    }

    private companion object {
        const val LASTS_MS = 600_000L
    }
}

/** Before, the film stood 58, 62 and 125 s in these. */
class DrawnPicksOnATvWithTwoDecodersTest : DrawnPicks() {
    @Test fun herFile() = goes(30, lost = 15_000, openings = 8)
    @Test fun herQuality() = goes(26, lost = 5_000, openings = 4)
    @Test fun herFileAndQuality() = goes(22, lost = 30_000, openings = 7)
}

/** Before, the film stood 145, 0 and 94 s in these. */
class DrawnPicksOnAPhoneWithTwoDecodersTest : DrawnPicks() {
    @Test fun herFile() = goes(72, lost = 10_000, openings = 5)
    @Test fun herQuality() = goes(38, lost = 1_000, openings = 2)
    /** It ends in the middle of a fall. */
    @Test fun herFileAndQuality() = goes(4, lost = 15_000, openings = 7, onHers = false)
}

/** Before, the film stood 60, 113 and 113 s in these. With no proof, one that fell stays below. */
class DrawnPicksOnATvWithOneDecoderTest : DrawnPicks() {
    @Test fun herFile() = goes(67, lost = 6_000, openings = 3)
    @Test fun herQuality() = goes(75, lost = 90_000, openings = 9, onHers = false)
    @Test fun herFileAndQuality() = goes(65, lost = 25_000, openings = 5)
}

/** Before, the film stood 86, 99 and 60 s in these. */
class DrawnPicksOnAPhoneWithOneDecoderTest : DrawnPicks() {
    @Test fun herFile() = goes(43, lost = 15_000, openings = 10, onHers = false)
    @Test fun herQuality() = goes(51, lost = 40_000, openings = 10, onHers = false)
    @Test fun herFileAndQuality() = goes(17, lost = 12_000, openings = 7, onHers = false)
}
