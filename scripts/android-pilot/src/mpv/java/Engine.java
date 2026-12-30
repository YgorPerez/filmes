package cloud.temestudo.pilot;

import android.view.SurfaceView;
import android.widget.FrameLayout;
import dev.jdtech.mpv.MPVLib;
import java.io.File;
import java.util.ArrayList;

final class Engine {
    private MPVLib mpv;
    private Integer wanted;

    private void option(String key, String value) {
        if (mpv.setOptionString(key, value) < 0) throw new IllegalStateException();
    }

    void open(SurfaceView screen, FrameLayout root, File file, long position) {
        mpv = MPVLib.create(screen.getContext());
        option("config", "no");
        option("pause", "yes");
        option("mute", "yes");
        option("vo", "gpu");
        option("gpu-context", "android");
        option("hwdec", "mediacodec-copy");
        option("alang", "eng,en");
        option("slang", "por,pt");
        option("keep-open", "yes");
        option("start", Double.toString(position / 1000.0));
        mpv.init();
        mpv.attachSurface(screen.getHolder().getSurface());
        mpv.command(new String[]{"loadfile", file.getAbsolutePath()});
    }

    boolean inspect() {
        Integer count = mpv.getPropertyInt("track-list/count");
        if (count == null || count == 0) return false;
        if (wanted == null) {
            ArrayList<String> languages = new ArrayList<>();
            ArrayList<Integer> ids = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                String key = "track-list/" + i + "/";
                if ("audio".equals(mpv.getPropertyString(key + "type"))) {
                    languages.add(mpv.getPropertyString(key + "lang"));
                    ids.add(mpv.getPropertyInt(key + "id"));
                }
            }
            int index = Trial.original(languages.toArray(new String[0]));
            if (index < 0 || ids.get(index) == null) throw new IllegalArgumentException();
            wanted = ids.get(index);
            mpv.setPropertyInt("aid", wanted);
            return false;
        }
        if (!wanted.equals(mpv.getPropertyInt("current-tracks/audio/id"))) return false;
        mpv.setPropertyBoolean("mute", false);
        return true;
    }

    void pause(boolean paused) { mpv.setPropertyBoolean("pause", paused); }
    void seek(long ms) { mpv.command(new String[]{"seek", Double.toString(ms / 1000.0), "absolute+exact"}); }
    long position() {
        Double seconds = mpv.getPropertyDouble("time-pos");
        return seconds == null ? 0 : Math.round(seconds * 1000);
    }
    String audioEvidence() {
        return mpv.getPropertyInt("audio-params/samplerate") == null ? "unknown" : "formatNegotiated";
    }
    Integer dropped() { return mpv.getPropertyInt("frame-drop-count"); }
    void close() {
        if (mpv == null) return;
        mpv.setPropertyBoolean("pause", true);
        mpv.detachSurface();
        mpv.destroy();
    }
}
