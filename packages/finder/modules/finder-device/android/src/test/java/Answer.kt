package cloud.temestudo.finder

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.WritableMap

/** What the bridge answered a call: its value, or the code it was refused with. */
internal class Answer : Promise {
    var value: String? = null
    var refused: String? = null

    override fun resolve(value: Any?) { this.value = value?.toString() }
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
    }
    @Deprecated("Deprecated in React Native") override fun reject(message: String) = reject(null, message, null, null)
}
