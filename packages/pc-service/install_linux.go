package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

const isWindows = false

// DefaultLayout follows the XDG base directories: the programs in
// ~/.local/lib/filmes-motor, the data in ~/.local/state/filmes-motor.
func DefaultLayout() Layout {
	home, _ := os.UserHomeDir()
	state := os.Getenv("XDG_STATE_HOME")
	if state == "" {
		state = filepath.Join(home, ".local", "state")
	}
	return Layout{
		Dir:  filepath.Join(home, ".local", "lib", serviceName),
		Data: filepath.Join(state, serviceName),
	}
}

func configHome() string {
	if dir := os.Getenv("XDG_CONFIG_HOME"); dir != "" {
		return dir
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".config")
}

func autostartFile() string { return filepath.Join(configHome(), "autostart", serviceName+".desktop") }
func unitFile() string      { return filepath.Join(configHome(), "systemd", "user", serviceName+".service") }

// desktopEntry starts the service, with its tray icon, when the desktop
// session starts (XDG autostart: GNOME, KDE, Xfce, Cinnamon...).
func desktopEntry(l Layout) string {
	return `[Desktop Entry]
Type=Application
Name=Motor do filmes
Comment=Toca torrents no filmes, neste computador
Exec="` + l.Service() + `" run
Terminal=false
NoDisplay=true
X-GNOME-Autostart-enabled=true
`
}

// unit runs the service as a systemd user service: on login, without a tray,
// for a session with no desktop.
func unit(l Layout) string {
	return `[Unit]
Description=Motor do filmes: toca torrents no filmes, neste computador

[Service]
ExecStart="` + l.Service() + `" run --no-tray
Restart=on-failure

[Install]
WantedBy=default.target
`
}

func registerStart(l Layout, opts InstallOptions) error {
	if !opts.Systemd {
		_ = os.Remove(unitFile())
		return write(autostartFile(), desktopEntry(l))
	}
	_ = os.Remove(autostartFile())
	if err := write(unitFile(), unit(l)); err != nil {
		return err
	}
	if err := systemctl("daemon-reload"); err != nil {
		return err
	}
	args := []string{"enable"}
	if opts.Start {
		args = append(args, "--now")
	}
	return systemctl(append(args, serviceName+".service")...)
}

func unregisterStart(Layout) error {
	var err error
	if _, statErr := os.Stat(unitFile()); statErr == nil {
		_ = systemctl("disable", "--now", serviceName+".service")
		err = os.Remove(unitFile())
		_ = systemctl("daemon-reload")
	}
	if rmErr := os.Remove(autostartFile()); rmErr != nil && !os.IsNotExist(rmErr) {
		err = errors.Join(err, rmErr)
	}
	return err
}

func removeDir(dir string) error { return os.RemoveAll(dir) }

func write(path, content string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, []byte(content), 0o644)
}

func systemctl(args ...string) error {
	return exec.Command("systemctl", append([]string{"--user"}, args...)...).Run()
}

// startCommand is what the login runs, as registered.
func startCommand() (string, error) {
	entry, err := os.ReadFile(autostartFile())
	if err != nil {
		return "", err
	}
	for _, line := range strings.Split(string(entry), "\n") {
		if exec, ok := strings.CutPrefix(line, "Exec="); ok {
			return exec, nil
		}
	}
	return "", errors.New("no Exec line")
}

// InstallOptions are the install command's choices.
type InstallOptions struct {
	// Start runs the installed service now, besides on each login.
	Start bool
	// Systemd (Linux) starts it as a systemd user service, without a tray,
	// instead of with the desktop session.
	Systemd bool
}

// Install copies the service and the engine beside it into the layout,
// registers the start on login and, if asked, starts it.
func Install(l Layout, opts InstallOptions) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	from := filepath.Dir(self)
	if _, err := os.Stat(filepath.Join(from, engineName())); err != nil {
		return fmt.Errorf("%s must sit beside %s", engineName(), filepath.Base(self))
	}
	stopRunning()
	if err := os.MkdirAll(l.Dir, 0o755); err != nil {
		return err
	}
	if err := os.MkdirAll(l.Data, 0o700); err != nil {
		return err
	}
	for _, name := range installed(from, filepath.Base(self)) {
		target := filepath.Join(l.Dir, name)
		if name == filepath.Base(self) {
			target = l.Service()
		}
		if err := copyFile(filepath.Join(from, name), target); err != nil {
			return err
		}
	}
	if err := registerStart(l, opts); err != nil {
		return err
	}
	if opts.Start && !opts.Systemd {
		cmd := exec.Command(l.Service(), "run")
		cmd.Dir = l.Dir
		detach(cmd)
		if err := cmd.Start(); err != nil {
			return err
		}
		_ = cmd.Process.Release()
	}
	return nil
}

// installed are the files Install copies: the service, the engine and, when
// the build carries them, ffmpeg and ffprobe with their license (#1940).
func installed(from, self string) []string {
	names := []string{self, engineName()}
	for _, name := range append(remuxTools(), "LICENSE-ffmpeg.txt") {
		if _, err := os.Stat(filepath.Join(from, name)); err == nil {
			names = append(names, name)
		}
	}
	return names
}

// Uninstall stops the service and removes what Install made, the data too.
func Uninstall(l Layout) error {
	stopRunning()
	err := unregisterStart(l)
	if rmErr := os.RemoveAll(l.Data); rmErr != nil {
		err = errors.Join(err, rmErr)
	}
	return errors.Join(err, removeDir(l.Dir))
}

func copyFile(from, to string) error {
	if same(from, to) {
		return nil
	}
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := to + ".new"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	if err := out.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, to)
}

// installCommand: `filmes-motor install [--no-start] [--systemd]`.
func installCommand(args []string) error {
	fs := flag.NewFlagSet("install", flag.ContinueOnError)
	noStart := fs.Bool("no-start", false, "only install; start on the next login")
	systemd := fs.Bool("systemd", false, "a systemd user service, without the tray")
	if err := fs.Parse(args); err != nil {
		return err
	}
	return Install(DefaultLayout(), InstallOptions{Start: !*noStart, Systemd: *systemd})
}

// setup is the double click (or `./filmes-motor`): installed already, it
// runs; otherwise it installs for this user and starts the installed copy.
func setup() error {
	layout := DefaultLayout()
	self, _ := os.Executable()
	if same(self, layout.Service()) {
		return run(nil)
	}
	if err := Install(layout, InstallOptions{Start: true}); err != nil {
		return err
	}
	fmt.Println("O Motor do filmes está instalado e rodando. Ele abre sozinho quando você entra no computador. Volte ao filmes e toque em Assistir.")
	return nil
}
