package main

import "syscall"

// parentDeath ends the engine with the service, however the service ends.
func parentDeath() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Pdeathsig: syscall.SIGTERM}
}
