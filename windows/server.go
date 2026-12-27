package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// The same rules as v3/tools/sdr-server.py; keep them the same.
const (
	maxBody    = 1000000 // one POST (log or stations)
	maxLogFile = 5000000 // then console.log becomes console.log.1
)

// not from the registry: there other programs sometimes set .js to text/plain, and the browser then refuses the workers
var types = map[string]string{
	".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8", ".json": "application/json", ".md": "text/markdown; charset=utf-8",
	".txt": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
}

type server struct {
	app      fs.FS
	id       string
	log      eventLog
	stations stations
	stop     chan struct{}
}

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-SDR-Console", s.id)
	switch r.Method {
	case http.MethodGet, http.MethodHead:
		s.get(w, r)
	case http.MethodPost:
		s.post(w, r)
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func (s *server) get(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/log":
		s.logState(w)
		return
	case "/stations":
		b, err := s.stations.read()
		if err != nil {
			http.Error(w, "Cannot read the stations: "+err.Error(), http.StatusInternalServerError)
			return
		}
		reply(w, b, "application/json")
		return
	}
	name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if name == "" {
		name = "index.html"
	}
	for _, p := range strings.Split(name, "/") {
		if strings.HasPrefix(p, ".") {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
	}
	i, err := fs.Stat(s.app, name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if i.IsDir() {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	b, err := fs.ReadFile(s.app, name)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	t := types[strings.ToLower(path.Ext(name))]
	if t == "" {
		t = "application/octet-stream"
	}
	w.Header().Set("Content-Type", t)
	w.Header().Set("ETag", `"`+s.id+`"`) // the files are part of this version of the program
	http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(b))
}

func (s *server) post(w http.ResponseWriter, r *http.Request) {
	// other web sites cannot send these headers: a browser refuses to send them to another origin
	var want string
	switch r.URL.Path {
	case "/stop":
		want = "X-SDR-Stop"
	case "/log":
		want = "X-SDR-Log"
	case "/stations":
		want = "X-SDR-Stations"
	}
	// read the body in every case: closing with unread data resets the connection, and the browser never sees the answer
	b, err := io.ReadAll(io.LimitReader(r.Body, maxBody+1))
	if err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	io.Copy(io.Discard, io.LimitReader(r.Body, 20*maxBody))
	switch {
	case want == "":
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	case r.Header.Get(want) == "":
		http.Error(w, "forbidden", http.StatusForbidden)
	case len(b) > maxBody:
		http.Error(w, "too large", http.StatusRequestEntityTooLarge)
	case r.URL.Path == "/stop":
		reply(w, []byte("stopping\n"), types[".txt"])
		http.NewResponseController(w).Flush()
		select {
		case s.stop <- struct{}{}:
		default:
		}
	case r.URL.Path == "/stations":
		var list []json.RawMessage
		if json.Unmarshal(b, &list) != nil || list == nil {
			http.Error(w, "not a list", http.StatusBadRequest)
		} else if err := s.stations.write(b); err != nil {
			http.Error(w, "Cannot write the stations: "+err.Error(), http.StatusInternalServerError)
		} else {
			reply(w, []byte("[]"), "application/json")
		}
	default:
		if s.log.on() {
			if err := s.log.write(b); err != nil {
				http.Error(w, "Cannot write the log: "+err.Error(), http.StatusInternalServerError)
				return
			}
		}
		s.logState(w)
	}
}

func (s *server) logState(w http.ResponseWriter) {
	state := "off\n"
	if s.log.on() {
		state = "on\n"
	}
	reply(w, []byte(state), types[".txt"])
}

func reply(w http.ResponseWriter, b []byte, kind string) {
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Content-Length", strconv.Itoa(len(b)))
	w.Write(b)
}

// eventLog is console.log, written only while the file log-on exists.
type eventLog struct {
	dir string
	mu  sync.Mutex
}

func (l *eventLog) on() bool {
	_, err := os.Stat(filepath.Join(l.dir, "log-on"))
	return err == nil
}

func (l *eventLog) switchTo(on bool) error {
	flag, word := filepath.Join(l.dir, "log-on"), "off"
	var err error
	if on {
		word = "on"
		err = os.WriteFile(flag, nil, 0o644)
	} else if err = os.Remove(flag); errors.Is(err, fs.ErrNotExist) {
		err = nil
	}
	if err != nil {
		return err
	}
	return l.write(fmt.Appendf(nil, "%s [server] log %s; SDR-Console.exe\n", time.Now().Format("2006-01-02 15:04:05-0700"), word))
}

func (l *eventLog) write(b []byte) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	file := filepath.Join(l.dir, "console.log")
	if i, err := os.Stat(file); err == nil && i.Size() > maxLogFile {
		if err := os.Rename(file, file+".1"); err != nil {
			return err
		}
	}
	f, err := os.OpenFile(file, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	clean := make([]byte, 0, len(b)) // no terminal control codes in the log
	for _, c := range b {
		if c >= 32 && c != 127 || c == '\t' || c == '\n' {
			clean = append(clean, c)
		}
	}
	_, err = f.Write(clean)
	return errors.Join(err, f.Close())
}

// stations is stations.json, the stations stored in the console.
type stations struct {
	file string
	mu   sync.Mutex
}

func (s *stations) read() ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, err := os.ReadFile(s.file)
	if errors.Is(err, fs.ErrNotExist) {
		return []byte("[]"), nil
	}
	return b, err
}

func (s *stations) write(b []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return writeWhole(s.file, b)
}

func writeWhole(file string, b []byte) error { // never half a file
	if err := os.WriteFile(file+".tmp", b, 0o644); err != nil {
		return err
	}
	return os.Rename(file+".tmp", file)
}
