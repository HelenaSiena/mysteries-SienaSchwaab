import config from './config.js';
import { sceneDataUrl } from './scene.js';

/* ---------- constantes ---------- */

const PLAYERS = ['Siena', 'Schwaab'];
// Nome e logo do app: trocar aqui muda o cabeçalho, o login e o título da aba.
const BRAND = { name: 'Mysteries', sub: 'Siena & Schwaab' };
const TAGLINES = [
  'Todo mundo mente. As pistas, não.',
  'Dois detetives. Um culpado.',
  'Nenhum detalhe é inocente.',
  'O crime perfeito não existe. Só o detetive distraído.',
  'Leia nas entrelinhas. O assassino escreveu nelas.',
];
const brandLogo = (size = '') => `
  <span class="brand ${size}" aria-label="${BRAND.name} - ${BRAND.sub}">
    <span class="brand-name">${BRAND.name}</span>
    <span class="brand-sub"><span class="brand-ss">S&amp;S</span>${size ? ` ${BRAND.sub}` : ''}</span>
  </span>`;
const FINAL_KEYS = ['culprit', 'motive', 'weapon', 'location'];
const RULES = { round: 10, culprit: 40, motive: 20, weapon: 20, location: 20 };
const LEVELS = [
  { id: 'easy', name: 'Easy', min: 3, max: 7, lives: 2 },
  { id: 'medium', name: 'Medium', min: 8, max: 15, lives: 3 },
  { id: 'hard', name: 'Hard', min: 16, max: 20, lives: 4 },
  { id: 'heavy-hard', name: 'Heavy Hard', min: 21, max: 25, lives: 5 },
];
const levelOf = (id) => LEVELS.find((l) => l.id === id) || LEVELS[0];
const REACTIONS = ['🤔', '😱', '👀', '🔪', '🍷', '😂', '❤️'];
const KEYS = {
  player: 'mystress.jogador',
  unlocked: 'mystress.desbloqueado',
  settings: 'mystress.config',
};
const DOC_ICON = { documento: 'description', depoimento: 'record_voice_over', foto: 'photo_camera', relatorio: 'assignment' };
const APP_URL = `${location.origin}${location.pathname}`;

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const toastEl = document.getElementById('toast');
document.getElementById('logo').innerHTML = brandLogo();
document.title = `${BRAND.name} - ${BRAND.sub}`;

const st = {
  view: 'mode',
  match: null,
  openLevel: null,
  nudgeTimer: null,
  lastNudge: 0,
  caseData: null,
  registry: [],
  history: [],
  backend: null,
  synced: false,
  unsubs: [],
  error: '',
  pendingCase: null,
  storyLevel: 'easy',
  actingAs: null,
  draft: null,
  finalDraft: {},
  chatDraft: '',
  chatFocus: false,
  myLastUpdate: null,
};
let player = localStorage.getItem(KEYS.player);
// O PIN vale por 12 horas neste aparelho, mesmo fechando o app.
const LOGIN_TTL = 12 * 60 * 60 * 1000;
const loginValid = () => {
  const age = Date.now() - Number(localStorage.getItem(KEYS.unlocked) || NaN);
  return age >= 0 && age < LOGIN_TTL;
};
let unlocked = loginValid();
let settings = { notify: false, sound: true, test: false, playMode: null, ...JSON.parse(localStorage.getItem(KEYS.settings) || '{}') };
const saveSettings = () => localStorage.setItem(KEYS.settings, JSON.stringify(settings));

// No modo teste, uma pessoa pode responder pelos dois.
const me = () => (settings.test && st.actingAs) || player;
const partnerOf = (p) => PLAYERS.find((x) => x !== p);
const matchDocId = () => (settings.test ? `${config.matchId}-teste` : config.matchId);
const historyDocId = () => (settings.test ? 'historico-teste' : 'historico');
const isRemote = () => settings.playMode === 'remote';
const NUDGE_AFTER = 5 * 60 * 1000;

/* ---------- utilidades ---------- */

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function icon(name) {
  return `<span class="material-symbols-outlined" aria-hidden="true">${name}</span>`;
}
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { toastEl.hidden = true; }, 3000);
}
const errorBox = (msg) => `<section class="panel"><p class="error">${esc(msg)}</p></section>`;
const suspectName = (c, id) => c.suspects.find((s) => s.id === id)?.name ?? id;
const levelChip = (id) => `<span class="lvl lvl-${esc(levelOf(id).id)}">${levelOf(id).name}</span>`;
const initials = (name) => {
  const words = String(name).trim().split(/\s+/);
  return words.length > 1 ? (words[0][0] + words[1][0]).toUpperCase() : words[0].slice(0, 2);
};
const hue = (s) => [...String(s)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7);
const timeOf = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function setPath(obj, path, value) {
  const parts = path.split('.');
  let o = obj;
  parts.slice(0, -1).forEach((k) => { if (typeof o[k] !== 'object' || o[k] === null) o[k] = {}; o = o[k]; });
  o[parts[parts.length - 1]] = value;
}

/* ---------- caderno: anotar frases com um toque ---------- */

// No modo teste o caderno fica separado, para não misturar com a partida real.
const noteKey = () => `mystress.trechos${settings.test ? '-teste' : ''}.${player}.${st.match?.caseId}`;
const getNotes = () => JSON.parse(localStorage.getItem(noteKey()) || '[]');
const saveNotes = (list) => localStorage.setItem(noteKey(), JSON.stringify(list));

function toggleNote(text, from) {
  const list = getNotes();
  const i = list.findIndex((n) => n.text === text);
  if (i >= 0) {
    list.splice(i, 1);
    saveNotes(list);
    return false;
  }
  list.push({ text, from });
  saveNotes(list);
  return true;
}

// Divide o texto em frases tocáveis. Cada frase anotada fica marcada.
function storyText(text, src) {
  const noted = new Set(getNotes().map((n) => n.text));
  return String(text || '')
    .split(/\n\s*\n/)
    .map((par) => {
      const sentences = par.trim().match(/[^.!?…]+[.!?…]+["”’)]*\s*|[^.!?…]+$/g) || [par];
      return `<p class="story">${sentences.map((s) => {
        const t = s.trim();
        if (!t) return '';
        return `<span class="sent ${noted.has(t) ? 'noted' : ''}" data-act="note" data-text="${esc(t)}" data-from="${esc(src)}">${esc(t)}</span> `;
      }).join('')}</p>`;
    })
    .join('');
}

function notebookPanel() {
  const list = getNotes();
  return `
    <section class="panel notebook">
      <h3>${icon('menu_book')} Caderno de investigação <span class="count">${list.length}</span></h3>
      <p class="muted small">Toque numa frase da história, de uma pista ou de uma descoberta para anotar aqui. Toque de novo para tirar. Só você vê.</p>
      ${list.length
        ? `<ul class="snips">${list.map((s, i) => `
            <li>
              <blockquote>${esc(s.text)}</blockquote>
              <div class="snip-meta"><span class="muted">${esc(s.from)}</span>
                <button class="icon-btn small" data-act="del-note" data-i="${i}" title="Apagar">${icon('delete')}</button>
              </div>
            </li>`).join('')}</ul>`
        : '<p class="muted">Nenhuma anotação ainda.</p>'}
    </section>`;
}

/* ---------- som e notificações ---------- */

let audioCtx;
function beep(freq = 660, dur = 0.4) {
  if (!settings.sound) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.66, t + dur * 0.75);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  } catch { /* sem som */ }
}

async function alertUser(msg) {
  beep();
  toast(msg);
  navigator.vibrate?.(150);
  if (settings.notify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try {
      const reg = await navigator.serviceWorker.ready;
      reg.showNotification('Mysteries - SS', { body: msg, icon: 'icons/icon-192.png', tag: 'mysteries' });
    } catch { /* sem notificação */ }
  }
}

function floatEmoji(emoji) {
  const el = document.createElement('div');
  el.className = 'float-emoji';
  el.textContent = emoji;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1800);
}

// Avisa só sobre o que o outro jogador fez (não sobre as próprias ações).
function notifyChanges(old, m) {
  if (!old || !m) return;
  const other = partnerOf(player);
  const newPings = (m.pings || []).slice((old.pings || []).length).filter((p) => p.from !== me());
  newPings.forEach((p) => {
    if (p.emoji === '📣') alertUser(`${p.from} está chamando você para jogar!`);
    else if (p.emoji === '⏰') { alertUser(`${p.from} está esperando você responder há mais de 5 minutos! ⏰`); navigator.vibrate?.([300, 150, 300, 150, 300]); floatEmoji('⏰'); }
    else { floatEmoji(p.emoji); beep(880, 0.2); }
  });
  const newChat = (m.chat || []).slice((old.chat || []).length).filter((c) => c.from !== me());
  if (newChat.length) alertUser(`${newChat[newChat.length - 1].from}: ${newChat[newChat.length - 1].text}`);
  if (settings.test || (m.updated && m.updated === st.myLastUpdate)) return;
  if (m.createdAt !== old.createdAt) return alertUser('Uma nova partida começou.');
  if (m.round > old.round) return alertUser(m.round === 1 ? 'A rodada 1 começou.' : `Rodada ${m.round} liberada.`);
  const r = m.round;
  if (m.answers?.[r]?.[other] && !old.answers?.[r]?.[other]) {
    return alertUser(r === 0 ? `${other} leu a introdução.` : `${other} já respondeu.`);
  }
  if (m.finals?.[other] && !old.finals?.[other]) return alertUser(`${other} fez a acusação final.`);
}

/* ---------- PIN ---------- */

const fromB64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

async function checkPin(pin) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: fromB64(config.pin.salt), iterations: config.pin.iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return toB64(bits) === config.pin.hash;
}

/* ---------- armazenamento (documentos na coleção "partidas") ---------- */
// update() grava só os campos alterados, para que as respostas dos dois não se sobrescrevam.

function localBackend() {
  const key = (id) => `mystress.doc.${id}`;
  const read = (id) => JSON.parse(localStorage.getItem(key(id)) || 'null');
  return {
    async load(id) { return read(id); },
    async save(id, data) { localStorage.setItem(key(id), JSON.stringify(data)); },
    async update(id, fields, pushes = {}) {
      const doc = read(id) || {};
      Object.entries(fields).forEach(([k, v]) => setPath(doc, k, v));
      Object.entries(pushes).forEach(([k, v]) => { doc[k] = [...(doc[k] || []), v]; });
      localStorage.setItem(key(id), JSON.stringify(doc));
    },
    async remove(id) { localStorage.removeItem(key(id)); },
    subscribe(id, cb) {
      const handler = (e) => { if (e.key === key(id)) cb(e.newValue ? JSON.parse(e.newValue) : null); };
      window.addEventListener('storage', handler);
      return () => window.removeEventListener('storage', handler);
    },
  };
}

let fsBackend = null;
async function firestoreBackend() {
  if (fsBackend) return fsBackend;
  const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
  const { initializeApp } = await import(`${SDK}/firebase-app.js`);
  const auth = await import(`${SDK}/firebase-auth.js`);
  const fs = await import(`${SDK}/firebase-firestore.js`);
  const fbApp = initializeApp(config.firebase);
  // Login anônimo: as regras do Firestore exigem request.auth != null.
  await auth.signInAnonymously(auth.getAuth(fbApp));
  const db = fs.getFirestore(fbApp);
  const ref = (id) => fs.doc(db, 'partidas', id);
  fsBackend = {
    async load(id) {
      const snap = await fs.getDoc(ref(id));
      return snap.exists() ? snap.data() : null;
    },
    save: (id, data) => fs.setDoc(ref(id), data),
    update: (id, fields, pushes = {}) => {
      const all = { ...fields };
      Object.entries(pushes).forEach(([k, v]) => { all[k] = fs.arrayUnion(v); });
      return fs.updateDoc(ref(id), all);
    },
    remove: (id) => fs.deleteDoc(ref(id)),
    subscribe: (id, cb) => fs.onSnapshot(ref(id), (snap) => cb(snap.exists() ? snap.data() : null)),
  };
  return fsBackend;
}

/* ---------- casos ---------- */

async function loadRegistry() {
  const res = await fetch('cases/index.json', { cache: 'no-cache' });
  return res.ok ? (await res.json()).cases || [] : [];
}

async function fetchCase(entry) {
  const res = await fetch(`cases/${entry.file}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Não consegui abrir o caso (${res.status}).`);
  return res.json();
}

async function ensureCase() {
  if (!st.match) { st.caseData = null; return; }
  if (st.caseData && st.caseData.id === st.match.caseId) return;
  const entry = st.registry.find((c) => c.id === st.match.caseId);
  if (!entry) throw new Error('O caso desta partida não está mais na lista de casos.');
  st.caseData = await fetchCase(entry);
}

/* ---------- partida ---------- */

async function startSync() {
  st.unsubs.forEach((u) => u());
  st.unsubs = [];
  st.registry = await loadRegistry();
  st.backend = config.firebase?.apiKey ? await firestoreBackend() : localBackend();
  const mId = matchDocId();
  const hId = historyDocId();
  st.match = await st.backend.load(mId);
  st.history = (await st.backend.load(hId))?.items || [];
  st.caseData = null;
  st.unsubs.push(st.backend.subscribe(mId, (m) => {
    const old = st.match;
    st.match = m;
    notifyChanges(old, m);
    render();
  }));
  st.unsubs.push(st.backend.subscribe(hId, (h) => {
    st.history = h?.items || [];
    if (st.view === 'history' || st.view === 'pick') render();
  }));
  st.synced = true;
}

// Grava a partida inteira (nova partida ou reinício).
async function saveWhole() {
  st.match.updated = new Date().toISOString();
  st.myLastUpdate = st.match.updated;
  await st.backend.save(matchDocId(), st.match);
  render();
}

// Grava só alguns campos (respostas, rodada, conversa) e mostra na hora.
async function patch(fields, pushes = {}) {
  const updated = new Date().toISOString();
  st.myLastUpdate = updated;
  const all = { ...fields, updated };
  Object.entries(all).forEach(([k, v]) => setPath(st.match, k, v));
  Object.entries(pushes).forEach(([k, v]) => { st.match[k] = [...(st.match[k] || []), v]; });
  render();
  await st.backend.update(matchDocId(), all, pushes);
}

const newMatch = (caseId, opts = {}) => ({
  caseId,
  round: 0,
  answers: {},
  finals: {},
  killer: !!opts.killer,
  remote: !!opts.remote,
  chat: [],
  pings: [],
  createdAt: new Date().toISOString(),
});

// Modo assassino: conta os erros de cada um nas rodadas fechadas e marca quem morreu.
function killerState(m, c) {
  const errors = Object.fromEntries(PLAYERS.map((p) => [p, 0]));
  const dead = {};
  const limit = levelOf(c.level).lives;
  if (!m.killer) return { errors, dead, limit };
  for (const rd of c.rounds) {
    if (rd.number > m.round) break;
    const ans = (m.answers || {})[rd.number] || {};
    const living = PLAYERS.filter((p) => !dead[p]);
    if (!living.length || !living.every((p) => ans[p])) break;
    living.forEach((p) => {
      if (ans[p] !== rd.question.answer) {
        errors[p] += 1;
        if (errors[p] >= limit) dead[p] = rd.number;
      }
    });
  }
  return { errors, dead, limit };
}
const aliveOf = (m, c) => { const { dead } = killerState(m, c); return PLAYERS.filter((p) => !dead[p]); };

function stageOf() {
  const m = st.match, c = st.caseData;
  if (m.round === 0) return 'intro';
  const alive = aliveOf(m, c);
  if (!alive.length) return 'result';
  if (m.round <= c.rounds.length) return 'rounds';
  const f = m.finals || {};
  return alive.every((p) => f[p]) ? 'result' : 'final';
}

function scoreOf(c, m, p) {
  const rules = { ...RULES, ...(c.scoring || {}) };
  let total = 0;
  let rounds = 0;
  c.rounds.forEach((rd) => {
    const a = m.answers?.[rd.number]?.[p];
    if (a !== undefined && a === rd.question.answer) { total += rules.round; rounds += 1; }
  });
  const f = m.finals?.[p] || {};
  FINAL_KEYS.forEach((k) => { if (f[k] && f[k] === c.solution[k]) total += rules[k]; });
  return { total, rounds };
}

async function archiveIfNeeded() {
  const m = st.match, c = st.caseData;
  if (!m || m.archived) return;
  m.archived = true;
  const ks = killerState(m, c);
  const item = {
    key: m.createdAt,
    caseId: c.id,
    title: c.title,
    level: c.level || 'easy',
    rounds: c.rounds.length,
    finishedAt: new Date().toISOString(),
    scores: Object.fromEntries(PLAYERS.map((p) => [p, scoreOf(c, m, p).total])),
    killer: !!m.killer,
    remote: !!m.remote,
    dead: Object.keys(ks.dead),
  };
  const doc = (await st.backend.load(historyDocId())) || { items: [] };
  if (!doc.items.some((i) => i.key === item.key)) doc.items.unshift(item);
  await st.backend.save(historyDocId(), doc);
  st.history = doc.items;
  await st.backend.update(matchDocId(), { archived: true });
}

/* ---------- navegação (botão voltar do celular) ---------- */

function go(view) {
  if (st.view !== view) history.pushState({ view }, '');
  st.view = view;
  window.scrollTo(0, 0);
  return render();
}

window.addEventListener('popstate', (e) => {
  const viewer = document.getElementById('viewer');
  if (viewer) { viewer.remove(); return; }
  if (e.state?.root) {
    // Não deixa o voltar fechar o app na primeira tela.
    history.pushState({ view: st.view }, '');
    return;
  }
  st.view = e.state?.view || 'mode';
  render();
});
history.replaceState({ root: true }, '');
history.pushState({ view: 'mode' }, '');

/* ---------- visualizador de imagem ---------- */

function openViewer(src, title) {
  document.getElementById('viewer')?.remove();
  let zoom = 1;
  const v = document.createElement('div');
  v.id = 'viewer';
  v.className = 'viewer';
  v.innerHTML = `
    <div class="viewer-bar">
      <strong>${esc(title)}</strong>
      <div>
        <button class="icon-btn" data-zoom="out" title="Diminuir">${icon('zoom_out')}</button>
        <button class="icon-btn" data-zoom="in" title="Ampliar">${icon('zoom_in')}</button>
        <button class="icon-btn" data-zoom="close" title="Fechar">${icon('close')}</button>
      </div>
    </div>
    <div class="viewer-body"><img id="viewer-img" src="${esc(src)}" alt="${esc(title)}"></div>`;
  v.addEventListener('click', (e) => {
    const b = e.target.closest('[data-zoom]');
    if (!b) return;
    if (b.dataset.zoom === 'close') { history.back(); return; }
    zoom = Math.min(4, Math.max(1, zoom + (b.dataset.zoom === 'in' ? 0.5 : -0.5)));
    document.getElementById('viewer-img').style.width = `${zoom * 100}%`;
  });
  document.body.appendChild(v);
  history.pushState({ viewer: true }, '');
}

function sceneFigure(scene, title, caption) {
  return `
    <figure class="scene">
      <img class="ill" data-act="zoom-scene" data-scene-of="${esc(title)}" src="${sceneDataUrl(scene, title)}" alt="${esc(title)}">
      <figcaption>${icon('zoom_in')} ${esc(caption || 'Toque no mapa para ampliar')}</figcaption>
    </figure>`;
}

function findScene(title) {
  const c = st.caseData;
  if (!c) return null;
  if (title === 'Introdução' && c.intro?.scene) return c.intro.scene;
  return c.dossier.find((d) => d.title === title)?.scene || null;
}

/* ---------- pedaços de tela ---------- */

function testBar() {
  if (!settings.test) return '';
  const who = me();
  return `
    <section class="panel test-bar">
      <p>${icon('science')} <strong>Modo teste</strong>: partida separada da real. Respondendo como:</p>
      <div class="chips">${PLAYERS.map((p) => `<button class="chip ${p === who ? 'on' : ''}" data-act="act-as" data-who="${p}">${p}</button>`).join('')}</div>
    </section>`;
}

function progressBar(c, m) {
  const total = c.rounds.length;
  const steps = [{ n: 0, label: 'Intro' }, ...c.rounds.map((r) => ({ n: r.number, label: r.number })), { n: total + 1, label: icon('gavel') }];
  return `<div class="progress">${steps.map((s) => {
    const cls = s.n < m.round ? 'done' : s.n === m.round ? 'current' : '';
    return `<span class="step ${cls}">${s.label}</span>`;
  }).join('')}</div>`;
}

const caseHeader = (c) => `
  ${testBar()}
  <header class="case-head">
    <span class="tape"></span>
    <h1>${esc(c.title)}</h1>
    <p class="muted">${levelChip(c.level)} · ${c.rounds.length} rodadas${st.match?.killer ? ` · ${icon('skull')} assassino` : ''}${isRemote() ? ` · ${icon('wifi')} a distância` : ''}</p>
    ${st.match ? progressBar(c, st.match) : ''}
  </header>`;

function partnerStatus(m, c, round) {
  const who = me();
  const other = partnerOf(who);
  const ks = killerState(m, c);
  // round -1 = acusação final
  const ans = round === -1 ? (m.finals || {}) : (m.answers || {})[round] || {};
  const card = (p) => {
    let status;
    if (ks.dead[p]) status = `${icon('skull')} fora do jogo`;
    else if (ans[p]) status = `${icon('check_circle')} respondido`;
    else status = `${icon('search')} investigando…`;
    return `
      <div class="pcard ${ans[p] ? 'ready' : ''} ${ks.dead[p] ? 'dead' : ''}">
        <span class="avatar" style="--h:${hue(p)}">${initials(p)}</span>
        <span><strong>${esc(p)}${p === who ? ' (você)' : ''}</strong><br><span class="small">${status}</span></span>
      </div>`;
  };
  return `<section class="players-row">${card(who)}${card(other)}</section>`;
}

function reactionsBar() {
  if (!isRemote()) return '';
  return `
    <section class="reactions">
      ${REACTIONS.map((e) => `<button class="react" data-act="react" data-emoji="${e}" title="Mandar ${e}">${e}</button>`).join('')}
    </section>`;
}

function chatPanel(m) {
  if (!isRemote()) return '';
  const msgs = (m.chat || []).slice(-40);
  const who = me();
  return `
    <section class="panel chat">
      <h3>${icon('forum')} Conversa</h3>
      <div class="chat-list" id="chat-list">
        ${msgs.length ? msgs.map((c) => `
          <div class="msg ${c.from === who ? 'mine' : ''}">
            <span class="msg-from">${esc(c.from)} · ${timeOf(c.at)}</span>
            <span class="msg-text">${esc(c.text)}</span>
          </div>`).join('') : '<p class="muted small">Ainda não tem mensagens. Combinem as teorias aqui, sem contar as respostas.</p>'}
      </div>
      <form id="chat-form" class="chat-form">
        <input name="msg" id="chat-input" autocomplete="off" maxlength="300" placeholder="Escreva para ${esc(partnerOf(who))}…" value="${esc(st.chatDraft)}">
        <button class="icon-btn" type="submit" title="Enviar">${icon('send')}</button>
      </form>
    </section>`;
}

function callButtons() {
  return `
    <div class="call-row">
      <button class="btn" data-act="call-app">${icon('campaign')} Chamar no app</button>
      <button class="btn" data-act="call-whats">${icon('chat')} Chamar pelo WhatsApp</button>
    </div>`;
}

function dossierItem(d, isNew) {
  let art = '';
  if (d.scene) {
    art = sceneFigure(d.scene, d.title, d.caption);
  } else if (d.image) {
    art = `<img class="ill" data-act="zoom" data-src-img="${esc(d.image)}" data-title="${esc(d.title)}" src="${esc(d.image)}" alt="${esc(d.title)}">`;
  } else if (d.type === 'foto') {
    art = `<div class="photo-art">${icon('photo_camera')}<span>${esc(d.caption || '')}</span></div>`;
  }
  return `
    <article class="doc ${esc(d.type)}">
      <header>${icon(DOC_ICON[d.type] || 'folder')}<h4>${esc(d.title)}</h4></header>
      ${art}
      ${storyText(d.body, d.title)}
    </article>`;
}

function discoveriesPanel(c, upTo) {
  const list = c.rounds.filter((r) => r.number <= upTo && r.reveal);
  if (!list.length) return '';
  return `
    <section class="panel discoveries">
      <h3>${icon('lightbulb')} Descobertas</h3>
      ${list.map((r) => `<div class="disc"><span class="disc-n">${r.number}</span><div>${storyText(r.reveal, `Descoberta da rodada ${r.number}`)}</div></div>`).join('')}
    </section>`;
}

function suspectsPanel(c) {
  return `
    <section class="panel">
      <h3>${icon('group')} Suspeitos</h3>
      <div class="suspect-grid">
        ${c.suspects.map((s) => `
          <details class="suspect">
            <summary>
              <span class="avatar" style="--h:${hue(s.name)}">${initials(s.name)}</span>
              <span><strong>${esc(s.name)}</strong><br><span class="muted small">${esc(s.role)}</span></span>
            </summary>
            ${s.alibi ? `<div class="alibi"><span class="muted small">Álibi</span>${storyText(s.alibi, s.name)}</div>` : ''}
          </details>`).join('')}
      </div>
    </section>`;
}

function dangerPanel(m, c) {
  if (!m.killer) return '';
  const ks = killerState(m, c);
  const who = me();
  if (ks.dead[who]) return `<section class="panel danger-panel">${icon('skull')} Você morreu na rodada ${ks.dead[who]}.</section>`;
  return `
    <section class="panel danger-panel">
      <span>${icon('skull')} Perigo</span>
      <span class="dots">${'●'.repeat(ks.errors[who])}${'○'.repeat(ks.limit - ks.errors[who])}</span>
      <span class="muted small">${ks.limit - ks.errors[who]} erro(s) até o assassino chegar em você</span>
    </section>`;
}

// Chamar atenção: só a distância e depois de 5 minutos esperando o outro.
function nudgeButton(m, key, done) {
  if (!isRemote() || done) return '';
  const since = m.times?.[key]?.[me()];
  if (!since) return '';
  const waited = Date.now() - new Date(since).getTime();
  if (waited < NUDGE_AFTER) {
    clearTimeout(st.nudgeTimer);
    st.nudgeTimer = setTimeout(render, NUDGE_AFTER - waited + 500);
    return `<p class="muted small">${icon('timer')} Se ${esc(partnerOf(me()))} demorar mais de 5 minutos, você poderá chamar a atenção.</p>`;
  }
  return `<button class="btn danger big-btn nudge" data-act="nudge">⏰ Chamar a atenção de ${esc(partnerOf(me()))}</button>`;
}

const deathBox = (c, round) => `
  <div class="death">
    <p>${icon('skull')} <strong>O assassino pegou você na rodada ${round}.</strong></p>
    <p>${esc(c.killer?.deathText || 'Você chegou perto demais da verdade.')}</p>
    <p class="muted">Você ainda acompanha o caso, mas não responde mais.</p>
  </div>`;

const introDetails = (c) => `
  <details class="panel">
    <summary><strong>${icon('auto_stories')} Reler a introdução</strong></summary>
    <article class="doc depoimento intro">${storyText(c.intro?.text || c.synopsis, 'Introdução')}</article>
  </details>`;

/* ---------- telas ---------- */

function renderLogin() {
  // Se a tela de PIN já está aberta, só atualiza o erro: redesenhar tiraria o foco e fecharia o teclado.
  const form = document.getElementById('login-form');
  if (form) {
    form.querySelector('.error').textContent = st.error || '';
    return;
  }
  const tape = ' CENA DO CRIME · NÃO ULTRAPASSE ·'.repeat(6);
  app.innerHTML = `
    <section class="hero">
      <div class="tape-strip t1" aria-hidden="true">${tape}</div>
      <div class="tape-strip t2" aria-hidden="true">${tape}</div>
      <div class="hero-mark">${brandLogo('xl')}</div>
      <p class="hero-tag">${TAGLINES[Math.floor(Math.random() * TAGLINES.length)]}</p>
      <form id="login-form" class="access-card">
        <p class="access-head">${icon('fingerprint')} Acesso restrito a investigadores</p>
        <label class="field"><span>Código de acesso</span>
          <input name="pin" type="password" autocomplete="off" enterkeyhint="go" placeholder="••••••" required>
        </label>
        <button class="btn primary big-btn" type="submit">${icon('lock_open')} Abrir o dossiê</button>
        <p class="error">${esc(st.error)}</p>
      </form>
    </section>`;
}

function renderPlayer() {
  app.innerHTML = `
    <section class="hero hero-sm">
      <div class="hero-mark">${brandLogo('lg')}</div>
      <h1 class="hero-title">Identifique-se, detetive.</h1>
      <p class="muted">Fica salvo neste aparelho. Dá para trocar nas configurações.</p>
      <div class="players">
        ${PLAYERS.map((p) => `<button class="player badge-card" data-player="${p}"><span class="avatar" style="--h:${hue(p)}">${initials(p)}</span><span><small>Detetive</small><br>${p}</span></button>`).join('')}
      </div>
    </section>`;
}

function toggleRow(key, title, desc) {
  return `
    <label class="toggle">
      <input type="checkbox" data-setting="${key}" ${settings[key] ? 'checked' : ''}>
      <span><strong>${title}</strong><br><span class="muted">${desc}</span></span>
    </label>`;
}

function renderSettings() {
  app.innerHTML = `
    <section class="panel">
      <h2>${icon('settings')} Configurações</h2>
      <h3>Jogador neste aparelho</h3>
      <div class="players">
        ${PLAYERS.map((p) => `<button class="player ${p === player ? 'on' : ''}" data-player="${p}">${p}</button>`).join('')}
      </div>
    </section>
    <section class="panel">
      <h3>Modo de jogo</h3>
      <div class="chips">
        <button class="chip ${settings.playMode === 'together' ? 'on' : ''}" data-act="set-mode" data-mode="together">${icon('wine_bar')} Jogando juntinhos</button>
        <button class="chip ${settings.playMode === 'remote' ? 'on' : ''}" data-act="set-mode" data-mode="remote">${icon('wifi')} Jogar a distância</button>
      </div>
    </section>
    <section class="panel">
      ${toggleRow('notify', 'Notificações', 'Avisa quando o outro responder, mandar mensagem ou chamar você, com o app aberto ou em segundo plano.')}
      ${toggleRow('sound', 'Som do app', 'Toca um aviso curto quando algo acontece na partida.')}
      ${toggleRow('test', 'Modo teste', 'Para testar sozinha: você responde pelos dois jogadores, numa partida separada da partida real.')}
      <button class="btn" data-act="clear-test">${icon('delete_sweep')} Apagar registros do modo teste</button>
      <p class="muted small">Apaga a partida de teste, o histórico de teste e o caderno de teste deste aparelho. A partida real não é tocada.</p>
    </section>
    <section class="panel">
      <button class="btn danger" data-act="lock">${icon('lock')} Bloquear o app</button>
    </section>`;
}

function renderPick() {
  const played = new Set(st.history.map((h) => h.caseId));
  const sections = LEVELS.map((l) => {
    // Do caso mais curto ao mais longo; empate mantém a ordem do index.
    const list = st.registry.filter((c) => (c.level || 'easy') === l.id)
      .map((c, i) => [c, i]).sort((a, b) => ((a[0].rounds ?? 99) - (b[0].rounds ?? 99)) || a[1] - b[1]).map(([c]) => c);
    const open = st.openLevel === l.id;
    return `
      <section class="panel level ${open ? 'open' : ''}">
        <button class="level-head" data-act="toggle-level" data-level="${l.id}">
          ${levelChip(l.id)} <span class="muted small">${l.min} a ${l.max} rodadas · ${list.length} casos</span>
          ${icon(open ? 'expand_less' : 'expand_more')}
        </button>
        ${!open ? '' : list.length
          ? `<ul class="case-list">${list.map((c) => `
              <li><button class="case ${played.has(c.id) ? 'played' : ''}" data-case="${esc(c.id)}">
                <span class="case-icon">${icon(played.has(c.id) ? 'task_alt' : 'folder_special')}</span>
                <span><strong>${esc(c.title)}</strong><br>
                <span class="muted small">${c.rounds ?? '?'} rodadas${played.has(c.id) ? ' · já jogado' : ''}</span></span>
              </button></li>`).join('')}</ul>`
          : '<p class="muted">Nenhum caso neste nível ainda.</p>'}
      </section>`;
  }).join('');

  app.innerHTML = `
    ${testBar()}
    <section class="panel">
      <h2>${icon('folder_open')} Casos</h2>
      <p class="muted">Escolha um caso para começar.${st.match ? ' Começar outro caso substitui a partida atual.' : ''}</p>
      ${st.match ? `
        <button class="btn primary" data-act="continue">${icon('play_arrow')} Voltar para a partida atual</button>
        <button class="btn danger" data-act="restart">${icon('restart_alt')} Reiniciar esta história</button>
        <button class="btn" data-act="end-match">${icon('folder_off')} Encerrar partida atual</button>` : ''}
      ${isRemote() ? callButtons() : ''}
    </section>
    <p class="muted small mode-line">Modo: <strong>${isRemote() ? 'Jogar a distância' : 'Jogando juntinhos'}</strong> · <button class="link" data-go="mode">trocar</button></p>
    <p class="muted small">Toque num nível para ver os casos.</p>
    ${sections}
    <section class="panel">
      <h3>${icon('auto_stories')} Gerar uma história extra</h3>
      <p class="muted">Escolha o nível. O botão copia o pedido e abre a thread Histórias: lá, é só colar e enviar.</p>
      <div class="chips">
        ${LEVELS.map((l) => `<button class="chip ${st.storyLevel === l.id ? 'on' : ''}" data-act="story-level" data-level="${l.id}">${l.name}</button>`).join('')}
      </div>
      <button class="btn danger" data-act="gen-story">${icon('auto_awesome')} Gerar história ${levelOf(st.storyLevel).name}</button>
    </section>`;
}

function renderMode() {
  const mode = settings.playMode;
  const card = (id, ic, title, desc) => `
    <button class="mode-card ${mode === id ? 'on' : ''}" data-act="mode" data-mode="${id}">
      <span class="mode-icon">${icon(ic)}</span>
      <strong>${title}</strong>
      <span class="muted small">${desc}</span>
    </button>`;
  app.innerHTML = `
    ${testBar()}
    <section class="panel mode-hero">
      <span class="case-no">Arquivo aberto · ${new Date().toLocaleDateString('pt-BR')}</span>
      <p class="q-label">Centro de Investigação · Dupla de Matar 🔪</p>
      <h2>Agente ${esc(player)}, tem um caso esperando por vocês.</h2>
      <p class="muted small">Seu parceiro de crime (digo, de investigação) já foi avisado.</p>
      <p class="hero-tag left">${TAGLINES[Math.floor(Math.random() * TAGLINES.length)]}</p>
      <p class="muted">Como vai ser a investigação de hoje?</p>
      <div class="mode-grid">
        ${card('together', 'wine_bar', 'Jogando juntinhos', 'Na mesma sala, um celular cada. As teorias são discutidas ao vivo.')}
        ${card('remote', 'radio', 'Jogar a distância', 'Cada um no seu esconderijo: conversa no app, emojis e chamar o parceiro.')}
      </div>
      ${st.match && mode ? `<button class="btn primary big-btn" data-act="continue">${icon('play_arrow')} Voltar para a partida atual</button>` : ''}
    </section>
    <section class="panel">
      <button class="btn" data-go="settings">${icon('settings')} Configurações</button>
    </section>`;
}

function renderSetup() {
  const c = st.registry.find((x) => x.id === st.pendingCase);
  if (!c) return go('pick');
  const l = levelOf(c.level);
  app.innerHTML = `
    ${testBar()}
    <section class="panel case-cover">
      <span class="tape"></span>
      <p class="muted small">ARQUIVO CONFIDENCIAL</p>
      <h2>${esc(c.title)}</h2>
      <p>${levelChip(l.id)} · ${c.rounds} rodadas</p>
      <label class="toggle">
        <input type="checkbox" id="killer-toggle">
        <span><strong>${icon('skull')} Modo assassino</strong><br>
        <span class="muted">Cada resposta errada aumenta o seu perigo. Com ${l.lives} erros, o assassino pega você. Se pegar os dois, ele vence.</span></span>
      </label>
      <button class="btn primary" data-act="start">${icon('play_arrow')} Abrir o caso</button>
      <button class="btn" data-go="pick">Voltar</button>
    </section>`;
}

function renderIntro() {
  const c = st.caseData, m = st.match, who = me();
  const ans = (m.answers || {})[0] || {};
  const bothDone = PLAYERS.every((p) => ans[p]);
  app.innerHTML = `
    ${caseHeader(c)}
    ${partnerStatus(m, c, 0)}
    <section class="panel">
      <h2>${icon('auto_stories')} Introdução</h2>
      ${c.intro?.scene ? sceneFigure(c.intro.scene, 'Introdução') : ''}
      <article class="doc depoimento intro">${storyText(c.intro?.text || c.synopsis, 'Introdução')}</article>
      <p class="muted hint">${icon('touch_app')} Toque numa frase para anotar no seu caderno.</p>
      ${ans[who]
        ? `<p class="status">${icon('check_circle')} Você leu.${bothDone ? '' : ' Aguardando o outro jogador…'}</p>${nudgeButton(m, '0', bothDone)}`
        : `<button class="btn primary" data-act="ack-intro">${icon('check')} Li a introdução</button>`}
      ${bothDone ? `<button class="btn primary big-btn" data-act="next-round">${icon('play_arrow')} Começar a rodada 1</button>` : ''}
    </section>
    ${reactionsBar()}
    ${chatPanel(m)}
    ${notebookPanel()}`;
}

function renderRound() {
  const m = st.match, c = st.caseData, r = m.round, who = me();
  const rd = c.rounds.find((x) => x.number === r);
  const ans = (m.answers || {})[r] || {};
  const ks = killerState(m, c);
  const alive = PLAYERS.filter((p) => !ks.dead[p]);
  const allDone = alive.every((p) => ans[p]);
  const newIds = new Set(rd.clues || []);
  const olderIds = new Set(c.rounds.filter((x) => x.number < r).flatMap((x) => x.clues || []));
  const newClues = c.dossier.filter((d) => newIds.has(d.id));
  const oldClues = c.dossier.filter((d) => olderIds.has(d.id) && !newIds.has(d.id));
  const q = rd.question;
  const canAnswer = !ks.dead[who] && !ans[who];

  let action;
  if (ks.dead[who]) {
    action = deathBox(c, ks.dead[who]);
  } else if (ans[who]) {
    action = `<div class="sealed"><span class="seal-stamp">RESPONDIDO</span><p class="status">${icon('check_circle')} Sua resposta foi enviada.${allDone ? '' : ' Aguardando o outro jogador…'}</p>${nudgeButton(m, String(r), allDone)}</div>`;
  } else {
    const draft = st.draft?.round === r ? st.draft.value : null;
    action = `
      <form id="round-form">
        ${q.options.map((o) => `
          <label class="option"><input type="radio" name="choice" value="${esc(o)}" ${o === draft ? 'checked' : ''} required><span>${esc(o)}</span></label>`).join('')}
        <button class="btn primary big-btn" type="submit">${icon('lock')} Já sei minha resposta</button>
      </form>`;
  }

  const after = allDone
    ? `${rd.reveal ? `<div class="reveal-box"><p class="reveal-title">${icon('lightbulb')} Descoberta da rodada ${r}</p>${storyText(rd.reveal, `Descoberta da rodada ${r}`)}</div>` : ''}
       <button class="btn primary big-btn" data-act="next-round">${icon('arrow_forward')} ${r < c.rounds.length ? 'Próxima rodada' : 'Ir para a acusação final'}</button>`
    : '';

  app.innerHTML = `
    ${caseHeader(c)}
    ${partnerStatus(m, c, r)}
    ${dangerPanel(m, c)}
    <section class="panel round-title">
      <h2>${icon('search')} Rodada ${r} de ${c.rounds.length}</h2>
      <p class="muted small">Leiam as pistas, discutam e respondam lá embaixo. Toque numa frase para anotar no caderno.</p>
    </section>
    <section class="panel">
      <h3>${icon('folder_open')} Pistas desta rodada</h3>
      <div class="dossier">${newClues.map((d) => dossierItem(d, true)).join('') || '<p class="muted">Nenhuma pista nova nesta rodada.</p>'}</div>
    </section>
    ${c.intro?.scene ? `
      <details class="panel scene-panel">
        <summary><strong>${icon('map')} Mapa da cena do crime</strong></summary>
        ${sceneFigure(c.intro.scene, 'Introdução')}
      </details>` : ''}
    ${oldClues.length ? `
      <details class="panel">
        <summary><strong>${icon('inventory_2')} Pistas anteriores (${oldClues.length})</strong></summary>
        <div class="dossier">${oldClues.map((d) => dossierItem(d, false)).join('')}</div>
      </details>` : ''}
    ${discoveriesPanel(c, r - 1)}
    ${suspectsPanel(c)}
    ${introDetails(c)}
    ${notebookPanel()}
    ${reactionsBar()}
    ${chatPanel(m)}
    <section class="panel question" id="pergunta">
      <p class="q-label">Pergunta da rodada ${r}</p>
      <h3>${esc(q.text)}</h3>
      ${action}
      ${after}
    </section>
    ${canAnswer ? `<button class="fab fab-icon" data-act="to-question" title="Responder" aria-label="Responder">${icon('gavel')}</button>` : ''}`;
}

function renderFinal() {
  const c = st.caseData, m = st.match, who = me();
  const ks = killerState(m, c);
  let body;
  if (ks.dead[who]) {
    body = `${deathBox(c, ks.dead[who])}<p class="status">Aguardando a acusação de quem sobreviveu…</p>`;
  } else if ((m.finals || {})[who]) {
    body = `<div class="sealed"><span class="seal-stamp">RESPONDIDO</span><p class="status">${icon('check_circle')} Sua acusação foi enviada. Aguardando o outro jogador…</p>${nudgeButton(m, 'final', false)}</div>`;
  } else {
    const fields = [
      { key: 'culprit', label: 'Culpado', opts: c.suspects.map((s) => ({ value: s.id, label: s.name })) },
      { key: 'motive', label: 'Motivo', opts: c.options.motives.map((v) => ({ value: v, label: v })) },
      { key: 'weapon', label: 'Arma', opts: c.options.weapons.map((v) => ({ value: v, label: v })) },
      { key: 'location', label: 'Local', opts: c.options.locations.map((v) => ({ value: v, label: v })) },
    ];
    body = `
      <p class="muted">Cada um responde sem contar ao outro. A solução só aparece quando os dois tiverem respondido.</p>
      <form id="final-form">
        ${fields.map((f) => `
          <label class="field"><span>${esc(f.label)}</span>
            <select name="${f.key}" required>
              <option value="">Escolha…</option>
              ${f.opts.map((o) => `<option value="${esc(o.value)}" ${st.finalDraft[f.key] === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
            </select>
          </label>`).join('')}
        <button class="btn primary big-btn" type="submit">${icon('gavel')} Confirmar acusação</button>
      </form>`;
  }
  app.innerHTML = `
    ${caseHeader(c)}
    ${partnerStatus(m, c, -1)}
    ${dangerPanel(m, c)}
    ${c.intro?.scene ? `
      <details class="panel scene-panel">
        <summary><strong>${icon('map')} Mapa da cena do crime</strong></summary>
        ${sceneFigure(c.intro.scene, 'Introdução')}
      </details>` : ''}
    ${discoveriesPanel(c, c.rounds.length)}
    ${suspectsPanel(c)}
    ${notebookPanel()}
    ${reactionsBar()}
    ${chatPanel(m)}
    <section class="panel question">
      <p class="q-label">Acusação final</p>
      <h2>${icon('gavel')} Quem fez, por quê, como e onde?</h2>
      ${body}
    </section>`;
}

function accusationView(c, m, p, deadRound) {
  const f = (m.finals || {})[p];
  if (!f) {
    return `<div class="acc"><h4>${esc(p)}</h4><p class="muted">${deadRound ? `${icon('skull')} Morto na rodada ${deadRound}, sem acusação.` : 'Não respondeu.'}</p></div>`;
  }
  const row = (label, value, ok) => `<li class="${ok ? 'ok' : 'bad'}">${icon(ok ? 'check' : 'close')} ${esc(label)}: ${esc(value)}</li>`;
  return `
    <div class="acc"><h4>${esc(p)}</h4><ul>
      ${row('Culpado', suspectName(c, f.culprit), f.culprit === c.solution.culprit)}
      ${row('Motivo', f.motive, f.motive === c.solution.motive)}
      ${row('Arma', f.weapon, f.weapon === c.solution.weapon)}
      ${row('Local', f.location, f.location === c.solution.location)}
    </ul></div>`;
}

function renderResult() {
  const c = st.caseData, m = st.match, s = c.solution;
  const ks = killerState(m, c);
  const alive = PLAYERS.filter((p) => !ks.dead[p]);
  const killerWon = m.killer && !alive.length;
  if (!m.archived) archiveIfNeeded().catch(() => {});
  const rows = PLAYERS.map((p) => ({ p, ...scoreOf(c, m, p) })).sort((a, b) => b.total - a.total);
  const tie = rows[0].total === rows[1].total;
  const verdict = killerWon ? 'Ninguém venceu: o assassino pegou os dois.' : tie ? 'Empate!' : `${rows[0].p} venceu!`;

  app.innerHTML = `
    ${caseHeader(c)}
    ${killerWon ? `<section class="panel death">${icon('skull')} <strong>O assassino venceu.</strong> Os dois foram pegos antes de fechar o caso.</section>` : ''}
    <section class="panel verdict">
      <p class="q-label">Veredito</p>
      <h2>${esc(verdict)}</h2>
      <ol class="scoreboard">
        ${rows.map((r, i) => `<li class="${i === 0 && !tie && !killerWon ? 'winner' : ''}"><span><span class="avatar" style="--h:${hue(r.p)}">${initials(r.p)}</span> ${esc(r.p)}${ks.dead[r.p] ? ` ${icon('skull')}` : ''} <span class="muted small">(${r.rounds} acertos nas rodadas)</span></span><strong>${r.total} pts</strong></li>`).join('')}
      </ol>
    </section>
    <section class="panel reveal">
      <h2>${icon('verified')} A verdade</h2>
      <dl>
        <dt>Culpado</dt><dd>${esc(suspectName(c, s.culprit))}</dd>
        <dt>Motivo</dt><dd>${esc(s.motive)}</dd>
        <dt>Arma</dt><dd>${esc(s.weapon)}</dd>
        <dt>Local</dt><dd>${esc(s.location)}</dd>
      </dl>
      ${s.explanation ? storyText(s.explanation, 'Solução') : ''}
    </section>
    <section class="panel">
      <h3>Acusações</h3>
      ${PLAYERS.map((p) => accusationView(c, m, p, ks.dead[p])).join('')}
    </section>
    ${discoveriesPanel(c, c.rounds.length)}
    ${reactionsBar()}
    ${chatPanel(m)}
    <section class="panel">
      <button class="btn primary" data-go="pick">${icon('add')} Nova partida</button>
      <button class="btn" data-go="history">${icon('history')} Ver histórico</button>
    </section>`;
}

function renderHistory() {
  const items = st.history;
  app.innerHTML = `
    ${testBar()}
    <section class="panel">
      <h2>${icon('history')} Casos finalizados</h2>
      ${items.length ? items.map((h) => {
        const ps = PLAYERS.map((p) => ({ p, v: h.scores?.[p] ?? 0 })).sort((a, b) => b.v - a.v);
        const dead = h.dead || [];
        const killerWon = h.killer && dead.length === PLAYERS.length;
        const verdict = killerWon ? 'O assassino venceu' : ps[0].v === ps[1].v ? 'Empate' : `${ps[0].p} venceu`;
        return `
          <article class="hist">
            <strong>${esc(h.title)}</strong>
            <span class="muted small">${new Date(h.finishedAt).toLocaleDateString('pt-BR')} · ${levelOf(h.level).name} · ${h.rounds} rodadas${h.killer ? ' · assassino' : ''}${h.remote ? ' · a distância' : ''}</span>
            <div>${ps.map((x) => `${esc(x.p)}: ${x.v} pts${dead.includes(x.p) ? ` ${icon('skull')}` : ''}`).join(' · ')}</div>
            <div class="status ok">${icon('emoji_events')} ${esc(verdict)}</div>
          </article>`;
      }).join('') : '<p class="muted">Nenhum caso finalizado ainda.</p>'}
    </section>`;
}

async function render() {
  document.body.classList.toggle('is-gate', !unlocked || !player);
  const navItems = [['mode', 'home', 'Início'], ['pick', 'folder_open', 'Casos'], ['history', 'history', 'Histórico'], ['settings', 'settings', 'Configurações']];
  nav.innerHTML = unlocked && player
    ? navItems.map(([v, i, t]) => `<button class="icon-btn ${st.view === v ? 'on' : ''}" data-go="${v}" title="${t}" aria-label="${t}">${icon(i)}</button>`).join('')
    : '';
  if (!unlocked) return renderLogin();
  if (!player) return renderPlayer();
  if (st.view === 'settings') return renderSettings();
  if (st.view === 'history') return renderHistory();
  if (st.view === 'setup') return renderSetup();
  if (st.view === 'mode' || !settings.playMode) return renderMode();
  if (!st.match || st.view === 'pick') return renderPick();
  try {
    await ensureCase();
  } catch (e) {
    app.innerHTML = `${errorBox(e.message)}<button class="btn" data-go="pick">Ver casos</button>`;
    return;
  }
  const stage = stageOf();
  if (stage === 'intro') renderIntro();
  else if (stage === 'rounds') renderRound();
  else if (stage === 'final') renderFinal();
  else renderResult();
  afterRender();
}

// Mantém a conversa rolada até o fim e o foco na caixa de texto.
function afterRender() {
  const list = document.getElementById('chat-list');
  if (list) list.scrollTop = list.scrollHeight;
  if (st.chatFocus) {
    const input = document.getElementById('chat-input');
    if (input) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }
}

async function boot() {
  if (unlocked && !st.synced) {
    try {
      await startSync();
    } catch (e) {
      app.innerHTML = errorBox(`Não consegui conectar à partida: ${e.message}`);
      return;
    }
  }
  return render();
}

/* ---------- ações ---------- */

async function startMatch(caseId, opts) {
  const m = st.match;
  const finished = m && st.caseData?.id === m.caseId && stageOf() === 'result';
  if (m && !finished && !confirm('Começar este caso substitui a partida atual. Continuar?')) return;
  st.match = newMatch(caseId, opts);
  st.draft = null;
  st.finalDraft = {};
  st.view = 'game';
  history.pushState({ view: 'game' }, '');
  window.scrollTo(0, 0);
  await saveWhole();
}

// Fecha a partida em andamento sem guardar no histórico (some o "Voltar para a partida atual").
async function endMatch() {
  if (!st.match) return;
  if (!confirm('Encerrar a partida atual? Ela é apagada para os dois e não vai para o histórico.')) return;
  await st.backend.remove(matchDocId());
  st.match = null;
  st.caseData = null;
  st.draft = null;
  st.finalDraft = {};
  toast('Partida encerrada.');
  render();
}

async function restartMatch() {
  if (!st.match) return;
  if (!confirm('Reiniciar esta história apaga as respostas dos dois e volta para a introdução. Continuar?')) return;
  st.match = { ...newMatch(st.match.caseId, st.match), restarts: (st.match.restarts || 0) + 1 };
  st.draft = null;
  st.finalDraft = {};
  st.view = 'game';
  history.pushState({ view: 'game' }, '');
  await saveWhole();
}

async function nextRound() {
  const m = st.match, c = st.caseData;
  const ans = (m.answers || {})[m.round] || {};
  const alive = m.round === 0 ? PLAYERS : aliveOf(m, c);
  if (!alive.every((p) => ans[p])) return toast('Os dois precisam responder antes.');
  st.draft = null;
  window.scrollTo(0, 0);
  beep(520, 0.3);
  await patch({ round: m.round + 1 });
}

async function ackIntro() {
  await patch({ [`answers.0.${me()}`]: 'ok', [`times.0.${me()}`]: new Date().toISOString() });
}

async function answerRound(form) {
  const choice = new FormData(form).get('choice');
  if (!choice) return;
  const m = st.match, who = me();
  if (killerState(m, st.caseData).dead[who]) return render();
  if (m.answers?.[m.round]?.[who]) return render();
  st.draft = null;
  beep(300, 0.25);
  await patch({ [`answers.${m.round}.${who}`]: choice, [`times.${m.round}.${who}`]: new Date().toISOString() });
}

async function answerFinal(form) {
  const fd = new FormData(form);
  const vals = Object.fromEntries(FINAL_KEYS.map((k) => [k, fd.get(k)]));
  if (Object.values(vals).some((v) => !v)) return toast('Preencha todos os campos.');
  st.finalDraft = {};
  beep(300, 0.25);
  await patch({ [`finals.${me()}`]: vals, [`times.final.${me()}`]: new Date().toISOString() });
}

async function sendChat(form) {
  const text = String(new FormData(form).get('msg') || '').trim();
  if (!text || !st.match) return;
  st.chatDraft = '';
  st.chatFocus = true;
  await patch({}, { chat: { from: me(), text: text.slice(0, 300), at: new Date().toISOString() } });
}

async function sendPing(emoji) {
  if (!st.match) return toast('Comece uma partida para chamar o outro jogador.');
  if (emoji !== '📣') floatEmoji(emoji);
  await patch({}, { pings: { from: me(), emoji, at: new Date().toISOString() } });
  if (emoji === '📣') toast(`Chamado enviado para ${partnerOf(me())}.`);
}

function callWhatsApp() {
  const text = `${me()} está te chamando para investigar um caso no Mysteries - SS 🔎🍷 ${APP_URL}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

function storyPrompt(levelId) {
  const l = levelOf(levelId);
  return `Gerar uma nova história de nível ${l.name} (${l.min} a ${l.max} rodadas) para o Mysteries - SS, seguindo docs/case-schema.md (versão 4): introdução detalhada, uma descoberta por rodada, mapa da cena (scene) e pegadinhas de acordo com o nível. Salvar em cases/ e atualizar cases/index.json.`;
}

async function genStory() {
  const text = storyPrompt(st.storyLevel);
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch { /* sem área de transferência */ }
  if (config.storiesUrl) window.open(config.storiesUrl, '_blank', 'noopener');
  toast(copied ? 'Pedido copiado. Cole na thread Histórias e envie.' : text);
}

async function doLogin(form) {
  const ok = await checkPin(new FormData(form).get('pin') || '');
  if (!ok) {
    await new Promise((r) => setTimeout(r, 800));
    st.error = 'PIN incorreto.';
    form.elements.pin.value = '';
    return render();
  }
  unlocked = true;
  st.error = '';
  localStorage.setItem(KEYS.unlocked, String(Date.now()));
  return boot();
}

// Apaga tudo o que foi feito no modo teste (no Firebase e neste aparelho).
async function clearTestData() {
  if (!confirm('Apagar a partida de teste, o histórico de teste e o caderno de teste? A partida real continua como está.')) return;
  const backend = st.backend || (config.firebase?.apiKey ? await firestoreBackend() : localBackend());
  try {
    await backend.remove(`${config.matchId}-teste`);
    await backend.remove('historico-teste');
  } catch (e) {
    toast(`Não consegui apagar: ${e.message}`);
    return;
  }
  Object.keys(localStorage).filter((k) => k.startsWith('mystress.trechos-teste.')).forEach((k) => localStorage.removeItem(k));
  if (settings.test) {
    st.match = null;
    st.caseData = null;
    st.history = [];
    st.actingAs = null;
  }
  toast('Registros do modo teste apagados.');
  render();
}

async function handleSetting(key, on) {
  settings[key] = on;
  saveSettings();
  if (key === 'sound' && on) beep();
  if (key === 'notify' && on) {
    if (!('Notification' in window)) {
      settings.notify = false;
      saveSettings();
      toast('Este navegador não oferece notificações.');
    } else {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        settings.notify = false;
        saveSettings();
        toast('As notificações foram bloqueadas no navegador.');
      } else {
        toast('Notificações ligadas.');
      }
    }
  }
  if (key === 'test') {
    st.actingAs = null;
    st.synced = false;
    await startSync();
    toast(on ? 'Modo teste ligado: partida separada da real.' : 'Modo teste desligado: de volta à partida real.');
  }
  render();
}

async function onClick(e) {
  const el = e.target.closest('[data-act],[data-player],[data-case],[data-go]');
  if (!el) return;
  if (el.dataset.go) return go(el.dataset.go);
  if (el.dataset.player) {
    player = el.dataset.player;
    localStorage.setItem(KEYS.player, player);
    st.draft = null;
    return render();
  }
  if (el.dataset.case) {
    st.pendingCase = el.dataset.case;
    return go('setup');
  }
  switch (el.dataset.act) {
    case 'continue': return go('game');
    case 'mode':
      settings.playMode = el.dataset.mode;
      saveSettings();
      return go(st.match ? 'game' : 'pick');
    case 'set-mode':
      settings.playMode = el.dataset.mode;
      saveSettings();
      toast(isRemote() ? 'Modo: jogar a distância.' : 'Modo: jogando juntinhos.');
      return render();
    case 'toggle-level':
      st.openLevel = st.openLevel === el.dataset.level ? null : el.dataset.level;
      return render();
    case 'nudge': {
      if (Date.now() - st.lastNudge < 60000) return toast('Espere um minuto antes de chamar de novo.');
      st.lastNudge = Date.now();
      await sendPing('⏰');
      return toast(`Chamada de atenção enviada para ${partnerOf(me())}. ⏰`);
    }
    case 'restart': return restartMatch();
    case 'end-match': return endMatch();
    case 'start':
      return startMatch(st.pendingCase, {
        killer: document.getElementById('killer-toggle')?.checked,
        remote: isRemote(),
      });
    case 'next-round': return nextRound();
    case 'ack-intro': return ackIntro();
    case 'note': {
      const added = toggleNote(el.dataset.text, el.dataset.from);
      el.classList.toggle('noted', added);
      if (added) { el.classList.add('pop'); beep(990, 0.15); toast('Anotado no caderno.'); }
      // redesenha só o caderno, para não perder a posição da tela
      document.querySelectorAll('.notebook').forEach((n) => { n.outerHTML = notebookPanel(); });
      return;
    }
    case 'del-note': {
      const list = getNotes();
      list.splice(Number(el.dataset.i), 1);
      saveNotes(list);
      return render();
    }
    case 'zoom': openViewer(el.dataset.srcImg, el.dataset.title); return;
    case 'zoom-scene': {
      const scene = findScene(el.dataset.sceneOf);
      if (scene) openViewer(sceneDataUrl(scene, el.dataset.sceneOf), el.dataset.sceneOf);
      return;
    }
    case 'to-question':
      document.getElementById('pergunta')?.scrollIntoView({ behavior: 'smooth' });
      return;
    case 'react': return sendPing(el.dataset.emoji);
    case 'call-app': return sendPing('📣');
    case 'call-whats': return callWhatsApp();
    case 'story-level':
      st.storyLevel = el.dataset.level;
      return render();
    case 'gen-story': return genStory();
    case 'act-as':
      st.actingAs = el.dataset.who;
      st.draft = null;
      st.finalDraft = {};
      return render();
    case 'clear-test':
      return clearTestData();
    case 'lock':
      localStorage.removeItem(KEYS.unlocked);
      localStorage.removeItem(KEYS.player);
      unlocked = false;
      player = null;
      st.view = 'game';
      return render();
  }
}

function onSubmit(e) {
  const form = e.target;
  if (!(form instanceof HTMLFormElement)) return;
  e.preventDefault();
  switch (form.id) {
    case 'login-form': return doLogin(form);
    case 'round-form': return answerRound(form);
    case 'final-form': return answerFinal(form);
    case 'chat-form': return sendChat(form);
  }
}

// Guarda escolhas e textos enquanto a tela é redesenhada por uma atualização do outro jogador.
function onChange(e) {
  const t = e.target;
  if (t.dataset?.setting) return handleSetting(t.dataset.setting, t.checked);
  if (t.name === 'choice') st.draft = { round: st.match?.round, value: t.value };
  if (t.form?.id === 'final-form') st.finalDraft = { ...st.finalDraft, [t.name]: t.value };
}

document.addEventListener('click', onClick);
// Toque longo numa frase também anota (no lugar do menu de copiar do navegador).
document.addEventListener('contextmenu', (e) => {
  const sent = e.target.closest?.('.sent');
  if (!sent) return;
  e.preventDefault();
  sent.click();
});
document.addEventListener('submit', onSubmit);
document.addEventListener('change', onChange);
document.addEventListener('input', (e) => { if (e.target.id === 'chat-input') st.chatDraft = e.target.value; });
document.addEventListener('focusin', (e) => { if (e.target.id === 'chat-input') st.chatFocus = true; });
document.addEventListener('focusout', (e) => { if (e.target.id === 'chat-input') setTimeout(() => { if (document.activeElement?.id !== 'chat-input') st.chatFocus = false; }, 0); });

// App que ficou aberto em segundo plano: ao voltar depois de 12h, pede o PIN de novo.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && unlocked && !loginValid()) {
    unlocked = false;
    render();
  }
});

boot().finally(() => window.fecharAbertura?.());
