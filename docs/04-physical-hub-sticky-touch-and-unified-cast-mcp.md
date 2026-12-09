# 04 — Physical Home Hubs, Sticky Touch & Unified Cast / MCP Architecture

Architectural notes capturing design decisions from December 9, 2026 across browser isolation, single-touch desktop ergonomics, repurposed 4 GB web kiosks, and a unified multi-device CLI/MCP control plane for **Galatea**.

---

## 1. Browser Automation Without Port `9222`

Exposing Chrome's `--remote-debugging-port=9222` creates two recurring problems: Google web properties frequently flag or block CDP-attached sessions, and an open localhost debugging port weakens security regardless of how Chrome is launched (and modern Chrome 136+ silently ignores `--remote-debugging-port` unless paired with a non-default `--user-data-dir`).

### Evaluated Architectures

| Approach | Avoids Google CDP Blocks | Handles Multiple Chrome Launch Paths | Isolation | Best Role |
|---|---|---|---|---|
| **Browser Extension + Local MCP Bridge** | Yes (via `chrome.scripting`/DOM, not `chrome.debugger`) | Yes (loads automatically with profile) | Medium | Fast, low-token DOM reads & clicks |
| **Dual-Monitor X11 Window Swap** | Depends on browser driver | No (separate AI profile still needed) | Low (shared X11 focus) | Physical ergonomics for human handoff |
| **Containerized Virtual Framebuffer (`Xvfb` / Headless Xorg)** | Yes (normal Chrome, no CDP) | Yes (decoupled from host Chrome) | High | Sandboxed visual control + safe autonomy |

### Recommended Pattern: Container + Extension Hybrid

- Run normal Chrome inside a container attached to a virtual framebuffer (`Xvfb`, or headless `Xorg` with the `dummy` video driver if kernel `/dev/uinput` input is needed).
- Stream the virtual display via **KasmVNC** or **noVNC** into a desktop window parked on a second monitor so the human can click in and handle passwords/2FA with zero focus theft or window-swapping scripts.
- Capture compressed WebP/JPEG frames for the AI **on demand** (post-action or diff-triggered) rather than a continuous 1 FPS stream to save CPU and context tokens.
- Load the **Galatea browser extension** inside the containerized Chrome, bridged to a local MCP server via **Chrome Native Messaging** (locked to the extension ID) or a token-authenticated localhost WebSocket. Use `chrome.scripting` rather than `chrome.debugger` so CDP is never attached.

---

## 2. Single-Touch "Sticky Touch" Ergonomics

Modern Linux desktop environments assume either a mouse or capacitive multi-touch gestures, leaving large single-touch infrared (IR) overlays and older all-in-one displays awkward to operate. **Sticky Touch** restores pre-Android resistive/IR single-touch ergonomics at the OS input layer so every unmodified desktop app works cleanly with a single point of contact.

### Target Hardware Fleet

- **27" Retina iMac (`Mac14-2`)** — IR single-touch overlay (`aaec:c021`, `/dev/input/event8`)
- **42" IR Single-Touch Kiosk** — Running as secondary monitor on **HP 24-5459**
- **26" HP TouchSmart 850** — Dedicated kitchen kiosk
- **22" HP AIO**, **second HP 24-5459**, and **DTEN D7X**

### Sticky Touch State Machine (`evdev` → `uinput`)

A lightweight Python or Rust daemon grabs the raw touch node (`EVIOCGRAB`), runs the state machine below, and emits standard kernel `uinput` pointer/button events (preserving `isTrusted: true` across X11, GTK, Electron, and Chrome):

| Gesture / Control | Trigger & Threshold | Emitted Behavior |
|---|---|---|
| **Normal Tap** | Touch down → lift (`< 400 ms`, `≤ 14 px` drift) | Move pointer to `(x, y)` + Left click |
| **Swap L/R Button** | Taskbar toggle button | Arms **Right click** for the next tap (one-shot auto-reset on single tap; double-tap to latch) |
| **Dwell Hover** | Hold finger **400 ms** with **≤ 14 px** movement | Moves pointer without clicking; **pins hover for 3 seconds** after finger lift so tooltips and hover menus stay open for the next tap |
| **Grab Button** | Taskbar toggle next to Swap | Arms grab mode: next touch holds `BTN_LEFT` on a draggable item or engages scroll mode |
| **Sticky Drag / Clutch** | Lift finger during Grab, touch down again within **3 seconds** | Ratchets drag or scrolls by the delta of finger motion across lifts until the 3-second window expires |
| **Wide Transparent Sliders** | Desktop GTK3/GTK4 + browser CSS | Widens scrollbars (`24–32 px`) at ~5–8% opacity for effortless edge grabs without visual clutter |

### Implementation Notes

- **Taskbar / Kiosk Controls:** Expose **Swap** and **Grab** as a Cinnamon panel applet on desktop machines, or an always-on-top corner touch pill on dedicated kiosks, communicating with the daemon over a local Unix socket (`/tmp/sticky-touch.sock`).
- **Dual-Monitor Coordinate Locking:** On multi-monitor setups (such as the HP 24-5459 + 42" IR kiosk), bind the virtual output device with `xinput map-to-output` via `udev` or startup script so IR coordinates remain strictly locked to the 42" display.

---

## 3. Repurposing 4 GB Machines into Giant Home-Hub Kiosks

Older 4 GB machines run interactive dashboards smoothly when stripped of heavy desktop compositors and operated as thin-client web kiosks fed by a central hub (such as the **HP 860**, which runs Meowstik and a lightweight HTTP/WebSocket broker with minimal overhead).

### Kiosk Node Stack

- **OS:** Debian Minimal (no DE) + `zram-tools` (~150–200 MB idle; ~6 GB effective RAM with ZRAM).
- **Display Shell:** `Xorg` + `openbox` (or `cage` on Wayland for newer GPUs), passwordless `getty@tty1` auto-login, `unclutter` cursor hiding, DPMS wake/sleep control, and BIOS **Power On After AC Loss**.
- **Browser:** Fullscreen `chromium --kiosk` wrapped in a restart loop (or `cog` / WebKitGTK on ultra-constrained hardware).

### Kiosk Command Protocol

Each screen connects to the central hub over a persistent WebSocket (`ws://hub.local:8080/ws?screen=<room>`) using a uniform JSON envelope:

```json
{
  "target": "kitchen",
  "action": "play",
  "uri": "/mnt/media/feynman-lecture.mp4",
  "start": "12:30",
  "tab": "#Timers"
}
```

A local kiosk agent splits incoming commands into two paths:
1. **Web UI & `#Tab-name` jumps → Kiosk Browser:** Swaps active dashboards, views, or `#Tab-name` panels without reloading the browser.
2. **Local files & video URLs → `mpv` overlay:** Spawns fullscreen `mpv` (with `--start=xx:yy` and `yt-dlp`) on top of the browser so 4 GB machines avoid heavy Chromium video decoding, returning cleanly to the dashboard when playback stops.

### Linux Casting Without Google Hardware Attestation

Native Chromecast receivers on Linux are blocked by Google's cryptographic device-attestation certificates. Equivalent casting behavior is achieved by combining:
- **Custom HTTP / PWA Share Target:** Share any URL or local file command from a phone or AI directly to the hub broker.
- **YouTube Lounge / DIAL** (`yt-cast-receiver` / `gotube`): Accepts native YouTube app casts and hands the video ID + timestamp to `mpv`.
- **DLNA / UPnP Renderer** (`gmrender-resurrect`): Accepts local media app casts.

---

## 4. Unified Multi-Device CLI & MCP Interface

A single CLI and FastMCP server (`hub`) exposes one uniform grammar across all rooms and ecosystems while isolating each backend driver so a failure in one (such as expired cloud auth) never disrupts local LAN targets:

```bash
hub play kitchen /mnt/media/feynman.mp4 --start 12:30
hub play living-room https://youtu.be/... --start 04:10
hub open office http://localhost:5000 --tab "#Logs"
hub speak all "Turkey is done in the slow cooker"
```

### Pluggable Driver Matrix

| Target Ecosystem | Backend Driver | Transport | Capabilities |
|---|---|---|---|
| **Linux Kiosks** | WebSocket + `mpv` agent | Local LAN | Local files, URLs, timestamps, `#Tab-name`, DPMS power, TTS |
| **Chromecast / Google TV** | `catt` (`pychromecast` + `yt-dlp`) | Local mDNS | URLs, local files (HTTP-served), `cast_site`, seek |
| **LG webOS TVs** | `bscpylgtv` / `aiopylgtv` | Local SSAP | WoL/power, inputs, volume, toast alerts, URL/YouTube launch, one-shot local HTTP media stream |
| **Amazon Alexa / Echo** | **Acoustic Bridge + Doorbell/Mailbox MCP** | Local TTS + HTTPS MCP/Skill | Announcements, routines, playback queries without fragile cookie scraping |

### The "Doorbell + Mailbox" Pattern for Alexa

Because Alexa's MCP integration is inbound-only (Alexa acts as the MCP client) and unofficial Alexa CLIs rely on fragile Amazon cookies, push control is achieved cleanly in three steps:

1. **Stage Payload (Mailbox):** The hub CLI or Galatea writes the exact structured command JSON to a short-TTL mailbox queue on the MCP server.
2. **Acoustic Trigger (Doorbell):** The nearest kiosk (e.g., the 26" TouchSmart 850) plays a single pre-rendered `piper` TTS phrase with a tuned wake-word pause (e.g., `"Alexa... check Home Hub"`).
3. **Pull & Execute:** Alexa invokes the MCP server's `check_inbox()` tool (or a Custom Alexa Skill HTTPS endpoint as an immediate fallback across all Echo hardware), retrieves the exact JSON payload with zero speech-to-text distortion, and executes it.
