# Bug report: stuttering sound and slow Chrome (RTL-SDR V3)

Date: 25 December 2026. Code reviewed: `v3/` at commit `880d1d2`. Line numbers refer to that commit.

## Summary

The sound stutters because one busy thread does too much. In the old code the browser's main thread drew
the whole console **and** read the USB dongle. Every time drawing took too long, samples arrived late, and
the sound buffer (about 0.1 s) ran empty. On top of that, blocks the signal processor could not keep up with
were queued without any limit, so memory use and delay kept growing. That fits "works for some seconds, then
stutters and Chrome gets extremely slow".

The fixes move the USB reading to its own thread, put a limit on the queue, double the sound buffer and
cut the drawing work.

**Not yet proven on your Mac.** Everything was measured with the repo's simulated dongle in headless Chromium
on Linux without a graphics card. The mechanism was reproduced there, but the exact share of each cause on
your Mac is an inference until you test it with the real V3.

## Measurements

Simulated dongle, 2.048 MS/s, WFM. "Underruns" are moments when the sound buffer was empty (audible gaps).

| Test | Before | After |
|---|---|---|
| Normal, 12 s: main thread busy | 89 % | 32 % |
| Normal: lowest sound buffer level | 0.059 s | 0.195 s |
| Main thread blocked 150 ms every second, 12 s | 2 underruns, buffer reached 0 | 0 underruns, lowest 0.189 s |
| Same, 60 s | not run | 0 underruns, lowest 0.190 s |
| Main thread slowed 4x, 12 s: underruns | 2 | 0 |
| Main thread slowed 4x: animation callbacks per second | 0.9 | 22 |
| Signal processing made too slow on purpose, 14 s | 17 underruns, only 1.26 of 2.05 MS/s processed, the rest queued (about 1.6 MB/s of growing backlog) | 6-7 underruns at the start, then automatic step down to 1.024 MS/s and stable |

The signal processing itself is not the bottleneck: about 7 ms per 32 ms of signal (22 % of one core) here.

## Fixed bugs

### High: these cause the stutter and the slowdown

**1. USB was read on the main thread** (`js/source-rtl.js:94`, `js/app.js:331`)
Any drawing, garbage collection or page work delayed the next USB read.
*Fix:* new `js/usb-worker.js` reads the dongle in its own thread and sends samples straight to the signal
processor. If a browser has no USB in workers, the old route is used automatically.

**2. Only 3 USB reads in flight, about 96 ms** (`js/source-rtl.js:29`)
A pause longer than that makes the dongle lose samples.
*Fix:* 8 reads (about 256 ms). The menu now offers 4, 8 or 12; an old saved value of 2 or 3 becomes 8.

**3. Unlimited queue to the signal processor** (`js/app.js:331`, `js/dsp-worker.js:320`)
If the processor falls behind, blocks pile up forever: more memory, more delay, no recovery.
*Fix:* every block is acknowledged and at most 8 wait. Beyond that, blocks are skipped and counted
("overgeslagen" in the IQ panel). With a backlog, spectrum work is skipped first so sound has priority.
The simulator has the same limit.

**4. Sound buffer too small** (`js/audio-worklet.js:9`, `js/dsp-worker.js:315`, `js/app.js:205`)
Playback started at 80 ms and aimed for 120 ms, using the lowest-latency audio mode.
*Fix:* 200 ms start, 220 ms target, smoothed speed correction and the "playback" audio mode.
The cost: volume and tuning are heard about 0.1 s later.

**5. Too much drawing** (`js/app.js:619`, `js/tft.js:30,324`, `js/scope.js:45`)
The TFT was redrawn on every screen refresh (up to 120 times a second on a ProMotion Mac) while new data
comes 25 times a second. Both waterfalls were forced onto the CPU with `willReadFrequently`, though nothing
ever reads them back, and nine labels per frame used a slow blur shadow.
*Fix:* about 30 pictures/s for the TFT and 15/s for the IQ panel, normal canvases, no blur, a size limit on
the wide canvas, and text is only updated when it changes.

### Medium: stability

**6. A new canvas for every tuning step** (`js/scope.js:58`)
Each move of the IQ window allocated a 1024 x 160 canvas. *Fix:* one reused canvas.

**7. One USB stall could count as several failures** (`js/source-rtl.js:96-123`)
Every read in flight fails together, and each was repaired and counted separately; more than 8 ends the
connection. *Fix:* one repair for the whole group.

**8. A failed tune could block later tuning** (`js/source-rtl.js:169`)
After an error the failed frequency stayed "pending", so the console thought it was already there.
*Fix:* it returns to the last good frequency. (Found by reading; not reproduced in a test.)

**9. The "no samples" watchdog could blame the dongle for a frozen page** (`js/source-rtl.js:129`)
After a freeze over 1.5 s it could switch to simulation. *Fix:* it ignores time in which its own thread was
blocked. (Found by reading; a 2.5 s freeze did not trigger it in the old version either.)

**10. The sample rate changed on screen before the dongle had it** (`js/source-rtl.js:176`)
Blocks were labelled with the wrong rate for a moment, and stayed wrong if the change failed.
*Fix:* the rate is updated after the dongle confirms.

**11. No way out on a slow computer**
The console only showed a warning. *Fix:* after 5 bad seconds in a row it goes to 1.024 MS/s by itself and
says so. The lower rate is saved; you can raise it again in MENU.

**12. Sound did not resume after an audio interruption** such as sleep or a changed audio device
*Fix:* playback is resumed when POWER is on. (Not testable here.)

### Low

**13. The sleep timer did not work in a background tab** (`js/app.js:556`): it only ran while drawing. *Fixed.*

**14. Very small numbers slowed the filters during silence** (`js/dsp-worker.js`): about 18 % extra work when
tuned outside the window (6.6 against 5.6 ms per block). *Fixed.*

**15. Spectrum was still calculated for a hidden tab.** *Fixed.*

## Update: macOS, Windows and Linux

Fixes 1-15 are in the browser code, so they apply to every system. These points depended on the system or were
still open, and are now fixed too:

**16. Windows: the server could send JavaScript with the wrong file type**
The README told Windows and Linux users to run `python -m http.server`. On Windows that takes file types from the
registry, where other programs sometimes set `.js` to plain text. The browser then refuses the USB driver and the
AudioWorklet; without the AudioWorklet, sound falls back to the busy main thread.
*Fix:* the console's own `tools/sdr-server.py` always sends the right types.

**17. Windows and Linux: old and new files could mix after an update**
`http.server` gives no caching rules, so a browser may keep old scripts. *Fix:* the new server makes the browser
check for new files on every load. The macOS Perl server already did this; its Python fallback now does too.

**18. No simple start on Windows and Linux**
*Fix:* `start-windows.bat` (double-click) and `start-linux.sh`. The Linux one also reports a TV driver that holds
the dongle, or missing USB permission.

**19. No automatic reconnect after a USB failure**
*Fix:* the console tries once by itself after 1.5 s. If it fails again within a minute, the button remains.

**20. A timed-out USB command could mix with the next one** (`js/source-rtl.js:45`)
*Fix:* the next command waits up to 4 s for the late one to finish.

**21. `sdr-console stop` could stop another program** (`tools/sdr-console.sh:149`)
*Fix:* it only recognises the web servers it can start itself.

**22. No automated tests**
*Fix:* `test/smoke.mjs` runs the real console in Chrome with the simulated dongle, on macOS, Windows and Linux, for
every pull request. It checks the launcher, the server, reception in the USB thread, no sound gaps while the page
freezes 150 ms every second, the fallback, and the automatic reconnect. All three systems pass.

## Update: "RTL-SDR is bezet" and no sound after the update

**23. "Unable to claim interface": the dongle was still held**
Only one tab or program can hold the dongle. The installer opens a new tab, but an older console tab that was still
open kept it. The same error is possible when a page has just been closed or reloaded and the browser has not let go
yet. The console tried once and gave up. Reproduced with the simulated dongle and two tabs; which program held the
real dongle on your Mac is not known.
*Fix:* a tab that connects asks other console tabs to let go; if the dongle is still held, it retries for about 3 s
and then once more through the main thread. Background tabs no longer grab a re-plugged dongle. The error text now
starts with the most likely cause, and `sdr-console doctor` on macOS shows which program holds the dongle.
Tabs running a version from before this fix do not listen yet: close those once by hand.

**24. No sound after an automatic connection**
Browsers only allow sound after a click, and an automatic connection has none. The screen only said "Druk op POWER".
*Fix:* the first click anywhere starts the sound, and a message says so.

## Update: still no sound, "Mac driver" suspected

- `sdr-console doctor` on the Mac (macOS 15.8.3, Chrome 159) shows that macOS finds the dongle and that Google Chrome
  has it open. A driver problem is therefore ruled out. **The cause of the silence is not confirmed yet.**
- After connecting by itself, the console stayed silent until the first click and said so only in a short message.
  A bar with **Geluid aanzetten** now stays until the sound is on.
- New **Geluidscontrole**: names the first thing that stops the sound (off, blocked, no samples, out of range, muted,
  low volume, squelch, silent output), plays a test tone without the dongle, and copies a report.
- `doctor` explains what "in use by Google Chrome" means.

## Update: event log

**25. Problems could not be traced afterwards**
Errors were only visible in the browser's developer tools, and gone after a reload.
*Fix:* `sdr-console start log` (Windows: `start-windows.bat log`, Linux: `sh start-linux.sh log`) keeps an event log in
`.run/console.log`: USB connections, drops and errors, sound interruptions and why it is silent, page freezes, script
errors, and a status line every 10 seconds (measured rate, stalls, skipped blocks, sound buffer, memory). It stays on
until `sdr-console log stop`. The page also remembers what happened before the log was switched on, until it is reloaded.
The file stays on your computer. It holds the browser version and tuned frequencies; on macOS also the output of `doctor`.

## Update: dongle connected, but "geen samples"

- A report from the Mac: 1697 blocks dropped, "gemeten 0", SNR 0. The dongle delivered samples all the time, but
  `dsp-worker.js` (signal processing) had not produced a single result. The cause is in the next section.
- The console now checks every second whether signal processing answers. If it does not for 4 seconds, or could not be
  loaded, it is replaced and connected again to the dongle, the simulation and the sound. After 6 failed tries it asks for a reload.
- The message no longer tells you to re-plug a dongle that works, and the sample rate is no longer lowered for this.
- The report has a line "verwerking" (last answer, restarts, queue).
- The sound check points out AM, SSB and so on in the FM broadcast band (87.5 to 108 MHz), with a button to WFM.

## Update: why signal processing stopped (Mac with Apple silicon)

- Measured on the user's Mac with Chrome 159, a copy of the console and the simulation: signal processing hung in 8 of 16 page
  loads, always in the 2:1 decimation loop (`HalfBand.process` in `engine.js`). It then used a full core and never answered.
- With Chrome's `--no-maglev` or `--no-turbofan` it hung in 0 of 16. The JavaScript itself is correct, so a fault in Chrome's
  optimising compiler is the likely cause. That is a conclusion from these tests, not confirmed by Google.
- **Fix:** the loop is written differently, with the same result. With that change it hung in 0 of 40 page loads on the same Mac.

## Update: no sound after changing the filter width

- **Cause:** a wider filter can need a higher internal rate, so the resampler got a longer kernel while it still held
  the few samples kept for the old one. It then read before the start of its buffer and produced an invalid number
  (NaN). That number stayed in the audio filters forever: silence until the page was reloaded. Changing mode could do the same.
- **Fix:** the resampler starts with an empty buffer when its rate changes. As a safety net, signal processing now checks each block
  and starts its filters again if an invalid number ever appears.
- This does not explain the "gemeten 0" report above: with this bug the measurements went on.

## Update: connected but silent, and "disconnects" (26 December)

From the event log of the Mac: the dongle delivered 2.048 MS/s without errors and audio was running.

- **Silence:** the console was muted (a click on DIAL A or the key m), and the mute was stored, so every reload was silent
  again. A mute now ends with the page, and a bar shows **Dempen uitzetten** while it is on.
- **Second tab:** a tab opened in the background took the dongle from the tab in use; the first one then reported
  "RTL-SDR is bezet". A tab now connects by itself only when it is visible and no other tab uses the dongle; it shows
  **Hier gebruiken**. A tab that is still connecting also lets go when another tab takes the dongle.
- **Short USB disconnect:** a tab in the background did not connect again, and after a failed try the console waited for a
  click. The tab that used the dongle now tries again after 1.5, 5, 15 and 60 seconds, also in the background.
- **Flood of errors:** a background tab had no colour table for the waterfall yet: more than 43,000 errors in one log,
  which pushed out older lines. The table is now made when it is first needed.
- The dongle left USB twice that morning; once it came back on another port, so it was probably moved by hand. Nothing
  in the log points to a change in PR 19 or later as the cause.

## Still open

- **No test with a real dongle** on any system. The simulated one cannot show USB driver problems, such as Zadig on
  Windows or udev rules on Linux.
- **The port can change** if 8765 is taken by another program. Settings and USB permission belong to one address,
  so on another port they seem lost.

## Also checked, still working

Stall, babble, unplug and re-plug, hang, no access, busy, cancelled, unknown tuner, Blog V4, USB timeout,
tuning, sample rate, gain and PPM changes, switching to simulation and back, and the main-thread fallback.
With the unrealistic case of a USB error every 12 to 40 reads, sound still has gaps, but the connection stays up.

## How to test

1. Get the new version and close all old console tabs.
   - **macOS:** run `bash install-mac.sh` again; the copy in `~/Applications/SDR-Console` does not update by itself.
   - **Windows:** double-click `start-windows.bat` (Python 3.7+; the dongle needs the WinUSB driver, see README).
   - **Linux:** `sh start-linux.sh`
2. Connect the V3, listen to a strong FM station for 5 minutes and tune around.
3. Look at the line above the IQ panel: "gemeten" should stay close to the chosen rate, and "overgeslagen"
   should not keep rising. A few skipped blocks right after connecting are normal.
4. If it still stutters, choose 1.024 MS/s (MENU > Samplerate RTL), and note the "gemeten", "stalls" and
   "overgeslagen" values, your computer model and Chrome version.
