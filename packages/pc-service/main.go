// Command filmes-motor is the PC service for the web (#1938): it runs
// rivulet-engine, the torrent engine the Finder app carries, on this computer,
// so the browser plays a torrent from http://127.0.0.1:11471 as it plays a
// file. It accepts only the site's origin, starts on login and sits in the
// tray.
//
//	filmes-motor                      Linux: installs for this user and starts; Windows: runs
//	filmes-motor run [--no-tray]      runs the service (what the login starts)
//	filmes-motor install [--no-start] [--systemd]   Linux (Windows has the MSI)
//	filmes-motor uninstall            Linux: removes it all; Windows: what the MSI runs
//	filmes-motor version
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// Version is the service's own version (build.sh sets it).
var Version = "dev"

const (
	// DefaultPort is where the site looks for the service, beside the
	// Stremio server's 11470.
	DefaultPort = 11471
	// DefaultOrigin is the one site the service answers.
	DefaultOrigin = "https://finder.temestudo.cloud"
	// memory bounds the engine's piece cache, as the app's (#1937).
	memory = 64 << 20
)

var logger = log.New(io.Discard, "", log.LstdFlags)

func logf(format string, args ...any) { logger.Printf(format, args...) }

func main() {
	args := os.Args[1:]
	command := ""
	if len(args) > 0 {
		command, args = args[0], args[1:]
	}
	var err error
	switch command {
	case "":
		err = setup()
	case "run":
		err = run(args)
	case "install":
		err = installCommand(args)
	case "uninstall":
		err = Uninstall(DefaultLayout())
	case "version", "--version", "-version":
		fmt.Printf("filmes-motor %s (rivulet-engine %s)\n", Version, EngineVersion)
	default:
		err = fmt.Errorf("unknown command %q: run, install, uninstall or version", command)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "filmes-motor:", err)
		if command == "" {
			notify("O Motor do filmes não abriu: " + err.Error())
		}
		os.Exit(1)
	}
}

func run(args []string) error {
	fs := flag.NewFlagSet("run", flag.ContinueOnError)
	noTray := fs.Bool("no-tray", false, "no tray icon (a session without a desktop)")
	port := fs.Int("port", DefaultPort, "the loopback port the site looks at")
	extra := fs.String("origin", "", "more origins to accept, comma-separated (development)")
	tvApp := fs.String("tv-app", finderApp, "the Finder it opens on a TV (a test build has its own id)")
	if err := fs.Parse(args); err != nil {
		return err
	}
	layout := DefaultLayout()
	if err := os.MkdirAll(layout.Data, 0o700); err != nil {
		return err
	}
	if f, err := openLog(filepath.Join(layout.Data, "service.log")); err == nil {
		defer f.Close()
		logger.SetOutput(f)
	}
	origins := allowedOrigins(*extra + "," + os.Getenv("FILMES_MOTOR_ORIGINS"))

	listener, err := net.Listen("tcp", "127.0.0.1:"+strconv.Itoa(*port))
	if err != nil {
		// Another copy already serves the port: the login started it twice,
		// or the person opened it again.
		logf("port %d busy, not starting: %v", *port, err)
		return nil
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-signals
		stop()
	}()

	engine := &Engine{
		Binary:  filepath.Join(filepath.Dir(self), engineName()),
		Data:    layout.Data,
		Origins: keys(origins),
		Memory:  memory,
	}
	gate := &Gate{
		Port: *port, Origins: origins, Version: Version, Engine: engine.Base, Quit: stop,
		Remux: canRemux(filepath.Dir(self)),
	}
	gate.Thumbnails = thumbnails(layout.Data, filepath.Dir(self), engine.Base)
	whole := wholeReader(layout.Data, filepath.Dir(self))
	gate.Fingerprints = fingerprints(layout.Data, whole, engine.Base)
	gate.Listening = listening(layout.Data, filepath.Dir(self), whole, engine.Base)
	if bin, probe := findFFmpeg(filepath.Dir(self)), findFFprobe(filepath.Dir(self)); bin != "" && probe != "" {
		episodes := &Episodes{FFmpeg: bin, Probe: probe, Engine: engine.Base}
		defer episodes.shutdown()
		gate.Episodes = episodes
		gate.Cast = &Cast{Site: DefaultOrigin, FFmpeg: bin, Probe: probe, Engine: engine.Base}
	}
	gate.TVs = newTVs(filepath.Join(layout.Data, "tvs.json"), *tvApp)
	server := &http.Server{Handler: gate, ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logf("gate: %v", err)
			stop()
		}
	}()
	logf("filmes-motor %s on 127.0.0.1:%d for %s", Version, *port, strings.Join(keys(origins), ", "))

	engineDone := make(chan struct{})
	startEngine := func() {
		go func() {
			engine.Run(ctx)
			close(engineDone)
		}()
	}
	if *noTray {
		startEngine()
		<-ctx.Done()
	} else {
		ready := make(chan *Tray, 1)
		go func() {
			<-ctx.Done()
			(<-ready).Close()
		}()
		RunTray(stop, func(t *Tray) {
			engine.Ready = t.Ready
			startEngine()
			ready <- t
		})
		stop()
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = server.Shutdown(shutdown)
	select {
	case <-engineDone:
	case <-time.After(10 * time.Second):
	}
	logf("stopped")
	return nil
}

// thumbnails makes the seek-bar thumbnails with the ffmpeg beside the service
// or on the PATH; without one, the player shows only the time.
func thumbnails(data, dir string, engine func() *url.URL) *Thumbnails {
	t := &Thumbnails{Dir: filepath.Join(data, "thumbnails"), Engine: engine}
	if bin := findFFmpeg(dir); bin != "" {
		t.Grab = FFmpegGrab(bin)
	} else {
		logf("no ffmpeg: no seek-bar thumbnails")
	}
	return t
}

// fingerprints reads the audio with the same ffmpeg; without one, the
// player keeps only IntroDB's markers.
func fingerprints(data string, whole *WholeReader, engine func() *url.URL) *Fingerprints {
	f := &Fingerprints{Dir: filepath.Join(data, "fingerprints"), Engine: engine}
	if whole != nil {
		f.Points = whole.Points
	}
	return f
}

// wholeReader reads a file once for the fingerprint and the embedded track; nil
// without ffmpeg.
func wholeReader(data, dir string) *WholeReader {
	bin := findFFmpeg(dir)
	if bin == "" {
		return nil
	}
	whole := FFmpegWhole(bin)
	whole.keepIn(filepath.Join(data, "reading"))
	if probe := findFFprobe(dir); probe != "" {
		whole.Tracks, whole.Alone = FFprobeTracks(probe), FFmpegExtract(bin)
	}
	return whole
}

// listening reads the speech and the embedded track for the subtitles
// (#1945) with the same ffmpeg, and ffprobe; without ffmpeg, the site aligns
// subtitles only by text.
func listening(data, dir string, whole *WholeReader, engine func() *url.URL) *Listening {
	l := &Listening{Dir: filepath.Join(data, "listening"), Engine: engine}
	if bin := findFFmpeg(dir); bin != "" {
		l.Speech = FFmpegSpeech(bin)
		if probe := findFFprobe(dir); probe != "" {
			l.ffmpeg, l.ffprobe = bin, probe
			l.Tracks, l.Extract = whole.List, whole.Extract
		}
	}
	return l
}

func allowedOrigins(extra string) map[string]bool {
	origins := map[string]bool{DefaultOrigin: true}
	for _, o := range strings.Split(extra, ",") {
		if o = strings.TrimRight(strings.TrimSpace(o), "/"); o != "" {
			origins[o] = true
		}
	}
	return origins
}

func keys(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}

// openLog appends to the log, starting it over past 1 MB.
func openLog(path string) (*os.File, error) {
	flags := os.O_CREATE | os.O_WRONLY | os.O_APPEND
	if info, err := os.Stat(path); err == nil && info.Size() > 1<<20 {
		flags |= os.O_TRUNC
	}
	return os.OpenFile(path, flags, 0o600)
}
