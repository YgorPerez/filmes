cmake_minimum_required(VERSION 3.16)
project(playback_speech LANGUAGES C CXX)

# Build against a local whisper.cpp checkout. No model or source downloads.
set(BUILD_SHARED_LIBS OFF CACHE BOOL "Link the lab worker statically" FORCE)
add_subdirectory("${WHISPER_SOURCE}" whisper EXCLUDE_FROM_ALL)
add_executable(playback-speech playback-speech.cpp)
target_compile_features(playback-speech PRIVATE cxx_std_17)
target_link_libraries(playback-speech PRIVATE whisper)
