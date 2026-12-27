package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

var (
	user32   = windows.NewLazySystemDLL("user32.dll")
	shell32  = windows.NewLazySystemDLL("shell32.dll")
	kernel32 = windows.NewLazySystemDLL("kernel32.dll")

	pRegisterClassEx       = user32.NewProc("RegisterClassExW")
	pCreateWindowEx        = user32.NewProc("CreateWindowExW")
	pDestroyWindow         = user32.NewProc("DestroyWindow")
	pDefWindowProc         = user32.NewProc("DefWindowProcW")
	pGetMessage            = user32.NewProc("GetMessageW")
	pDispatchMessage       = user32.NewProc("DispatchMessageW")
	pPostMessage           = user32.NewProc("PostMessageW")
	pPostQuitMessage       = user32.NewProc("PostQuitMessage")
	pRegisterWindowMessage = user32.NewProc("RegisterWindowMessageW")
	pLoadImage             = user32.NewProc("LoadImageW")
	pGetSystemMetrics      = user32.NewProc("GetSystemMetrics")
	pCreatePopupMenu       = user32.NewProc("CreatePopupMenu")
	pDestroyMenu           = user32.NewProc("DestroyMenu")
	pAppendMenu            = user32.NewProc("AppendMenuW")
	pSetMenuDefaultItem    = user32.NewProc("SetMenuDefaultItem")
	pTrackPopupMenu        = user32.NewProc("TrackPopupMenu")
	pGetCursorPos          = user32.NewProc("GetCursorPos")
	pSetForegroundWindow   = user32.NewProc("SetForegroundWindow")
	pShellNotifyIcon       = shell32.NewProc("Shell_NotifyIconW")
	pGetModuleHandle       = kernel32.NewProc("GetModuleHandleW")
)

const (
	title = "SDR Console"

	wmClose     = 0x0010
	wmDestroy   = 0x0002
	wmNull      = 0x0000
	wmLeftUp    = 0x0202
	wmRightUp   = 0x0205
	wmTray      = 0x8001 // WM_APP + 1
	balloonHit  = 0x0405 // NIN_BALLOONUSERCLICK
	mfChecked   = 0x0008
	mfSeparator = 0x0800
	tpmReturn   = 0x0100 // TPM_RETURNCMD
	tpmNoNotify = 0x0080

	cmdOpen = iota + 100
	cmdLog
	cmdFolder
	cmdLogin
	cmdStop
)

type wndClassEx struct {
	size, style         uint32
	proc                uintptr
	clsExtra, wndExtra  int32
	instance, icon      uintptr
	cursor, background  uintptr
	menuName, className *uint16
	iconSmall           uintptr
}

type point struct{ x, y int32 }

type message struct {
	hwnd           uintptr
	id             uint32
	wParam, lParam uintptr
	time           uint32
	pt             point
	private        uint32
}

type notifyIconData struct { // NOTIFYICONDATAW
	size        uint32
	hwnd        uintptr
	id, flags   uint32
	callback    uint32
	icon        uintptr
	tip         [128]uint16
	state, mask uint32
	info        [256]uint16
	version     uint32
	infoTitle   [64]uint16
	infoFlags   uint32
	guid        windows.GUID
	balloonIcon uintptr
}

func utf16(s string) *uint16 {
	p, err := windows.UTF16PtrFromString(s)
	if err != nil {
		panic(err) // only for texts of this program, without a zero in them
	}
	return p
}

// wait shows the icon next to the clock until the user, POST /stop or a failure ends it.
func wait(s *server, url string, quiet bool, failed <-chan error) error {
	runtime.LockOSThread() // a window belongs to one thread
	defer runtime.UnlockOSThread()
	refreshLogin()

	inst, _, _ := pGetModuleHandle.Call(0)
	w, _, _ := pGetSystemMetrics.Call(49) // SM_CXSMICON
	h, _, _ := pGetSystemMetrics.Call(50)
	icon, _, err := pLoadImage.Call(inst, 1, 1, w, h, 0) // icon 1 from winres.json
	if icon == 0 {
		log.Print("pictogram: ", err)
	}
	restarted, _, _ := pRegisterWindowMessage.Call(uintptr(unsafe.Pointer(utf16("TaskbarCreated")))) // Explorer started again

	nid := notifyIconData{id: 1, flags: 1 | 2 | 4, callback: wmTray, icon: icon} // message, icon, tip
	nid.size = uint32(unsafe.Sizeof(nid))
	copy(nid.tip[:len(nid.tip)-1], windows.StringToUTF16(title+" - "+url))
	notify := func(what uintptr) bool {
		ok, _, _ := pShellNotifyIcon.Call(what, uintptr(unsafe.Pointer(&nid)))
		return ok != 0
	}

	proc := windows.NewCallback(func(hwnd, msg, wp, lp uintptr) uintptr {
		switch {
		case msg == wmTray && (lp == wmLeftUp || lp == balloonHit):
			openBrowser(url)
		case msg == wmTray && lp == wmRightUp:
			menu(hwnd, s, url)
		case msg == wmClose:
			pDestroyWindow.Call(hwnd)
		case msg == wmDestroy:
			notify(2) // NIM_DELETE
			pPostQuitMessage.Call(0)
		case msg == restarted && restarted != 0:
			notify(0)
		default:
			r, _, _ := pDefWindowProc.Call(hwnd, msg, wp, lp)
			return r
		}
		return 0
	})
	class := wndClassEx{proc: proc, instance: inst, className: utf16("SDRConsoleTray")}
	class.size = uint32(unsafe.Sizeof(class))
	if ok, _, err := pRegisterClassEx.Call(uintptr(unsafe.Pointer(&class))); ok == 0 {
		return fmt.Errorf("RegisterClassEx: %w", err)
	}
	// a normal window that is never shown: a message-only window does not hear TaskbarCreated
	hwnd, _, err := pCreateWindowEx.Call(0, uintptr(unsafe.Pointer(class.className)), uintptr(unsafe.Pointer(utf16(title))), 0, 0, 0, 0, 0, 0, 0, inst, 0)
	if hwnd == 0 {
		return fmt.Errorf("CreateWindowEx: %w", err)
	}
	nid.hwnd = hwnd
	if !notify(0) { // NIM_ADD; right after login the taskbar can be missing, TaskbarCreated then adds it
		log.Print("nog geen taakbalk voor het pictogram")
	} else if !quiet {
		nid.flags |= 16 // NIF_INFO: a message once, because Windows hides new icons behind the arrow
		copy(nid.infoTitle[:], windows.StringToUTF16("SDR Console draait"))
		copy(nid.info[:], windows.StringToUTF16("Stoppen: klik met rechts op dit pictogram bij de klok."))
		nid.infoFlags = 1
		notify(1) // NIM_MODIFY
		nid.flags &^= 16
	}

	var failure error
	done := make(chan struct{})
	go func() {
		select {
		case <-s.stop:
		case failure = <-failed:
		}
		close(done)
		pPostMessage.Call(hwnd, wmClose, 0, 0)
	}()
	var m message
	for {
		r, _, err := pGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) == -1 {
			return fmt.Errorf("GetMessage: %w", err)
		}
		if r == 0 {
			break
		}
		pDispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
	select {
	case <-done:
		return failure
	default: // Stoppen in the menu
		return nil
	}
}

func menu(hwnd uintptr, s *server, url string) {
	m, _, _ := pCreatePopupMenu.Call()
	if m == 0 {
		return
	}
	defer pDestroyMenu.Call(m)
	add := func(id uintptr, text string, checked bool) {
		var flags uintptr
		if checked {
			flags = mfChecked
		}
		pAppendMenu.Call(m, flags, id, uintptr(unsafe.Pointer(utf16(text))))
	}
	logging, login := s.log.on(), startsAtLogin()
	add(cmdOpen, "Console openen", false)
	pSetMenuDefaultItem.Call(m, cmdOpen, 0)
	pAppendMenu.Call(m, mfSeparator, 0, 0)
	add(cmdLogin, "Starten bij aanmelden", login)
	add(cmdLog, "Logboek bijhouden", logging)
	add(cmdFolder, "Map met zenders en logboek", false)
	pAppendMenu.Call(m, mfSeparator, 0, 0)
	add(cmdStop, "Stoppen", false)

	var p point
	pGetCursorPos.Call(uintptr(unsafe.Pointer(&p)))
	pSetForegroundWindow.Call(hwnd) // otherwise the menu stays open after a click elsewhere
	cmd, _, _ := pTrackPopupMenu.Call(m, tpmReturn|tpmNoNotify, uintptr(p.x), uintptr(p.y), 0, hwnd, 0)
	pPostMessage.Call(hwnd, wmNull, 0, 0)

	var err error
	switch cmd {
	case cmdOpen:
		openBrowser(url)
	case cmdLogin:
		err = setLogin(!login)
	case cmdLog:
		err = s.log.switchTo(!logging)
	case cmdFolder:
		err = shellOpen(s.log.dir, "")
	case cmdStop:
		pDestroyWindow.Call(hwnd)
	}
	if err != nil {
		log.Print(err)
		showError(err.Error())
	}
}

func shellOpen(file, args string) error {
	var a *uint16
	if args != "" {
		a = utf16(args)
	}
	return windows.ShellExecute(0, utf16("open"), utf16(file), a, nil, windows.SW_SHOWNORMAL)
}

// openBrowser: only these browsers have WebUSB. Windows finds them through "App Paths" in the registry.
func openBrowser(url string) {
	for _, b := range []string{"chrome.exe", "msedge.exe", "brave.exe"} {
		if shellOpen(b, url) == nil {
			return
		}
	}
	if err := shellOpen(url, ""); err != nil {
		log.Print("browser: ", err)
		go showError("Geen browser gevonden. Open zelf " + url + " in Chrome of Edge.")
	}
}

func showError(text string) {
	windows.MessageBox(0, utf16(text), utf16(title), windows.MB_OK|windows.MB_ICONERROR)
}

const runKey, runName = `Software\Microsoft\Windows\CurrentVersion\Run`, "SDR-Console.exe"

func startsAtLogin() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer k.Close()
	_, _, err = k.GetStringValue(runName)
	return err == nil
}

func setLogin(on bool) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, runKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if !on {
		return k.DeleteValue(runName)
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return k.SetStringValue(runName, `"`+filepath.Clean(exe)+`" --no-browser`)
}

// refreshLogin: the file may have been moved since "Starten bij aanmelden" was switched on.
func refreshLogin() {
	if startsAtLogin() {
		if err := setLogin(true); err != nil {
			log.Print(err)
		}
	}
}
