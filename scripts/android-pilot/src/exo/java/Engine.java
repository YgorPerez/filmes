package cloud.temestudo.pilot;

import android.net.Uri;
import android.view.SurfaceView;
import android.widget.FrameLayout;
import androidx.media3.common.*;
import androidx.media3.common.text.CueGroup;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.SubtitleView;
import java.io.File;
import java.util.ArrayList;

final class Engine implements Player.Listener {
    private ExoPlayer player;
    private SubtitleView captions;
    private boolean requested;

    void open(SurfaceView screen, FrameLayout root, File file, long position) {
        captions = new SubtitleView(screen.getContext());
        root.addView(captions);
        player = new ExoPlayer.Builder(screen.getContext()).build();
        player.addListener(this);
        player.setVolume(0);
        player.setVideoSurfaceView(screen);
        player.setMediaItem(MediaItem.fromUri(Uri.fromFile(file)), position);
        player.prepare();
    }

    @Override public void onCues(CueGroup group) { captions.setCues(group.cues); }

    boolean inspect() {
        if (player.getPlayerError() != null) throw new IllegalStateException();
        Tracks tracks = player.getCurrentTracks();
        if (tracks.isEmpty()) return false;
        ArrayList<String> languages = new ArrayList<>();
        ArrayList<TrackSelectionOverride> choices = new ArrayList<>();
        for (Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != C.TRACK_TYPE_AUDIO) continue;
            for (int i = 0; i < group.length; i++) {
                if (!group.isTrackSupported(i)) continue;
                languages.add(group.getTrackFormat(i).language);
                choices.add(new TrackSelectionOverride(group.getMediaTrackGroup(), i));
            }
        }
        int index = Trial.original(languages.toArray(new String[0]));
        if (index < 0) throw new IllegalArgumentException();
        TrackSelectionOverride original = choices.get(index);
        if (!requested) {
            requested = true;
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                    .setOverrideForType(original).setPreferredTextLanguage("pt").build());
            return false;
        }
        for (Tracks.Group group : tracks.getGroups()) {
            if (group.getMediaTrackGroup().equals(original.mediaTrackGroup)
                    && group.isTrackSelected(original.trackIndices.get(0))) {
                player.setVolume(1);
                return true;
            }
        }
        return false;
    }

    void pause(boolean paused) { player.setPlayWhenReady(!paused); }
    void seek(long ms) { player.seekTo(ms); }
    long position() { return player.getCurrentPosition(); }
    String audioEvidence() {
        androidx.media3.exoplayer.DecoderCounters audio = player.getAudioDecoderCounters();
        if (audio == null) return "unknown";
        audio.ensureUpdated();
        return "renderedBuffers-" + audio.renderedOutputBufferCount;
    }
    Integer dropped() {
        androidx.media3.exoplayer.DecoderCounters counters = player.getVideoDecoderCounters();
        if (counters == null) return null;
        counters.ensureUpdated();
        return counters.droppedBufferCount;
    }
    void close() {
        if (player != null) player.release();
        if (captions != null) ((FrameLayout) captions.getParent()).removeView(captions);
    }
}
