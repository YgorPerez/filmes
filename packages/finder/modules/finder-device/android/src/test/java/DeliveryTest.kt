package cloud.temestudo.finder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DeliveryTest {
    @Test fun sustainedBytesAfterBurst() {
        val delivery = Delivery()
        val read = Any()
        delivery.start(read, "direct", true)
        delivery.sample("direct", "active", 0)
        for (second in 1L..9L) delivery.arrived(read, if (second <= 4) 4000000 else 710000, second * 1000)
        assertEquals(DeliverySample("active", 2840000, 4000, 9000, 710000), delivery.sample("direct", "active", 9000))
        val measured = DeliveryMeasurement()
        val sample = delivery.sample("direct", "active", 9000)
        assertNull(measured.rate("one", sample.copy(state = "held")))
        assertNull(measured.rate("one", sample.copy(activeMs = 1000)))
        assertEquals(710000L, measured.rate("one", sample))
        assertNull(measured.rate("one", sample))
        assertEquals(710000L, measured.rate("two", sample))
        assertEquals("waiting", delivery.sample("direct", "active", 10500).state)
        assertNull(delivery.sample("proxy", "active", 11000).bytesPerSecond)
    }

    @Test fun onlyOneActiveFilmReadCounts() {
        val delivery = Delivery()
        val film = Any()
        val range = Any()
        delivery.start(film, "film", true)
        delivery.start(Any(), "subtitle", true)
        delivery.arrived(film, 4000000, 100)
        assertEquals("preparing", delivery.sample("film", "preparing", 200).state)
        assertNull(delivery.sample("film", "active", 300).lastArrivalMs)
        delivery.arrived(film, 1000, 400)
        delivery.start(range, "film", true)
        assertEquals("overlap", delivery.sample("film", "active", 500).state)
        delivery.end(range)
        for (phase in listOf("held", "seek", "full", "idle")) {
            assertEquals(phase, delivery.sample("film", phase, 600).state)
            assertNull(delivery.sample("film", "active", 700).lastArrivalMs)
        }
        delivery.end(film)
        delivery.start(range, "redirect", true, "disk")
        assertEquals("waiting", delivery.sample("film", "active", 750, "disk").state)
        delivery.end(range)
        delivery.start(range, "cached-range", false, "disk")
        assertEquals("cache", delivery.sample("film", "active", 800, "disk").state)
    }
}
