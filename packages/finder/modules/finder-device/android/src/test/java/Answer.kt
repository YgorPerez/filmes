package cloud.temestudo.finder

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** What the bridge answered a call: its value, or the code it was refused with. */
internal class Answer : Promise {
    var value: String? = null
    var refused: String? = null
    private val said = CountDownLatch(1)
    val waiting get() = said.count > 0

    /** The answer of a call that runs on a thread of the app's. */
    fun await() = also { check(said.await(30, TimeUnit.SECONDS)) { "No answer" } }

    override fun resolve(value: Any?) {
        this.value = value?.toString()
        said.countDown()
    }
    override fun reject(code: String?, message: String?) = reject(code, message, null, null)
    override fun reject(code: String?, throwable: Throwable?) = reject(code, null, throwable, null)
    override fun reject(code: String?, message: String?, throwable: Throwable?) = reject(code, message, throwable, null)
    override fun reject(throwable: Throwable) = reject(null, null, throwable, null)
    override fun reject(throwable: Throwable, userInfo: WritableMap) = reject(null, null, throwable, userInfo)
    override fun reject(code: String?, userInfo: WritableMap) = reject(code, null, null, userInfo)
    override fun reject(code: String?, throwable: Throwable?, userInfo: WritableMap) = reject(code, null, throwable, userInfo)
    override fun reject(code: String?, message: String?, userInfo: WritableMap) = reject(code, message, null, userInfo)
    override fun reject(code: String?, message: String?, throwable: Throwable?, userInfo: WritableMap?) {
        refused = code ?: throwable?.toString() ?: message
        said.countDown()
    }
    @Deprecated("Deprecated in React Native") override fun reject(message: String) = reject(null, message, null, null)
}
