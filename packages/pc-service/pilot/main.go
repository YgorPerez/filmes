//go:build mpvpilot

// Command motor-pilot runs one synthetic title, never a production session.
package main

/*
#cgo LDFLAGS: -lmpv
#include <mpv/client.h>
#include <string.h>

// Read only the generated fixture. No screenshots leave the process.
static unsigned frame(mpv_handle *p, int subtitles) {
    const char *args[] = {"screenshot-raw", subtitles ? "subtitles" : "video", NULL};
    mpv_node result;
    if (mpv_command_ret(p, args, &result) < 0) return 0;
    unsigned hash = 0;
    if (result.format == MPV_FORMAT_NODE_MAP) {
        mpv_node_list *map = result.u.list;
        for (int i = 0; i < map->num; ++i) {
            if (strcmp(map->keys[i], "data") || map->values[i].format != MPV_FORMAT_BYTE_ARRAY) continue;
            mpv_byte_array *bytes = map->values[i].u.ba;
            if (bytes->size != 320 * 180 * 4) continue;
            hash = 2166136261u;
            for (size_t j = 0; j < bytes->size; j += 4) {
                for (int k = 0; k < 3; ++k)
                    hash = (hash ^ ((unsigned char *)bytes->data)[j+k]) * 16777619u;
            }
        }
    }
    mpv_free_node_contents(&result);
    return hash;
}

static int start(mpv_handle *p, int window) {
    const char *options[][2] = {
        {"config","no"}, {"load-scripts","no"}, {"ytdl","no"},
        {"sub-auto","no"}, {"audio-file-auto","no"}, {"osc","no"},
        {"input-default-bindings","no"}, {"input-vo-keyboard","no"},
        {"pause","yes"}, {"mute","yes"}, {"aid","1"}, {"sid","no"},
        {"keep-open","yes"}, {"vo",window ? "gpu-next" : "null"}
    };
    for (int i=0; i<sizeof(options)/sizeof(options[0]); ++i) {
        int rc = mpv_set_option_string(p, options[i][0], options[i][1]);
        if (rc < 0) return rc;
    }
    if (!window) {
        int rc = mpv_set_option_string(p,"ao","null");
        if (rc < 0) return rc;
    }
    int rc = mpv_initialize(p);
    if (rc < 0) return rc;
    const char *args[] = {"loadfile","fixture.webm",NULL};
    return mpv_command(p,args);
}

static int seek(mpv_handle *p) {
    const char *args[] = {"seek","4","absolute+exact",NULL};
    return mpv_command(p,args);
}
static int pauseVideo(mpv_handle *p, int paused) {
    return mpv_set_property_string(p,"pause",paused ? "yes" : "no");
}
static int position(mpv_handle *p, double *seconds) {
    return mpv_get_property(p,"time-pos",MPV_FORMAT_DOUBLE,seconds);
}
static int captions(mpv_handle *p) {
    return mpv_set_property_string(p,"sid","1");
}
static int cue(mpv_handle *p) {
    char *text = mpv_get_property_string(p,"sub-text");
    int present = text && text[0];
    mpv_free(text);
    return present;
}
static int unmute(mpv_handle *p) {
    return mpv_set_property_string(p,"mute","no");
}
static int audio(mpv_handle *p) {
    int64_t rate = 0;
    mpv_get_property(p,"audio-params/samplerate",MPV_FORMAT_INT64,&rate);
    return (int)rate;
}
*/
import "C"

import (
	"bufio"
	"fmt"
	"os"
	"time"
)

type recording interface {
	event(string)
	finish() bool
}

// Only Windows provides process-scoped capture.
var startRecording func() recording

func main() {
	if !run() {
		os.Exit(1)
	}
}

func run() bool {
	s := session{key: os.Getenv("PILOT_KEY")}
	input := bufio.NewScanner(os.Stdin)
	var p *C.mpv_handle
	var evidence recording
	for input.Scan() {
		command, ok := s.accept(input.Text())
		if !ok {
			fmt.Println("refused")
			continue
		}
		if evidence != nil && command != "position" {
			evidence.event(command)
		}
		var rc C.int
		switch command {
		case "play":
			data, err := os.ReadFile("fixture.webm")
			if err != nil || !authorized(data, os.Getenv("PILOT_DIGEST")) {
				fmt.Println("fixture")
				return false
			}
			p = C.mpv_create()
			if p == nil {
				fmt.Println("create")
				return false
			}
			defer func() {
				if p != nil {
					C.mpv_terminate_destroy(p)
				}
			}()
			var window C.int
			if os.Getenv("PILOT_WINDOW") == "1" {
				window = 1
			}
			if os.Getenv("PILOT_CAPTURE") == "1" {
				if window != 1 || startRecording == nil {
					fmt.Println("capture-unavailable")
					return false
				}
				evidence = startRecording()
				if evidence == nil {
					fmt.Println("capture-failed")
					return false
				}
				evidence.event("play")
			}
			if rc = C.start(p, window); rc < 0 {
				fmt.Println("load", rc)
				return false
			}
			deadline := time.Now().Add(6 * time.Second)
			for {
				event := C.mpv_wait_event(p, 0.1).event_id
				if event == C.MPV_EVENT_FILE_LOADED {
					break
				}
				if event == C.MPV_EVENT_END_FILE || time.Now().After(deadline) {
					fmt.Println("load-ended-or-timeout", event)
					return false
				}
			}
			if os.Getenv("PILOT_CAPTIONS") == "1" {
				if code := C.captions(p); code < 0 {
					fmt.Fprintln(os.Stderr, "captions", code)
				}
			}
			// Only the locally generated single-tone fixture passes the digest check.
			if window == 1 {
				if code := C.unmute(p); code < 0 {
					fmt.Println("audio", code)
					return false
				}
			}
			rc = C.pauseVideo(p, 0)
		case "pause":
			rc = C.pauseVideo(p, 1)
		case "resume":
			rc = C.pauseVideo(p, 0)
		case "seek":
			rc = C.seek(p)
		case "stop":
			if evidence != nil {
				C.mpv_terminate_destroy(p)
				p = nil
				return evidence.finish()
			}
			return true
		}
		if rc < 0 {
			fmt.Println("command", rc)
			return false
		}
		var seconds C.double
		if code := C.position(p, &seconds); code < 0 {
			fmt.Println("pending", code)
			continue
		}
		fmt.Printf("ok %.4f %d %d %d %d\n", float64(seconds), int(C.audio(p)), int(C.cue(p)), C.frame(p, 0), C.frame(p, 1))
	}
	if input.Err() != nil {
		fmt.Println("pipe")
		return false
	}
	return true
}
