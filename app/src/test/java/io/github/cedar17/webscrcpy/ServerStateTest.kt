package io.github.cedar17.webscrcpy

import io.github.cedar17.webscrcpy.ServerState.Phase
import io.github.cedar17.webscrcpy.ServerState.Status
import org.junit.Assert.assertEquals
import org.junit.Test

class ServerStateTest {
    @Test
    fun readinessMustIdentifyAnActualProcess() {
        assertEquals(1234, parseHealthPid("WebScrcpy ready 1234"))
        assertEquals(null, parseHealthPid("WebScrcpy ready"))
        assertEquals(null, parseHealthPid("other server 1234"))
        assertEquals(null, parseHealthPid("WebScrcpy ready -1"))
        assertEquals(null, parseHealthPid("WebScrcpy ready 1234 extra"))
    }

    @Test
    fun startingWaitsForHealthOrItsDeadline() {
        val starting = Status(Phase.STARTING, deadline = 20)
        assertEquals(starting, starting.observe(false, 19))
        assertEquals(Phase.RUNNING, starting.observe(true, 19).phase)
        assertEquals(Phase.ERROR, starting.observe(false, 20).phase)
    }

    @Test
    fun healthObservesDetachedProcessAndLossButNeverOverridesStopping() {
        assertEquals(Phase.RUNNING, Status().observe(true, 0).phase)
        assertEquals(Phase.RUNNING, Status(Phase.ERROR).observe(true, 0).phase)
        assertEquals(Phase.STOPPED, Status(Phase.RUNNING).observe(false, 0).phase)
        assertEquals(Phase.STOPPING, Status(Phase.STOPPING).observe(true, 0).phase)
    }
}
