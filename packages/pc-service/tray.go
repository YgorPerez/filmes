//go:build windows || linux

package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"os/exec"
	"runtime"

	"fyne.io/systray"
)

// Tray is the icon beside the clock: whether the engine is ready, a way to
// the site and Sair. It needs a desktop session; `run --no-tray` skips it.
type Tray struct {
	status *systray.MenuItem
	quit   func()
}

// RunTray blocks on the main thread until Sair or quit.
func RunTray(quit func(), started func(*Tray)) {
	t := &Tray{quit: quit}
	systray.Run(func() {
		systray.SetIcon(trayIcon())
		systray.SetTitle("Motor do filmes")
		systray.SetTooltip("Motor do filmes")
		t.status = systray.AddMenuItem("Iniciando o motor…", "")
		t.status.Disable()
		open := systray.AddMenuItem("Abrir o filmes", "Abre o filmes no navegador")
		systray.AddSeparator()
		exit := systray.AddMenuItem("Sair", "Para o motor até o próximo login")
		go func() {
			for {
				select {
				case <-open.ClickedCh:
					openBrowser(DefaultOrigin)
				case <-exit.ClickedCh:
					quit()
					return
				}
			}
		}()
		started(t)
	}, func() {})
}

// Ready shows whether the engine answers.
func (t *Tray) Ready(ready bool) {
	if ready {
		t.status.SetTitle("Pronto para tocar torrents")
	} else {
		t.status.SetTitle("Reiniciando o motor…")
	}
}

func (t *Tray) Close() { systray.Quit() }

func openBrowser(url string) {
	if runtime.GOOS == "windows" {
		cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
		hideChild(cmd)
		_ = cmd.Start()
		return
	}
	_ = exec.Command("xdg-open", url).Start()
}

// trayIcon draws the icon: the velvet of the site's design with a white play
// triangle. Windows wants an .ico, so there it is the PNG inside one.
func trayIcon() []byte {
	const size = 32
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	velvet := color.NRGBA{0xa8, 0x0f, 0x3a, 0xff}
	white := color.NRGBA{0xff, 0xff, 0xff, 0xff}
	for y := range size {
		for x := range size {
			dx, dy := float64(x)-15.5, float64(y)-15.5
			if dx*dx+dy*dy > 15.5*15.5 {
				continue
			}
			img.Set(x, y, velvet)
			// The triangle: from x 12 to 23, narrowing toward the right.
			if x >= 12 && x <= 23 {
				half := float64(23-x) * 0.55
				if dy >= -half && dy <= half {
					img.Set(x, y, white)
				}
			}
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	if runtime.GOOS != "windows" {
		return buf.Bytes()
	}
	return pngIco(buf.Bytes(), size)
}

// pngIco wraps one PNG image in an ICO container (Windows Vista and later).
func pngIco(data []byte, size int) []byte {
	var out bytes.Buffer
	header := []uint16{0, 1, 1}
	_ = binary.Write(&out, binary.LittleEndian, header)
	out.Write([]byte{byte(size), byte(size), 0, 0})
	_ = binary.Write(&out, binary.LittleEndian, []uint16{1, 32})
	_ = binary.Write(&out, binary.LittleEndian, []uint32{uint32(len(data)), 6 + 16})
	out.Write(data)
	return out.Bytes()
}
