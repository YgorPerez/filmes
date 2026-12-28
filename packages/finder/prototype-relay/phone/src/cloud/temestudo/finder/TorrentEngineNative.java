package cloud.temestudo.finder;
/** The name the installed Finder's own JNI bridge binds to. */
class TorrentEngineNative {
  static { System.loadLibrary("rivulet-engine"); System.loadLibrary("engine-jni"); }
  static native int start(String log, String settings);
  static native int stop();
}
