'use strict';
// Live Caption Saver — side panel.
// Pipeline: tab audio (tabCapture, or getDisplayMedia fallback) -> SpeechRecognition.start(track)
// with processLocally -> lines saved to chrome.storage.local.

const $ = (id) => document.getElementById(id);
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

const ui = {
  lang: $('lang'), local: $('local'), model: $('model'), modelText: $('modelText'),
  installBtn: $('installBtn'), startBtn: $('startBtn'), stopBtn: $('stopBtn'),
  lines: $('lines'), interim: $('interim'), copyBtn: $('copyBtn'),
  history: $('history'), msg: $('msg'), punct: $('punct'), autoScroll: $('autoScroll'), fixes: $('fixes'),
  settings: $('settings'), settingsBtn: $('settingsBtn'), settingsArrow: $('settingsArrow'), summary: $('summary'),
  interimTr: $('interimTr'), qa: $('qa'), qaMode: $('qaMode'), qaSmart: $('qaSmart'), qaPrompt: $('qaPrompt'), qaDetect: $('qaDetect'), qaPromptReset: $('qaPromptReset'), qaTpl: $('qaTpl'), qaTplNew: $('qaTplNew'), qaTplDel: $('qaTplDel'),
  qaTplNewRow: $('qaTplNewRow'), qaTplName: $('qaTplName'), qaTplSave: $('qaTplSave'), qaTplCancel: $('qaTplCancel'), qaStatus: $('qaStatus'), tr: $('tr'), trLang: $('trLang'), trMode: $('trMode'), trStatus: $('trStatus'), trAllBtn: $('trAllBtn'),
};
let bestQuality = null;  // 'conversation' / 'dictation' if an installed on-device model supports it
let fixRules = [];

let session = null;      // session shown in the panel (live or loaded from history)
let running = false;
let stream = null, track = null, audioCtx = null, rec = null;
let segStart = null;     // ms offset when the current (not yet final) segment began
let restartFails = 0;
let saveTimer = null, pollTimer = null;

// ---------- helpers ----------
const say = (t) => { ui.msg.textContent = t || ''; };
const pad = (n, w = 2) => String(n).padStart(w, '0');
function clock(ms, sep = '.') {
  ms = Math.max(0, Math.round(ms));
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms % 1000, 3)}`;
}
const shortClock = (ms) => clock(ms).slice(0, 8);
// The recording status lives on the Start button: "● Recording" while running, "Start" otherwise.
function setStatus(text, on) {
  ui.startBtn.textContent = on ? text : 'Start';
  ui.startBtn.classList.toggle('recording', !!on);
  ui.startBtn.title = on ? 'Recording this tab. Click Stop to finish.' : 'Start captioning this tab';
}
const safeName = (s) => (s || 'captions').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'captions';

// ---------- model availability / install ----------
async function checkModel() {
  clearTimeout(pollTimer);
  if (!SR) { ui.model.classList.remove('hidden'); ui.modelText.textContent = 'SpeechRecognition is not available in this Chrome.'; return; }
  if (!ui.local.checked || typeof SR.available !== 'function') { ui.model.classList.add('hidden'); return; }
  ui.model.classList.remove('hidden');
  let a;
  try { a = await SR.available({ langs: [ui.lang.value], processLocally: true }); }
  catch (e) { ui.modelText.textContent = 'Could not check model: ' + e.message; return; }
  const labels = {
    available: '✓ On-device model ready',
    downloadable: 'On-device model not installed yet',
    downloading: 'Downloading model…',
    unavailable: '✗ No on-device model for this language (untick "On-device only" to use Google\'s server)',
  };
  bestQuality = null;
  if (a === 'available') {
    for (const q of ['conversation', 'dictation']) {
      try {
        if (await SR.available({ langs: [ui.lang.value], processLocally: true, quality: q }) === 'available') { bestQuality = q; break; }
      } catch { /* quality not supported in this Chrome */ }
    }
  }
  ui.modelText.textContent = (labels[a] || a) + (bestQuality ? ` (${bestQuality} quality)` : '');
  ui.installBtn.classList.toggle('hidden', a !== 'downloadable');
  if (a !== 'available') showSettings(true, false); // needs attention, so don't hide it
  ui.startBtn.disabled = running || a === 'unavailable' || a === 'downloadable' || a === 'downloading';
  if (a === 'downloading') pollTimer = setTimeout(checkModel, 3000);
}

ui.installBtn.addEventListener('click', async () => {
  say('');
  try {
    ui.modelText.textContent = 'Downloading model…';
    const ok = await SR.install({ langs: [ui.lang.value], processLocally: true });
    if (!ok) say('Chrome declined the download. Try again, or check chrome://components (SODA).');
  } catch (e) { say('Install failed: ' + e.message); }
  checkModel();
});
ui.lang.addEventListener('change', checkModel);
ui.local.addEventListener('change', () => { ui.startBtn.disabled = running; checkModel(); });

// ---------- audio capture ----------
async function captureTab(tabId) {
  try {
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    const s = await navigator.mediaDevices.getUserMedia({
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
      video: false,
    });
    // tabCapture mutes the tab for the user, so play it back.
    audioCtx = new AudioContext();
    audioCtx.createMediaStreamSource(s).connect(audioCtx.destination);
    return s;
  } catch (e) {
    console.warn('[LCS] tabCapture failed, falling back to screen-share picker:', e);
    say('Pick the tab in Chrome\'s share dialog and keep "Also share tab audio" ticked.');
    const s = await navigator.mediaDevices.getDisplayMedia({
      video: true, audio: { suppressLocalAudioPlayback: false }, preferCurrentTab: false,
      selfBrowserSurface: 'exclude', surfaceSwitching: 'include', systemAudio: 'exclude',
    });
    s.getVideoTracks().forEach((t) => t.stop());
    if (!s.getAudioTracks().length) throw new Error('No audio was shared. Tick "Also share tab audio" in the picker.');
    say('');
    return s;
  }
}

// ---------- recognition ----------
function makeRecognizer() {
  const r = new SR();
  r.lang = ui.lang.value;
  r.continuous = true;
  r.interimResults = true;
  r.maxAlternatives = 1;
  if ('processLocally' in r) r.processLocally = ui.local.checked;
  // Off by default in the API; Chrome's Live Caption has it on. This is what adds ". , ?" and capitals.
  if ('unspokenPunctuation' in r) r.unspokenPunctuation = ui.punct.checked;
  if (bestQuality && ui.local.checked && 'quality' in r) r.quality = bestQuality;

  r.onstart = () => { restartFails = 0; };
  r.onresult = (ev) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const res = ev.results[i];
      const text = res[0].transcript.trim();
      if (segStart === null) segStart = Date.now() - session.startedAt;
      if (res.isFinal) {
        if (text) addLine(text, segStart, Date.now() - session.startedAt, res[0].confidence);
        segStart = null;
      } else {
        interim += res[0].transcript;
      }
    }
    ui.interim.textContent = applyFixes(interim);
    scheduleInterimTr(ui.interim.textContent);
  };
  r.onerror = (ev) => {
    if (ev.error === 'no-speech' || ev.error === 'aborted') return;
    console.warn('[LCS] recognition error', ev.error, ev.message);
    if (['not-allowed', 'service-not-allowed', 'language-not-supported', 'audio-capture'].includes(ev.error)) {
      say(`Recognition error: ${ev.error}${ev.message ? ' – ' + ev.message : ''}`);
      stop();
    }
  };
  r.onend = () => {
    if (!running) return;
    // Recognition stops after silences/timeouts; restart on the same track.
    if (!track || track.readyState !== 'live') { say('Tab audio ended.'); stop(); return; }
    restartFails++;
    if (restartFails > 8) { say('Recognition keeps stopping; captioning halted. Try again.'); stop(); return; }
    setTimeout(() => {
      if (!running) return;
      try { rec = makeRecognizer(); rec.start(track); } catch (e) { console.warn('[LCS] restart', e); }
    }, Math.min(250 * restartFails, 2000));
  };
  return r;
}

async function start() {
  say('');
  if (!SR) return say('This Chrome has no SpeechRecognition.');
  ui.startBtn.disabled = true;
  ensureTranslator(); // inside the click, so a language-pack download is allowed
  ensureLM();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error('No active tab.');
    stream = await captureTab(tab.id);
    track = stream.getAudioTracks()[0];
    track.addEventListener('ended', () => { if (running) { say('Tab audio ended.'); stop(); } });

    session = {
      id: 's' + Date.now(), title: tab.title || 'Untitled', url: tab.url || '',
      lang: ui.lang.value, onDevice: ui.local.checked,
      startedAt: Date.now(), lines: [],
    };
    ui.lines.textContent = ''; ui.interim.textContent = ''; renderChat();
    viewing.classList.add('hidden');
    segStart = null; restartFails = 0; running = true;
    rec = makeRecognizer();
    rec.start(track);
    ui.stopBtn.disabled = false;
    setStatus('● Recording', true);
    showSettings(false, false); // give the transcript the room while recording
    await persist();
  } catch (e) {
    console.error('[LCS]', e);
    say(e.message || String(e));
    cleanupAudio();
    ui.startBtn.disabled = false;
  }
}

function cleanupAudio() {
  try { stream && stream.getTracks().forEach((t) => t.stop()); } catch {}
  try { audioCtx && audioCtx.close(); } catch {}
  stream = track = audioCtx = null;
}

async function stop() {
  if (!running) return;
  running = false;
  // stop() flushes the last final result; wait for 'end' (max 1.5 s) before tearing down audio.
  const r = rec;
  if (r) {
    await new Promise((res) => {
      r.addEventListener('end', res, { once: true });
      try { r.stop(); } catch { res(); }
      setTimeout(res, 1500);
    });
  }
  // Keep whatever was still mid-sentence.
  const pending = ui.interim.textContent.trim();
  if (pending && session) addLine(pending, segStart ?? 0, Date.now() - session.startedAt, null, true);
  ui.interim.textContent = '';
  clearInterimTr(); lastInterimTr = '';
  rec = null;
  cleanupAudio();
  ui.stopBtn.disabled = true;
  setStatus('Idle', false);
  await trQueue;
  await clsQueue;
  await qaQueue;
  if (session) { session.endedAt = Date.now(); await persist(); }
  checkModel();
  ui.startBtn.disabled = false;
  renderHistory();
}

ui.startBtn.addEventListener('click', start);
ui.stopBtn.addEventListener('click', stop);

// ---------- text clean-up ----------
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function parseFixes(src) {
  return src.split('\n').map((l) => l.split('=>')).filter((p) => p.length === 2 && p[0].trim())
    .map(([from, to]) => {
      const f = from.trim();
      // Whole-word match where the edges are word characters; spaces in the rule also match ", " (e.g. "Claude, MD").
      const body = escapeRe(f).replace(/\s+/g, '[\\s,]+');
      const re = new RegExp((/^\w/.test(f) ? '\\b' : '') + body + (/\w$/.test(f) ? '\\b' : ''), 'gi');
      return { re, to: to.trim() };
    });
}
function applyFixes(text) {
  for (const { re, to } of fixRules) text = text.replace(re, to);
  return text;
}
function tidy(text) {
  text = applyFixes(text.replace(/\s+/g, ' ').trim());
  if (!text) return text;
  text = text[0].toUpperCase() + text.slice(1);
  // If the engine gave no ending punctuation, close the sentence.
  if (ui.punct.checked && !/[.!?…:;"')\]]$/.test(text)) text += '.';
  return text;
}

// ---------- translation (Chrome's on-device Translator API) ----------
let translator = null, translatorKey = '', translatorPromise = null, trQueue = Promise.resolve();
const baseLang = (l) => (l || 'en').split('-')[0].toLowerCase();
const setTrStatus = (t) => { ui.trStatus.textContent = t || ''; };

// Must first be called from a click/change handler: Chrome requires a user gesture to download a language pack.
function ensureTranslator() {
  if (!ui.tr.checked) return Promise.resolve(null);
  if (!('Translator' in self)) { setTrStatus('Translator API is not available in this Chrome.'); return Promise.resolve(null); }
  const src = baseLang((running && session && session.lang) || ui.lang.value), tgt = ui.trLang.value, key = `${src}>${tgt}`;
  if (src === tgt) { setTrStatus(`Speech is already in "${tgt}" — nothing to translate.`); return Promise.resolve(null); }
  if (key === translatorKey && translatorPromise) return translatorPromise;
  try { translator && translator.destroy(); } catch {}
  translator = null; translatorKey = key;
  translatorPromise = (async () => {
    const a = await Translator.availability({ sourceLanguage: src, targetLanguage: tgt });
    if (a === 'unavailable') { setTrStatus(`No on-device translation for ${src} → ${tgt}.`); return null; }
    if (a !== 'available') setTrStatus('Downloading translation model…');
    const t = await Translator.create({
      sourceLanguage: src, targetLanguage: tgt,
      monitor(m) { m.addEventListener('downloadprogress', (e) => setTrStatus(`Downloading translation model… ${Math.round(e.loaded * 100)}%`)); },
    });
    if (translatorKey !== key) { t.destroy(); return null; }
    translator = t;
    setTrStatus(`Translating ${src} → ${tgt} on-device`);
    return t;
  })().catch((e) => {
    showSettings(true, false);
    setTrStatus('Translator: ' + e.message + (e.name === 'NotAllowedError' ? ' Click Start (or re-tick "Translate") to download it.' : ''));
    if (translatorKey === key) { translatorKey = ''; translatorPromise = null; }
    return null;
  });
  return translatorPromise;
}

// ---- real-time translation of the in-progress (interim) text ----
// Throttled to one request per INTERIM_MS using the newest text; stale answers are dropped.
const INTERIM_MS = 250;
let interimGen = 0, interimTimer = null, pendingInterim = '', lastInterimTr = '';
function scheduleInterimTr(text) {
  pendingInterim = text;
  if (!text || !ui.tr.checked || !translator) { clearInterimTr(); return; }
  if (!interimTimer) interimTimer = setTimeout(runInterimTr, INTERIM_MS);
}
async function runInterimTr() {
  interimTimer = null;
  const text = pendingInterim, t = translator, gen = ++interimGen;
  if (!text || !t) return;
  try {
    const out = await t.translate(text);
    if (gen === interimGen && pendingInterim) { ui.interimTr.textContent = out; lastInterimTr = out; }
  } catch (e) { /* the next update will retry */ }
}
function clearInterimTr() {
  clearTimeout(interimTimer); interimTimer = null; interimGen++;
  ui.interimTr.textContent = '';
}

function updateTrView() {
  for (const el of [ui.lines, ui.lines.parentElement]) {
    el.classList.toggle('no-tr', !ui.tr.checked);
    el.classList.toggle('only', ui.tr.checked && ui.trMode.value === 'only');
  }
  ui.trLang.disabled = ui.trMode.disabled = !ui.tr.checked;
  if (!ui.tr.checked) setTrStatus('');
}

function queueTranslation(line) {
  paintTranslation(line, true);
  trQueue = trQueue.then(async () => {
    const t = await ensureTranslator();
    if (t) {
      try { line.translation = { lang: t.targetLanguage, text: await t.translate(line.text) }; }
      catch (e) { console.warn('[LCS] translate', e); }
    }
    paintTranslation(line, false);
    schedulePersist();
  });
  return trQueue;
}

function paintTranslation(line, pending) {
  const p = ui.lines.querySelector(`.line[data-i="${line.i}"]`);
  if (!p) return;
  let div = p.querySelector('.trans');
  if (!line.translation && !pending) { div && div.remove(); p.classList.remove('has-tr'); return; }
  if (!div) { div = document.createElement('div'); div.className = 'trans'; p.insertBefore(div, p.querySelector('.answer')); }
  div.classList.toggle('pending', !line.translation);
  // While the final translation is computed, keep showing the last live one so the text doesn't flicker.
  div.textContent = line.translation ? line.translation.text : (line._liveTr || 'translating…');
  p.classList.toggle('has-tr', !!line.translation);
}

ui.tr.addEventListener('change', () => { updateTrView(); ensureTranslator(); });
ui.trLang.addEventListener('change', ensureTranslator);
ui.trMode.addEventListener('change', updateTrView);
ui.lang.addEventListener('change', () => { if (!running) ensureTranslator(); });

ui.trAllBtn.addEventListener('click', async () => {
  if (!session || !session.lines.length) return say('Nothing to translate yet.');
  if (!ui.tr.checked) { ui.tr.checked = true; updateTrView(); saveSettings(); }
  const src = baseLang(session.lang);
  if (src !== baseLang(ui.lang.value) && !running) { ui.lang.value = session.lang; saveSettings(); }
  const t = await ensureTranslator();
  if (!t) return;
  const todo = session.lines.filter((l) => !l.translation || l.translation.lang !== t.targetLanguage);
  todo.forEach((l) => { delete l.translation; queueTranslation(l); });
  await trQueue;
  await persist();
  say(`Translated ${todo.length} line(s).`); setTimeout(() => say(''), 2500);
});

// ---------- answering questions (Chrome's Prompt API / Gemini Nano, on-device) ----------
const QA_SYSTEM = 'You write replies for the user, who is listening to a live conversation, call or talk. The user is an experienced senior software engineer. ' +
  'When a question comes up in the transcript, write the exact words the user could say back, in the first person ("I", "we"), speaking directly to the person who asked. ' +
  'Never address the user, never call them by name, and never talk about "the user". ' +
  'Sound like a confident senior engineer: practical, precise, calm, with correct technical terms. ' +
  'Keep it SHORT: one sentence, two at most, under 25 words, like something said out loud in a meeting. No lists, no filler, no greetings. ' +
  'Use the transcript as context first, then general engineering knowledge. ' +
  'If you lack details, say what you will check first instead of asking for more information. Do not repeat the question.';
const QA_CONTEXT_CHARS = 3000;
let lmPromise = null, qaQueue = Promise.resolve();
const answering = new WeakSet();
const setQaStatus = (t) => { ui.qaStatus.textContent = t || ''; };

// Must first be called from a click/change handler if the model still needs downloading.
function ensureLM() {
  if (!ui.qa.checked) return Promise.resolve(null);
  if (!('LanguageModel' in self)) { setQaStatus('Prompt API (Gemini Nano) is not available in this Chrome.'); return Promise.resolve(null); }
  if (lmPromise) return lmPromise;
  lmPromise = (async () => {
    const opts = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
    const a = await LanguageModel.availability(opts);
    if (a === 'unavailable') { setQaStatus('Gemini Nano is unavailable on this device.'); return null; }
    setQaStatus(a === 'available' ? 'Loading Gemini Nano…' : 'Downloading Gemini Nano…');
    const base = await LanguageModel.create({
      ...opts,
      initialPrompts: [{ role: 'system', content: ui.qaPrompt.value.trim() || tplText(DEFAULT_TPL) }],
      monitor(m) { m.addEventListener('downloadprogress', (e) => setQaStatus(`Downloading Gemini Nano… ${Math.round(e.loaded * 100)}%`)); },
    });
    setQaStatus('Gemini Nano ready (on-device). Answers can be wrong.');
    return base;
  })().catch((e) => {
    lmPromise = null;
    showSettings(true, false);
    setQaStatus('Gemini Nano: ' + e.message + (e.name === 'NotAllowedError' ? ' Re-tick "Answer questions" to download it.' : ''));
    return null;
  });
  return lmPromise;
}

// Rule-based detection. 'strong' = clearly a question/request; 'weak' = has a question word
// (e.g. "...went down, who can fix it.") but could be a statement ("when we deployed it, it broke").
const WH = /^(who|what|when|where|why|how|which|whose|whom)\b/;
const AUX = /^(can|could|would|will|should|shall|do|does|did|is|are|was|were|have|has|may|might)\s+(you|we|i|someone|anyone|somebody|anybody|they|he|she|it|there|this|that|our|your)\b/;
const REQ = /^(please|let me know|tell me|any (ideas|thoughts|questions|suggestions)|thoughts on|what about|how about)\b/;
function questionStrength(text) {
  if (/\?["')\]]?\s*$/.test(text)) return 'strong';
  const clauses = text.toLowerCase().split(/[.,;:!?—–]+\s*|\s+-\s+|\s+(?:and|but|so|then)\s+/).map((c) => c.trim()).filter(Boolean);
  let weak = false;
  for (const c of clauses) {
    if (AUX.test(c) || REQ.test(c)) return 'strong';
    if (WH.test(c) && c.split(/\s+/).length >= 3) weak = true;
  }
  return weak ? 'weak' : null;
}
function isQuestion(text) { return questionStrength(text) === 'strong'; }

// AI detection (Gemini Nano with a JSON-schema constrained answer) for lines the rules are unsure about.
// The instructions come from the selected template's "Which lines need a reply" text (see QA_DETECT below).
const CLS_HEAD = 'You classify single lines from a live speech transcript and decide whether the user, who is listening, is expected to reply. ';
const CLS_TAIL = ' Statements, narration, small talk and rhetorical filler are not. Judge only the line you are given.';
const CLS_SCHEMA = { type: 'object', properties: { needsReply: { type: 'boolean' } }, required: ['needsReply'], additionalProperties: false };
let clsPromise = null, clsQueue = Promise.resolve();
async function aiNeedsReply(text) {
  if (!(await ensureLM())) return false;
  if (!clsPromise) {
    clsPromise = LanguageModel.create({
      expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }],
      initialPrompts: [{ role: 'system', content: ui.qaDetect.value.trim() || tplField(DEFAULT_TPL, 'detect') }],
    }).catch((e) => { clsPromise = null; throw e; });
  }
  const s = await (await clsPromise).clone();
  try { return JSON.parse(await s.prompt(`Line: "${text}"`, { responseConstraint: CLS_SCHEMA })).needsReply === true; }
  catch (e) { console.warn('[LCS] classify', e); return false; }
  finally { s.destroy(); }
}

// Called for every new line while "Answer questions" is on.
function detectAndAnswer(line, s = session) {
  const answerIt = () => {
    paintAnswer(line);
    if (ui.qaMode.value === 'auto') answerLine(line, s);
    if (s === session) schedulePersist();
  };
  const strength = questionStrength(line.text);
  if (strength === 'strong') { line.question = true; answerIt(); return; }
  if (!ui.qaSmart.checked) { if (strength === 'weak') { line.question = true; answerIt(); } return; }
  if (line.text.split(/\s+/).length < 3) return;
  clsQueue = clsQueue.then(async () => {
    if (await aiNeedsReply(line.text)) { line.question = true; line.detectedBy = 'ai'; answerIt(); }
  });
}

function answerLine(line, s = session) {
  if (line.answer || answering.has(line)) return qaQueue;
  answering.add(line);
  paintAnswer(line, '');
  qaQueue = qaQueue.then(async () => {
    const base = await ensureLM();
    if (!base) { answering.delete(line); paintAnswer(line); return; }
    let ctx = '';
    for (let k = line.i - 1; k >= 0 && ctx.length < QA_CONTEXT_CHARS; k--) ctx = s.lines[k].text + '\n' + ctx;
    const prompt = `Transcript so far:\n"""\n${ctx.slice(-QA_CONTEXT_CHARS)}\n"""\n\nQuestion just asked: ${line.text}\n\nWrite the user's reply (first person, spoken to the asker):`;
    let out = '';
    const lm = await base.clone();
    try {
      for await (const chunk of lm.promptStreaming(prompt)) { out += chunk; paintAnswer(line, out); }
      out = out.trim();
      line.answer = { text: out, model: 'gemini-nano', at: new Date().toISOString() };
      if (ui.tr.checked) {
        const t = await ensureTranslator();
        if (t) { try { line.answer.translation = { lang: t.targetLanguage, text: await t.translate(out) }; } catch {} }
      }
    } catch (e) {
      console.warn('[LCS] answer', e);
      out = '';
      setQaStatus('Gemini Nano: ' + e.message);
    } finally { lm.destroy(); answering.delete(line); }
    paintAnswer(line);
    if (line.answer && s === session) schedulePersist();
  });
  return qaQueue;
}

// streaming: text while generating; undefined: final state from line.answer (or the "Answer" button).
function paintAnswer(line, streaming) {
  const p = ui.lines.querySelector(`.line[data-i="${line.i}"]`);
  if (!p) return;
  p.querySelector('.askBtn')?.remove();
  let box = p.querySelector('.answer');
  if (streaming === undefined && !line.answer) {
    box && box.remove();
    if (ui.qa.checked) {
      // Question lines always show the button; every other line shows it on hover.
      const b = document.createElement('button');
      b.className = 'askBtn' + (line.question ? '' : ' hover'); b.textContent = 'Answer';
      b.onclick = () => answerLine(line); // a click also allows the model download
      p.querySelector('.orig').after(b);
    }
    return;
  }
  if (!box) { box = document.createElement('div'); box.className = 'answer'; p.appendChild(box); }
  const a = line.answer;
  box.classList.toggle('pending', streaming !== undefined);
  box.classList.toggle('has-atr', !!(a && a.translation));
  box.innerHTML = '<span class="tag">Me</span><span class="aorig"></span>';
  box.querySelector('.aorig').textContent = streaming !== undefined ? (streaming || 'thinking…') : a.text;
  if (a && a.translation) {
    const d = document.createElement('div'); d.className = 'atr'; d.textContent = a.translation.text; box.appendChild(d);
  }
}

// Editing the system prompt rebuilds the model session (after a short pause in typing).
let promptTimer = null;
function systemPromptChanged() {
  clearTimeout(promptTimer);
  promptTimer = setTimeout(async () => {
    saveSettings();
    const oldCls = clsPromise; clsPromise = null; // detection rules may have changed too
    if (oldCls) oldCls.then((b) => b.destroy(), () => {});
    const old = lmPromise; lmPromise = null;
    if (old) { const b = await old; try { b && b.destroy(); } catch {} }
    if (ui.qa.checked) ensureLM();
  }, 800);
}
// ---------- AI instruction templates ----------
const QA_RULES = ' Write the exact words the user could say back, in the first person ("I", "we"), speaking directly to the person who asked. ' +
  'Never address the user, never call them by name, and never talk about "the user". ' +
  'Keep it SHORT: one sentence, two at most, under 25 words, like something said out loud. No lists, no filler, no greetings. ' +
  'Use the transcript as context first. If you lack details, say what you will check first instead of asking for more information. Do not repeat the question.';
const DEFAULT_TPL = 'meeting';
const QA_TEMPLATES = [
  { id: 'meeting', name: 'Meeting participant (default)',
    text: 'You write replies for the user, who is taking part in a live meeting or call. Sound friendly, clear and professional, like a thoughtful colleague who keeps things moving.' + QA_RULES },
  { id: 'engineer', name: 'Senior software engineer', text: QA_SYSTEM },
  { id: 'interview', name: 'Job interview candidate',
    text: 'You write replies for the user, who is the candidate in a live job interview; the other person is the interviewer. ' +
      'Answer confidently and honestly, point to relevant experience and concrete results, and stay positive. Never invent employers, numbers or facts that are not in the transcript.' + QA_RULES },
  { id: 'sales', name: 'Sales call',
    text: 'You write replies for the user, who is the salesperson on a live call with a prospect. ' +
      'Answer questions and objections helpfully and honestly, focus on the customer\'s needs and the value for them, and suggest a light next step when it fits. Never invent prices, features or promises.' + QA_RULES },
  { id: 'support', name: 'Customer support agent',
    text: 'You write replies for the user, who is a customer support agent on a live call. ' +
      'Be polite, calm and empathetic, acknowledge the problem, and give one clear next step. Never promise refunds, dates or fixes you cannot confirm.' + QA_RULES },
  { id: 'student', name: 'Student in a class or lecture',
    text: 'You write replies for the user, a student in a live class, lecture or webinar. When the teacher asks a question, give a correct, simple answer based on what was taught so far.' + QA_RULES },
  { id: 'learner', name: 'Language learner (simple words)',
    text: 'You write replies for the user, who is practising a foreign language in a live conversation. Use simple, common words and short, correct sentences that are easy to say out loud.' + QA_RULES },
  { id: 'casual', name: 'Casual chat with friends',
    text: 'You write replies for the user, who is in a relaxed conversation with friends or family. Sound warm, natural and a little playful, like a normal person talking.' + QA_RULES },
];
// Per-template rules for "Smart question detection (AI)": which lines need the user's reply.
const QA_DETECT = {
  meeting: 'The user is a participant in a meeting or call. needsReply is true when the line asks the user or the group a question (even without a question mark) ' +
    'or requests something they are expected to answer or act on: a status update, an opinion, a decision, or a volunteer ("can someone take this", "any thoughts?", "where are we with the release").',
  engineer: 'The user is a senior software engineer in a meeting or call. needsReply is true when the line asks a technical or project question, asks for an estimate, ' +
    'an opinion, a review or a decision, reports a problem that someone needs to fix or investigate ("the build is broken, can you check"), or asks for help.',
  interview: 'The user is the candidate in a job interview. needsReply is true for any question or prompt from the interviewer, including ones phrased as statements: ' +
    '"tell me about…", "walk me through…", "describe a time when…", "I\'d like to hear about…". The interviewer describing the company or the role is not.',
  sales: 'The user is the salesperson on a call with a prospect. needsReply is true when the prospect asks a question, raises an objection or concern ' +
    '("it\'s too expensive", "we already use another tool", "I\'m not sure we need this"), asks about price, features, timing or the contract, or shows interest that invites a next step.',
  support: 'The user is a customer support agent on a call. needsReply is true when the customer asks a question, describes a problem or an error, complains, ' +
    'or asks for something (a refund, a fix, a status update, help).',
  student: 'The user is a student in a class, lecture or webinar. needsReply is true when the teacher asks the class or the user a question, gives an exercise to answer out loud, ' +
    'or invites answers ("who can tell me…", "what do you think…", "anyone?"). A question the teacher asks and answers in the same line is not.',
  learner: 'The user is practising a foreign language in a conversation. needsReply is true when the other person asks the user anything or invites them to speak ' +
    '("and you?", "how about you?", "tell me about…").',
  casual: 'The user is chatting with friends or family. needsReply is true when someone asks the user something, wants their opinion, ' +
    'or says something that clearly invites a reaction ("guess what…", "you won\'t believe…", "what do you think?").',
};
QA_TEMPLATES.forEach((t) => { t.detect = CLS_HEAD + QA_DETECT[t.id] + CLS_TAIL; });

// Built-in templates can be edited: qaTplEdits[id] = { text?, detect? }. Custom ones are { id, name, text, detect }.
const TPL_FIELDS = { text: ui.qaPrompt, detect: ui.qaDetect };
let qaCustom = [], qaTplEdits = {};
const isCustomTpl = (id) => qaCustom.some((t) => t.id === id);
const tplById = (id) => QA_TEMPLATES.find((t) => t.id === id) || qaCustom.find((t) => t.id === id);
const isEditedTpl = (id) => !isCustomTpl(id) && !!qaTplEdits[id];
function tplField(id, f) {
  const t = tplById(id) || tplById(DEFAULT_TPL);
  if (isCustomTpl(t.id)) return t[f] || tplById(DEFAULT_TPL)[f]; // custom templates made before detection rules existed
  return qaTplEdits[t.id]?.[f] ?? t[f];
}
const tplText = (id) => tplField(id, 'text');
function showTpl(id) {
  for (const [f, el] of Object.entries(TPL_FIELDS)) el.value = tplField(id, f);
}
function renderTemplates(selected) {
  ui.qaTpl.textContent = '';
  const group = (label, list) => {
    const g = document.createElement('optgroup');
    g.label = label;
    for (const t of list) {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.name + (isEditedTpl(t.id) ? ' (edited)' : '');
      g.appendChild(o);
    }
    ui.qaTpl.appendChild(g);
  };
  group('Templates', QA_TEMPLATES);
  if (qaCustom.length) group('My templates', qaCustom);
  ui.qaTpl.value = tplById(selected) ? selected : DEFAULT_TPL;
  updateTplButtons();
}
function updateTplButtons() {
  const custom = isCustomTpl(ui.qaTpl.value);
  ui.qaTplDel.classList.toggle('hidden', !custom);
  ui.qaPromptReset.classList.toggle('hidden', custom);
  ui.qaPromptReset.disabled = !isEditedTpl(ui.qaTpl.value);
}
ui.qaTpl.addEventListener('change', () => {
  showTpl(ui.qaTpl.value);
  updateTplButtons();
  systemPromptChanged();
});
for (const [f, el] of Object.entries(TPL_FIELDS)) {
  el.addEventListener('input', () => {
    const id = ui.qaTpl.value, v = el.value;
    if (isCustomTpl(id)) tplById(id)[f] = v;
    else {
      const was = isEditedTpl(id), e = { ...qaTplEdits[id] };
      if (v.trim() === tplById(id)[f].trim()) delete e[f]; else e[f] = v;
      if (Object.keys(e).length) qaTplEdits[id] = e; else delete qaTplEdits[id];
      if (was !== isEditedTpl(id)) renderTemplates(id); // update the "(edited)" mark
    }
    updateTplButtons();
    systemPromptChanged();
  });
}
ui.qaPromptReset.addEventListener('click', () => {
  const id = ui.qaTpl.value;
  delete qaTplEdits[id];
  showTpl(id);
  renderTemplates(id);
  systemPromptChanged();
});
// "+ New": save the current texts under a new name.
function showNewTpl(show) {
  ui.qaTplNewRow.classList.toggle('hidden', !show);
  if (show) { ui.qaTplName.value = ''; ui.qaTplName.placeholder = `My template ${qaCustom.length + 1}`; ui.qaTplName.focus(); }
}
ui.qaTplNew.addEventListener('click', () => showNewTpl(ui.qaTplNewRow.classList.contains('hidden')));
ui.qaTplCancel.addEventListener('click', () => showNewTpl(false));
ui.qaTplSave.addEventListener('click', () => {
  const name = ui.qaTplName.value.trim() || ui.qaTplName.placeholder;
  const t = { id: 'c' + Date.now(), name,
    text: ui.qaPrompt.value.trim() || tplField(DEFAULT_TPL, 'text'),
    detect: ui.qaDetect.value.trim() || tplField(DEFAULT_TPL, 'detect') };
  // Unsaved edits of a built-in template move to the new one; the built-in goes back to its original text.
  if (!isCustomTpl(ui.qaTpl.value)) delete qaTplEdits[ui.qaTpl.value];
  qaCustom.push(t);
  renderTemplates(t.id);
  showTpl(t.id);
  showNewTpl(false);
  systemPromptChanged();
});
ui.qaTplName.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); ui.qaTplSave.click(); }
  if (e.key === 'Escape') showNewTpl(false);
});
ui.qaTplDel.addEventListener('click', () => {
  const b = ui.qaTplDel;
  if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Sure?'; setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Delete'; }, 2500); return; }
  b.dataset.armed = ''; b.textContent = 'Delete';
  qaCustom = qaCustom.filter((t) => t.id !== ui.qaTpl.value);
  renderTemplates(DEFAULT_TPL);
  showTpl(DEFAULT_TPL);
  systemPromptChanged();
});

ui.qa.addEventListener('change', () => {
  if (ui.qa.checked) ensureLM(); else setQaStatus('');
  session && session.lines.forEach((l) => { if (!l.answer) paintAnswer(l); });
});

// ---------- collapsible settings ----------
function showSettings(open, remember = true) {
  ui.settings.classList.toggle('collapsed', !open);
  ui.settingsBtn.setAttribute('aria-expanded', String(open));
  ui.settingsArrow.textContent = open ? '▴' : '▾';
  if (remember) chrome.storage.local.set({ settingsOpen: open });
}
ui.settingsBtn.addEventListener('click', () => showSettings(ui.settings.classList.contains('collapsed')));
ui.summary.addEventListener('click', () => showSettings(true));
function updateSummary() {
  const opt = (sel) => sel.options[sel.selectedIndex]?.text || sel.value;
  let s = opt(ui.lang);
  if (ui.tr.checked) s += ` → ${opt(ui.trLang)} · ${ui.trMode.value === 'only' ? 'translation only' : 'both'}`;
  if (ui.qa.checked) s += ' · Q&A';
  if (!ui.local.checked) s += ' · server';
  ui.summary.textContent = s;
  ui.summary.title = s + ' — click to edit settings';
}
ui.settings.addEventListener('change', updateSummary);

// ---------- settings ----------
async function loadSettings() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  if (settings.lang) ui.lang.value = settings.lang;
  if (typeof settings.local === 'boolean') ui.local.checked = settings.local;
  if (typeof settings.punct === 'boolean') ui.punct.checked = settings.punct;
  if (typeof settings.tr === 'boolean') ui.tr.checked = settings.tr;
  if (settings.trLang) ui.trLang.value = settings.trLang;
  if (settings.trMode) ui.trMode.value = settings.trMode;
  if (typeof settings.qa === 'boolean') ui.qa.checked = settings.qa;
  if (settings.qaMode) ui.qaMode.value = settings.qaMode;
  if (typeof settings.qaSmart === 'boolean') ui.qaSmart.checked = settings.qaSmart;
  if (typeof settings.autoScroll === 'boolean') ui.autoScroll.checked = settings.autoScroll;
  qaCustom = Array.isArray(settings.qaCustom) ? settings.qaCustom : [];
  qaTplEdits = {};
  for (const [id, e] of Object.entries(settings.qaTplEdits || {})) qaTplEdits[id] = typeof e === 'string' ? { text: e } : e; // older format: text only
  const oldPrompt = !settings.qaTpl && (settings.qaPrompt || settings.qaName);
  if (oldPrompt) {
    // Older versions had one editable prompt plus a "My name" field: keep them as an edit of the engineer template (which that prompt was).
    qaTplEdits.engineer = { text: (settings.qaPrompt || QA_SYSTEM) +
      (settings.qaName ? ` The user's name is ${settings.qaName}; when someone says that name, they are talking to the user.` : '') };
  }
  renderTemplates(settings.qaTpl || (oldPrompt ? 'engineer' : DEFAULT_TPL));
  showTpl(ui.qaTpl.value);
  updateTrView();
  updateSummary();
  const { settingsOpen = true } = await chrome.storage.local.get('settingsOpen');
  showSettings(settingsOpen, false);
  if (ui.qa.checked) ensureLM();
  if (ui.tr.checked) ensureTranslator(); // works without a click if the language pack is already installed
  ui.fixes.value = settings.fixes ?? '';
  fixRules = parseFixes(ui.fixes.value);
}
function saveSettings() {
  fixRules = parseFixes(ui.fixes.value);
  updateSummary();
  chrome.storage.local.set({ settings: {
    lang: ui.lang.value, local: ui.local.checked, punct: ui.punct.checked, fixes: ui.fixes.value,
    tr: ui.tr.checked, trLang: ui.trLang.value, trMode: ui.trMode.value,
    qa: ui.qa.checked, qaMode: ui.qaMode.value, qaSmart: ui.qaSmart.checked, autoScroll: ui.autoScroll.checked,
    qaTpl: ui.qaTpl.value, qaTplEdits, qaCustom,
  } });
}
[ui.lang, ui.local, ui.punct, ui.tr, ui.trLang, ui.trMode, ui.qa, ui.qaMode, ui.qaSmart, ui.autoScroll].forEach((el) => el.addEventListener('change', saveSettings));
ui.fixes.addEventListener('input', saveSettings);

// ---------- lines ----------
function addLine(raw, start, end, confidence, partial = false) {
  const text = tidy(raw);
  if (!text) return;
  const line = {
    i: session.lines.length, start, end,
    at: new Date(session.startedAt + start).toISOString(),
    text, ...(text !== raw ? { raw } : {}),
    ...(confidence ? { confidence: +confidence.toFixed(3) } : {}), ...(partial ? { partial } : {}),
  };
  session.lines.push(line);
  renderLine(line);
  if (ui.qa.checked) detectAndAnswer(line);
  schedulePersist();
  if (ui.tr.checked) {
    if (lastInterimTr) Object.defineProperty(line, '_liveTr', { value: lastInterimTr }); // not saved
    lastInterimTr = '';
    clearInterimTr();
    queueTranslation(line);
  }
}

function renderLine(line) {
  const p = document.createElement('p');
  p.className = 'line';
  p.dataset.i = line.i;
  const t = document.createElement('time');
  t.textContent = shortClock(line.start);
  const orig = document.createElement('span');
  orig.className = 'orig';
  orig.textContent = line.text;
  p.append(t, orig);
  ui.lines.appendChild(p);
  if (line.translation) paintTranslation(line, false);
  if (line.answer || ui.qa.checked) paintAnswer(line);
}

// ---------- auto-scroll ----------
// While recording, keep the bottom of the transcript in view: new lines, the in-progress text,
// translations and streaming answers all change the DOM, so one observer covers them.
const liveBox = ui.lines.parentElement;
const scrollToEnd = () => { liveBox.scrollTop = liveBox.scrollHeight; };
new MutationObserver(() => { if (running && ui.autoScroll.checked) scrollToEnd(); })
  .observe(liveBox, { childList: true, subtree: true, characterData: true });
ui.autoScroll.addEventListener('change', () => { if (running && ui.autoScroll.checked) scrollToEnd(); });

// ---------- persistence (chrome.storage.local) ----------
function schedulePersist() { clearTimeout(saveTimer); saveTimer = setTimeout(persist, 600); }
async function persist() {
  if (!session) return;
  clearTimeout(saveTimer);
  const { index = [] } = await chrome.storage.local.get('index');
  const meta = { id: session.id, title: session.title, url: session.url, startedAt: session.startedAt, count: session.lines.length };
  const i = index.findIndex((x) => x.id === session.id);
  if (i >= 0) index[i] = meta; else index.unshift(meta);
  await chrome.storage.local.set({ index, [session.id]: session });
}

// ---------- export ----------
// TXT / SRT / Copy follow the on-screen view: original, translation only, or both (original on top).
const viewMode = () => (ui.tr.checked ? ui.trMode.value : 'orig');
function lineBody(l, mode, sep = '\n') {
  const tr = l.translation && l.translation.text;
  if (!tr || mode === 'orig') return l.text;
  return mode === 'only' ? tr : l.text + sep + tr;
}
function formatSession(s, fmt, mode = viewMode()) {
  const L = s.lines;
  if (fmt === 'json') return JSON.stringify(s, null, 2);
  if (fmt === 'jsonl') return L.map((l) => JSON.stringify({ session: s.id, ...l })).join('\n') + '\n';
  if (fmt === 'srt') {
    return L.map((l, k) => {
      const end = Math.max(l.end, l.start + 800);
      return `${k + 1}\n${clock(l.start, ',')} --> ${clock(end, ',')}\n${lineBody(l, mode)}\n`;
    }).join('\n');
  }
  const head = `${s.title}\n${s.url}\nStarted ${new Date(s.startedAt).toLocaleString()} · ${s.lang}\n\n`;
  const ans = (l) => {
    if (!l.answer) return '';
    const a = l.answer, tr = a.translation && a.translation.text;
    const body = !tr || mode === 'orig' ? a.text : mode === 'only' ? tr : a.text + '\n               ' + tr;
    return '\n           Me: ' + body;
  };
  return head + L.map((l) => `[${shortClock(l.start)}] ${lineBody(l, mode, '\n           ')}${ans(l)}`).join('\n') + '\n';
}

function download(s, fmt) {
  if (!s || !s.lines.length) return say('Nothing to export yet.');
  const mime = { txt: 'text/plain', srt: 'application/x-subrip', json: 'application/json', jsonl: 'application/jsonl' }[fmt];
  const blob = new Blob([formatSession(s, fmt)], { type: mime + ';charset=utf-8' });
  const a = document.createElement('a');
  const d = new Date(s.startedAt);
  a.href = URL.createObjectURL(blob);
  a.download = `${safeName(s.title)} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}.${fmt}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const exportMenu = $('exportMenu');
document.querySelectorAll('.actions [data-fmt]').forEach((b) => b.addEventListener('click', () => { exportMenu.open = false; download(session, b.dataset.fmt); }));
ui.copyBtn.addEventListener('click', async () => {
  exportMenu.open = false;
  if (!session || !session.lines.length) return say('Nothing to copy yet.');
  await navigator.clipboard.writeText(session.lines.map((l) => lineBody(l, viewMode())).join('\n'));
  say('Copied to clipboard.'); setTimeout(() => say(''), 1500);
});
// Close the export menu on a click outside it or on Escape.
document.addEventListener('click', (e) => { if (exportMenu.open && !exportMenu.contains(e.target)) exportMenu.open = false; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') exportMenu.open = false; });

// ---------- Ask AI: chat about the transcript (Gemini Nano, on-device) ----------
const CHAT_SYSTEM = 'You answer questions about a transcript of speech captured from a browser tab (a meeting, call, lecture or video). ' +
  'Base every answer on the transcript. If the transcript does not contain the answer, say so in one sentence; you may then add general knowledge, clearly marked as such. ' +
  'The transcript comes from automatic speech recognition, so it can have misheard words; read through them. ' +
  'Be concise and direct. Use short bullet lists for summaries, decisions and action items. Answer in the language of the question.';
const CHAT_HISTORY_TURNS = 4;
const chat = { panel: $('chat'), log: $('chatLog'), form: $('chatForm'), input: $('chatInput'), send: $('chatSend'), clear: $('chatClear'), btn: $('chatBtn') };
let chatLM = null, chatBusy = false;

// Must first be called from a click if the model still needs downloading.
function ensureChatLM() {
  if (!('LanguageModel' in self)) return Promise.reject(new Error('The Prompt API (Gemini Nano) is not available in this Chrome.'));
  if (chatLM) return chatLM;
  chatLM = (async () => {
    const opts = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
    if ((await LanguageModel.availability(opts)) === 'unavailable') throw new Error('Gemini Nano is unavailable on this device.');
    return LanguageModel.create({
      ...opts,
      initialPrompts: [{ role: 'system', content: CHAT_SYSTEM }],
      monitor(m) { m.addEventListener('downloadprogress', (e) => say(`Downloading Gemini Nano… ${Math.round(e.loaded * 100)}%`)); },
    });
  })().catch((e) => { chatLM = null; throw e; });
  return chatLM;
}

// The most recent part of the transcript that fits in `budget` characters.
function transcriptText(s, budget) {
  let out = '';
  for (let k = s.lines.length - 1; k >= 0; k--) {
    const row = `[${shortClock(s.lines[k].start)}] ${s.lines[k].text}\n`;
    if (out.length + row.length > budget) return '(earlier part omitted)\n' + out;
    out = row + out;
  }
  return out;
}

function chatBubble(cls, text) {
  const d = document.createElement('div');
  d.className = cls;
  d.textContent = text;
  chat.log.appendChild(d);
  chat.log.scrollTop = chat.log.scrollHeight;
  return d;
}
function renderChat() {
  chat.log.textContent = '';
  for (const m of (session && session.chat) || []) { chatBubble('msgQ', m.q); chatBubble('msgA', m.a); }
}
function toggleChat(show = chat.panel.classList.contains('hidden')) {
  chat.panel.classList.toggle('hidden', !show);
  chat.btn.setAttribute('aria-expanded', String(show));
  if (show) {
    ensureChatLM().then(() => say(''), (e) => say(e.message)); // inside the click, so a model download is allowed
    renderChat();
    chat.input.focus();
  }
}
chat.btn.addEventListener('click', () => toggleChat());
chat.clear.addEventListener('click', () => {
  if (chatBusy) return;
  if (session && session.chat) { delete session.chat; schedulePersist(); }
  renderChat();
});
chat.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); chat.form.requestSubmit(); }
});

chat.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = chat.input.value.trim();
  if (!q || chatBusy) return;
  const s = session;
  if (!s || !s.lines.length) { say('No transcript yet. Start captioning or open a saved session.'); return; }
  chatBusy = true; chat.send.disabled = true;
  chat.input.value = '';
  chatBubble('msgQ', q);
  const a = chatBubble('msgA pending', 'Thinking…');
  let out = '';
  try {
    const base = await ensureChatLM();
    const history = (s.chat || []).slice(-CHAT_HISTORY_TURNS).map((m) => `Q: ${m.q}\nA: ${m.a}`).join('\n\n');
    // Start with as much transcript as the model's input quota roughly allows; shrink if it is still too long.
    let budget = Math.max(4000, Math.min(40000, ((base.inputQuota || 6000) - 1500) * 3));
    for (let tries = 0; ; tries++) {
      const prompt = `Transcript (times are from the start of the recording):\n"""\n${transcriptText(s, budget)}"""\n\n` +
        (history ? `Earlier in this chat:\n${history}\n\n` : '') + `Question: ${q}`;
      const lm = await base.clone();
      try {
        out = '';
        for await (const chunk of lm.promptStreaming(prompt)) { out += chunk; a.textContent = out; a.classList.remove('pending'); chat.log.scrollTop = chat.log.scrollHeight; }
        break;
      } catch (err) {
        if (err.name !== 'QuotaExceededError' || tries >= 3) throw err;
        budget = Math.floor(budget / 2);
      } finally { lm.destroy(); }
    }
    out = out.trim();
    a.textContent = out || '(no answer)';
    if (out) {
      (s.chat ||= []).push({ q, a: out, model: 'gemini-nano', at: new Date().toISOString() });
      if (s === session) schedulePersist();
    }
  } catch (err) {
    console.warn('[LCS] chat', err);
    a.classList.remove('pending'); a.classList.add('err');
    a.textContent = 'Gemini Nano: ' + err.message;
  } finally {
    chatBusy = false; chat.send.disabled = false;
    chat.input.focus();
  }
});

// ---------- history ----------
async function renderHistory() {
  const { index = [] } = await chrome.storage.local.get('index');
  ui.history.textContent = '';
  if (!index.length) { ui.history.innerHTML = '<li class="muted">No saved sessions yet.</li>'; return; }
  for (const m of index) {
    const li = document.createElement('li');
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.title = m.url;
    meta.textContent = `${new Date(m.startedAt).toLocaleString()} · ${m.count} lines · ${m.title}`;
    const btns = document.createElement('span');
    const mk = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; btns.append(b); return b; };
    const load = async () => (await chrome.storage.local.get(m.id))[m.id];
    li.dataset.id = m.id;
    li.title = 'Click to open this session' + (m.url ? '\n' + m.url : '');
    li.classList.toggle('active', !!session && session.id === m.id);
    li.addEventListener('click', async (e) => {
      if (e.target.closest('button')) return; // TXT / SRT / JSON / Del
      if (running) return say('Stop recording first.');
      const s = await load();
      if (!s) return say('This session could not be loaded.');
      showSession(s, true);
    });
    mk('TXT', async () => download(await load(), 'txt'));
    mk('SRT', async () => download(await load(), 'srt'));
    mk('JSON', async () => download(await load(), 'json'));
    const del = mk('Del', async () => {
      if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Sure?'; setTimeout(() => { del.dataset.armed = ''; del.textContent = 'Del'; }, 2500); return; }
      if (running && session && session.id === m.id) return say('Cannot delete the session being recorded.');
      const { index: idx = [] } = await chrome.storage.local.get('index');
      await chrome.storage.local.set({ index: idx.filter((x) => x.id !== m.id) });
      await chrome.storage.local.remove(m.id);
      if (session && session.id === m.id) closeSession();
      renderHistory();
    });
    li.append(meta, btns);
    ui.history.appendChild(li);
  }
}

// Show a session in the main view. saved = opened from "Saved sessions" (not the live recording).
const viewing = $('viewing');
function showSession(s, saved = false) {
  session = s;
  ui.lines.textContent = ''; ui.interim.textContent = ''; ui.interimTr.textContent = '';
  s.lines.forEach(renderLine);
  ui.lines.parentElement.scrollTop = 0;
  renderChat();
  viewing.classList.toggle('hidden', !saved);
  if (saved) {
    $('viewingText').textContent = `Saved session · ${new Date(s.startedAt).toLocaleString()} · ${s.lines.length} lines · ${s.title}`;
    viewing.title = s.url || '';
    $('historyBox').open = false; // give the transcript (and Ask AI) the room
    say('');
  }
  ui.history.querySelectorAll('li[data-id]').forEach((li) => li.classList.toggle('active', li.dataset.id === s.id));
}
function closeSession() {
  if (running) return;
  session = null;
  ui.lines.textContent = ''; ui.interim.textContent = ''; ui.interimTr.textContent = '';
  renderChat();
  viewing.classList.add('hidden');
  ui.history.querySelectorAll('li.active').forEach((li) => li.classList.remove('active'));
}
$('viewingClose').addEventListener('click', closeSession);

window.addEventListener('pagehide', () => { if (running) { running = false; persist(); cleanupAudio(); } });

loadSettings().then(checkModel);
renderHistory();
