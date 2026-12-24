//go:build !windows && !linux

package main

// Tray: no tray here (macOS has no installer, map #1932); the service runs
// as with --no-tray.
type Tray struct{ done chan struct{} }

func RunTray(_ func(), started func(*Tray)) {
	t := &Tray{done: make(chan struct{})}
	started(t)
	<-t.done
}

func (*Tray) Ready(bool) {}
func (t *Tray) Close()   { close(t.done) }
