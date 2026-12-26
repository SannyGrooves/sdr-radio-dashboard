"""Test of the command sdr-console on Windows: python v3/test/windows-command.test.py (needs: pip install pywinpty)
Runs the real batch files, also in a real console window, and installs and removes the command and the startup item;
meant for CI."""
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

import winpty

V3 = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = 'http://127.0.0.1:8765/index.html'
LINK = os.path.expandvars(r'%LOCALAPPDATA%\Microsoft\WindowsApps\sdr-console.cmd')
sys.stdout.reconfigure(errors='replace', line_buffering=True)


def fail(text):
    sys.exit('FAIL: ' + text)


def up():
    try:
        return urllib.request.urlopen(URL, timeout=2).status == 200
    except OSError:
        return False


def run(cmd, *want, code=0, cwd=None, env=None):
    """Output goes to a file: a pipe would stay open as long as the server runs."""
    with tempfile.TemporaryFile() as f:
        rc = subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=f, stderr=subprocess.STDOUT, cwd=cwd, env=env, timeout=120).returncode
        f.seek(0)
        out = f.read().decode('utf-8', 'replace')
    print('> %s\n%s[%d]' % (cmd, out, rc))
    if rc != code:
        fail('%s ended with %d, not %d' % (cmd, rc, code))
    for w in want:
        if w not in out:
            fail('%s did not say: %s' % (cmd, w))
    return out


class Window:
    def __init__(self, folder, cmd):
        self.p = winpty.PtyProcess.spawn(['cmd.exe', '/d'], cwd=folder, dimensions=(50, 200))
        self.text, self.pos = '', 0
        threading.Thread(target=self.read, daemon=True).start()
        self.p.write(cmd + '\r\n')

    def read(self):
        try:
            while True:
                self.text += re.sub(r'\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07', '', self.p.read(4096))
        except EOFError:
            pass

    def want(self, text, seconds=60):
        end = time.time() + seconds
        while time.time() < end:
            i = self.text.find(text, self.pos)
            if i >= 0:
                self.pos = i + len(text)
                return
            time.sleep(0.1)
        print(self.text)
        fail('the window did not show: ' + text)

    def send(self, line, *want):
        self.p.write(line + '\r\n')
        for w in want + ('sdr-console> ',):
            self.want(w)


if up() or os.path.exists(LINK):
    fail('a console is already installed or running here; not touching it')
base = tempfile.mkdtemp()
app = os.path.join(base, 'a b (x) & é ł \'q\'', 'v3')      # a folder name that needs quoting
shutil.copytree(V3, app, ignore=shutil.ignore_patterns('.run'))
bat = os.path.join(app, 'sdr-console.bat')
os.environ['PATH'] += ';' + os.path.dirname(LINK)

print('== commands')
sdr = lambda args, *want, **kw: run('cmd /d /s /c ""%s" %s"' % (bat, args), *want, **kw)
sdr('help', 'autostart on')
sdr('', 'sdr-console <command>')
sdr('status', 'Not running', code=3)
sdr('stop', 'Not running')
sdr('nonsense', 'unknown command', code=1)
sdr('start --no-browser', 'console running: http://localhost:8765/index.html')
up() or fail('the server does not answer')
sdr('start --no-browser', 'Already running')
sdr('status', 'Running: http://localhost:8765', 'PID')
try:
    urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8765/stop', data=b'', method='POST'), timeout=5)
    fail('stop without the header was accepted')
except urllib.error.HTTPError as e:
    e.code == 405 or fail('stop without the header: %d' % e.code)
sdr('start log --no-browser', 'Event log is on')
sdr('log', 'Event log (on)', '== System')
sdr('log stop', 'Event log is off')
sdr('restart --port 9001 --no-browser', 'http://localhost:9001/')
sdr('stop', 'Server stopped')
up() and fail('the server still runs after stop')

print('== doctor and fix')
marked = os.path.join(app, 'index.html')
with open(marked + ':Zone.Identifier', 'w') as f:
    f.write('[ZoneTransfer]\nZoneId=3\n')
sdr('doctor', 'Python', 'Google Chrome', 'may block them', 'no RTL2832U dongle', code=1)
sdr('fix', 'Download mark removed from 1 file', 'now works in every new')
sdr('doctor', 'Everything looks fine')

print('== the command from any folder, also from PowerShell')
run('cmd /d /c sdr-console status', 'Not running', code=3, cwd=base)
run(['powershell', '-NoProfile', '-Command', 'sdr-console status; exit $LASTEXITCODE'], 'Not running', code=3, cwd=base)
run(['pwsh', '-NoProfile', '-Command', 'sdr-console doctor; exit $LASTEXITCODE'], 'Everything looks fine', cwd=base)

print('== start at login')
sdr('autostart on', 'now starts when you log in')
sdr('autostart', 'login: on')
sdr('autostart off', 'no longer starts')
sdr('autostart', 'login: off')

print('== the window that opens when you start')
w = Window(app, 'start-windows.bat --no-browser')
w.want('console running: http://localhost:8765')
w.want('running at http://localhost:8765')
w.want('start | stop | status | open | log | doctor | fix | autostart | update | uninstall')
w.want('sdr-console> ')
w.send('sdr-console status', 'Running: http')
w.send('stop', 'Server stopped')
w.send('status', 'Not running')
w.send('nonsense', 'unknown command')
w.send('start --no-browser', 'console running')
w.send('', 'Or type a command')
w.p.write('4\r\n')
w.want('Running: http')
w.want('Press Enter')
w.send('', 'Or type a command')
w.p.close(force=True)
time.sleep(2)
up() or fail('the server stopped when the window closed')

print('== update from a download')
site = os.path.join(base, 'site')
new = os.path.join(base, 'new')
os.makedirs(os.path.join(site, 'archive', 'refs', 'heads'))
shutil.copytree(V3, os.path.join(new, 'repo-test', 'v3'), ignore=shutil.ignore_patterns('.run'))
with open(os.path.join(new, 'repo-test', 'v3', 'new-file.txt'), 'w') as f:
    f.write('new')
stations = os.path.join(app, '.run', 'stations.json')
with open(stations, 'w') as f:
    f.write('[1]')
shutil.make_archive(os.path.join(site, 'archive', 'refs', 'heads', 'test'), 'zip', new)
env = dict(os.environ, SDR_REPO='file:///' + site.replace('\\', '/'), SDR_BRANCH='test')
sdr('update --no-browser', 'Updated to the latest version', 'console running', env=env)
os.path.exists(os.path.join(app, 'new-file.txt')) or fail('update did not copy the new files')
open(stations).read() == '[1]' or fail('update lost the stations')
up() or fail('the server does not run after the update')
sdr('update', 'nothing changed', code=1, env=dict(env, SDR_BRANCH='missing'))
up() or fail('a failed update stopped the server')

print('== uninstall')
sdr('autostart on')
sdr('uninstall', 'Nothing removed')
sdr('uninstall --yes', 'Server stopped', 'no longer starts', 'Command sdr-console removed')
(up() or os.path.exists(LINK) or os.path.exists(LINK.replace('.cmd', '-run.ps1'))) and fail('uninstall left something')
os.path.exists(stations) or fail('uninstall removed the stations')
print('ok: all done')
