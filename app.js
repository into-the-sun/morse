/**
 * International Morse code map (ITU-R M.1677-1)
 */
const MORSE = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.",
  G: "--.", H: "....", I: "..", J: ".---", K: "-.-", L: ".-..",
  M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.",
  S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-",
  Y: "-.--", Z: "--..",
  0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-",
  5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "!": "-.-.--",
};

const REVERSE = Object.fromEntries(
  Object.entries(MORSE).map(([ch, code]) => [code, ch])
);

const state = {
  mode: "listen",
  currentChar: "A",
  sendBuffer: "",
  correct: 0,
  total: 0,
  streak: 0,
  audioCtx: null,
  playing: false,
};

// DOM refs
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

function getActiveCharset() {
  const chars = [];
  if ($("#charset-letters").checked) {
    for (let c = 65; c <= 90; c++) chars.push(String.fromCharCode(c));
  }
  if ($("#charset-numbers").checked) {
    for (let d = 0; d <= 9; d++) chars.push(String(d));
  }
  if ($("#charset-punct").checked) {
    chars.push(".", ",", "?", "!");
  }
  return chars.length ? chars : ["E"];
}

function randomChar() {
  const pool = getActiveCharset();
  return pool[Math.floor(Math.random() * pool.length)];
}

function getWpm() {
  return Number($("#setting-wpm").value);
}

function getFreq() {
  return Number($("#setting-freq").value);
}

/** Dot duration in ms from WPM (PARIS = 50 units per word) */
function dotMs() {
  return 1200 / getWpm();
}

function ensureAudio() {
  if (!state.audioCtx) {
    state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (state.audioCtx.state === "suspended") {
    state.audioCtx.resume();
  }
  return state.audioCtx;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function playTone(durationMs) {
  const ctx = ensureAudio();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = getFreq();
  gain.gain.value = 0.25;
  osc.connect(gain);
  gain.connect(ctx.destination);
  const now = ctx.currentTime;
  const fade = 0.008;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.25, now + fade);
  gain.gain.setValueAtTime(0.25, now + durationMs / 1000 - fade);
  gain.gain.linearRampToValueAtTime(0, now + durationMs / 1000);
  osc.start(now);
  osc.stop(now + durationMs / 1000 + 0.01);
}

function formatMorseHtml(code, reveal = true) {
  return code
    .split("")
    .map((sym) => {
      if (sym === ".") {
        return reveal
          ? '<span class="sym-dot">·</span>'
          : '<span class="sym-dot">·</span>';
      }
      if (sym === "-") {
        return reveal
          ? '<span class="sym-dash">—</span>'
          : '<span class="sym-dash">—</span>';
      }
      return sym;
    })
    .join('<span class="sym-gap"> </span>');
}

function formatMorsePlain(code) {
  return code.replace(/\./g, "·").replace(/-/g, "—");
}

async function playMorse(code, onElement = null) {
  if (state.playing) return;
  state.playing = true;
  const unit = dotMs();
  const el = onElement;
  if (el) el.classList.add("playing");

  for (let i = 0; i < code.length; i++) {
    const sym = code[i];
    if (sym === ".") {
      playTone(unit);
      await sleep(unit);
    } else if (sym === "-") {
      playTone(unit * 3);
      await sleep(unit * 3);
    }
    if (i < code.length - 1) {
      await sleep(unit);
    }
  }

  if (el) el.classList.remove("playing");
  state.playing = false;
}

function updateStats(wasCorrect) {
  state.total += 1;
  if (wasCorrect) {
    state.correct += 1;
    state.streak += 1;
  } else {
    state.streak = 0;
  }
  $("#stat-correct").textContent = state.correct;
  $("#stat-total").textContent = state.total;
  $("#stat-streak").textContent = state.streak;
  const pct = state.total ? Math.round((state.correct / state.total) * 100) : 0;
  $("#accuracy-fill").style.width = `${pct}%`;
  $("#accuracy-text").textContent =
    state.total === 0 ? "—" : `${pct}% accuracy`;
}

function setFeedback(el, message, type) {
  el.textContent = message;
  el.className = "feedback" + (type ? ` ${type}` : "");
}

function normalizeAnswer(raw) {
  return raw.trim().toUpperCase();
}

function checkAnswer(input, expected, feedbackEl, inputEl, onNext) {
  const answer = normalizeAnswer(input.value);
  if (!answer) return false;

  const ok = answer === expected || answer === expected.toUpperCase();
  inputEl.classList.remove("correct", "wrong");
  inputEl.classList.add(ok ? "correct" : "wrong");
  updateStats(ok);

  if (ok) {
    setFeedback(
      feedbackEl,
      `Correct! ${expected} is ${formatMorsePlain(MORSE[expected])}`,
      "success"
    );
    setTimeout(() => {
      inputEl.classList.remove("correct", "wrong");
      onNext();
    }, 1200);
  } else {
    setFeedback(
      feedbackEl,
      `Not quite. The answer was ${expected} (${formatMorsePlain(MORSE[expected])})`,
      "error"
    );
    setTimeout(() => {
      inputEl.classList.remove("wrong");
      onNext();
    }, 1800);
  }
  return ok;
}

// ——— Listen mode ———
function newListenChallenge() {
  state.currentChar = randomChar();
  const code = MORSE[state.currentChar];
  const signalEl = $("#listen-signal");
  signalEl.innerHTML = '<span class="sym-gap">···</span>';
  signalEl.classList.remove("revealed");
  $("#listen-input").value = "";
  setFeedback($("#listen-feedback"), "");
  playMorse(code, signalEl).then(() => {
    signalEl.innerHTML = formatMorseHtml(code);
    signalEl.classList.add("revealed");
  });
}

function initListen() {
  $("#listen-form").addEventListener("submit", (e) => {
    e.preventDefault();
    checkAnswer(
      $("#listen-input"),
      state.currentChar,
      $("#listen-feedback"),
      $("#listen-input"),
      newListenChallenge
    );
  });

  $("#listen-play").addEventListener("click", () => {
    const code = MORSE[state.currentChar];
    playMorse(code, $("#listen-signal"));
  });
}

// ——— Send mode ———
function renderSendBuffer() {
  const el = $("#send-signal");
  if (!state.sendBuffer) {
    el.innerHTML = '<span class="sym-gap">tap · or —</span>';
    return;
  }
  el.innerHTML = formatMorseHtml(state.sendBuffer);
}

function newSendChallenge() {
  state.currentChar = randomChar();
  state.sendBuffer = "";
  $("#send-target").textContent = state.currentChar;
  renderSendBuffer();
  setFeedback($("#send-feedback"), "");
}

function initSend() {
  $("#send-dot").addEventListener("click", () => {
    state.sendBuffer += ".";
    renderSendBuffer();
    playTone(dotMs());
  });

  $("#send-dash").addEventListener("click", () => {
    state.sendBuffer += "-";
    playTone(dotMs() * 3);
  });

  $("#send-clear").addEventListener("click", () => {
    state.sendBuffer = "";
    renderSendBuffer();
  });

  $("#send-hint").addEventListener("click", () => {
    setFeedback(
      $("#send-feedback"),
      `Hint: ${formatMorsePlain(MORSE[state.currentChar])}`,
      ""
    );
  });

  $("#send-check").addEventListener("click", () => {
    const expected = MORSE[state.currentChar];
    const ok = state.sendBuffer === expected;
    updateStats(ok);
    if (ok) {
      setFeedback($("#send-feedback"), "Perfect!", "success");
      setTimeout(newSendChallenge, 1000);
    } else {
      setFeedback(
        $("#send-feedback"),
        `Expected ${formatMorsePlain(expected)}. You sent ${state.sendBuffer ? formatMorsePlain(state.sendBuffer) : "nothing"}.`,
        "error"
      );
    }
  });

  $("#send-skip").addEventListener("click", () => {
    setFeedback(
      $("#send-feedback"),
      `Skipped. Answer: ${formatMorsePlain(MORSE[state.currentChar])}`,
      ""
    );
    state.streak = 0;
    $("#stat-streak").textContent = state.streak;
    setTimeout(newSendChallenge, 1200);
  });

  // Keyboard: . and - keys
  document.addEventListener("keydown", (e) => {
    if (state.mode !== "send") return;
    if (e.target.matches("input, textarea")) return;
    if (e.key === "." || e.key === "e" || e.key === "E") {
      e.preventDefault();
      $("#send-dot").click();
    }
    if (e.key === "-" || e.key === "t" || e.key === "T") {
      e.preventDefault();
      $("#send-dash").click();
    }
  });
}

// ——— Decode mode ———
function newDecodeChallenge() {
  state.currentChar = randomChar();
  const code = MORSE[state.currentChar];
  $("#decode-signal").innerHTML = formatMorseHtml(code);
  $("#decode-input").value = "";
  setFeedback($("#decode-feedback"), "");
}

function initDecode() {
  $("#decode-form").addEventListener("submit", (e) => {
    e.preventDefault();
    checkAnswer(
      $("#decode-input"),
      state.currentChar,
      $("#decode-feedback"),
      $("#decode-input"),
      newDecodeChallenge
    );
  });
}

// ——— Reference chart ———
function buildReferenceChart() {
  const grid = $("#reference-chart");
  grid.innerHTML = "";
  const entries = Object.entries(MORSE).sort((a, b) => {
    const order = (c) => {
      if (/[A-Z]/.test(c)) return 0;
      if (/[0-9]/.test(c)) return 1;
      return 2;
    };
    const oa = order(a[0]);
    const ob = order(b[0]);
    if (oa !== ob) return oa - ob;
    return a[0].localeCompare(b[0]);
  });

  for (const [ch, code] of entries) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chart-cell";
    btn.innerHTML = `
      <span class="chart-char">${ch === " " ? "SP" : ch}</span>
      <span class="chart-code">${formatMorseHtml(code)}</span>
    `;
    btn.addEventListener("click", () => {
      ensureAudio();
      playMorse(code);
    });
    grid.appendChild(btn);
  }
}

// ——— Mode switching ———
function setMode(mode) {
  state.mode = mode;
  $$(".mode-btn").forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active);
  });
  $$(".panel").forEach((panel) => {
    panel.classList.toggle("active", panel.dataset.panel === mode);
  });

  ensureAudio();

  if (mode === "listen") {
    newListenChallenge();
    $("#listen-input").focus();
  } else if (mode === "send") {
    newSendChallenge();
  } else if (mode === "decode") {
    newDecodeChallenge();
    $("#decode-input").focus();
  }
}

function initModeNav() {
  $$(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });
}

// ——— Settings ———
function initSettings() {
  const wpm = $("#setting-wpm");
  const freq = $("#setting-freq");
  wpm.addEventListener("input", () => {
    $("#setting-wpm-out").textContent = wpm.value;
  });
  freq.addEventListener("input", () => {
    $("#setting-freq-out").textContent = freq.value;
  });

  ["charset-letters", "charset-numbers", "charset-punct"].forEach((id) => {
    $(`#${id}`).addEventListener("change", () => {
      if (state.mode === "listen") newListenChallenge();
      else if (state.mode === "send") newSendChallenge();
      else if (state.mode === "decode") newDecodeChallenge();
    });
  });

  $("#reset-stats").addEventListener("click", () => {
    state.correct = 0;
    state.total = 0;
    state.streak = 0;
    $("#stat-correct").textContent = "0";
    $("#stat-total").textContent = "0";
    $("#stat-streak").textContent = "0";
    $("#accuracy-fill").style.width = "0%";
    $("#accuracy-text").textContent = "—";
  });
}

// ——— Global keyboard ———
document.addEventListener("keydown", (e) => {
  if (state.mode !== "listen") return;
  if (e.target.matches("input, textarea, select")) return;
  if (e.code === "Space") {
    e.preventDefault();
    $("#listen-play").click();
  }
});

// ——— Boot ———
function init() {
  initModeNav();
  initListen();
  initSend();
  initDecode();
  initSettings();
  buildReferenceChart();
  setMode("listen");
}

init();
