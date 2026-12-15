package cloud.temestudo.finder

import android.app.Activity
import android.widget.MediaController
import android.widget.VideoView

class PhoneVideo(activity: Activity, private val paused: (Int) -> Unit = {}) : VideoView(activity) {
    override fun pause() {
        super.pause()
        if (!isPlaying) paused(currentPosition)
    }

    init {
        setMediaController(MediaController(activity))
    }
}
