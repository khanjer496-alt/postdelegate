package com.postdelegate.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WorkspaceChoiceTest {
    private class Store(var value: String?) {
        var writes = 0
        fun choice() = WorkspaceChoice({ value }, { value = it; writes++ }, { value = null })
    }

    @Test
    fun restoresTheWorkspaceChosenBeforeTheRestart() {
        val store = Store(null)
        store.choice().select("org_2")
        assertEquals("org_2", store.value)
        assertEquals("org_2", store.choice().current)
    }

    @Test
    fun theWorkspaceTheServerAppliedReplacesOneThatIsGone() {
        val store = Store("org-left")
        val choice = store.choice()
        assertEquals("org-left", choice.current)
        // /user/self answered with the workspace the server fell back to
        choice.select("org-1")
        assertEquals("org-1", store.value)
        assertEquals("org-1", store.choice().current)
    }

    @Test
    fun selectingTheSameWorkspaceDoesNotWriteAgain() {
        val store = Store("org-1")
        store.choice().select("org-1")
        assertEquals(0, store.writes)
    }

    @Test
    fun anUnreadableSavedValueIsDropped() {
        val store = Store("../bad id")
        assertNull(store.choice().current)
        assertNull(store.value)
    }

    @Test
    fun signingOutForgetsTheWorkspace() {
        val store = Store("org-1")
        val choice = store.choice()
        choice.forget()
        assertNull(choice.current)
        assertNull(store.value)
    }

    @Test(expected = IllegalArgumentException::class)
    fun refusesAnInvalidId() {
        Store(null).choice().select("not valid/")
    }
}
