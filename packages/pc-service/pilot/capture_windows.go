//go:build mpvpilot && windows

package main

/*
#cgo LDFLAGS: -lmmdevapi -lole32 -luuid -lgdi32 -luser32 -ldwmapi
#define COBJMACROS
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <dwmapi.h>

// MinGW lacks audioclientactivationparams.h. This is its process-loopback
// activation blob (type 1, include tree 0). This companion starts no children.
typedef struct { DWORD activation, pid, mode; } PilotActivation;
static const GUID clientID = {0x1cb9ad4c,0xdbfa,0x4c32,{0xb1,0x78,0xc2,0xf5,0x68,0xa7,0x03,0xb2}};
static const GUID captureID = {0xc8adbd64,0xe71e,0x48a0,{0xa4,0xde,0x18,0x5c,0x39,0x5c,0xd3,0x17}};
static const GUID completionID = {0x41d949ab,0x9862,0x444a,{0x80,0xf6,0xc2,0x61,0x33,0x4d,0xa5,0xeb}};
static const GUID agile = {0x94ea2b94,0xe9cc,0x49e0,{0xc0,0xff,0xee,0x64,0xca,0x8f,0x5b,0x90}};
typedef IActivateAudioInterfaceCompletionHandler Completion;
static HANDLE ready;
static HRESULT status;
static IAudioClient *client;
static IAudioCaptureClient *capture;
static HRESULT STDMETHODCALLTYPE query(Completion *self, REFIID id, void **out) {
    *out = NULL;
    if (!IsEqualIID(id,&IID_IUnknown) && !IsEqualIID(id,&agile) &&
        !IsEqualIID(id,&completionID)) return E_NOINTERFACE;
    *out = self;
    return S_OK;
}
// Static for the lifetime of this single-use process, including late callbacks.
static ULONG STDMETHODCALLTYPE retain(Completion *self) { return 2; }
static ULONG STDMETHODCALLTYPE release(Completion *self) { return 1; }
static HRESULT STDMETHODCALLTYPE complete(Completion *self, IActivateAudioInterfaceAsyncOperation *op) {
    HRESULT activation = E_FAIL;
    IUnknown *result = NULL;
    status = IActivateAudioInterfaceAsyncOperation_GetActivateResult(op,&activation,&result);
    if (SUCCEEDED(status)) status = activation;
    if (SUCCEEDED(status) && result)
        status = IUnknown_QueryInterface(result,&clientID,(void**)&client);
    if (result) IUnknown_Release(result);
    SetEvent(ready);
    return S_OK;
}
static IActivateAudioInterfaceCompletionHandlerVtbl methods = {query,retain,release,complete};
static Completion handler = {&methods};
static HRESULT startCapture(void) {
    HRESULT hr = CoInitializeEx(NULL,COINIT_MULTITHREADED);
    if (FAILED(hr)) return hr;
    ready = CreateEventW(NULL,FALSE,FALSE,NULL);
    if (!ready) return HRESULT_FROM_WIN32(GetLastError());
    PilotActivation target = {1,GetCurrentProcessId(),0};
    PROPVARIANT params = {0};
    params.vt = VT_BLOB;
    params.blob.cbSize = sizeof(target);
    params.blob.pBlobData = (BYTE*)&target;
    IActivateAudioInterfaceAsyncOperation *op = NULL;
    hr = ActivateAudioInterfaceAsync(L"VAD\\Process_Loopback",&clientID,&params,&handler,&op);
    if (FAILED(hr)) return hr;
    DWORD wait = WaitForSingleObject(ready,3000);
    IActivateAudioInterfaceAsyncOperation_Release(op);
    if (wait != WAIT_OBJECT_0) return HRESULT_FROM_WIN32(ERROR_TIMEOUT);
    if (FAILED(status)) return status;
    if (!client) return E_POINTER;
    WAVEFORMATEX format = {WAVE_FORMAT_PCM,2,44100,176400,4,16,0};
    hr = IAudioClient_Initialize(client,AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
        2000000,0,&format,NULL);
    if (FAILED(hr)) return hr;
    hr = IAudioClient_GetService(client,&captureID,(void**)&capture);
    if (FAILED(hr)) return hr;
    return IAudioClient_Start(client);
}
static void endCapture(void) {
    IAudioClient_Stop(client);
    IAudioCaptureClient_Release(capture);
    IAudioClient_Release(client);
    CloseHandle(ready);
    CoUninitialize();
}
static double clockMs(void) {
    LARGE_INTEGER t,f;
    QueryPerformanceCounter(&t);
    QueryPerformanceFrequency(&f);
    return 1000.0*t.QuadPart/f.QuadPart;
}
static HRESULT readPacket(BYTE *dst, UINT32 limit, UINT32 *count, double *at, DWORD *flags, UINT64 *position) {
    BYTE *data;
    UINT64 qpc;
    HRESULT hr = IAudioCaptureClient_GetBuffer(capture,&data,count,flags,position,&qpc);
    if (hr == AUDCLNT_S_BUFFER_EMPTY) { *count=0; return S_OK; }
    if (FAILED(hr)) return hr;
    *at = qpc/10000.0;
    if (*count > limit) hr = E_BOUNDS;
    else if (*flags & AUDCLNT_BUFFERFLAGS_SILENT) memset(dst,0,*count*4);
    else if (data) memcpy(dst,data,*count*4);
    else hr = E_POINTER;
    HRESULT done = IAudioCaptureClient_ReleaseBuffer(capture,*count);
    return FAILED(hr) ? hr : done;
}
static BOOL CALLBACK ownWindow(HWND h, LPARAM param) {
    DWORD pid = 0, cloak = 1;
    GetWindowThreadProcessId(h,&pid);
    if (pid != GetCurrentProcessId() || !IsWindowVisible(h) || IsIconic(h)) return TRUE;
    RECT r;
    if (!GetClientRect(h,&r) || r.right != 320 || r.bottom != 180) return TRUE;
    if (FAILED(DwmGetWindowAttribute(h,DWMWA_CLOAKED,&cloak,sizeof cloak)) || cloak) return TRUE;
    *(HWND*)param = h;
    return FALSE;
}
// Render only this process's exact client into a fresh memory DC. No screen DC.
static int clientPixels(BYTE *out) {
    HWND h = NULL;
    EnumWindows(ownWindow,(LPARAM)&h);
    if (!h) return 0;
    HDC dc = CreateCompatibleDC(NULL);
    if (!dc) return -1;
    BITMAPINFO info = {0};
    info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    info.bmiHeader.biWidth = 320;
    info.bmiHeader.biHeight = -180;
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    void *bits = NULL;
    HBITMAP bitmap = CreateDIBSection(dc,&info,DIB_RGB_COLORS,&bits,NULL,0);
    int result = -1;
    if (bitmap) {
        HGDIOBJ old = SelectObject(dc,bitmap);
        DWORD pid=0;
        GetWindowThreadProcessId(h,&pid);
        if (pid == GetCurrentProcessId() && PrintWindow(h,dc,PW_CLIENTONLY | 2)) {
            GdiFlush();
            GetWindowThreadProcessId(h,&pid);
            if (pid == GetCurrentProcessId() && IsWindow(h)) {
                memcpy(out,bits,320*180*4);
                result = 1;
            }
        }
        SelectObject(dc,old);
        DeleteObject(bitmap);
    }
    DeleteDC(dc);
    return result;
}
*/
import "C"

import (
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"os"
	"runtime"
	"time"
)

type item map[string]any
type evidenceRun struct {
	base                  float64
	events, audio, frames []item
	stop                  chan struct{}
	soundDone, imageDone  chan bool
	closed                float64
}

func init() {
	startRecording = func() recording {
		if err := os.Mkdir("capture", 0700); err != nil {
			fmt.Fprintln(os.Stderr, "capture-directory")
			return nil
		}
		r := &evidenceRun{base: float64(C.clockMs()), stop: make(chan struct{}), soundDone: make(chan bool, 1), imageDone: make(chan bool, 1)}
		ready := make(chan bool, 1)
		go func() { r.soundDone <- r.sound(ready) }()
		if !<-ready {
			return nil
		}
		go func() { r.imageDone <- r.pictures() }()
		return r
	}
}

func (r *evidenceRun) now() float64 { return float64(C.clockMs()) - r.base }
func (r *evidenceRun) event(kind string) {
	r.events = append(r.events, item{"atMs": r.now(), "kind": kind})
}

// Only concatenate sample spans the device itself identifies as adjacent.
// Gaps, including discontinuities, stay visible to the offline analyzer.
type packets []packet
type packet struct {
	at            float64
	next          uint64
	discontinuity bool
	pcm           []byte
}

func (p *packets) add(at float64, position uint64, broken bool, data []byte) {
	n := len(*p)
	if n == 0 || broken || (*p)[n-1].next != position {
		*p = append(*p, packet{at, position, broken && n > 0, nil})
	}
	last := &(*p)[len(*p)-1]
	last.pcm = append(last.pcm, data...)
	last.next += uint64(len(data) / 4)
}

func (r *evidenceRun) writeAudio(stream packets) bool {
	for i, block := range stream {
		path := fmt.Sprintf("audio-%05d.pcm", i)
		if err := os.WriteFile("capture/"+path, block.pcm, 0600); err != nil {
			fmt.Fprintln(os.Stderr, "capture-pcm")
			return false
		}
		r.audio = append(r.audio, item{"atMs": block.at, "path": path, "sampleRate": 44100, "channels": 2, "format": "s16le", "discontinuity": block.discontinuity})
	}
	return len(stream) > 0
}

func (r *evidenceRun) sound(ready chan bool) bool {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	hr := C.startCapture()
	ready <- hr >= 0
	if hr < 0 {
		fmt.Fprintf(os.Stderr, "capture-start %x\n", uint32(hr))
		return false
	}
	defer C.endCapture()
	var stream packets
	data := make([]byte, 44100*4)
	for {
		var n C.UINT32
		var flags C.DWORD
		var at C.double
		var position C.UINT64
		if code := C.readPacket((*C.BYTE)(&data[0]), 44100, &n, &at, &flags, &position); code < 0 {
			fmt.Fprintf(os.Stderr, "capture-read %x\n", uint32(code))
			return false
		}
		if n == 0 {
			select {
			case <-r.stop:
				return r.writeAudio(stream)
			default:
				time.Sleep(3 * time.Millisecond)
			}
			continue
		}
		// Invalid timestamps cannot locate a packet in the trial.
		start := float64(at) - r.base
		if flags&C.AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR != 0 || start < 0 || start > r.now()+100 {
			fmt.Fprintln(os.Stderr, "capture-timestamp", flags)
			continue
		}
		stream.add(start, uint64(position), flags&C.AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY != 0, data[:int(n)*4])
		if r.now() > 45000 {
			fmt.Fprintln(os.Stderr, "capture-deadline")
			return false
		}
	}
}

func (r *evidenceRun) pictures() bool {
	ticker := time.NewTicker(45 * time.Millisecond)
	defer ticker.Stop()
	img := image.NewRGBA(image.Rect(0, 0, 320, 180))
	encoder := png.Encoder{CompressionLevel: png.BestSpeed}
	for {
		select {
		case <-r.stop:
			return len(r.frames) > 0
		case <-ticker.C:
			at := r.now()
			if at > 45000 {
				fmt.Fprintln(os.Stderr, "frame-deadline")
				return false
			}
			result := C.clientPixels((*C.BYTE)(&img.Pix[0]))
			if result < 0 {
				fmt.Fprintln(os.Stderr, "client-render")
				return false
			}
			if result == 0 {
				if len(r.frames) > 0 && r.closed == 0 {
					r.closed = at
				}
				continue
			}
			r.closed = 0
			// DIB gives BGRX. Discard the undefined byte and skip blank startup frames.
			bright := false
			for i := 0; i < len(img.Pix); i += 4 {
				img.Pix[i], img.Pix[i+2] = img.Pix[i+2], img.Pix[i]
				img.Pix[i+3] = 255
				if img.Pix[i] > 128 {
					bright = true
				}
			}
			if !bright {
				continue
			}
			path := fmt.Sprintf("frame-%04d.png", len(r.frames))
			file, err := os.OpenFile("capture/"+path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
			if err != nil {
				fmt.Fprintln(os.Stderr, "frame-open")
				return false
			}
			encoded := encoder.Encode(file, img)
			if err = file.Close(); encoded != nil || err != nil {
				fmt.Fprintln(os.Stderr, "frame-write")
				return false
			}
			r.frames = append(r.frames, item{"atMs": at, "path": path})
		}
	}
}

// Called only once mpv_terminate_destroy has returned. The last timestamp
// bounds closure if the frame sampler did not observe disappearance first.
func (r *evidenceRun) finish() bool {
	destroyed := r.now()
	close(r.stop)
	sound, pictures := <-r.soundDone, <-r.imageDone
	if !sound || !pictures {
		fmt.Fprintln(os.Stderr, "capture-incomplete", len(r.audio), len(r.frames))
		return false
	}
	if r.closed == 0 || r.closed > destroyed {
		r.closed = destroyed
	}
	r.event("exit")
	doc := item{"version": 1, "pid": os.Getpid(), "clock": "monotonic-ms", "events": r.events, "audio": r.audio, "frames": r.frames, "closedAtMs": r.closed, "seekToMs": 4000}
	data, err := json.Marshal(doc)
	if err != nil || os.WriteFile("capture/manifest.json", data, 0600) != nil {
		fmt.Fprintln(os.Stderr, "capture-manifest")
		return false
	}
	return true
}
