#!/usr/bin/env python3
"""sdr-server.py - local web server for the IC-R8600 SDR console (Windows, Linux and macOS).

Use this instead of "python -m http.server":
 - always the right file types. On Windows http.server takes them from the registry, where other programs
   sometimes set .js to text/plain; the browser then refuses the USB driver and the audio worklet;
 - the browser checks for new files on every load, so an update never runs mixed with old scripts;
 - reachable from this computer only (127.0.0.1); hidden files and folder listings are refused.

  python sdr-server.py [--port N] [--open] [--root FOLDER] [--quiet]
Without --port the first free port from 8765 is used. --open starts Chrome, Edge or Chromium.
Needs Python 3.7 or newer, standard library only.
"""
import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

FIRST_PORT = 8765
TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
}


class Handler(SimpleHTTPRequestHandler):
    app_id = ''
    quiet = False

    def guess_type(self, path):
        return TYPES.get(os.path.splitext(str(path))[1].lower(), 'application/octet-stream')

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-SDR-Console', self.app_id)
        super().end_headers()

    def send_head(self):
        local = os.path.relpath(self.translate_path(self.path), self.directory)
        if local != '.' and any(p.startswith('.') for p in local.split(os.sep)):
            self.send_error(403)
            return None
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
    ap.add_argument('--port', type=int)
    ap.add_argument('--root', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
    ap.add_argument('--open', action='store_true')
    ap.add_argument('--no-open', action='store_true', help='overrides --open (for tests)')
    ap.add_argument('--quiet', action='store_true')
    a = ap.parse_args()
    a.open = a.open and not a.no_open
    root = os.path.realpath(a.root)
    if not os.path.isfile(os.path.join(root, 'index.html')):
        sys.exit('index.html not found in ' + root)
    Handler.app_id = hashlib.sha256(root.encode('utf-8', 'surrogatepass')).hexdigest()[:16]
    Handler.quiet = a.quiet

    def handler(*args, **kw):
        return Handler(*args, directory=root, **kw)

    server = None
    for port in ([a.port] if a.port else range(FIRST_PORT, FIRST_PORT + 40)):
        url = 'http://localhost:%d/index.html' % port
        if already_running(port, Handler.app_id):
            print('Already running: ' + url)
            if a.open:
                open_browser(url)
            return
        try:
            server = Server(('127.0.0.1', port), handler)
            break
        except OSError as e:
            error = e
    if server is None:
        sys.exit('No free port: %s' % error)
    print('SDR console: %s\nKeep this window open. Press Ctrl+C to stop.' % url, flush=True)
    if a.open:
        open_browser(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
