// JNI bridge from TorrentEngine.kt to rivulet-engine's c-shared ABI
// (cmd/librivulet-engine): one server per process, started on a thread it
// blocks until ServerStop.
#include <jni.h>
#include <stdlib.h>
#include <string.h>

extern int ServerStart(char *logPath, char *envJSON);
extern int ServerStop(void);

static char *copy(JNIEnv *env, jstring value) {
  const char *chars = (*env)->GetStringUTFChars(env, value, NULL);
  if (chars == NULL) return NULL;
  char *result = strdup(chars);
  (*env)->ReleaseStringUTFChars(env, value, chars);
  return result;
}

JNIEXPORT jint JNICALL
Java_cloud_temestudo_finder_TorrentEngineNative_start(JNIEnv *env, jclass cls, jstring log, jstring settings) {
  char *path = copy(env, log), *json = copy(env, settings);
  int result = path && json ? ServerStart(path, json) : 1;
  free(path);
  free(json);
  return result;
}

JNIEXPORT jint JNICALL
Java_cloud_temestudo_finder_TorrentEngineNative_stop(JNIEnv *env, jclass cls) {
  return ServerStop();
}
