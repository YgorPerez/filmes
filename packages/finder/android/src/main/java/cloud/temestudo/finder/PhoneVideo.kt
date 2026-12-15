package cloud.temestudo.finder

import android.app.Activity
import android.widget.MediaController
import android.widget.VideoView

class PhoneVideo(activity: Activity) : VideoView(activity) {
    init {
        setMediaController(MediaController(activity))
    }
}

/** Both the TV and the phone queue the seek before the new media is prepared. */
fun VideoView.replaceSource(url: String, position: Int, playing: Boolean) {
    setVideoPath(url)
    if (position > 0) seekTo(position)
    if (playing) start()
}
