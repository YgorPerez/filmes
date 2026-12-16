// Throwaway prototype (#1936): JNI shim over rivulet-engine's c-shared ABI.
#include <jni.h>
#include <stdlib.h>
#include <string.h>

extern int ServerStart(char *logPath, char *envJSON);
extern int ServerStop(void);
extern char *ServerVersion(void);

static char *dup_jstring(JNIEnv *env, jstring s) {
  const char *c = (*env)->GetStringUTFChars(env, s, NULL);
  char *copy = strdup(c);
  (*env)->ReleaseStringUTFChars(env, s, c);
  return copy;
}

JNIEXPORT jint JNICALL
Java_cloud_temestudo_finder_TorrentEngine_start(JNIEnv *env, jclass cls, jstring log, jstring json) {
  char *l = dup_jstring(env, log), *j = dup_jstring(env, json);
  int r = ServerStart(l, j); // blocks until ServerStop
  free(l); free(j);
  return r;
}

JNIEXPORT jint JNICALL
Java_cloud_temestudo_finder_TorrentEngine_stop(JNIEnv *env, jclass cls) { return ServerStop(); }

JNIEXPORT jstring JNICALL
Java_cloud_temestudo_finder_TorrentEngine_version(JNIEnv *env, jclass cls) {
  return (*env)->NewStringUTF(env, ServerVersion());
}
