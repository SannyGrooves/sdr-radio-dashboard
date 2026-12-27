#!/usr/bin/env python3
"""sdr-server.py - local web server for the IC-R8600 SDR console (Windows, Linux and macOS).

Use this instead of "python -m http.server":
 - always the right file types. On Windows http.server takes them from the registry, where other programs
   sometimes set .js to text/plain; the browser then refuses the USB driver and the audio worklet;
 - the browser checks for new files on every load, so an update never runs mixed with old scripts;
 - reachable from this computer only (127.0.0.1); hidden files and folder listings are refused.

  python sdr-server.py [log | nolog] [--port N] [--open] [--root FOLDER] [--quiet] [--log-file FILE] [--data FOLDER]
Without --port the first free port from 8765 is used. --open starts Chrome, Edge or Chromium.
'log' switches the event log on: the page then writes what happens to .run/console.log (for finding problems).
It stays on for the next starts, until 'nolog'. Works on a console that is already running too.
While it runs, .run/server.json holds the port, so that sdr-console.ps1 (Windows) can find and stop it.
--data keeps the stations, the event log and server.json in that folder instead of .run, for a console that is
installed in a folder it cannot write to (NixOS) or that an update replaces (installers/).
Needs Python 3.7 or newer, standard library only.
"""
import argparse
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

FIRST_PORT = 8765
LOG_MAX_BODY = 1000000      # one POST (log or stations)
LOG_MAX_FILE = 5000000      # then console.log becomes console.log.1
CONTROL = bytes(c for c in range(32) if c not in (9, 10)) + b'\x7f'      # no terminal control codes in the log
TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
}


class EventLog:
    """.run/console.log, written only while .run/log-on exists (the same files as sdr-console.sh and sdr-server.pl)"""

    def __init__(self, data):
        self.dir = data
        self.file = os.path.join(self.dir, 'console.log')
        self.flag = os.path.join(self.dir, 'log-on')
        self.lock = threading.Lock()

    def on(self):
        return os.path.exists(self.flag)

    def switch(self, on):
        if on:
            os.makedirs(self.dir, exist_ok=True)
            open(self.flag, 'w').close()
        elif self.on():
            os.remove(self.flag)
        self.write(('%s [server] log %s; %s; Python %s\n' % (time.strftime('%Y-%m-%d %H:%M:%S%z'), 'on' if on else 'off', platform.platform(), platform.python_version())).encode())

    def write(self, data):
        if not os.path.isdir(self.dir):
            return
        with self.lock:
            if os.path.isfile(self.file) and os.path.getsize(self.file) > LOG_MAX_FILE:
                os.replace(self.file, self.file + '.1')
            with open(self.file, 'ab') as f:
                f.write(data.translate(None, CONTROL))


class Stations:
    """.run/stations.json, the stations stored in the console (the same file as sdr-server.pl)"""

    def __init__(self, data):
        self.file = os.path.join(data, 'stations.json')
        self.lock = threading.Lock()

    def read(self):
        try:
            with self.lock, open(self.file, 'rb') as f:
                return f.read()
        except FileNotFoundError:
            return b'[]'

    def write(self, data):
        with self.lock:
            os.makedirs(os.path.dirname(self.file), exist_ok=True)
            with open(self.file + '.tmp', 'wb') as f:
                f.write(data)
            os.replace(self.file + '.tmp', self.file)      # never half a file


class StateFile:
    """.run/server.json: where the server of this folder runs, for sdr-console.ps1"""

    def __init__(self, data):
        self.file = os.path.join(data, 'server.json')

    def write(self, port, app_id, pid):      # pid 0: a server that another process started
        try:
            os.makedirs(os.path.dirname(self.file), exist_ok=True)
            with open(self.file + '.tmp', 'w') as f:
                json.dump({'port': port, 'id': app_id, 'pid': pid}, f)
            os.replace(self.file + '.tmp', self.file)
        except OSError as e:
            print('Cannot write %s: %s' % (self.file, e.strerror))

    def remove(self):
        try:
            with open(self.file) as f:
                ours = json.load(f).get('pid') == os.getpid()
            if ours:
                os.remove(self.file)
        except (OSError, ValueError):
            pass


class Handler(SimpleHTTPRequestHandler):
    app_id = ''
    log = None
    stations = None
    quiet = False

    def guess_type(self, path):
        return TYPES.get(os.path.splitext(str(path))[1].lower(), 'application/octet-stream')

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-SDR-Console', self.app_id)
        super().end_headers()

    def log_state(self):
        self.reply(b'on\n' if self.log.on() else b'off\n', 'text/plain; charset=utf-8')

    def reply(self, body, kind):
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def is_log(self):
        return self.path.split('?')[0] == '/log'

    def is_stations(self):
        return self.path.split('?')[0] == '/stations'

    def do_GET(self):
        if self.is_log():
            self.log_state()
        elif self.is_stations():
            try:
                self.reply(self.stations.read(), 'application/json')
            except OSError as e:
                self.send_error(500, 'Cannot read the stations: %s' % e.strerror)
        else:
            super().do_GET()

    def refuse(self, code, length):
        """Read the body first: closing with unread data resets the connection, and the browser never sees the answer."""
        left = min(int(length), 20 * LOG_MAX_BODY) if length.isascii() and length.isdigit() else 0
        while left > 0:
            part = self.rfile.read(min(left, 65536))
            if not part:
                break
            left -= len(part)
        self.send_error(code)

    def do_POST(self):
        length = self.headers.get('Content-Length', '')
        if self.path == '/stop' and self.headers.get('X-SDR-Stop'):      # like the headers below: other web sites cannot send it
            self.reply(b'stopping\n', 'text/plain; charset=utf-8')
            threading.Thread(target=self.server.shutdown).start()
            return
        if not self.is_log() and not self.is_stations():
            self.refuse(405, length)
        elif not self.headers.get('X-SDR-Log' if self.is_log() else 'X-SDR-Stations'):      # keeps other web sites out: a browser refuses to send it to another origin
            self.refuse(403, length)
        elif not (length.isascii() and length.isdigit()) or int(length) > LOG_MAX_BODY:
            self.refuse(413, length)
        elif self.is_stations():
            data = self.rfile.read(int(length))
            try:
                if not isinstance(json.loads(data), list):
                    raise ValueError
                self.stations.write(data)
            except ValueError:
                self.send_error(400)
            except OSError as e:
                self.send_error(500, 'Cannot write the stations: %s' % e.strerror)
            else:
                self.reply(b'[]', 'application/json')
        else:
            data = self.rfile.read(int(length))
            try:
                if self.log.on():
                    self.log.write(data)
            except OSError as e:
                self.send_error(500, 'Cannot write the log: %s' % e.strerror)
                return
            self.log_state()

    def log_request(self, code='-', size='-'):
        if not (self.is_log() and code == 200):      # the page asks every few seconds
            super().log_request(code, size)

    def send_head(self):
        local = os.path.relpath(self.translate_path(self.path), self.directory)
        if local != '.' and any(p.startswith('.') for p in local.split(os.sep)):
            self.send_error(403)
            return None
        # NixOS gives every file the date 1970, so after an update the browser would hear that nothing changed
        try:
            if os.stat(self.translate_path(self.path)).st_mtime < 86400:
                del self.headers['If-Modified-Since']
        except OSError:
            pass
        return super().send_head()

    def list_directory(self, path):
        self.send_error(403)

    def log_message(self, fmt, *args):
        if not self.quiet:
            super().log_message(fmt, *args)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # on Windows this option would let two servers share one port
    allow_reuse_address = os.name != 'nt'

    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], ConnectionError):      # the browser closed a connection: normal
            super().handle_error(request, client_address)


def already_running(port, app_id):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open('http://127.0.0.1:%d/index.html' % port, timeout=1) as r:
            return r.headers.get('X-SDR-Console') == app_id
    except (OSError, ValueError):
        return False


def open_browser(url):
    """Chrome, Edge or Chromium: other browsers have no WebUSB."""
    if os.name == 'nt':
        roots = [os.environ.get(k) for k in ('ProgramFiles', 'ProgramFiles(x86)', 'LocalAppData')]
        names = [r'Google\Chrome\Application\chrome.exe', r'Microsoft\Edge\Application\msedge.exe',
                 r'BraveSoftware\Brave-Browser\Application\brave.exe', r'Chromium\Application\chrome.exe']
        found = [p for p in (os.path.join(r, n) for n in names for r in roots if r) if os.path.isfile(p)]
    elif sys.platform == 'darwin':
        apps = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium']
        if any(subprocess.call(['open', '-a', a, url], stderr=subprocess.DEVNULL) == 0 for a in apps):
            return
        found = []
    else:
        names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser']
        found = [p for p in map(shutil.which, names) if p]
    for exe in found:
        try:
            subprocess.Popen([exe, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
        except OSError:
            continue
    print('Chrome, Edge or Chromium not found. Other browsers have no WebUSB: simulation only.')
    webbrowser.open(url)


def main():
    ap = argparse.ArgumentParser(description='Local web server for the SDR console')
    ap.add_argument('action', nargs='?', choices=['log', 'nolog'], help='switch the event log on or off')
    ap.add_argument('--port', type=int)
    ap.add_argument('--root', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
    ap.add_argument('--open', action='store_true')
    ap.add_argument('--no-open', action='store_true', help='overrides --open (for tests)')
    ap.add_argument('--quiet', action='store_true')
    ap.add_argument('--log-file', help='write messages to this file (a server without a window)')
    ap.add_argument('--data', help='folder for the stations, the event log and server.json (default: .run in the root)')
    a = ap.parse_args()
    if a.log_file:
        os.makedirs(os.path.dirname(os.path.abspath(a.log_file)), exist_ok=True)
        sys.stdout = sys.stderr = open(a.log_file, 'w', buffering=1, encoding='utf-8', errors='replace')
    a.open = a.open and not a.no_open
    root = os.path.realpath(a.root)
    if not os.path.isfile(os.path.join(root, 'index.html')):
        sys.exit('index.html not found in ' + root)
    data = os.path.abspath(a.data) if a.data else os.path.join(root, '.run')
    Handler.app_id = hashlib.sha256(root.encode('utf-8', 'surrogatepass')).hexdigest()[:16]
    Handler.quiet = a.quiet
    Handler.log = EventLog(data)
    Handler.stations = Stations(data)
    state = StateFile(data)
    if a.action:
        Handler.log.switch(a.action == 'log')
    if Handler.log.on():
        print('Event log is on: ' + Handler.log.file)

    def handler(*args, **kw):
        return Handler(*args, directory=root, **kw)

    server = None
    for port in ([a.port] if a.port else range(FIRST_PORT, FIRST_PORT + 40)):
        url = 'http://localhost:%d/index.html' % port
        if already_running(port, Handler.app_id):
            print('Already running: ' + url)
            state.write(port, Handler.app_id, 0)
            if a.open and not a.action:      # an open console notices the log switch by itself
                open_browser(url)
            return
        try:
            server = Server(('127.0.0.1', port), handler)
            break
        except OSError as e:
            error = e
    if server is None:
        sys.exit('No free port: %s' % error)
    state.write(port, Handler.app_id, os.getpid())
    print('SDR console: ' + url)
    if not a.log_file:
        print('Keep this window open. Press Ctrl+C to stop.', flush=True)
    if a.open:
        open_browser(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')
    finally:
        server.server_close()
        state.remove()


if __name__ == '__main__':
    main()
