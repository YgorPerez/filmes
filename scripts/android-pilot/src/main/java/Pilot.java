package cloud.temestudo.pilot;

import android.app.Activity;
import android.os.*;
import android.util.Log;
import android.view.*;
import android.widget.*;
import java.io.*;

public final class Pilot extends Activity implements SurfaceHolder.Callback {
    static final String TAG = "FinderPilot";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private SurfaceView screen;
    private FrameLayout root;
    private Button retry;
    private Engine engine;
    private Trial trial;
    private boolean active, paused, failed, ready, reportedWindow;
    private long position, intentTime, lastReport;
    private String fixture;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        intentTime = SystemClock.elapsedRealtime();
        String mode = getIntent().getStringExtra("fixture");
        if (state != null) mode = state.getString("fixture", mode);
        fixture = "rejected".equals(mode) || "uncaptained".equals(mode) ? mode : "original";
        if (state != null) {
            position = state.getLong("position");
            paused = state.getBoolean("paused");
            failed = state.getBoolean("failed");
        }
        root = new FrameLayout(this);
        screen = new SurfaceView(this);
        screen.setKeepScreenOn(true);
        screen.setFocusableInTouchMode(true);
        screen.setOnClickListener(v -> toggle());
        screen.setOnLongClickListener(v -> { seek(); return true; });
        screen.getHolder().addCallback(this);
        root.addView(screen);
        setContentView(root);
        if (failed) showRetry();
    }

    @Override public void onResume() {
        super.onResume();
        active = true;
        if (failed) {
            retry.requestFocus();
            return;
        }
        screen.requestFocus();
        open();
    }

    @Override public void onPause() {
        active = false;
        close();
        super.onPause();
    }

    @Override public void onSaveInstanceState(Bundle state) {
        state.putString("fixture", fixture);
        state.putLong("position", position);
        state.putBoolean("paused", paused);
        state.putBoolean("failed", failed);
        super.onSaveInstanceState(state);
    }

    public void surfaceCreated(SurfaceHolder holder) { open(); }
    public void surfaceChanged(SurfaceHolder holder, int format, int w, int h) {}
    public void surfaceDestroyed(SurfaceHolder holder) { close(); }

    private void open() {
        if (!active || failed || engine != null) return;
        Surface surface = screen.getHolder().getSurface();
        if (surface == null || !surface.isValid()) return;
        if (intentTime == 0) intentTime = SystemClock.elapsedRealtime();
        trial = new Trial();
        reportedWindow = false;
        lastReport = -10000;
        File file = new File(getCacheDir(), fixture + ".mkv");
        try {
            try (InputStream in = getAssets().open(file.getName());
                 OutputStream out = new FileOutputStream(file)) {
                byte[] buffer = new byte[65536];
                int size;
                while ((size = in.read(buffer)) != -1) out.write(buffer, 0, size);
            }
            engine = new Engine();
            engine.open(screen, root, file, position);
            Log.i(TAG, "open fixture=" + fixture + " resumeMs=" + position);
            handler.post(this::tick);
        } catch (IOException | RuntimeException | LinkageError error) {
            fail(error.getClass().getSimpleName());
        }
    }

    private void tick() {
        long elapsed = SystemClock.elapsedRealtime() - intentTime;
        try {
            if (!ready && elapsed >= 8000) {
                fail("inspection_timeout");
                return;
            }
            if (!ready && engine.inspect()) {
                ready = true;
                engine.pause(paused);
                Log.i(TAG, "originalSelected=true focus=" + screen.hasFocus());
            }
            if (ready && !paused) {
                position = engine.position();
                trial.sample(elapsed, position);
                boolean complete = trial.start >= 0 && elapsed - trial.start >= 600000;
                if (elapsed - lastReport >= 10000 || (complete && !reportedWindow)) {
                    reportedWindow = complete;
                    lastReport = elapsed;
                    Log.i(TAG, "elapsedMs=" + elapsed + " positionMs=" + position
                            + " firstAdvanceMs=" + trial.start + " stalledMs=" + trial.waiting
                            + " audio=" + engine.audioEvidence()
                            + " dropped=" + engine.dropped() + " pssKb=" + Debug.getPss());
                }
            }
            handler.postDelayed(this::tick, 200);
        } catch (RuntimeException | LinkageError error) {
            fail(error instanceof IllegalArgumentException ? "original_unverified"
                    : error.getClass().getSimpleName());
        }
    }

    private void close() {
        handler.removeCallbacksAndMessages(null);
        if (engine == null) return;
        ready = false;
        intentTime = 0;
        try {
            engine.close();
        } catch (RuntimeException | LinkageError error) {
            Log.e(TAG, "release_failed reason=" + error.getClass().getSimpleName());
            if (!failed) {
                failed = true;
                showRetry();
            }
        }
        engine = null;
        Log.i(TAG, "closed positionMs=" + position);
    }

    private void fail(String reason) {
        failed = true;
        Log.e(TAG, "stopped reason=" + reason);
        close();
        showRetry();
    }

    private void showRetry() {
        screen.setFocusable(false);
        retry = new Button(this);
        retry.setFocusableInTouchMode(true);
        retry.setText("Não foi possível reproduzir com áudio original. Tentar de novo");
        retry.setOnClickListener(v -> {
            failed = false;
            recreate();
        });
        root.addView(retry);
        retry.requestFocus();
    }

    private void toggle() {
        if (!ready) return;
        paused = !paused;
        trial.suspend();
        engine.pause(paused);
        Log.i(TAG, "paused=" + paused + " positionMs=" + position);
    }

    private void seek() {
        if (!ready) return;
        engine.seek(position + 10000);
        Log.i(TAG, "seekMs=" + (position + 10000));
    }

    @Override public boolean onKeyDown(int key, KeyEvent event) {
        if (ready && event.getRepeatCount() == 0) {
            if (key == KeyEvent.KEYCODE_DPAD_RIGHT) { seek(); return true; }
            if (key == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) { toggle(); return true; }
        }
        return super.onKeyDown(key, event);
    }
}
