// SDR-Console.exe - the console in one file for Windows 10 / 11: the pages of v3 are inside, so it needs no Python and no installation.
//
// A double-click starts the web server for this computer only, opens Chrome or Edge and puts an icon next to the clock (tray_windows.go).
// The server (server.go) does the same as v3/tools/sdr-server.py. Build it with build.sh.
//
//	SDR-Console.exe [--port N] [--no-browser] [--data FOLDER] [--log] [--stop]
//
// Stations and the event log are in %LOCALAPPDATA%\SDR-Console. On other systems it runs without an icon, for the tests.
package main

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

//go:embed all:app
var embedded embed.FS

const firstPort = 8765 // the same as sdr-server.py: the browser keeps settings and USB permission per address

func main() {
	fl := flag.NewFlagSet("SDR-Console", flag.ContinueOnError)
	fl.SetOutput(io.Discard)
	port := fl.Int("port", 0, "")
	quiet := fl.Bool("no-browser", false, "")
	data := fl.String("data", defaultData(), "")
	logOn := fl.Bool("log", false, "")
	stop := fl.Bool("stop", false, "")
	err := fl.Parse(os.Args[1:])
	if err == nil && fl.NArg() > 0 {
		err = fmt.Errorf("onbekende optie: %s", fl.Arg(0))
	}
	if err == nil {
		err = run(*port, *quiet, *data, *logOn, *stop)
	}
	if err != nil {
		log.Print(err)
		if !*quiet {
			showError(err.Error())
		}
		os.Exit(1)
	}
}

func run(port int, quiet bool, data string, logOn, stop bool) error {
	data, err := filepath.Abs(data)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(data, 0o755); err != nil {
		return fmt.Errorf("kan de map met gegevens niet maken: %w", err)
	}
	owner, id, err := identity(data)
	if err != nil {
		return err
	}
	ports := []int{port}
	if port == 0 {
		ports = ports[:0]
		for p := firstPort; p < firstPort+40; p++ {
			ports = append(ports, p)
		}
	}

	// a console that runs already: the same file opens it, another version replaces it
	for p, running := range serverIDs(ports) {
		if !strings.HasPrefix(running, owner) {
			continue
		}
		if !stop && running == id {
			if logOn {
				if err := (&eventLog{dir: data}).switchTo(true); err != nil {
					return err
				}
			}
			if !quiet {
				openBrowser(address(p))
			}
			return nil
		}
		if err := stopServer(p); err != nil {
			return err
		}
	}
	if stop {
		return nil
	}

	if f, err := os.Create(filepath.Join(data, "server.log")); err == nil {
		log.SetOutput(f)
		defer f.Close()
	}
	importStations(data)
	app, err := fs.Sub(embedded, "app")
	if err != nil {
		return err
	}
	srv := &server{app: app, id: id, log: eventLog{dir: data}, stations: stations{file: filepath.Join(data, "stations.json")}, stop: make(chan struct{}, 1)}
	if logOn {
		if err := srv.log.switchTo(true); err != nil {
			return err
		}
	}
	var l net.Listener
	for _, p := range ports {
		if l, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", p)); err == nil {
			port = p
			break
		}
	}
	if l == nil {
		return fmt.Errorf("geen vrije poort: %w", err)
	}
	log.Print("SDR console: ", address(port))
	h := &http.Server{Handler: srv, ReadHeaderTimeout: 10 * time.Second, ErrorLog: log.Default()}
	failed := make(chan error, 1)
	go func() { failed <- h.Serve(l) }()
	if !quiet {
		openBrowser(address(port))
	}
	err = wait(srv, address(port), quiet, failed) // until Stoppen, POST /stop or a failure
	h.Close()
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("de server is gestopt: %w", err)
	}
	log.Print("gestopt")
	return nil
}

func address(port int) string { return fmt.Sprintf("http://localhost:%d/index.html", port) }

// identity: 'owner' is this program with this data folder, 'id' is also this version of the file.
func identity(data string) (owner, id string, err error) {
	exe, err := os.Executable()
	if err != nil {
		return "", "", err
	}
	f, err := os.Open(exe)
	if err != nil {
		return "", "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", "", err
	}
	d := sha256.Sum256([]byte(strings.ToLower(data)))
	owner = "exe-" + hex.EncodeToString(d[:6]) + "-"
	return owner, owner + hex.EncodeToString(h.Sum(nil)[:6]), nil
}

// without the proxy of the system: this is the computer itself
var local = &http.Client{Timeout: 3 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}

func inUse(port int) bool {
	c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 300*time.Millisecond)
	if err != nil {
		return false
	}
	c.Close()
	return true
}

// serverIDs asks all ports at the same time: Windows takes a while to say that nobody listens.
func serverIDs(ports []int) map[int]string {
	ids := map[int]string{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, p := range ports {
		wg.Go(func() {
			if !inUse(p) {
				return
			}
			id := serverID(p)
			mu.Lock()
			ids[p] = id
			mu.Unlock()
		})
	}
	wg.Wait()
	return ids
}

func serverID(port int) string {
	r, err := local.Head(fmt.Sprintf("http://127.0.0.1:%d/index.html", port))
	if err != nil {
		return ""
	}
	r.Body.Close()
	return r.Header.Get("X-SDR-Console")
}

func stopServer(port int) error {
	q, err := http.NewRequest("POST", fmt.Sprintf("http://127.0.0.1:%d/stop", port), nil)
	if err != nil {
		return err
	}
	q.Header.Set("X-SDR-Stop", "1")
	if r, err := local.Do(q); err == nil {
		r.Body.Close()
	}
	for range 50 {
		if !inUse(port) {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return errors.New("de console die al draait, stopt niet. Sluit SDR-Console.exe in Taakbeheer.")
}

func defaultData() string {
	dir, err := os.UserCacheDir() // %LOCALAPPDATA%
	if err != nil {
		dir = os.TempDir()
	}
	return filepath.Join(dir, "SDR-Console")
}

// importStations takes the stations over from the console of installers/install-windows.ps1, once.
func importStations(data string) {
	to := filepath.Join(data, "stations.json")
	if _, err := os.Stat(to); err == nil {
		return
	}
	b, err := os.ReadFile(filepath.Join(filepath.Dir(defaultData()), "Programs", "SDR-Console", ".run", "stations.json"))
	if err != nil {
		return
	}
	if err := writeWhole(to, b); err != nil {
		log.Print("zenders niet overgenomen: ", err)
	}
}
