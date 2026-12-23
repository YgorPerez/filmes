package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Size
import android.view.Gravity
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.BaseActivityEventListener
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The text of the QR in a camera frame, from its brightness plane [y], or null when it shows none. A row takes
 * [rowStride] bytes, of which the first [width] are the picture.
 */
internal fun readQrFrame(y: ByteArray, rowStride: Int, width: Int, height: Int): String? = try {
    val source = PlanarYUVLuminanceSource(y, rowStride, height, 0, 0, width, height, false)
    QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source)), mapOf(DecodeHintType.TRY_HARDER to true)).text
} catch (_: ReaderException) {
    null
}

/** What `scan-qr.ts` reads: how the reading ended and, for `read`, the QR's text. */
private fun ending(status: String, text: String? = null) =
    JSONObject().put("status", status).put("text", text).toString()

/** Opens [QrActivity] and answers how it ended, one at a time and never on the TV. */
internal class QrLauncher : BaseActivityEventListener() {
    private var pending: ((String) -> Unit)? = null

    fun open(activity: Activity, done: (String) -> Unit) = activity.runOnUiThread {
        if (pending != null || activity.isFinishing || activity.isDestroyed || activity.isTelevision())
            return@runOnUiThread done(CANCELED)
        pending = done
        activity.startActivityForResult(Intent(activity, QrActivity::class.java), SCAN)
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != SCAN) return
        val done = pending ?: return
        pending = null
        done(data?.getStringExtra(QrActivity.ENDING) ?: CANCELED)
    }

    companion object {
        const val SCAN = 3038
        val CANCELED = ending("canceled")
    }
}

/**
 * Ler QR (#3038): the camera's preview, read by ZXing on the phone. It asks for the camera here, so only after she
 * tapped Ler QR. A frame is read in memory and dropped, and the text, which may hold a code, goes to no log.
 */
open class QrActivity : ComponentActivity() {
    private val reader = Executors.newSingleThreadExecutor()
    private lateinit var preview: PreviewView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) return end("unavailable")
        draw()
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) watch()
        // A screen drawn again still has its question open.
        else if (savedInstanceState == null) requestPermissions(arrayOf(Manifest.permission.CAMERA), ASK)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != ASK) return
        when {
            // The question was interrupted: she answered nothing.
            grantResults.isEmpty() -> end("canceled")
            grantResults[0] == PackageManager.PERMISSION_GRANTED -> watch()
            shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) -> end("denied")
            // Android will not ask again: only the app's settings allow it.
            else -> end("blocked")
        }
    }

    private fun draw() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false
        val room = FrameLayout(this).apply { setBackgroundColor(token(R.color.finder_canvas)) }
        preview = PreviewView(this)
        room.addView(preview, FrameLayout.LayoutParams(-1, -1))
        val band = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            background = shade(bottom = true)
        }
        band.addView(TextView(this).apply {
            text = "Aponte para o QR que o Finder mostra."
            gravity = Gravity.CENTER
            setTextColor(token(R.color.finder_fg))
            typeface = cinemaFont("archivo-regular")
            textToken(R.dimen.finder_text_body_l)
        })
        band.addView(Button(this).apply {
            text = "Fechar"
            cinemaStyle()
            layoutParams = LinearLayout.LayoutParams(-2, dp(48)).apply { topMargin = dp(16) }
            setOnClickListener { finish() }
        })
        room.addView(band, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
        ViewCompat.setOnApplyWindowInsetsListener(band) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(view.dp(16) + bars.left, view.dp(64), view.dp(16) + bars.right, view.dp(24) + bars.bottom)
            insets
        }
        setContentView(room)
    }

    /** Shows the camera and reads its frames until one holds a QR. */
    internal open fun watch() {
        val coming = ProcessCameraProvider.getInstance(this)
        coming.addListener({
            if (!isFinishing && !isDestroyed) try {
                bind(coming.get())
            } catch (_: Exception) {
                end("unavailable")
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun bind(cameras: ProcessCameraProvider) {
        val lens = listOf(CameraSelector.DEFAULT_BACK_CAMERA, CameraSelector.DEFAULT_FRONT_CAMERA)
            .firstOrNull(cameras::hasCamera) ?: return end("unavailable")
        val shown = Preview.Builder().build().also { it.setSurfaceProvider(preview.surfaceProvider) }
        // The default 640×480 leaves a QR across the room with too few pixels.
        val size = ResolutionStrategy(Size(1280, 960), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)
        val frames = ImageAnalysis.Builder()
            .setResolutionSelector(ResolutionSelector.Builder().setResolutionStrategy(size).build())
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .build()
        frames.setAnalyzer(reader) { frame ->
            val text = frame.use {
                val plane = it.planes[0]
                val y = ByteArray(plane.buffer.remaining()).also { bytes -> plane.buffer.get(bytes) }
                readQrFrame(y, plane.rowStride, it.width, it.height)
            }
            if (text != null) runOnUiThread { end("read", text) }
        }
        cameras.bindToLifecycle(this, lens, shown, frames).cameraInfo.cameraState.observe(this) { state ->
            // The others, such as a camera another app holds, pass on their own.
            if (state.error?.type == CameraState.ErrorType.CRITICAL) end("unavailable")
        }
    }

    /** The first ending counts: a second frame may be read before the screen closes. */
    internal fun end(status: String, text: String? = null) {
        if (isFinishing) return
        setResult(RESULT_OK, Intent().putExtra(ENDING, ending(status, text)))
        finish()
    }

    override fun onDestroy() {
        super.onDestroy()
        reader.shutdown()
    }

    companion object {
        const val ENDING = "ending"
        private const val ASK = 3039
    }
}
