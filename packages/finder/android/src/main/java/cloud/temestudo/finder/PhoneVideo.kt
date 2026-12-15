package cloud.temestudo.finder

import android.app.Activity
import android.widget.MediaController
import android.widget.VideoView

class PhoneVideo(activity: Activity, private val paused: (VideoView) -> Unit) : VideoView(activity) {
    init {
        setMediaController(MediaController(activity))
    }

    override fun pause() {
        super.pause()
        paused(this)
    }
}
