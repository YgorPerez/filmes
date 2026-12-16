//go:build !windows

package main

import (
	"fmt"
	"os/exec"
	"syscall"
)

func hideChild(cmd *exec.Cmd) { cmd.SysProcAttr = parentDeath() }

func bindChild(*exec.Cmd) {}

func interrupt(cmd *exec.Cmd) error { return cmd.Process.Signal(syscall.SIGTERM) }

// detach starts the installed service in its own session, outliving the
// installer's terminal.
func detach(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true} }

func notify(message string) { fmt.Println(message) }
