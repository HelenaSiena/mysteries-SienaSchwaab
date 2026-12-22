import config from './config.js';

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
// Pontos: a investigação vale até 100, divididos entre as etapas; a conclusão vale até 100.
const RULES = { invest: 100, culprit: 40, motive: 20, weapon: 20, location: 20 };
const MATCH_VERSION = 5;
const DEBATE_MS = 10 * 60 * 1000;
// Etapas apontando um inocente até o assassino pegar o jogador.
const killerLimit = (rounds) => Math.max(2, Math.ceil(rounds * 0.6));
const PHASES = {
  descoberta: 'Descoberta do crime', cena: 'Perícia na cena', testemunhas: 'Testemunhas', laboratorio: 'Laboratório',
  interrogatorio: 'Interrogatório', rastreamento: 'Rastreamento', reviravolta: 'Reviravolta', reconstituicao: 'Reconstituição',
};
const LEVELS = [
  { id: 'easy', name: 'Easy', min: 3, max: 7 },
  { id: 'medium', name: 'Medium', min: 8, max: 15 },
  { id: 'hard', name: 'Hard', min: 16, max: 20 },
  { id: 'heavy-hard', name: 'Heavy Hard', min: 21, max: 25 },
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
  invite: null,
  photos: {},
  seq: 0,
  pending: 0,
  settling: false,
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
  if (!m) return;
  const other = partnerOf(me());
  if (m.createdAt !== old?.createdAt) {
    if (m.updated === st.myLastUpdate) return;
    // Partida nova: os dois celulares abrem o mesmo caso.
    st.draft = null;
    st.finalDraft = {};
    if (unlocked && player && settings.playMode) st.view = 'game';
    return alertUser(`O caso “${st.registry.find((c) => c.id === m.caseId)?.title || 'novo'}” começou para os dois.`);
  }
  const newPings = (m.pings || []).slice((old.pings || []).length).filter((p) => p.from !== me());
  newPings.forEach((p) => {
    if (p.emoji === '📣') alertUser(callPhrase(p.from, st.registry.find((c) => c.id === m.caseId)?.title || 'em aberto'));
    else if (p.emoji === '⏰') { alertUser(`${p.from} está esperando você responder há mais de 5 minutos! ⏰`); navigator.vibrate?.([300, 150, 300, 150, 300]); floatEmoji('⏰'); }
    else { floatEmoji(p.emoji); beep(880, 0.2); }
  });
  const newChat = (m.chat || []).slice((old.chat || []).length).filter((c) => c.from !== me());
  if (newChat.length) alertUser(`${newChat[newChat.length - 1].from}: ${newChat[newChat.length - 1].text}`);
  if (settings.test) return;
  const total = st.caseData?.id === m.caseId ? st.caseData.rounds.length : Infinity;
  if (m.closed && !old.closed) { window.scrollTo(0, 0); return alertUser('O veredito está aberto.'); }
  if (m.round > old.round) {
    window.scrollTo(0, 0);
    return alertUser(m.round > total ? 'Debate final: vocês têm 10 minutos.' : `Etapa ${m.round} liberada.`);
  }
  if (m.debateDone && !old.debateDone) { window.scrollTo(0, 0); return alertUser('Debate encerrado. Hora de fechar o caso.'); }
  const key = m.round > total ? (debateOver(m) ? 'final' : 'debate') : m.round;
  if (m.ready?.[key]?.[other] && !old.ready?.[key]?.[other]) return alertUser(`${other} quer avançar. Confirme no app.`);
  const has = (x) => (key === 'final' ? x.finals?.[other] : x.answers?.[key]?.[other]);
  if (has(m) && !has(old)) return alertUser(m.round === 0 ? `${other} leu a introdução.` : `${other} já respondeu.`);
  if (!has(m) && has(old)) return alertUser(`${other} está corrigindo a resposta.`);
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
    async fresh(id) { return read(id); },
    async transact(id, fn) {
      const doc = read(id);
      const fields = fn(doc);
      if (!fields) return doc;
      Object.entries(fields).forEach(([k, v]) => setPath(doc, k, v));
      localStorage.setItem(key(id), JSON.stringify(doc));
      return doc;
    },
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
    async fresh(id) {
      const snap = await fs.getDocFromServer(ref(id));
      return snap.exists() ? snap.data() : null;
    },
    transact: (id, fn) => fs.runTransaction(db, async (t) => {
      const snap = await t.get(ref(id));
      const doc = snap.exists() ? snap.data() : null;
      const fields = fn(doc);
      if (!fields) return doc;
      t.update(ref(id), fields);
      const next = structuredClone(doc);
      Object.entries(fields).forEach(([k, v]) => setPath(next, k, v));
      return next;
    }),
    // Depois de um bloqueio de tela o canal em tempo real pode ficar mudo: reabre a conexão.
    async reconnect() {
      await fs.disableNetwork(db);
      await fs.enableNetwork(db);
    },
    subscribe(id, cb) {
      let stop = () => {};
      let closed = false;
      const open = () => {
        stop = fs.onSnapshot(ref(id), (snap) => cb(snap.exists() ? snap.data() : null), () => {
          if (!closed) setTimeout(() => { if (!closed) open(); }, 3000);
        });
      };
      open();
      return () => { closed = true; stop(); };
    },
  };
  return fsBackend;
}

/* ---------- casos ---------- */

async function loadRegistry() {
  const res = await fetch('cases/index.json', { cache: 'no-cache' });
  return res.ok ? (await res.json()).cases || [] : [];
}

async function loadPhotoIndex() {
  try {
    const res = await fetch('fotos/index.json', { cache: 'no-cache' });
    return res.ok ? await res.json() : {};
  } catch { return {}; }
}

async function fetchCase(entry) {
  const res = await fetch(`cases/${entry.file}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Não consegui abrir o caso (${res.status}).`);
  return res.json();
}

async function ensureCase() {
  if (!st.match) { st.caseData = null; return; }
  if (st.caseData && st.caseData.id === st.match.caseId) return;
  let entry = st.registry.find((c) => c.id === st.match.caseId);
  if (!entry) {
    // Caso publicado depois que este celular abriu o app.
    st.registry = await loadRegistry();
    entry = st.registry.find((c) => c.id === st.match.caseId);
  }
  if (!entry) throw new Error('O caso desta partida não está mais na lista de casos.');
  st.caseData = await fetchCase(entry);
}

/* ---------- partida ---------- */

// Compara documentos sem depender da ordem dos campos.
const stable = (v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? `{${Object.keys(v).sort().map((k) => `${k}:${stable(v[k])}`).join()}}`
  : Array.isArray(v) ? `[${v.map(stable).join()}]` : JSON.stringify(v ?? null));
const sameDoc = (a, b) => stable(a) === stable(b);

function applyMatch(m) {
  st.seq += 1;
  const old = st.match;
  if (sameDoc(old, m)) return;
  st.match = m;
  notifyChanges(old, m);
  render();
}

// Busca o estado mais novo no servidor, mesmo que a conexão em tempo real tenha caído.
async function refresh(reconnect = false) {
  if (!st.synced || !unlocked) return;
  if (reconnect) await st.backend.reconnect?.();
  const seq = st.seq;
  const [m, inv] = await Promise.all([st.backend.fresh(matchDocId()), st.backend.fresh(inviteDocId())]);
  applyInvite(inv);
  if (seq === st.seq && !st.pending) applyMatch(m);
  settle();
}

async function startSync() {
  st.unsubs.forEach((u) => u());
  st.unsubs = [];
  [st.registry, st.photos] = await Promise.all([loadRegistry(), loadPhotoIndex()]);
  st.backend = config.firebase?.apiKey ? await firestoreBackend() : localBackend();
  const mId = matchDocId();
  const hId = historyDocId();
  const [m, h, inv] = await Promise.all([mId, hId, inviteDocId()].map((id) => st.backend.load(id)));
  st.match = m;
  st.history = h?.items || [];
  st.invite = inv?.declined ? null : inv;
  st.caseData = null;
  st.unsubs.push(st.backend.subscribe(mId, applyMatch));
  st.unsubs.push(st.backend.subscribe(inviteDocId(), applyInvite));
  st.unsubs.push(st.backend.subscribe(hId, (doc) => {
    st.history = doc?.items || [];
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

// Grava só alguns campos (respostas, etapa, conversa) e mostra na hora.
async function patch(fields, pushes = {}) {
  const updated = new Date().toISOString();
  st.myLastUpdate = updated;
  st.seq += 1;
  const all = { ...fields, updated };
  const next = structuredClone(st.match);
  Object.entries(all).forEach(([k, v]) => setPath(next, k, v));
  Object.entries(pushes).forEach(([k, v]) => { next[k] = [...(next[k] || []), v]; });
  st.match = next;
  render();
  st.pending += 1;
  try {
    await st.backend.update(matchDocId(), all, pushes);
  } finally {
    st.pending -= 1;
  }
}

// Mudança que depende do estado atual no servidor: fn recebe a partida e devolve os campos, ou null para desistir.
async function transact(fn) {
  const m = await st.backend.transact(matchDocId(), (d) => {
    const fields = d && fn(d);
    return fields ? { ...fields, updated: new Date().toISOString() } : null;
  });
  if (m) applyMatch(m);
}

const newMatch = (caseId, opts = {}) => ({
  v: MATCH_VERSION,
  caseId,
  round: 0,
  answers: {},
  ready: {},
  finals: {},
  killer: !!opts.killer,
  remote: !!opts.remote,
  chat: [],
  pings: [],
  createdAt: new Date().toISOString(),
});

// Modo assassino: conta as etapas fechadas em que cada um apontou um inocente.
function killerState(m, c) {
  const errors = Object.fromEntries(PLAYERS.map((p) => [p, 0]));
  const dead = {};
  const limit = killerLimit(c.rounds.length);
  if (!m.killer) return { errors, dead, limit };
  for (const rd of c.rounds) {
    if (rd.number >= m.round) break;
    const ans = (m.answers || {})[rd.number] || {};
    PLAYERS.filter((p) => !dead[p]).forEach((p) => {
      if (ans[p] === c.solution.culprit) return;
      errors[p] += 1;
      if (errors[p] >= limit) dead[p] = rd.number;
    });
  }
  return { errors, dead, limit };
}
const aliveOf = (m, c) => { const { dead } = killerState(m, c); return PLAYERS.filter((p) => !dead[p]); };

const debateOver = (m) => !!m.debateDone || Date.now() >= Date.parse(m.debateUntil || 0);

function stageOf() {
  const m = st.match, c = st.caseData;
  if (m.v !== MATCH_VERSION) return 'legacy';
  if (m.closed) return 'result';
  if (m.round === 0) return 'intro';
  if (!aliveOf(m, c).length) return 'result';
  if (m.round <= c.rounds.length) return 'rounds';
  return debateOver(m) ? 'final' : 'debate';
}

// Próximo passo da partida quando todos já confirmaram; null se ainda falta alguém.
function nextStep(m, c) {
  if (m.v !== MATCH_VERSION || m.closed) return null;
  const n = c.rounds.length;
  const r = m.round;
  if (r === 0) return PLAYERS.every((p) => m.answers?.[0]?.[p]) ? { round: 1 } : null;
  const alive = aliveOf(m, c);
  if (!alive.length) return null;
  if (r <= n) {
    if (!alive.every((p) => m.answers?.[r]?.[p] && m.ready?.[r]?.[p])) return null;
    return { round: r + 1, ...(r === n ? { debateUntil: new Date(Date.now() + DEBATE_MS).toISOString() } : {}) };
  }
  if (!debateOver(m)) return alive.every((p) => m.ready?.debate?.[p]) ? { debateDone: true } : null;
  return alive.every((p) => m.finals?.[p] && m.ready?.final?.[p]) ? { closed: true } : null;
}

// Avança a partida. Os dois celulares podem tentar ao mesmo tempo: a transação só vale uma vez.
async function settle() {
  const m = st.match, c = st.caseData;
  if (st.settling || !m || !c || c.id !== m.caseId || !nextStep(m, c)) return;
  st.settling = true;
  try {
    await transact((d) => (d.createdAt === m.createdAt ? nextStep(d, c) : null));
  } catch { /* sem rede: tenta de novo na próxima atualização */ } finally {
    st.settling = false;
  }
}

// Quem o jogador acusou no fechamento, seguindo o "concordo com".
function accusedBy(m, p) {
  const f = m.finals?.[p];
  if (!f) return null;
  return f.agree ? m.finals?.[partnerOf(p)]?.culprit ?? null : f.culprit;
}

function scoreOf(c, m, p) {
  const hits = c.rounds.filter((rd) => m.answers?.[rd.number]?.[p] === c.solution.culprit).length;
  const invest = Math.round((RULES.invest * hits) / c.rounds.length);
  const f = m.finals?.[p] || {};
  const closing = FINAL_KEYS.reduce((sum, k) => {
    const v = k === 'culprit' ? accusedBy(m, p) : f[k];
    return sum + (v && v === c.solution[k] ? RULES[k] : 0);
  }, 0);
  return { hits, invest, closing, total: invest + closing };
}

// Percentual de suspeita: quantas vezes cada suspeito foi apontado pelo jogador até agora.
function suspicionOf(c, m, p) {
  const picks = c.rounds.map((rd) => m.answers?.[rd.number]?.[p]).filter(Boolean);
  return c.suspects
    .map((s) => ({ s, pct: picks.length ? Math.round((100 * picks.filter((x) => x === s.id).length) / picks.length) : 0 }));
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
    parts: Object.fromEntries(PLAYERS.map((p) => { const s = scoreOf(c, m, p); return [p, { invest: s.invest, closing: s.closing }]; })),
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

/* ---------- fotos periciais ---------- */

const legendOf = (scene) => (scene?.items || []).filter((i) => i.label).map((i) => i.label);

// Foto gerada por tools/render-photos.py; sem foto pronta, não mostra nada.
function photoFigure(c, name, title, caption, legend = []) {
  const version = st.photos[c.id]?.[name];
  if (!version) return '';
  const src = `fotos/${c.id}/${name}.jpg?v=${version}`;
  return `
    <figure class="photo">
      <img data-act="zoom" data-src-img="${esc(src)}" data-title="${esc(title)}" src="${esc(src)}" alt="${esc(title)}" width="960" height="676" loading="lazy">
      <figcaption>${esc(caption)} <span class="muted">${icon('zoom_in')} Toque para ampliar</span></figcaption>
      ${legend.length ? `<ol class="legend">${legend.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>` : ''}
    </figure>`;
}

const sceneFigure = (c) => photoFigure(c, 'cena', 'Cena do crime', 'Registro da cena do crime.', legendOf(c.intro?.scene));

const scenePanel = (c, open) => (sceneFigure(c) ? `
  <details class="panel scene-panel" ${open ? 'open' : ''}>
    <summary><strong>${icon('photo_camera')} Foto da cena do crime</strong></summary>
    ${sceneFigure(c)}
  </details>` : '');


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
    const cls = s.n < m.round || m.closed ? 'done' : s.n === m.round ? 'current' : '';
    return `<span class="step ${cls}">${s.label}</span>`;
  }).join('')}</div>`;
}

const caseHeader = (c) => `
  ${testBar()}
  <header class="case-head">
    <span class="tape"></span>
    <h1>${esc(c.title)}</h1>
    <button class="icon-btn sync-btn" data-act="sync" title="Atualizar" aria-label="Atualizar">${icon('sync')}</button>
    <p class="muted">${levelChip(c.level)} · ${c.rounds.length} etapas${st.match?.killer ? ` · ${icon('skull')} assassino` : ''}${isRemote() ? ` · ${icon('wifi')} a distância` : ''}</p>
    ${st.match ? progressBar(c, st.match) : ''}
  </header>`;

function partnerStatus(m, c, key) {
  const who = me();
  const ks = killerState(m, c);
  const ans = key === 'final' ? (m.finals || {}) : key === 'debate' ? {} : (m.answers || {})[key] || {};
  const ready = (m.ready || {})[key] || {};
  const card = (p) => {
    let status;
    if (ks.dead[p]) status = `${icon('skull')} fora do jogo`;
    else if (ready[p]) status = `${icon('done_all')} quer avançar`;
    else if (ans[p]) status = `${icon('check_circle')} ${key === 0 ? 'leu' : 'respondido'}`;
    else status = key === 'debate' ? `${icon('forum')} debatendo…` : `${icon('search')} investigando…`;
    return `
      <div class="pcard ${ans[p] || ready[p] ? 'ready' : ''} ${ks.dead[p] ? 'dead' : ''}">
        <span class="avatar" style="--h:${hue(p)}">${initials(p)}</span>
        <span><strong>${esc(p)}${p === who ? ' (você)' : ''}</strong><br><span class="small">${status}</span></span>
      </div>`;
  };
  return `<section class="players-row">${card(who)}${card(partnerOf(who))}</section>`;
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
      <button class="btn" data-act="call-app">${icon('campaign')} Convocar no app</button>
      <button class="btn" data-act="call-whats">${icon('chat')} Convocar pelo WhatsApp</button>
    </div>`;
}

function dossierItem(c, d) {
  const art = d.type === 'foto' || d.photo || d.scene
    ? photoFigure(c, d.id, d.title, d.caption || d.title, legendOf(d.photo?.scene || d.scene))
    : '';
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
    <details class="panel discoveries">
      <summary><strong>${icon('lightbulb')} Descobertas até aqui (${list.length})</strong></summary>
      ${list.map((r) => `<div class="disc"><span class="disc-n">${r.number}</span><div>${storyText(r.reveal, `Descoberta da etapa ${r.number}`)}</div></div>`).join('')}
    </details>`;
}

// Linha do tempo do crime, montada com o que já foi descoberto.
function timelinePanel(c, upTo, open) {
  const list = c.rounds.filter((r) => r.number <= upTo)
    .flatMap((r) => (r.timeline || []).map((t) => ({ ...t, n: r.number })))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  if (!list.length) return '';
  return `
    <details class="panel timeline-panel" ${open ? 'open' : ''}>
      <summary><strong>${icon('timeline')} Linha do tempo do caso</strong></summary>
      <ol class="timeline">${list.map((t) => `
        <li class="${t.n === upTo ? 'fresh' : ''}"><span class="t-when">${esc(t.when)}</span>${storyText(t.what, 'Linha do tempo')}</li>`).join('')}</ol>
    </details>`;
}

function debateBox(questions) {
  return `
    <section class="panel debate">
      <h3>${icon('forum')} Para debater antes de responder</h3>
      <ul>${questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>
    </section>`;
}

function suspectsPanel(c, open = false) {
  const pct = Object.fromEntries(suspicionOf(c, st.match, me()).map((x) => [x.s.id, x.pct]));
  return `
    <details class="panel" ${open ? 'open' : ''}>
      <summary><strong>${icon('group')} Suspeitos (${c.suspects.length})</strong></summary>
      <p class="muted small">O percentual mostra quanto você já desconfiou de cada um. Só você vê o seu.</p>
      <div class="suspect-grid">
        ${c.suspects.map((s) => `
          <details class="suspect">
            <summary>
              <span class="avatar" style="--h:${hue(s.name)}">${initials(s.name)}</span>
              <span class="s-main"><strong>${esc(s.name)}</strong><br><span class="muted small">${esc(s.role)}${s.age ? ` · ${s.age} anos` : ''}</span>
              <span class="bar"><i style="width:${pct[s.id]}%"></i></span></span>
              <span class="pct">${pct[s.id]}%</span>
            </summary>
            ${s.bio ? storyText(s.bio, s.name) : ''}
            ${s.alibi ? `<div class="alibi"><span class="muted small">Álibi</span>${storyText(s.alibi, s.name)}</div>` : ''}
          </details>`).join('')}
      </div>
    </details>`;
}

function dangerPanel(m, c) {
  if (!m.killer) return '';
  const ks = killerState(m, c);
  const who = me();
  if (ks.dead[who]) return `<section class="panel danger-panel">${icon('skull')} Você morreu na etapa ${ks.dead[who]}.</section>`;
  return `
    <section class="panel danger-panel">
      <span>${icon('skull')} O assassino está solto</span>
      <span class="muted small">Aponte inocentes em ${ks.limit} etapas e ele pega você. Ninguém avisa quantas já foram.</span>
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
    <p>${icon('skull')} <strong>O assassino pegou você na etapa ${round}.</strong></p>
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
          ${levelChip(l.id)} <span class="muted small">${l.min} a ${l.max} etapas · ${list.length} casos</span>
          ${icon(open ? 'expand_less' : 'expand_more')}
        </button>
        ${!open ? '' : list.length
          ? `<ul class="case-list">${list.map((c) => `
              <li><button class="case ${played.has(c.id) ? 'played' : ''}" data-case="${esc(c.id)}">
                <span class="case-icon">${icon(played.has(c.id) ? 'task_alt' : 'folder_special')}</span>
                <span><strong>${esc(c.title)}</strong><br>
                <span class="muted small">${c.rounds ?? '?'} etapas${played.has(c.id) ? ' · já jogado' : ''}</span></span>
              </button></li>`).join('')}</ul>`
          : '<p class="muted">Nenhum caso neste nível ainda.</p>'}
      </section>`;
  }).join('');

  app.innerHTML = `
    ${testBar()}
    <section class="panel">
      <h2>${icon('folder_open')} Casos</h2>
      <p class="muted">Escolha um caso e convoque ${esc(partnerOf(me()))}. Começa para os dois ao mesmo tempo.</p>
      ${st.match ? `
        <button class="btn primary" data-act="continue">${icon('play_arrow')} Voltar para a partida atual</button>
        <button class="btn danger" data-act="restart">${icon('restart_alt')} Reiniciar esta história</button>
        <button class="btn" data-act="end-match">${icon('folder_off')} Encerrar partida atual</button>` : ''}
      ${st.match && isRemote() ? callButtons() : ''}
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
      <p class="muted small">Escolha um caso e convoque seu parceiro de crime (digo, de investigação).</p>
      <p class="hero-tag left">${TAGLINES[Math.floor(Math.random() * TAGLINES.length)]}</p>
      <p class="muted">Como vai ser a investigação de hoje?</p>
      <div class="mode-grid">
        ${card('together', 'wine_bar', 'Jogando juntinhos', 'Na mesma sala, um celular cada. As teorias são discutidas ao vivo.')}
        ${card('remote', 'radio', 'Jogar a distância', 'Cada um no seu esconderijo: conversa no app, emojis e chamar o parceiro.')}
      </div>
      ${st.match && mode ? `<button class="btn primary big-btn" data-act="continue">${icon('play_arrow')} Voltar para a partida atual</button>` : ''}
    </section>
    ${'Notification' in window && !settings.notify ? `
      <section class="panel">
        <p>${icon('notifications')} Ligue as notificações para receber as convocações de ${esc(partnerOf(player))}.</p>
        <button class="btn" data-act="enable-notify">Ligar notificações</button>
      </section>` : ''}
    <section class="panel">
      <button class="btn" data-go="settings">${icon('settings')} Configurações</button>
    </section>`;
}

function renderSetup() {
  const c = st.registry.find((x) => x.id === st.pendingCase);
  if (!c) return go('pick');
  const l = levelOf(c.level);
  const other = partnerOf(me());
  const inv = freshInvite();
  const waiting = inv && inv.from === me() && inv.caseId === c.id;
  const action = waiting
    ? `<p class="status">${icon('hourglass_top')} Convocação enviada. Aguardando ${esc(other)} aceitar…</p>
       <button class="btn" data-act="call-whats">${icon('chat')} Avisar também pelo WhatsApp</button>
       <button class="btn" data-act="cancel-invite">${icon('close')} Cancelar convocação</button>`
    : `<label class="toggle">
        <input type="checkbox" id="killer-toggle">
        <span><strong>${icon('skull')} Modo assassino</strong><br>
        <span class="muted">Quem apontar inocentes em ${killerLimit(c.rounds || 3)} etapas é pego pelo assassino. Se ele pegar os dois, ele vence.</span></span>
      </label>
      <button class="btn primary big-btn" data-act="invite">${icon('campaign')} Convocar ${esc(other)} para este caso</button>
      <p class="muted small">O caso aparece no celular de ${esc(other)} e começa para os dois quando a convocação for aceita.</p>
      <button class="btn" data-go="pick">Voltar</button>`;
  app.innerHTML = `
    ${testBar()}
    <section class="panel case-cover">
      <span class="tape"></span>
      <p class="muted small">ARQUIVO CONFIDENCIAL</p>
      <h2>${esc(c.title)}</h2>
      <p>${levelChip(l.id)} · ${c.rounds} etapas</p>
      ${c.synopsis ? `<p>${esc(c.synopsis)}</p>` : ''}
      ${action}
    </section>`;
}

function renderIntro() {
  const c = st.caseData, m = st.match, who = me();
  const read = (m.answers || {})[0]?.[who];
  app.innerHTML = `
    ${caseHeader(c)}
    ${partnerStatus(m, c, 0)}
    <section class="panel">
      <h2>${icon('auto_stories')} Introdução</h2>
      ${c.victim ? `<p class="victim">${icon('person_off')} <span><span class="muted small">Vítima</span><br><strong>${esc(c.victim.name)}</strong>, ${esc(c.victim.age)} anos<br><span class="muted">${esc(c.victim.role)}</span></span></p>` : ''}
      ${sceneFigure(c)}
      <article class="doc depoimento intro">${storyText(c.intro?.text || c.synopsis, 'Introdução')}</article>
      <p class="muted hint">${icon('touch_app')} Toque numa frase para anotar no seu caderno.</p>
      ${read
        ? `<p class="status">${icon('check_circle')} Você está a postos. A investigação começa quando ${esc(partnerOf(who))} também estiver.</p>${nudgeButton(m, '0', false)}`
        : `<button class="btn primary big-btn" data-act="ack-intro">${icon('check')} Li tudo, podemos começar</button>`}
    </section>
    ${suspectsPanel(c, true)}
    ${reactionsBar()}
    ${chatPanel(m)}
    ${notebookPanel()}`;
}

// Parte de baixo de uma etapa já respondida: corrigir ou pedir para avançar.
function advanceBox(m, c, key, { done, label, sealed }) {
  const who = me(), other = partnerOf(who);
  const ready = (m.ready || {})[key] || {};
  const alone = aliveOf(m, c).length === 1;
  let next;
  if (!done) next = `<p class="muted">Aguardando ${esc(other)} responder…</p>${nudgeButton(m, String(key), false)}`;
  else if (ready[who] && !alone) {
    next = `<p class="status">${icon('hourglass_top')} Aguardando ${esc(other)} confirmar.</p>
      <button class="btn" data-act="unready" data-key="${key}">${icon('undo')} Cancelar pedido</button>`;
  } else next = `<button class="btn primary big-btn" data-act="ready" data-key="${key}">${icon('arrow_forward')} ${label}</button>`;
  return `
    <div class="sealed"><span class="seal-stamp">RESPONDIDO</span>
      <p class="status">${icon('check_circle')} ${sealed}</p>
      <button class="btn" data-act="fix" data-key="${key}">${icon('edit')} Corrigir resposta</button>
    </div>
    ${next}`;
}

const GENERIC_DEBATE = [
  ['Quem tinha motivo e oportunidade?', 'Alguma versão não bate com as pistas?'],
  ['O álibi de quem ficou mais fraco agora?', 'O que mudou em relação à etapa anterior?'],
  ['Qual pista parece ter sido colocada para enganar?', 'Quem ganha com esta morte?'],
];

function renderRound() {
  const m = st.match, c = st.caseData, r = m.round, who = me();
  const rd = c.rounds.find((x) => x.number === r);
  const prev = c.rounds.find((x) => x.number === r - 1);
  const ans = (m.answers || {})[r] || {};
  const ks = killerState(m, c);
  const alive = PLAYERS.filter((p) => !ks.dead[p]);
  const newIds = new Set(rd.clues || []);
  const olderIds = new Set(c.rounds.filter((x) => x.number < r).flatMap((x) => x.clues || []));
  const newClues = c.dossier.filter((d) => newIds.has(d.id));
  const oldClues = c.dossier.filter((d) => olderIds.has(d.id) && !newIds.has(d.id));
  const canAnswer = !ks.dead[who] && !ans[who];
  const pct = Object.fromEntries(suspicionOf(c, m, who).map((x) => [x.s.id, x.pct]));

  let action;
  if (ks.dead[who]) {
    action = deathBox(c, ks.dead[who]);
  } else if (ans[who]) {
    action = advanceBox(m, c, r, {
      done: alive.every((p) => ans[p]),
      label: r < c.rounds.length ? 'Ir para a próxima etapa' : 'Ir para o debate final',
      sealed: `Seu palpite: <strong>${esc(suspectName(c, ans[who]))}</strong>. ${esc(partnerOf(who))} só descobre no veredito.`,
    });
  } else {
    const draft = st.draft?.round === r ? st.draft.value : null;
    action = `
      <form id="round-form">
        ${c.suspects.map((s) => `
          <label class="option suspect-option"><input type="radio" name="choice" value="${esc(s.id)}" ${s.id === draft ? 'checked' : ''} required>
            <span class="avatar" style="--h:${hue(s.name)}">${initials(s.name)}</span>
            <span class="s-main"><strong>${esc(s.name)}</strong><br><span class="muted small">${esc(s.role)}</span></span>
            <span class="pct">${pct[s.id]}%</span></label>`).join('')}
        <button class="btn primary big-btn" type="submit">${icon('lock')} Este é o meu suspeito</button>
      </form>`;
  }

  app.innerHTML = `
    ${caseHeader(c)}
    ${partnerStatus(m, c, r)}
    ${dangerPanel(m, c)}
    ${prev?.reveal ? `<section class="panel reveal-box"><p class="reveal-title">${icon('lightbulb')} O que a etapa ${r - 1} revelou</p>${storyText(prev.reveal, `Descoberta da etapa ${r - 1}`)}</section>` : ''}
    <section class="panel round-title">
      <p class="q-label">Etapa ${r} de ${c.rounds.length}${rd.phase ? ` · ${esc(PHASES[rd.phase] || rd.phase)}` : ''}</p>
      <h2>${esc(rd.title || 'Novas pistas')}</h2>
      ${rd.when ? `<p class="when">${icon('schedule')} ${esc(rd.when)}</p>` : ''}
      ${rd.text ? storyText(rd.text, rd.title || `Etapa ${r}`) : ''}
      ${rd.report?.length ? `<dl class="report">${rd.report.map((x) => `<dt>${esc(x.label)}</dt><dd>${storyText(x.text, x.label)}</dd>`).join('')}</dl>` : ''}
    </section>
    ${scenePanel(c, rd.phase === 'descoberta' || rd.phase === 'cena')}
    <section class="panel">
      <h3>${icon('folder_open')} Pistas desta etapa</h3>
      <div class="dossier">${newClues.map((d) => dossierItem(c, d)).join('') || '<p class="muted">Nenhuma pista nova nesta etapa.</p>'}</div>
    </section>
    ${timelinePanel(c, r, true)}
    ${oldClues.length ? `
      <details class="panel">
        <summary><strong>${icon('inventory_2')} Pistas anteriores (${oldClues.length})</strong></summary>
        <div class="dossier">${oldClues.map((d) => dossierItem(c, d)).join('')}</div>
      </details>` : ''}
    ${discoveriesPanel(c, r - 1)}
    ${suspectsPanel(c)}
    ${introDetails(c)}
    ${notebookPanel()}
    ${debateBox(rd.debate?.length ? rd.debate : GENERIC_DEBATE[(r - 1) % GENERIC_DEBATE.length])}
    ${reactionsBar()}
    ${chatPanel(m)}
    <section class="panel question" id="pergunta">
      <p class="q-label">Palpite da etapa ${r}</p>
      <h3>Com o que você sabe agora, quem é o culpado?</h3>
      ${canAnswer ? '<p class="muted small">Pode mudar de suspeito a cada etapa. Quanto mais etapas você acertar, mais pontos.</p>' : ''}
      ${action}
    </section>
    ${canAnswer ? `<button class="fab fab-icon" data-act="to-question" title="Responder" aria-label="Responder">${icon('gavel')}</button>` : ''}`;
}

/* ---------- debate final ---------- */

const clockText = (m) => {
  const s = Math.max(0, Math.ceil((Date.parse(m.debateUntil) - Date.now()) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function renderDebate() {
  const c = st.caseData, m = st.match, who = me(), other = partnerOf(who);
  const n = c.rounds.length;
  const last = c.rounds[n - 1];
  const dead = killerState(m, c).dead[who];
  const ready = m.ready?.debate || {};
  const picks = c.rounds.map((rd) => [rd.number, m.answers?.[rd.number]?.[who]]).filter(([, id]) => id);
  app.innerHTML = `
    ${caseHeader(c)}
    ${partnerStatus(m, c, 'debate')}
    <section class="panel debate-clock">
      <p class="q-label">Debate final</p>
      <div class="clock" id="debate-clock" role="timer">${clockText(m)}</div>
      <p>Hora de colocar tudo na mesa: os fatos, as mentiras e quem vocês acham que é o culpado. O formulário de conclusão abre quando o tempo acabar.</p>
      ${dead ? '' : ready[who]
        ? `<p class="status">${icon('hourglass_top')} Aguardando ${esc(other)} confirmar.</p><button class="btn" data-act="unready" data-key="debate">${icon('undo')} Quero debater mais</button>`
        : `<button class="btn" data-act="ready" data-key="debate">${icon('fast_forward')} Já debatemos, abrir a conclusão</button>`}
    </section>
    ${last.reveal ? `<section class="panel reveal-box"><p class="reveal-title">${icon('lightbulb')} O que a etapa ${n} revelou</p>${storyText(last.reveal, `Descoberta da etapa ${n}`)}</section>` : ''}
    ${debateBox(c.closing?.debate?.length ? c.closing.debate : ['Quem teve motivo, meio e oportunidade?', 'Qual álibi não se sustenta?', 'Que pista ainda não se encaixa na teoria de vocês?'])}
    ${c.closing?.recap?.length ? `<section class="panel"><h3>${icon('fact_check')} O que já se sabe</h3><ul class="recap">${c.closing.recap.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
    <section class="panel">
      <h3>${icon('footprint')} Seus palpites até aqui</h3>
      <ol class="picks">${picks.map(([num, id]) => `<li><span class="disc-n">${num}</span> ${esc(suspectName(c, id))}</li>`).join('')}</ol>
      <p class="muted small">Só você vê esta lista. Mostrar ou blefar é com você.</p>
    </section>
    ${timelinePanel(c, n, true)}
    ${scenePanel(c)}
    <details class="panel">
      <summary><strong>${icon('inventory_2')} Todas as pistas (${c.dossier.length})</strong></summary>
      <div class="dossier">${c.dossier.map((d) => dossierItem(c, d)).join('')}</div>
    </details>
    ${discoveriesPanel(c, n)}
    ${suspectsPanel(c)}
    ${notebookPanel()}
    ${reactionsBar()}
    ${chatPanel(m)}`;
}

// Atualiza só o relógio; quando zera, abre a conclusão.
setInterval(() => {
  const el = document.getElementById('debate-clock');
  if (!el || !st.match) return;
  if (debateOver(st.match)) {
    alertUser('Fim do debate. Hora de fechar o caso.');
    window.scrollTo(0, 0);
    render();
    return;
  }
  el.textContent = clockText(st.match);
  el.classList.toggle('ending', Date.parse(st.match.debateUntil) - Date.now() < 60000);
}, 1000);

function renderFinal() {
  const c = st.caseData, m = st.match, who = me(), other = partnerOf(who);
  const ks = killerState(m, c);
  const mine = m.finals?.[who];
  let body;
  if (ks.dead[who]) {
    body = `${deathBox(c, ks.dead[who])}<p class="status">Aguardando a conclusão de quem sobreviveu…</p>`;
  } else if (mine) {
    body = advanceBox(m, c, 'final', {
      done: aliveOf(m, c).every((p) => m.finals?.[p]),
      label: 'Abrir o veredito',
      sealed: mine.agree ? `Você concordou com Detetive ${esc(other)} sobre quem é o culpado.` : `Você acusa <strong>${esc(suspectName(c, mine.culprit))}</strong>.`,
    });
  } else {
    const d = st.finalDraft;
    const partnerAgreed = m.finals?.[other]?.agree;
    const canAgree = !ks.dead[other] && !partnerAgreed;
    const agree = canAgree && d.agree;
    const select = (key, label, opts, off) => `
      <label class="field ${off ? 'off' : ''}"><span>${label}</span>
        <select name="${key}" ${off ? 'disabled' : 'required'}>
          <option value="">Escolha…</option>
          ${opts.map((o) => `<option value="${esc(o.value)}" ${d[key] === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
        </select>
      </label>`;
    const plain = (list) => list.map((v) => ({ value: v, label: v }));
    body = `
      <form id="final-form">
        ${select('culprit', 'Culpado', c.suspects.map((s) => ({ value: s.id, label: s.name })), agree)}
        ${canAgree ? `
          <label class="toggle agree">
            <input type="checkbox" name="agree" ${agree ? 'checked' : ''}>
            <span><strong>${icon('handshake')} Concordo com Detetive ${esc(other)} sobre quem é o culpado</strong><br>
            <span class="muted small">Vale para você o mesmo culpado que ${esc(other)} acusar.</span></span>
          </label>` : partnerAgreed ? `<p class="status">${icon('handshake')} Detetive ${esc(other)} concordou com você: o culpado que você escolher vale para os dois.</p>` : ''}
        ${select('motive', 'Motivo', plain(c.options.motives))}
        ${select('weapon', 'Arma', plain(c.options.weapons))}
        ${select('location', 'Local', plain(c.options.locations))}
        <button class="btn primary big-btn" type="submit">${icon('gavel')} Confirmar conclusão</button>
      </form>`;
  }
  app.innerHTML = `
    ${caseHeader(c)}
    ${partnerStatus(m, c, 'final')}
    ${timelinePanel(c, c.rounds.length)}
    ${scenePanel(c)}
    ${discoveriesPanel(c, c.rounds.length)}
    ${suspectsPanel(c)}
    ${notebookPanel()}
    <section class="panel question">
      <p class="q-label">Conclusão do caso</p>
      <h2>${icon('gavel')} Quem fez, por quê, como e onde?</h2>
      ${body}
    </section>
    ${reactionsBar()}
    ${chatPanel(m)}`;
}

function renderLegacy() {
  app.innerHTML = `
    ${caseHeader(st.caseData)}
    <section class="panel">
      <h2>${icon('update')} O jogo mudou de versão</h2>
      <p>Esta partida começou nas regras antigas, sem os palpites de suspeito e sem o debate final. Recomecem o caso ou escolham outro.</p>
      <button class="btn primary big-btn" data-go="pick">${icon('folder_open')} Escolher um caso</button>
      <button class="btn" data-act="restart">${icon('restart_alt')} Recomeçar este caso</button>
    </section>`;
}

function accusationView(c, m, p, deadRound) {
  const f = (m.finals || {})[p];
  if (!f) {
    return `<div class="acc"><h4>${esc(p)}</h4><p class="muted">${deadRound ? `${icon('skull')} Pego na etapa ${deadRound}, sem conclusão.` : 'Não respondeu.'}</p></div>`;
  }
  const row = (key, label, value, shown) => {
    const ok = value === c.solution[key];
    return `<li class="${ok ? 'ok' : 'bad'}">${icon(ok ? 'check' : 'close')} <span>${label}: ${esc(shown)}</span> <strong>${ok ? `+${RULES[key]}` : '0'}</strong></li>`;
  };
  const accused = accusedBy(m, p);
  return `
    <div class="acc"><h4>${esc(p)}</h4><ul>
      ${row('culprit', 'Culpado', accused, `${suspectName(c, accused)}${f.agree ? ` (concordou com Detetive ${partnerOf(p)})` : ''}`)}
      ${row('motive', 'Motivo', f.motive, f.motive)}
      ${row('weapon', 'Arma', f.weapon, f.weapon)}
      ${row('location', 'Local', f.location, f.location)}
    </ul></div>`;
}

// Palpites etapa a etapa e o percentual final de cada suspeito.
function radarView(c, m, p) {
  const culprit = c.solution.culprit;
  return `
    <div class="acc"><h4>${esc(p)}</h4>
      <div class="hits">${c.rounds.map((rd) => {
        const a = m.answers?.[rd.number]?.[p];
        return `<span class="hit ${a === culprit ? 'ok' : 'bad'}" title="${esc(a ? suspectName(c, a) : 'Sem palpite')}">${rd.number}</span>`;
      }).join('')}</div>
      ${suspicionOf(c, m, p).sort((a, b) => b.pct - a.pct).map(({ s, pct }) => `
        <div class="radar ${s.id === culprit ? 'guilty' : ''}"><span>${esc(s.name)}${s.id === culprit ? ` ${icon('gavel')}` : ''}</span><span class="bar"><i style="width:${pct}%"></i></span><span class="pct">${pct}%</span></div>`).join('')}
    </div>`;
}

function bragLine(rows, n) {
  const [a, b] = [...rows].sort((x, y) => y.hits - x.hits);
  if (!a.hits) return 'Ninguém apontou o culpado durante a investigação. Ele deve estar rindo até agora.';
  if (a.hits === b.hits) return `Faro empatado: os dois apontaram o culpado em ${a.hits} de ${n} etapas.`;
  if (a.hits === n) return `Detetive ${a.p} apontou o culpado em todas as ${n} etapas. Pode se gabar. 💃`;
  return `Melhor faro: Detetive ${a.p} apontou o culpado em ${a.hits} de ${n} etapas. Pode se gabar. 💃`;
}

function renderResult() {
  const c = st.caseData, m = st.match, s = c.solution;
  const n = c.rounds.length;
  const ks = killerState(m, c);
  const killerWon = m.killer && PLAYERS.every((p) => ks.dead[p]);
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
      <p>${esc(bragLine(rows, n))}</p>
      <ol class="scoreboard">
        ${rows.map((r, i) => `<li class="${i === 0 && !tie && !killerWon ? 'winner' : ''}">
          <span><span class="avatar" style="--h:${hue(r.p)}">${initials(r.p)}</span> ${esc(r.p)}${ks.dead[r.p] ? ` ${icon('skull')}` : ''}</span><strong>${r.total} pts</strong>
          <span class="parts"><span>Investigação <b>${r.invest}</b> <span class="muted">(${r.hits} de ${n} palpites certos)</span></span><span>Conclusão <b>${r.closing}</b></span></span></li>`).join('')}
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
      <h3>${icon('query_stats')} Palpites durante a investigação</h3>
      ${PLAYERS.map((p) => radarView(c, m, p)).join('')}
    </section>
    <section class="panel">
      <h3>${icon('gavel')} Conclusões</h3>
      ${PLAYERS.map((p) => accusationView(c, m, p, ks.dead[p])).join('')}
    </section>
    ${c.suspects.some((x) => x.truth) ? `<details class="panel"><summary><strong>${icon('visibility')} O que cada suspeito escondia</strong></summary>${c.suspects.filter((x) => x.truth).map((x) => `<div class="acc"><h4>${esc(x.name)}</h4><p>${esc(x.truth)}</p></div>`).join('')}</details>` : ''}
    ${timelinePanel(c, n)}
    ${discoveriesPanel(c, n)}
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
            <span class="muted small">${new Date(h.finishedAt).toLocaleDateString('pt-BR')} · ${levelOf(h.level).name} · ${h.rounds} etapas${h.killer ? ' · assassino' : ''}${h.remote ? ' · a distância' : ''}</span>
            <div>${ps.map((x) => `${esc(x.p)}: ${x.v} pts${h.parts?.[x.p] ? ` (${h.parts[x.p].invest} + ${h.parts[x.p].closing})` : ''}${dead.includes(x.p) ? ` ${icon('skull')}` : ''}`).join(' · ')}</div>
            <div class="status ok">${icon('emoji_events')} ${esc(verdict)}</div>
          </article>`;
      }).join('') : '<p class="muted">Nenhum caso finalizado ainda.</p>'}
    </section>`;
}

async function render() {
  // Guarda o que estava aberto (ou fechado) para a atualização não bagunçar a leitura.
  const summaryKey = (d) => d.querySelector('summary')?.textContent.replace(/[\d%()]/g, '').trim();
  const opened = Object.fromEntries([...app.querySelectorAll('details')].map((d) => [summaryKey(d), d.open]));
  await renderView();
  const screen = `${st.view}.${st.match?.createdAt}.${st.match?.round}.${st.match?.closed}`;
  if (screen === st.screen) app.querySelectorAll('details').forEach((d) => { const k = summaryKey(d); if (k in opened) d.open = opened[k]; });
  st.screen = screen;
  renderOverlay();
  settle();
}

async function renderView() {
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
  if (stage === 'legacy') renderLegacy();
  else if (stage === 'intro') renderIntro();
  else if (stage === 'rounds') renderRound();
  else if (stage === 'debate') renderDebate();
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
      app.innerHTML = `${errorBox(`Não consegui conectar à partida: ${e.message}`)}<button class="btn primary" onclick="location.reload()">Tentar de novo</button>`;
      return;
    }
  }
  return render();
}

/* ---------- ações ---------- */

/* ---------- convocação para um caso ---------- */

const inviteDocId = () => (settings.test ? 'convite-teste' : 'convite');
const INVITE_TTL = 12 * 60 * 60 * 1000;
const freshInvite = () => (st.invite && Date.now() - Date.parse(st.invite.at) < INVITE_TTL ? st.invite : null);
const callPhrase = (from, title) => `${from} está te convocando para resolver o caso “${title}”.`;

const matchFinished = () => {
  const m = st.match;
  return !!m && (m.closed || m.archived || (st.caseData?.id === m.caseId && stageOf() === 'result'));
};

async function sendInvite(killer) {
  const c = st.registry.find((x) => x.id === st.pendingCase);
  if (!c) return;
  if (st.match && !matchFinished() && !confirm('Quando a convocação for aceita, este caso substitui a partida atual. Continuar?')) return;
  st.invite = { caseId: c.id, title: c.title, level: c.level || 'easy', killer: !!killer, remote: isRemote(), from: me(), at: new Date().toISOString() };
  render();
  await st.backend.save(inviteDocId(), st.invite);
}

async function acceptInvite() {
  const inv = freshInvite();
  if (!inv) return render();
  st.invite = null;
  st.match = newMatch(inv.caseId, inv);
  st.draft = null;
  st.finalDraft = {};
  settings.playMode = inv.remote ? 'remote' : 'together';
  saveSettings();
  go('game');
  await saveWhole();
  await st.backend.remove(inviteDocId());
}

async function dropInvite(declined) {
  const inv = st.invite;
  st.invite = null;
  render();
  if (declined && inv) await st.backend.save(inviteDocId(), { ...inv, declined: me() });
  else await st.backend.remove(inviteDocId());
}

function applyInvite(inv) {
  const old = st.invite;
  if (sameDoc(old, inv)) return;
  if (inv?.declined) {
    st.invite = null;
    if (inv.from === me() && inv.declined !== me()) {
      alertUser(`${inv.declined} não pode investigar “${inv.title}” agora.`);
      st.backend.remove(inviteDocId()).catch(() => {});
    }
    return render();
  }
  st.invite = inv;
  if (freshInvite() && inv.from !== me() && inv.at !== old?.at) alertUser(callPhrase(inv.from, inv.title));
  render();
}

// Janelas que aparecem por cima de qualquer tela: convocação e pedido para avançar.
function renderOverlay() {
  let el = document.getElementById('overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'overlay';
    document.body.appendChild(el);
  }
  const html = unlocked && player && st.synced ? overlayHtml() : '';
  if (el.dataset.html !== html) {
    el.innerHTML = html;
    el.dataset.html = html;
  }
}

function overlayHtml() {
  const who = me(), other = partnerOf(who);
  const inv = freshInvite();
  if (inv && inv.from === other) {
    return `
      <div class="modal-back"><section class="modal" role="dialog" aria-modal="true">
        <p class="q-label">${icon('campaign')} Convocação</p>
        <h2>${esc(callPhrase(inv.from, inv.title))}</h2>
        <p>${levelChip(inv.level)}${inv.killer ? ` · ${icon('skull')} modo assassino` : ''} · ${inv.remote ? 'a distância' : 'juntinhos'}</p>
        ${st.match && !matchFinished() ? '<p class="muted small">Aceitar substitui a partida que está em andamento.</p>' : ''}
        <button class="btn primary big-btn" data-act="accept-invite">${icon('check')} Aceitar o caso</button>
        <button class="btn" data-act="decline-invite">${icon('close')} Agora não</button>
      </section></div>`;
  }
  const m = st.match, c = st.caseData;
  if (st.view !== 'game' || !m || !c || c.id !== m.caseId) return '';
  const stage = stageOf();
  const key = stage === 'rounds' ? m.round : stage === 'debate' ? 'debate' : stage === 'final' ? 'final' : null;
  const ready = m.ready?.[key] || {};
  if (key === null || !ready[other] || ready[who] || !aliveOf(m, c).includes(who)) return '';
  // Quem está corrigindo a resposta ainda não tem o que confirmar.
  if (key !== 'debate' && !(key === 'final' ? m.finals?.[who] : m.answers?.[key]?.[who])) return '';
  const what = key === 'debate' ? 'encerrar o debate e abrir a conclusão' : key === 'final' ? 'abrir o veredito' : key === c.rounds.length ? 'ir para o debate final' : 'ir para a próxima etapa';
  return `
    <div class="modal-back"><section class="modal" role="dialog" aria-modal="true">
      <h2>${esc(other)} quer ${what}.</h2>
      <p class="muted">Depois de avançar, não dá mais para corrigir a resposta.</p>
      <button class="btn primary big-btn" data-act="ready" data-key="${key}">${icon('check')} Confirmar</button>
      ${key === 'debate' ? '' : `<button class="btn" data-act="fix" data-key="${key}">${icon('edit')} Corrigir minha resposta</button>`}
      <button class="btn" data-act="not-yet" data-key="${key}">${icon('hourglass_top')} Ainda não</button>
    </section></div>`;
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

const roundKey = (key) => (/^\d+$/.test(key) ? Number(key) : key);

async function setReady(key) {
  beep(520, 0.3);
  await patch({ [`ready.${key}.${me()}`]: true });
}

const cancelReady = (key, who) => patch({ [`ready.${key}.${who}`]: null });

// Libera a resposta para mudar. Só vale se a partida ainda não avançou.
async function fixAnswer(key) {
  const who = me();
  const k = roundKey(key);
  const mine = k === 'final' ? st.match.finals?.[who] : st.match.answers?.[k]?.[who];
  if (k === 'final') st.finalDraft = { ...mine };
  else st.draft = { round: k, value: mine };
  let done = false;
  try {
    await transact((d) => {
      done = !d.closed && (k === 'final' || d.round === k);
      return done ? { [k === 'final' ? `finals.${who}` : `answers.${k}.${who}`]: null, [`ready.${k}`]: {} } : null;
    });
    if (!done) toast('A partida já avançou, não dá mais para corrigir.');
  } catch {
    toast('Sem conexão. Tente de novo em instantes.');
  }
  document.getElementById('pergunta')?.scrollIntoView({ behavior: 'smooth' });
}

async function ackIntro() {
  await patch({ [`answers.0.${me()}`]: 'ok', [`times.0.${me()}`]: new Date().toISOString() });
}

async function answerRound(form) {
  const choice = new FormData(form).get('choice');
  if (!choice) return;
  const m = st.match, who = me();
  if (killerState(m, st.caseData).dead[who] || m.answers?.[m.round]?.[who]) return render();
  st.draft = null;
  beep(300, 0.25);
  await patch({ [`answers.${m.round}.${who}`]: choice, [`times.${m.round}.${who}`]: new Date().toISOString() });
}

async function answerFinal(form) {
  const who = me(), other = partnerOf(who);
  const fd = new FormData(form);
  const agree = fd.get('agree') === 'on';
  const vals = { ...Object.fromEntries(FINAL_KEYS.map((k) => [k, fd.get(k) || null])), agree };
  if (agree) vals.culprit = null;
  if (FINAL_KEYS.some((k) => !vals[k] && !(agree && k === 'culprit'))) return toast('Preencha todos os campos.');
  let clash = false;
  try {
    // Os dois não podem concordar um com o outro: alguém precisa apontar o nome.
    await transact((d) => {
      clash = agree && !!d.finals?.[other]?.agree;
      return clash ? null : { [`finals.${who}`]: vals, [`times.final.${who}`]: new Date().toISOString() };
    });
  } catch {
    return toast('Sem conexão. Tente de novo em instantes.');
  }
  if (clash) {
    st.finalDraft = { ...vals, agree: false };
    render();
    return toast(`${other} já concordou com você. Escolha o culpado.`);
  }
  st.finalDraft = {};
  beep(300, 0.25);
  render();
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
  if (emoji === '📣') toast(`Convocação enviada para ${partnerOf(me())}.`);
}

function callWhatsApp() {
  const title = freshInvite()?.title || st.registry.find((c) => c.id === st.match?.caseId)?.title;
  const text = title ? callPhrase(me(), title) : `${me()} está te convocando para investigar um caso no Mysteries.`;
  window.open(`https://wa.me/?text=${encodeURIComponent(`${text} 🔎 ${APP_URL}`)}`, '_blank', 'noopener');
}

function storyPrompt(levelId) {
  const l = levelOf(levelId);
  return `Gerar uma nova história de nível ${l.name} (${l.min} a ${l.max} etapas) para o Mysteries - SS, seguindo docs/case-schema.md (versão 5): investigação em ordem cronológica (descoberta, cena detalhada, testemunhas, laboratório, interrogatórios), linha do tempo, perguntas para debate e pegadinhas de acordo com o nível. Salvar em cases/ e atualizar cases/index.json.`;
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
    await backend.remove('convite-teste');
  } catch (e) {
    toast(`Não consegui apagar: ${e.message}`);
    return;
  }
  Object.keys(localStorage).filter((k) => k.startsWith('mystress.trechos-teste.')).forEach((k) => localStorage.removeItem(k));
  if (settings.test) {
    st.match = null;
    st.invite = null;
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
    case 'invite': return sendInvite(document.getElementById('killer-toggle')?.checked);
    case 'cancel-invite': return dropInvite(false);
    case 'accept-invite': return acceptInvite();
    case 'decline-invite': return dropInvite(true);
    case 'ready': return setReady(el.dataset.key);
    case 'unready': return cancelReady(el.dataset.key, me());
    case 'not-yet': return cancelReady(el.dataset.key, partnerOf(me()));
    case 'fix': return fixAnswer(el.dataset.key);
    case 'enable-notify': return handleSetting('notify', true);
    case 'sync':
      try {
        await refresh(true);
        return toast('Partida atualizada.');
      } catch { return toast('Sem conexão. Tente de novo em instantes.'); }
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
  if (t.form?.id === 'final-form') {
    st.finalDraft = { ...st.finalDraft, [t.name]: t.name === 'agree' ? t.checked : t.value };
    if (t.name === 'agree') render();
  }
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

// Voltou para o app (tela desbloqueada, outra aba, rede de volta): pede o PIN se passou de 12h e busca a etapa atual.
let lastWake = 0;
function onWake() {
  if (document.hidden || !unlocked) return;
  if (!loginValid()) {
    unlocked = false;
    render();
    return;
  }
  if (Date.now() - lastWake < 1500) return;
  lastWake = Date.now();
  refresh(true).catch(() => {});
}
document.addEventListener('visibilitychange', onWake);
['focus', 'pageshow', 'online'].forEach((ev) => window.addEventListener(ev, onWake));

// Garantia extra enquanto o app está na tela: confere a partida a cada 15 segundos.
setInterval(() => {
  if (!document.hidden && unlocked && st.synced) refresh().catch(() => {});
}, 15000);

boot().finally(() => window.fecharAbertura?.());
