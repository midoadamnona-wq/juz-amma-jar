{
const $ = s => document.querySelector(s), app = $('#app'), dlg = $('#dlg'), din = $('#din');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const no = i => ` <bdi class="no">(${i})</bdi>`; // ayah number
const gh = t => esc(t).replace(/﴿([^﴾]*)﴾/g, '<span class="qf">$1</span>'); // Quran words inside the glossary
const bd = f => (f / 1000).toFixed(3) + ' BD';
const SURA = Object.fromEntries(DATA.map(s => [s.n, s]));
const DEMO = !window.API;
const ST = ['Start', 'Sent, waiting', 'Record again', 'Spoken test next', 'Answer questions', 'Finished'];
const PST = ['Not started', 'Listen now', 'Asked to record again', 'Needs spoken test', 'Passed, questions left', 'Finished'];
const store = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch {} } };
let token = store.get('jar_token'), V = null, busy = false;

// ---------- talking to the server (or to the sample family in the preview) ----------
let demoDb;
function makeDemo() {
  const now = Date.now(), H = 36e5, st = { setup: 1, pins: {}, tokens: { p1: 'p1', k1: 'k1', k2: 'k2', k3: 'k3' }, price: { short: 1000, long: 3000 },
    kids: [{ id: 'k1', name: 'Child 1' }, { id: 'k2', name: 'Child 2' }, { id: 'k3', name: 'Child 3' }], parents: [{ id: 'p1', name: 'Baba' }, { id: 'p2', name: 'Mama' }] };
  for (const p of [...st.kids, ...st.parents]) st.pins[p.id] = 'demo' + p.id;
  const tasks = {}, put = (k, n, s, h, x = {}) => tasks[k + '|' + n] = { s, open: now - h * H - H, sent: now - h * H, secs: 42, ...(s === 1 || s === 3 ? { file: 'x' } : {}), ...(s > 2 ? { p: 1000, ok: now - h * H, by: 'Baba' } : {}), ...(s > 3 ? { pass: now - h * H } : {}), ...x };
  for (const n of [114, 113, 112, 111, 110]) put('k1', n, 5, 30, { right: n === 111 ? 3 : 4, ans: [0, n === 111 ? 1 : 0, 0, 0] });
  put('k1', 109, 3, 9); put('k1', 108, 1, 1);
  for (const n of [114, 112]) put('k2', n, 5, 26, { right: 4, ans: [0, 0, 0, 0] });
  put('k2', 113, 4, 5); put('k2', 110, 2, 3, { note: 'Very nice voice. Say ayah 2 more slowly.' });
  put('k3', 114, 5, 20, { right: 2, ans: [0, 2, 0, 1] }); put('k3', 113, 3, 4); put('k3', 112, 1, .4);
  let c = 0;
  return { st, tasks, pays: [{ kid: 'k1', fils: 2000, at: now - 20 * H, by: 'Mama' }], now: () => Date.now(), token: () => 't' + ++c, hash: s => s, save() {}, put(k, t) { tasks[k] = t }, addPay(p) { this.pays.push(p) }, putAudio: (a, b, d, m) => { files['f' + ++c] = { data: d, mime: m }; return 'f' + c }, delAudio() {}, getAudio: f => files[f] || beep() };
}
const files = {};
function beep() { // short sample sound for the preview
  const r = 8000, n = r * 1.2, b = new Uint8Array(44 + n), v = new DataView(b.buffer), w = (o, s) => [...s].forEach((c, i) => b[o + i] = c.charCodeAt(0));
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, r, true); v.setUint32(28, r, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b[44 + i] = 128 + 40 * Math.sin(i / r * 2 * Math.PI * (i < n / 2 ? 392 : 523)) * Math.min(1, (n - i) / 2000);
  let s = ''; b.forEach(x => s += String.fromCharCode(x)); return { mime: 'audio/wav', data: btoa(s) };
}
async function api(a, o = {}) {
  if (DEMO) { demoDb ??= makeDemo(); return JSON.parse(JSON.stringify(CORE.run(demoDb, { a, token, ...o }))); }
  let j;
  try {
    const r = await fetch(window.API, { method: 'POST', body: JSON.stringify({ a, token, ...o }) }); j = await r.json();
  } catch { throw new Error('No connection. Check the internet and try again.'); }
  if (!j.ok) { if (j.error === 'LOGIN' || /LOGIN$/.test(j.error)) { token = null; store.set('jar_token', null); V = null; login(); throw new Error('Please enter your PIN.'); } throw new Error(j.error); }
  return j.r;
}
let tt; function toast(m) { $('#toast').textContent = m; clearTimeout(tt); tt = setTimeout(() => $('#toast').textContent = '', 4500); }
async function act(a, o, msg) { // one action at a time
  if (busy) return false; busy = true; document.querySelectorAll('button').forEach(b => b.disabled = true);
  try { V = await api(a, o); if (msg) toast(msg); return true; } catch (e) { toast(e.message); return false; }
  finally { busy = false; document.querySelectorAll('button').forEach(b => b.disabled = false); }
}
const kidOf = id => V.kids.find(k => k.id === id), task = (k, n) => k.tasks[n] || { s: 0 }, price = n => n >= 93 ? V.price.short : V.price.long;
const ago = t => { if (!t) return ''; const m = Math.max(0, Math.round((V.now - t) / 6e4)); return m < 2 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };

// ---------- drawing ----------
function jar(cash, total) {
  const n = cash > 0 ? Math.max(1, Math.min(42, Math.round(cash / total * 42))) : 0; let c = '';
  for (let i = 0; i < n; i++) { const r = Math.floor(i / 6), x = 52 + (i % 6) * 21 + (r % 2 ? 6 : -2), y = 206 - r * 21; c += `<circle cx="${x}" cy="${y}" r="12.5" fill="#ffbd2e" stroke="#c47f00" stroke-width="2"/><path d="M${x - 4} ${y - 5}v10M${x + 1} ${y - 5}q7 5 0 10" stroke="#c47f00" stroke-width="2" fill="none"/>`; }
  return `<svg viewBox="0 0 210 240" role="img" aria-label="Money jar"><rect x="46" y="8" width="118" height="24" rx="8" fill="#ffbd2e"/><rect x="84" y="15" width="42" height="7" rx="3" fill="#5c3b00"/><path d="M54 34h102v14q34 10 34 42v110q0 28-28 28H48q-28 0-28-28V90q0-32 34-42z" fill="#ffffff2b" stroke="#fff" stroke-width="5"/>${c}<path d="M38 98v74" stroke="#ffffffa0" stroke-width="8" stroke-linecap="round"/></svg>`;
}
const page = h => { app.innerHTML = h; };
const go = h => { if (location.hash.slice(1) === h) render(); else location.hash = h; };
function render() {
  if (!V) return;
  const [a, b, c] = (location.hash.slice(1) || 'home').split('-');
  if (V.me.parent) { if (a === 'child' && kidOf(b)) child(kidOf(b)); else if (a === 'family') family(false); else if (a === 'meaning' && SURA[b]) { page(`<div class="band"><div class="w"><button class="t" data-go="home">Back</button><h1>${SURA[b].ar}</h1><p>${esc(SURA[b].en)}</p></div></div><div class="w">${meaning(SURA[b])}</div>`); } else parentHome(); }
  else if (a === 'sura' && SURA[b]) sura(SURA[b]); else kidHome();
  demoBar();
}
function demoBar() {
  if (!DEMO) return; const d = $('#demo'); d.hidden = false;
  d.innerHTML = `<div class="w row"><span>Preview with sample progress. Look as:</span>${[['p1', 'Parent'], ['k1', 'Child 1'], ['k2', 'Child 2'], ['k3', 'Child 3']].map(([i, n]) => `<button data-as="${i}" aria-pressed="${token === i}">${n}</button>`).join('')}</div>`;
}

// ---------- sign in ----------
function login() {
  page(`<div class="band"><div class="w hero">${jar(20000, 67000)}<div><h1>Juz Amma jar</h1><p class="ar" style="text-align:left">حصالة جزء عم</p><form id="lf" style="margin-top:16px;max-width:300px"><label for="pin" style="color:#fff">Your PIN</label><input id="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4" style="font-size:26px;letter-spacing:8px"><button style="margin-top:12px;width:100%">Open my jar</button></form></div></div></div>`);
  $('#lf').onsubmit = async e => { e.preventDefault(); if (busy) return; busy = true; try { const r = await api('login', { pin: $('#pin').value.trim() }); signed(r); } catch (x) { toast(x.message); if ($('#pin')) $('#pin').value = ''; } finally { busy = false; } };
}
function signed(r) { token = r.token; store.set('jar_token', token); V = r.view; location.hash = ''; render(); }

// ---------- family settings (also the first set-up) ----------
function family(first) {
  const ks = first ? [{ name: '' }, { name: '' }, { name: '' }] : V.kids, ps = first ? [{ name: 'Baba' }, { name: 'Mama' }] : V.parents, pr = first ? { short: 1000, long: 3000 } : V.price;
  const line = (p, i, t, len) => `<div class="row" style="flex-wrap:nowrap;margin-bottom:10px"><div style="flex:1"><label for="${t}n${i}">${t === 'k' ? 'Child' : 'Parent'}</label><input id="${t}n${i}" value="${esc(p.name)}" maxlength="24"></div><div style="flex:1"><label for="${t}p${i}">${first ? '' : 'New '}PIN, ${len} numbers</label><input id="${t}p${i}" inputmode="numeric" maxlength="${len}" autocomplete="off" placeholder="${first ? '' : 'No change'}"></div></div>`;
  page(`<div class="band"><div class="w">${first ? '' : '<button class="t" data-go="home">Back</button>'}<h1>${first ? 'Set up your family' : 'Family settings'}</h1><p class="dim">Each person opens the app with their own PIN.</p></div></div><form class="w" id="ff" style="max-width:640px;padding-bottom:40px"><h2>Children</h2>${ks.map((k, i) => line(k, i, 'k', 4)).join('')}<h2>Parents</h2>${ps.map((k, i) => line(k, i, 'p', 4)).join('')}<h2>Money for one full sura</h2><div class="row" style="flex-wrap:nowrap"><div><label for="ps">Short suras (الضحى to الناس), BD</label><input id="ps" inputmode="decimal" value="${pr.short / 1000}"></div><div><label for="pl">Long suras (النبأ to الليل), BD</label><input id="pl" inputmode="decimal" value="${pr.long / 1000}"></div></div><p class="dim" id="sum" style="margin:10px 0 18px"></p><button>Save</button></form>`);
  const sum = () => $('#sum').textContent = `Whole juz: ${bd((22 * +$('#ps').value + 15 * +$('#pl').value) * 1000)} for each child. A new price counts only for suras accepted after you save.`; sum(); $('#ps').oninput = $('#pl').oninput = sum;
  $('#ff').onsubmit = async e => {
    e.preventDefault(); if (busy) return; const g = (l, t) => l.map((_, i) => ({ name: $(`#${t}n${i}`).value, pin: $(`#${t}p${i}`).value.trim() }));
    const o = { kids: g(ks, 'k'), parents: g(ps, 'p'), price: { short: $('#ps').value * 1000, long: $('#pl').value * 1000 } };
    if (!first) { if (await act('settings', o, 'Saved')) go('home'); return; }
    busy = true; try { signed(await api('setup', o)); } catch (x) { toast(x.message); } finally { busy = false; }
  };
}

// ---------- child ----------
const tiles = (k, kidView) => `<div class="grid">${DATA.map(s => { const t = task(k, s.n); return `<button class="tile s${t.s}" ${kidView ? `data-go="sura-${s.n}"` : `data-open="${k.id}|${s.n}"`}><b dir="rtl">${s.ar}</b><span>${esc(s.en)}, ${s.v.length} ayat</span><span class="st">${kidView ? (t.s ? ST[t.s] : bd(price(s.n))) : t.s ? PST[t.s] : t.open ? 'Reading the meaning' : PST[0]}</span></button>`; }).join('')}</div>`;
function kidHome() {
  const k = V.kids[0], m = k.money, todo = DATA.filter(s => [2, 4].includes(task(k, s.n).s));
  page(`<div class="band"><div class="w"><div class="row top"><span>السلام عليكم ${esc(k.name)}</span><button class="t" data-out>Change person</button></div><div class="hero">${jar(m.jar, V.total)}<div><p>In your jar</p><div class="big">${bd(m.jar)}</div><p style="margin-top:10px">${m.locked ? `${bd(m.locked)} is locked. Your spoken test opens it.` : m.jar ? 'Ready to collect from Baba or Mama.' : 'Choose a sura to put in your first coins.'}</p><p class="dim">${m.passed} of 37 suras passed${m.paid ? `, ${bd(m.paid)} already collected` : ''}</p></div></div></div></div>
  <div class="w" style="padding-bottom:40px">${todo.length ? `<h2>Do this next</h2><div class="list">${todo.map(s => { const t = task(k, s.n); return `<div class="row top"><div style="flex:1 1 200px"><h3><bdi>${s.ar}</bdi>: ${t.s === 2 ? 'record again' : '4 questions are open'}</h3>${t.s === 2 && t.note ? `<p>${esc(t.note)}</p>` : ''}</div><button data-go="sura-${s.n}">Open</button></div>`; }).join('')}</div>` : ''}<h2>Choose a sura</h2>${tiles(k, true)}</div>`);
}
function meaning(s) {
  return `<h2>What this sura teaches</h2><div class="card"><p>${esc(s.msg)}</p><p class="ar" style="margin-top:10px;white-space:pre-line">${esc(s.aim)}</p></div><h2>Key words</h2><dl>${s.w.map(w => `<div><dt>${esc(w[0])}</dt><dd>${esc(w[1])}</dd></div>`).join('')}</dl><h2>Ayah by ayah</h2><div class="list">${s.v.map((v, i) => `<div><p class="qr">${esc(v[0])}${no(i + 1)}</p><p>${esc(v[1])}</p>${v[4] ? `<p class="ar" style="font-size:18px;margin-top:6px"><b>معاني الكلمات:</b> ${gh(v[4])}</p>` : ''}<details><summary>Explain more – الشرح</summary>${i && s.v[i - 1][2] === v[2] ? '<p class="ar">الشرح مع الآية السابقة.</p>' : `<p class="ar">${gh(v[2])}</p>`}<p style="margin-top:8px">${esc(v[3])}</p></details></div>`).join('')}</div><p class="dim" style="margin:20px 0 40px">Quran text: QuranEnc. Arabic: التفسير الميسر. English: Saheeh International and Al-Mukhtasar. The short lesson, key words in English and questions were written with AI and checked against these.</p>`;
}
function sura(s) {
  const k = V.kids[0], t = task(k, s.n), p = t.p || price(s.n), step = [0, 1, 1, 2, 3, 4][t.s];
  if (!t.open && !sura['o' + s.n]) { sura['o' + s.n] = 1; api('open', { n: s.n }).catch(() => {}); }
  const box = [
    ['Learn it from your المصحف', 'Read the meaning here first. Then memorise from the المصحف. When you can say it without looking, record it.', '<button data-rec>I am ready to record</button>'],
    ['Baba and Mama have your recording', 'They will listen soon. You can record again if you want a better one.', '<button class="q" data-rec>Record a new one</button>'],
    ['Please record it again', t.note || 'Practise a little more, then send a new recording.', '<button data-rec>Record again</button>'],
    ['Get ready for the spoken test', (t.note ? t.note + ' ' : '') + `Baba or Mama will ask you by surprise. Pass it and ${bd(p * .8)} opens in your jar.`, ''],
    ['You passed! Now 4 questions', 'Think about the meaning. Each question can add more coins.', '<button data-quiz>Start the questions</button>'],
    ['This sura is finished', 'Keep saying it in your prayers so you never forget it.', '']][t.s];
  page(`<div class="band"><div class="w"><button class="t" data-go="home">Back to my jar</button><div class="row top"><div><h1 dir="rtl" style="text-align:left">${s.ar}</h1><p>${esc(s.en)}, ${s.v.length} ayat</p></div><div class="big" style="font-size:34px">${bd(p)}</div></div><div class="steps">${['Record it', 'Baba or Mama accepts', 'Spoken test', '4 questions'].map((x, i) => `<div class="${step > i || (i === 0 && t.s >= 1 && t.s !== 2) || (i === 1 && t.s >= 3) ? 'on' : ''}">${x}<br>${['', bd(p * .4), bd(p * .4), 'up to ' + bd(p * .2)][i]}</div>`).join('')}</div></div></div><div class="w"><div class="card" style="margin-top:20px"><h3>${box[0]}</h3><p style="margin:4px 0 12px">${esc(box[1])}</p>${box[2]}</div>${meaning(s)}</div>`);
  const r = $('[data-rec]'), q = $('[data-quiz]'); if (r) r.onclick = () => recorder(s); if (q) q.onclick = () => quiz(s); scrollTo(0, 0);
}

// ---------- recording ----------
let stopRec = null;
function closeDlg() { if (stopRec) { stopRec(); stopRec = null; } din.querySelectorAll('audio').forEach(a => a.pause()); dlg.close(); din.innerHTML = ''; }
dlg.addEventListener('cancel', e => { e.preventDefault(); if (!busy && !stopRec) closeDlg(); });
const b64 = b => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = no; f.readAsDataURL(b); });
function recorder(s) {
  let blob, secs = 0, mr, stream, timer, wake;
  const head = `<h2 style="margin-top:0">${s.ar}</h2>`;
  const start = () => { din.innerHTML = `<div class="rec">${head}<p>Close the المصحف. Say بسم الله, then the whole sura from memory.</p><div class="big">0:00</div><button id="rs">Start recording</button> <button class="q" id="rx">Not yet</button></div>`; $('#rs').onclick = rec; $('#rx').onclick = closeDlg; };
  const done = () => {
    din.innerHTML = `<div class="rec">${head}<p>Listen first. Is it your best?</p><audio controls src="${URL.createObjectURL(blob)}"></audio><button id="ss">Send it</button> <button class="q" id="sa">Try again</button> <button class="t" id="sx">Close</button></div>`;
    $('#sa').onclick = start; $('#sx').onclick = closeDlg;
    $('#ss').onclick = async () => { if (busy) return; const data = await b64(blob); $('#ss').textContent = 'Sending…'; if (await act('record', { n: s.n, data, mime: (blob.type || 'audio/mp4').split(';')[0], secs }, 'Sent to Baba and Mama')) { closeDlg(); render(); } else if ($('#ss')) $('#ss').textContent = 'Send it again'; };
  };
  const noMic = () => {
    din.innerHTML = `<div class="rec">${head}<p>${DEMO ? 'The microphone is off in this preview. Send a sample recording to see the next step.' : 'The microphone is not allowed. Allow it for this page in the iPad settings, or record with the camera here.'}</p><p style="margin-top:14px">${DEMO ? '<button id="sm">Use a sample</button>' : '<label class="btn" style="display:inline-block;color:#2b1c00">Record with the camera<input type="file" id="fi" accept="video/*,audio/*" capture="user" hidden></label>'} <button class="q" id="rx">Close</button></p></div>`;
    $('#rx').onclick = closeDlg;
    if (DEMO) $('#sm').onclick = () => { const x = beep(); blob = new Blob([Uint8Array.from(atob(x.data), c => c.charCodeAt(0))], { type: x.mime }); done(); };
    else $('#fi').onchange = e => { const f = e.target.files[0]; if (!f) return; if (f.size > 20e6) return toast('This video is too long to send. Please allow the microphone instead.'); blob = f; done(); };
  };
  async function rec() {
    $('#rs').disabled = true;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return noMic(); }
    if (!dlg.open) return stream.getTracks().forEach(t => t.stop());
    const type = ['audio/mp4', 'audio/webm'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)); const chunks = [];
    try { mr = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48000 }); } catch { stream.getTracks().forEach(t => t.stop()); return noMic(); }
    const t0 = Date.now(); secs = 0;
    const end = () => { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); wake?.release?.().catch(() => {}); };
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.onstop = () => { end(); if (!stopRec) return; stopRec = null; blob = new Blob(chunks, { type: mr.mimeType || type }); done(); };
    stopRec = () => { stopRec = null; if (mr.state !== 'inactive') mr.stop(); else end(); };
    mr.start(1000); navigator.wakeLock?.request('screen').then(w => wake = w).catch(() => {});
    din.innerHTML = `<div class="rec">${head}<p class="live">Recording</p><div class="big" id="tm">0:00</div><button id="rp">Finish</button></div>`;
    timer = setInterval(() => { secs = (Date.now() - t0) / 1000; const e = $('#tm'); if (e) e.textContent = Math.floor(secs / 60) + ':' + String(Math.floor(secs % 60)).padStart(2, '0'); if (secs > 900) mr.stop(); }, 250);
    $('#rp').onclick = () => { $('#rp').disabled = true; mr.stop(); };
  }
  start(); dlg.showModal();
}

// ---------- questions: never says right or wrong ----------
const mix = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function quiz(s) {
  const order = mix([0, 1, 2, 3]), opts = s.q.map(() => mix([0, 1, 2])), ans = []; let i = 0;
  const show = () => {
    const qi = order[i], q = s.q[qi];
    din.innerHTML = `<p class="dim"><bdi>${s.ar}</bdi>, question ${i + 1} of 4</p><h2 style="margin:4px 0">${esc(q.q)}</h2>${opts[qi].map(o => `<button class="opt" data-o="${o}" aria-pressed="${ans[qi] === o}">${esc(q.o[o])}</button>`).join('')}<div class="row top" style="margin-top:18px"><button class="t" id="qb">${i ? 'Back' : 'Close'}</button><button id="qn" ${ans[qi] == null ? 'disabled' : ''}>${i < 3 ? 'Next' : 'Send my answers'}</button></div>`;
    din.querySelectorAll('.opt').forEach(b => b.onclick = () => { ans[qi] = +b.dataset.o; din.querySelectorAll('.opt').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#qn').disabled = false; });
    $('#qb').onclick = () => { if (i) { i--; show(); } else closeDlg(); };
    $('#qn').onclick = async () => { if (i < 3) { i++; return show(); } if (await act('quiz', { n: s.n, ans })) after(); };
  };
  const after = () => {
    const as = [...new Set(s.q.map(q => q.a))].sort((a, b) => a - b);
    din.innerHTML = `<h2 style="margin-top:0">Your answers are sent</h2><p>Your coins are in the jar. Now read what these ayat mean.</p><div class="list">${as.map(a => { const v = s.v[a - 1]; return `<div><p class="qr">${esc(v[0])}</p><p>${esc(v[1])}</p><p class="dim">${esc(v[3])}</p></div>`; }).join('')}</div><button id="qx">Back to my jar</button>`;
    dlg.scrollTop = 0; $('#qx').onclick = () => { closeDlg(); go('home'); };
  };
  show(); dlg.showModal();
}

// ---------- parent ----------
function bar(k) { const c = [0, 0, 0, 0, 0, 0]; DATA.forEach(s => c[task(k, s.n).s]++); const w = n => n / 37 * 100 + '%'; return `<div class="bar"><i style="width:${w(c[4] + c[5])};background:var(--gold)"></i><i style="width:${w(c[3])};background:#e88c1a"></i><i style="width:${w(c[1] + c[2])};background:#4b95d9"></i></div><p class="dim">${c[4] + c[5]} passed, ${c[3]} waiting for your test, ${c[1]} to listen to</p>`; }
const last = k => Math.max(0, ...Object.values(k.tasks).flatMap(t => [t.open, t.sent, t.fin].map(x => x || 0)));
function parentHome() {
  const q = V.kids.flatMap(k => DATA.map(s => ({ k, s, t: task(k, s.n) })).filter(x => x.t.s === 1 || x.t.s === 3)).sort((a, b) => a.t.s - b.t.s || (a.t.sent || 0) - (b.t.sent || 0)), L = q.filter(x => x.t.s === 1), T = q.filter(x => x.t.s === 3);
  const rows = l => `<div class="list">${l.map(({ k, s, t }) => `<div class="row top"><div><h3>${esc(k.name)}, <bdi>${s.ar}</bdi></h3><p class="dim">${t.s === 1 ? 'Sent ' + ago(t.sent) : 'Accepted ' + ago(t.ok) + (t.tries ? `, tried ${t.tries} time${t.tries > 1 ? 's' : ''}` : '')}</p></div><button data-open="${k.id}|${s.n}">${t.s === 1 ? 'Listen' : 'Test'}</button></div>`).join('')}</div>`;
  page(`<div class="band"><div class="w"><div class="row top"><span>${esc(V.me.name)}</span><div class="row"><button class="t" data-go="family">Settings</button><button class="t" data-out>Log out</button></div></div><h1>${L.length ? `${L.length} recording${L.length > 1 ? 's' : ''} to listen to` : T.length ? `${T.length} spoken test${T.length > 1 ? 's' : ''} ready` : 'All caught up'}</h1><p class="dim">Cash in the jars now: ${bd(V.kids.reduce((a, k) => a + k.money.jar, 0))}</p></div></div>
  <div class="w" style="padding-bottom:40px"><h2>Progress</h2><div class="kids">${V.kids.map(k => `<div class="card"><div class="row top"><h3 style="font-size:24px">${esc(k.name)}</h3><b>${bd(k.money.jar)}</b></div>${bar(k)}<p class="dim">${last(k) ? 'Last active ' + ago(last(k)) : 'Not started yet'}</p><button class="q" style="margin-top:12px;background:var(--bg)" data-go="child-${k.id}">See all suras</button></div>`).join('')}</div>${L.length ? `<h2>Listen</h2>${rows(L)}` : ''}${T.length ? `<h2>Surprise spoken tests</h2>${rows(T)}` : ''}${q.length ? '' : '<p style="margin-top:24px">New recordings will appear here by themselves.</p>'}</div>`);
}
function child(k) {
  const m = k.money;
  page(`<div class="band"><div class="w"><button class="t" data-go="home">Back</button><div class="hero">${jar(m.jar, V.total)}<div><h1>${esc(k.name)}</h1><div class="big" style="margin:8px 0">${bd(m.jar)}</div><p>${m.locked ? bd(m.locked) + ' locked until the spoken test' : 'Nothing locked'}</p><p class="dim">${bd(m.paid)} paid in cash so far</p>${m.jar > 0 ? '<button id="pay" style="margin-top:12px">I gave the cash</button>' : ''}</div></div></div></div><div class="w" style="padding-bottom:40px"><h2>All 37 suras</h2>${bar(k)}<div style="height:12px"></div>${tiles(k, false)}${k.pays.length ? `<h2>Cash paid</h2><div class="list">${[...k.pays].reverse().map(p => `<div class="row top"><span>${bd(p.fils)}</span><span class="dim">${esc(p.by)}, ${ago(p.at)}</span></div>`).join('')}</div>` : ''}</div>`);
  if ($('#pay')) $('#pay').onclick = () => {
    din.innerHTML = `<h2 style="margin-top:0">Cash for ${esc(k.name)}</h2><form id="pf"><label for="pa">How much did you give, in BD?</label><input id="pa" inputmode="decimal" value="${(m.jar / 1000).toFixed(3)}"><div class="row" style="margin-top:14px"><button>Record it</button><button type="button" class="q" id="px">Cancel</button></div></form>`;
    dlg.showModal(); $('#px').onclick = closeDlg; $('#pf').onsubmit = async e => { e.preventDefault(); if (await act('pay', { kid: k.id, fils: $('#pa').value * 1000 }, 'Cash recorded')) { closeDlg(); render(); } };
  };
}
function sheet(id, n) {
  const k = kidOf(id), s = SURA[n], t = task(k, n), p = t.p || price(n);
  const again = async (a, o, m) => { if (await act(a, { kid: id, n, ...o }, m)) { closeDlg(); render(); } };
  const rec = t.file ? `<div id="au"><button class="q" id="pl">Play the recording${t.secs ? ` (${Math.floor(t.secs / 60)}:${String(t.secs % 60).padStart(2, '0')})` : ''}</button></div>` : '';
  let h = `<div class="row top"><div><h2 style="margin:0">${esc(k.name)}, <bdi>${s.ar}</bdi></h2><p class="dim">${PST[t.s]}</p></div><button class="t" id="dx">Close</button></div><div style="margin:14px 0">${rec}</div>`;
  if (t.s <= 2) h += `${t.s === 1 ? `<div class="row"><button id="ok">Accept, lock ${bd(p * .4)}</button></div><label for="no" style="margin-top:18px">Or tell ${esc(k.name)} what to fix</label><textarea id="no" rows="2" maxlength="300"></textarea><button class="r" id="re" style="margin-top:8px">Ask to record again</button>` : `<p>${t.s === 2 ? 'You asked for a new recording.' : t.open ? 'Opened the meaning ' + ago(t.open) + '. No recording yet.' : 'Not opened yet.'}</p><button class="q" id="ok" style="margin-top:12px">I heard it myself, accept it</button>`}`;
  if (t.s === 3) h += `<div class="card"><h3>Say this ayah, then stop</h3><div id="ta"></div><button class="q" id="tn" style="background:var(--bg);margin-top:8px">Another ayah</button></div><div class="row" style="margin:16px 0 0"><button id="vp">Passed, add ${bd(p * .8)}</button></div><label for="no" style="margin-top:18px">Not yet? Leave a kind note</label><textarea id="no" rows="2" maxlength="300">${esc(t.note)}</textarea><button class="r" id="vn" style="margin-top:8px">Test again later</button>`;
  if (t.s === 4) h += '<p>Passed the spoken test. The 4 questions are open on the iPad.</p>';
  if (t.s === 5) h += `<h3>Answers: ${t.right} of 4 right</h3><p class="dim">${esc(k.name)} does not see this.</p><div class="list">${s.q.map((q, i) => `<div><p><b>${esc(q.q)}</b></p><p>${t.ans[i] === 0 ? 'Right: ' : `<span class="live">Chose:</span> `}${esc(q.o[t.ans[i]])}</p>${t.ans[i] ? `<p>Right answer: ${esc(q.o[0])} (ayah ${q.a})</p>` : ''}</div>`).join('')}</div>`;
  h += `<div class="row" style="margin-top:18px"><button class="t" id="mn">Read the meaning</button>${t.s >= 3 ? '<button class="t" id="un">Undo last step</button>' : ''}</div>`;
  din.innerHTML = h; $('#dx').onclick = closeDlg; $('#mn').onclick = () => { closeDlg(); go('meaning-' + n); };
  const on = (q, f) => { if ($(q)) $(q).onclick = f; };
  on('#pl', async () => { $('#pl').disabled = true; $('#pl').textContent = 'Loading…'; try { const r = await api('audio', { kid: id, n }); if (!$('#au')) return; const u = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), c => c.charCodeAt(0))], { type: r.mime })); $('#au').innerHTML = `<${/^video/.test(r.mime) ? 'video style="width:100%" playsinline' : 'audio'} controls autoplay src="${u}"></${/^video/.test(r.mime) ? 'video' : 'audio'}>`; } catch (e) { toast(e.message); if ($('#pl')) { $('#pl').disabled = false; $('#pl').textContent = 'Play the recording'; } } });
  on('#ok', () => again('accept', {}, 'Accepted')); on('#re', () => again('redo', { note: $('#no').value.trim() }, 'Sent back'));
  on('#vp', () => again('verbal', { pass: true }, 'Money added to the jar')); on('#vn', () => again('verbal', { pass: false, note: $('#no').value.trim() }, 'Saved for another try')); on('#un', () => again('undo', {}, 'Undone'));
  if (t.s === 3) { let c = -1; const nx = () => { const max = Math.max(1, s.v.length - 1); let x; do x = Math.floor(Math.random() * max); while (max > 1 && x === c); c = x; $('#ta').innerHTML = `<p class="qr">${esc(s.v[c][0])}${no(c + 1)}</p><p class="dim">${esc(k.name)} should continue with:</p><p class="qr" style="font-size:23px">${s.v.slice(c + 1, c + 5).map((v, i) => esc(v[0]) + no(c + 2 + i)).join(' ')}</p>`; }; nx(); $('#tn').onclick = nx; }
  dlg.showModal(); dlg.scrollTop = 0;
}

// ---------- events ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.go) go(d.go); else if (d.open) { const [k, n] = d.open.split('|'); sheet(k, +n); }
  else if (d.as) { token = d.as; V = await api('view'); location.hash = ''; render(); scrollTo(0, 0); }
  else if ('out' in d) { if (DEMO) return toast('Use the buttons at the top to change person.'); api('logout').catch(() => {}); token = null; V = null; store.set('jar_token', null); login(); }
});
addEventListener('hashchange', () => { if (dlg.open) closeDlg(); render(); scrollTo(0, 0); });
async function refresh() { // keep phones and iPads in step
  if (!V || busy || dlg.open || document.hidden || /^#(family|meaning)/.test(location.hash)) return;
  try { const n = await api('view'); if (busy || dlg.open || !V || /^#(family|meaning)/.test(location.hash)) return; const key = v => JSON.stringify({ ...v, now: 0 }); const on = +(location.hash.match(/^#sura-(\d+)/) || [])[1], tk = v => on ? JSON.stringify(v.kids[0].tasks[on]?.s) : key(v); const same = tk(n) === tk(V), old = V; V = on ? n : same ? old : n; if (!same) { const y = scrollY; render(); scrollTo(0, y); } } catch {}
}
setInterval(refresh, 30000); document.addEventListener('visibilitychange', refresh);
(async () => {
  if (DEMO) { token = 'p1'; V = await api('view'); return render(); }
  try { if (token) { V = await api('view'); return render(); } const h = await api('hello'); h.setup ? family(true) : login(); }
  catch (e) { if (!app.querySelector('form')) page(`<div class="band"><div class="w"><h1>Juz Amma jar</h1><p style="margin:10px 0 16px">${esc(e.message)}</p><button onclick="location.reload()">Try again</button></div></div>`); }
})();
}
