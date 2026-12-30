const voiceSelect = document.getElementById("voice-select");
const rateSelect = document.getElementById("rate-select");
const studioUrlInput = document.getElementById("studio-url");
const statusEl = document.getElementById("status");
const lineEl = document.getElementById("current-line");
const badgeEl = document.getElementById("engine-badge");

let chunks = [];
let idx = 0;
let playing = false;
let paused = false;
let currentAudio = null;

chrome.storage.local.get(["studioUrl", "voiceName", "rate"], (cfg) => {
  if (cfg.studioUrl) studioUrlInput.value = cfg.studioUrl;
  if (cfg.rate) rateSelect.value = cfg.rate;
  loadVoices(cfg.voiceName);
});

studioUrlInput.addEventListener("change", () => {
  chrome.storage.local.set({ studioUrl: studioUrlInput.value.trim() });
});
rateSelect.addEventListener("change", () => {
  chrome.storage.local.set({ rate: rateSelect.value });
});
voiceSelect.addEventListener("change", () => {
  chrome.storage.local.set({ voiceName: voiceSelect.value });
});

function loadVoices(preferred) {
  chrome.runtime.sendMessage({ type: "GET_VOICES" }, (res) => {
    const voices = (res?.voices || []).sort((a, b) => {
      const aNat = /google|natural/i.test(a.voiceName) ? -1 : 1;
      const bNat = /google|natural/i.test(b.voiceName) ? -1 : 1;
      return aNat - bNat;
    });
    voiceSelect.innerHTML = "";
    for (const v of voices) {
      const opt = document.createElement("option");
      opt.value = v.voiceName;
      opt.textContent = `${v.voiceName} (${v.lang || ""})`;
      if (preferred && v.voiceName === preferred) opt.selected = true;
      voiceSelect.appendChild(opt);
    }
  });
}

async function speakChunk(text) {
  const studioUrl = studioUrlInput.value.trim();
  const rate = parseFloat(rateSelect.value || "1.0");

  if (studioUrl) {
    try {
      const resp = await fetch(studioUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, rate })
      });
      if (resp.ok) {
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        badgeEl.textContent = "Engine: Studio Cloud TTS";
        await new Promise((resolve, reject) => {
          currentAudio = new Audio(url);
          currentAudio.playbackRate = rate;
          currentAudio.onended = () => { URL.revokeObjectURL(url); resolve(); };
          currentAudio.onerror = reject;
          currentAudio.play().catch(reject);
        });
        return;
      }
    } catch (_) {
      // Automatic fallback to browser TTS below
    }
  }

  badgeEl.textContent = "Engine: Browser Natural TTS (Fallback)";
  await new Promise((resolve) => {
    chrome.tts.speak(text, {
      voiceName: voiceSelect.value || undefined,
      rate,
      onEvent: (ev) => {
        if (ev.type === "end" || ev.type === "interrupted" || ev.type === "error") {
          resolve();
        }
      }
    });
  });
}

async function runLoop() {
  playing = true;
  paused = false;
  while (playing && idx < chunks.length) {
    if (paused) {
      await new Promise((r) => setTimeout(r, 150));
      continue;
    }
    const sentence = chunks[idx];
    statusEl.textContent = `Sentence ${idx + 1} of ${chunks.length}`;
    lineEl.textContent = sentence;
    await speakChunk(sentence);
    if (playing && !paused) idx++;
  }
  if (idx >= chunks.length) {
    playing = false;
    statusEl.textContent = "Finished reading.";
  }
}

document.getElementById("btn-read").addEventListener("click", async () => {
  chrome.tts.stop();
  if (currentAudio) { currentAudio.pause(); currentAudio = null; }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_PAGE" }, (res) => {
    if (chrome.runtime.lastError || !res?.chunks?.length) {
      statusEl.textContent = "Reload the tab once so the reader script attaches.";
      return;
    }
    chunks = res.chunks;
    idx = 0;
    runLoop();
  });
});

document.getElementById("btn-pause").addEventListener("click", () => {
  if (!playing) return;
  paused = !paused;
  if (paused) {
    chrome.tts.pause();
    if (currentAudio) currentAudio.pause();
    statusEl.textContent = `Paused at sentence ${idx + 1} of ${chunks.length}`;
  } else {
    chrome.tts.resume();
    if (currentAudio) currentAudio.play();
    statusEl.textContent = `Resumed at sentence ${idx + 1} of ${chunks.length}`;
  }
});

document.getElementById("btn-stop").addEventListener("click", () => {
  playing = false;
  paused = false;
  chrome.tts.stop();
  if (currentAudio) { currentAudio.pause(); currentAudio = null; }
  statusEl.textContent = "Stopped.";
});
