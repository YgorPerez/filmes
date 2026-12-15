package cloud.temestudo.finder

import android.app.Activity
import android.widget.MediaController
import android.widget.VideoView

class PhoneVideo(activity: Activity) : VideoView(activity) {
    init {
        setMediaController(MediaController(activity))
    }
}
