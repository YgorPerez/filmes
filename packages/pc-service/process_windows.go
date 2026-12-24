package main

import (
	"errors"
	"os/exec"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// hideChild keeps the engine, a console program, from opening a window.
func hideChild(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
}

// job holds the engine: when the service process ends, however it ends,
// Windows closes the job and ends the engine with it.
var job windows.Handle

func bindChild(cmd *exec.Cmd) {
	if job == 0 {
		j, err := windows.CreateJobObject(nil, nil)
		if err != nil {
			return
		}
		info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{}
		info.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
		if _, err := windows.SetInformationJobObject(j, windows.JobObjectExtendedLimitInformation,
			uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info))); err != nil {
			windows.CloseHandle(j)
			return
		}
		job = j
	}
	p, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(cmd.Process.Pid))
	if err != nil {
		return
	}
	defer windows.CloseHandle(p)
	_ = windows.AssignProcessToJobObject(job, p)
}

// interrupt: a console-less engine gets no Ctrl+C; it keeps nothing to flush
// (the cache is in memory), so stopping it is killing it.
func interrupt(*exec.Cmd) error { return errors.New("no interrupt on windows") }

// detach starts the installed service on its own, outliving the installer.
func detach(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: windows.CREATE_NO_WINDOW | windows.CREATE_NEW_PROCESS_GROUP | windows.CREATE_BREAKAWAY_FROM_JOB,
	}
}

// notify tells the person who double-clicked what happened: the service has
// no window of its own.
func notify(message string) {
	_, _ = windows.MessageBox(0, windows.StringToUTF16Ptr(message),
		windows.StringToUTF16Ptr("Motor do filmes"), windows.MB_OK|windows.MB_ICONINFORMATION)
}
