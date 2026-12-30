package cloud.temestudo.pilot;

import static org.junit.Assert.*;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.os.Bundle;
import android.widget.Button;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class PilotTest {
    @Test public void launcherReturnsToOnePilotWithThePausedFixture() throws Exception {
        var app = RuntimeEnvironment.getApplication();
        var component = new ComponentName(app, Pilot.class);
        var info = app.getPackageManager().getActivityInfo(component, 0);
        assertEquals(ActivityInfo.LAUNCH_SINGLE_TASK, info.launchMode);

        var intent = new Intent().setComponent(component).putExtra("fixture", "uncaptained");
        var state = new Bundle();
        state.putLong("position", 17817);
        state.putBoolean("paused", true);
        try (var pilot = Robolectric.buildActivity(Pilot.class, intent)) {
            pilot.create(state).start().resume().pause();
            pilot.newIntent(Intent.makeMainActivity(component)).resume().pause();
            var saved = new Bundle();
            pilot.saveInstanceState(saved);
            assertEquals("uncaptained", saved.getString("fixture"));
            assertEquals(17817, saved.getLong("position"));
            assertTrue(saved.getBoolean("paused"));
        }
    }

    @Test public void rejectedFixtureKeepsRetryFocusedUntilExplicitRetry() {
        var state = new Bundle();
        state.putString("fixture", "rejected");
        state.putBoolean("failed", true);
        try (var pilot = Robolectric.buildActivity(Pilot.class)) {
            pilot.create(state).start().resume().visible().windowFocusChanged(true);
            var content = pilot.get().findViewById(android.R.id.content);
            assertTrue(content.findFocus() instanceof Button);
            pilot.pause().stop().restart().start().resume();
            var retry = content.findFocus();
            assertTrue(retry instanceof Button);
            assertTrue(retry.isFocusableInTouchMode());
            retry.performClick();
            var saved = new Bundle();
            pilot.saveInstanceState(saved);
            assertFalse(saved.getBoolean("failed"));
            assertEquals("rejected", saved.getString("fixture"));
        }
    }
}
