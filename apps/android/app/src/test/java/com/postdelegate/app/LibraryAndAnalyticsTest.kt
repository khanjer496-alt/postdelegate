package com.postdelegate.app

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LibraryAndAnalyticsTest {
    @Test
    fun theLibraryReadsOnPastPagesWithoutFiles() = runBlocking {
        val library = mapOf(1 to emptyList(), 2 to emptyList(), 3 to listOf("c.png"), 4 to listOf("d.png"))
        val read = mutableListOf<Int>()
        val found = firstPageWithFiles(1) { page -> read += page; 4 to library.getValue(page) }
        assertEquals(PickerPage(3, 4, listOf("c.png")), found)
        assertEquals(listOf(1, 2, 3), read)

        val last = firstPageWithFiles(4) { page -> 4 to library.getValue(page) }
        assertEquals(4, last.page)
        val none = firstPageWithFiles(1) { _ -> 0 to emptyList<String>() }
        assertEquals(PickerPage(1, 0, emptyList<String>()), none)
    }

    @Test
    fun analyticsUsesARegionTimezone() {
        assertEquals("Asia/Qatar", analyticsTimezone("Asia/Qatar", "Europe/Paris"))
        assertEquals("Europe/Paris", analyticsTimezone("", "Europe/Paris"))
        assertEquals("Europe/Paris", analyticsTimezone("GMT+03:00", "Europe/Paris"))
        assertNull(analyticsTimezone(null, "+02:00"))
    }
}
