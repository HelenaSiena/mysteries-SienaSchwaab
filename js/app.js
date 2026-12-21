import config from './config.js';

/* ---------- constantes ---------- */

const PLAYERS = ['Siena', 'Schwaab'];
const FINAL_KEYS = ['culprit', 'motive', 'weapon', 'location'];
const RULES = { round: 10, culprit: 40, motive: 20, weapon: 20, location: 20 };
const LEVELS = [
  { id: 'easy', name: 'Easy', min: 3, max: 7, lives: 2 },
  { id: 'medium', name: 'Medium', min: 8, max: 15, lives: 3 },
  { id: 'hard', name: 'Hard', min: 16, max: 20, lives: 4 },
  { id: 'heavy-hard', name: 'Heavy Hard', min: 21, max: 25, lives: 5 },
];
const levelOf = (id) => LEVELS.find((l) => l.id === id) || LEVELS[0];
const KEYS = {
  player: 'mystress.jogador',
  unlocked: 'mystress.desbloqueado',
  settings: 'mystress.config',
};
const DOC_ICON = { documento: 'description', depoimento: 'record_voice_over', foto: 'photo_camera', relatorio: 'assignment' };

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const toastEl = document.getElementById('toast');

const st = {
  view: 'game',
  match: null,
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
  myLastUpdate: null,
};
let player = localStorage.getItem(KEYS.player);
let unlocked = sessionStorage.getItem(KEYS.unlocked) === '1';
let settings = { notify: false, sound: true, test: false, ...JSON.parse(localStorage.getItem(KEYS.settings) || '{}') };
const saveSettings = () => localStorage.setItem(KEYS.settings, JSON.stringify(settings));

// No modo teste, uma pessoa pode responder pelos dois.
const me = () => (settings.test && st.actingAs) || player;
const matchDocId = () => (settings.test ? `${config.matchId}-teste` : config.matchId);
const historyDocId = () => (settings.test ? 'historico-teste' : 'historico');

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
const paragraphs = (text, src) => String(text || '')
  .split(/\n\s*\n/)
  .map((p) => `<p data-src="${esc(src)}">${esc(p.trim())}</p>`)
  .join('');
const levelChip = (id) => `<span class="lvl lvl-${esc(levelOf(id).id)}">${levelOf(id).name}</span>`;

function testBar() {
  if (!settings.test) return '';
  const who = me();
  return `
    <section class="panel test-bar">
      <p>${icon('science')} <strong>Modo teste</strong>: partida separada da real. Respondendo como:</p>
      <div class="chips">${PLAYERS.map((p) => `<button class="chip ${p === who ? 'on' : ''}" data-act="act-as" data-who="${p}">${p}</button>`).join('')}</div>
    </section>`;
}

const caseHeader = (c) => `
  ${testBar()}
  <header class="case-head">
    <span class="tape"></span>
    <h1>${esc(c.title)}</h1>
    <p class="muted">${levelChip(c.level)} · ${c.rounds.length} rodadas${st.match?.killer ? ` · ${icon('skull')} modo assassino` : ''}</p>
  </header>`;

/* ---------- som e notificações ---------- */

let audioCtx;
function beep() {
  if (!settings.sound) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(660, t);
    o.frequency.exponentialRampToValueAtTime(440, t + 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g).connect(audioCtx.destination);
    o.start(t);
    o.stop(t + 0.45);
  } catch { /* sem som */ }
}

async function alertUser(msg) {
  beep();
  toast(msg);
  navigator.vibrate?.(150);
  if (settings.notify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try {
      const reg = await navigator.serviceWorker.ready;
      reg.showNotification('Mystress - SS', { body: msg, icon: 'icon.svg', tag: 'mystress' });
    } catch { /* sem notificação */ }
  }
}

// Avisa só sobre o que o outro jogador fez (não sobre as próprias ações).
function notifyChanges(old, m) {
  if (!old || !m || settings.test) return;
  if (m.updated && m.updated === st.myLastUpdate) return;
  if (m.createdAt !== old.createdAt) return alertUser('Uma nova partida começou.');
  if (m.round > old.round) return alertUser(m.round === 1 ? 'A rodada 1 começou.' : `Rodada ${m.round} liberada.`);
  const other = PLAYERS.find((p) => p !== player);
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

function localBackend() {
  const key = (id) => `mystress.doc.${id}`;
  return {
    async load(id) {
      const raw = localStorage.getItem(key(id));
      return raw ? JSON.parse(raw) : null;
    },
    async save(id, data) {
      localStorage.setItem(key(id), JSON.stringify(data));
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

async function commit() {
  st.match.updated = new Date().toISOString();
  st.myLastUpdate = st.match.updated;
  await st.backend.save(matchDocId(), st.match);
  render();
}

const newMatch = (caseId, killer) => ({
  caseId,
  round: 0,
  answers: {},
  finals: {},
  killer: !!killer,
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
    dead: Object.keys(ks.dead),
  };
  const doc = (await st.backend.load(historyDocId())) || { items: [] };
  if (!doc.items.some((i) => i.key === item.key)) doc.items.unshift(item);
  await st.backend.save(historyDocId(), doc);
  st.history = doc.items;
  await st.backend.save(matchDocId(), m);
}

/* ---------- trechos salvos (só no aparelho de quem salvou) ---------- */

const snipKey = () => `mystress.trechos.${player}.${st.match?.caseId}`;
const getSnips = () => JSON.parse(localStorage.getItem(snipKey()) || '[]');
function addSnip(text, from) {
  const list = getSnips();
  if (!list.some((s) => s.text === text)) list.push({ text, from });
  localStorage.setItem(snipKey(), JSON.stringify(list));
}
function delSnip(i) {
  const list = getSnips();
  list.splice(i, 1);
  localStorage.setItem(snipKey(), JSON.stringify(list));
}

function snipsPanel() {
  const list = getSnips();
  return `
    <section class="panel">
      <h3>${icon('bookmarks')} Meus trechos</h3>
      <p class="muted">Selecione qualquer trecho da história e toque em "Salvar trecho". Só você vê.</p>
      ${list.length
        ? `<ul class="snips">${list.map((s, i) => `
            <li>
              <blockquote>${esc(s.text)}</blockquote>
              <div class="snip-meta"><span class="muted">${esc(s.from)}</span>
                <button class="icon-btn small" data-act="del-snip" data-i="${i}" title="Apagar">${icon('delete')}</button>
              </div>
            </li>`).join('')}</ul>`
        : '<p class="muted">Nenhum trecho salvo ainda.</p>'}
    </section>`;
}

const snipBtn = document.createElement('button');
snipBtn.className = 'snip-btn';
snipBtn.hidden = true;
snipBtn.innerHTML = `${icon('bookmark_add')} Salvar trecho`;
document.body.appendChild(snipBtn);
let pendingSnip = null;
let snipHide;

document.addEventListener('selectionchange', () => {
  const sel = document.getSelection();
  const text = sel ? sel.toString().replace(/\s+/g, ' ').trim() : '';
  const node = sel?.anchorNode;
  const el = node && (node.nodeType === 1 ? node : node.parentElement);
  const src = el?.closest?.('[data-src]');
  clearTimeout(snipHide);
  if (text.length >= 3 && src && st.match) {
    pendingSnip = { text, from: src.dataset.src };
    snipBtn.hidden = false;
  } else {
    // Espera um pouco: tocar no botão pode limpar a seleção antes do clique.
    snipHide = setTimeout(() => { snipBtn.hidden = true; pendingSnip = null; }, 700);
  }
});

snipBtn.addEventListener('click', () => {
  if (!pendingSnip) return;
  addSnip(pendingSnip.text, pendingSnip.from);
  pendingSnip = null;
  snipBtn.hidden = true;
  document.getSelection()?.removeAllRanges();
  toast('Trecho salvo em "Meus trechos".');
  render();
});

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
  st.view = e.state?.view || 'game';
  render();
});
history.replaceState({ root: true }, '');
history.pushState({ view: 'game' }, '');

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

/* ---------- telas ---------- */

function renderLogin() {
  app.innerHTML = `
    <section class="login">
      <div>${icon('policy').replace('material-symbols-outlined', 'material-symbols-outlined big')}</div>
      <h1>Acesso restrito</h1>
      <p class="muted">Só Siena e Schwaab entram aqui.</p>
      <form id="login-form" class="card">
        <label class="field"><span>PIN de acesso</span>
          <input name="pin" type="password" autocomplete="off" required>
        </label>
        <button class="btn primary" type="submit">Entrar</button>
        <p class="error">${esc(st.error)}</p>
      </form>
    </section>`;
}

function renderPlayer() {
  app.innerHTML = `
    <section class="login">
      <h1>Quem está jogando?</h1>
      <p class="muted">Fica salvo neste aparelho. Dá para trocar nas configurações.</p>
      <div class="players">
        ${PLAYERS.map((p) => `<button class="player" data-player="${p}">${icon('person')} ${p}</button>`).join('')}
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
      ${toggleRow('notify', 'Notificações', 'Avisa quando o outro jogador responder ou quando uma rodada nova abrir, mesmo com o app em segundo plano.')}
      ${toggleRow('sound', 'Som do app', 'Toca um aviso curto quando algo acontece na partida.')}
      ${toggleRow('test', 'Modo teste', 'Para testar sozinha: você responde pelos dois jogadores, numa partida separada da partida real.')}
    </section>
    <section class="panel">
      <button class="btn danger" data-act="lock">${icon('lock')} Bloquear o app</button>
    </section>`;
}

function renderPick() {
  const played = new Set(st.history.map((h) => h.caseId));
  const sections = LEVELS.map((l) => {
    const list = st.registry.filter((c) => (c.level || 'easy') === l.id);
    return `
      <section class="panel">
        <h3>${levelChip(l.id)} <span class="muted small">${l.min} a ${l.max} rodadas</span></h3>
        ${list.length
          ? `<ul class="case-list">${list.map((c) => `
              <li><button class="case" data-case="${esc(c.id)}">
                <strong>${esc(c.title)}</strong>
                <span class="muted">${c.rounds ?? '?'} rodadas${played.has(c.id) ? ` · ${icon('check')} já jogado` : ''}</span>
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
        <button class="btn" data-act="continue">${icon('arrow_back')} Voltar para a partida atual</button>
        <button class="btn danger" data-act="restart">${icon('restart_alt')} Reiniciar esta história</button>` : ''}
    </section>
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

function renderSetup() {
  const c = st.registry.find((x) => x.id === st.pendingCase);
  if (!c) return go('pick');
  const l = levelOf(c.level);
  app.innerHTML = `
    ${testBar()}
    <section class="panel">
      <span class="tape"></span>
      <h2>${esc(c.title)}</h2>
      <p>${levelChip(l.id)} · ${c.rounds} rodadas</p>
      <label class="toggle">
        <input type="checkbox" id="killer-toggle">
        <span><strong>${icon('skull')} Modo assassino</strong><br>
        <span class="muted">Cada resposta errada numa rodada aumenta o seu perigo. Com ${l.lives} erros, o assassino pega você. Se pegar os dois, ele vence.</span></span>
      </label>
      <button class="btn primary" data-act="start">${icon('play_arrow')} Começar</button>
      <button class="btn" data-go="pick">Voltar</button>
    </section>`;
}

function dossierItem(d) {
  let art = '';
  if (d.image) {
    art = `<img class="ill" data-act="zoom" data-src-img="${esc(d.image)}" data-title="${esc(d.title)}" src="${esc(d.image)}" alt="${esc(d.title)}" title="Toque para ampliar">`;
  } else if (d.type === 'foto') {
    art = `<div class="photo-art">${icon('photo_camera')}<span>${esc(d.caption || '')}</span></div>`;
  }
  const caption = d.image && d.caption ? `<p class="caption">${esc(d.caption)}</p>` : '';
  return `
    <article class="doc ${esc(d.type)}">
      <header>${icon(DOC_ICON[d.type] || 'folder')}<h4>${esc(d.title)}</h4></header>
      ${art}${caption}
      ${paragraphs(d.body, d.title)}
    </article>`;
}

function discoveriesPanel(c, upTo) {
  const list = c.rounds.filter((r) => r.number <= upTo && r.reveal);
  if (!list.length) return '';
  return `
    <section class="panel">
      <h3>${icon('search')} Descobertas</h3>
      ${list.map((r) => `<p data-src="Descoberta da rodada ${r.number}"><strong>Rodada ${r.number}:</strong> ${esc(r.reveal)}</p>`).join('')}
    </section>`;
}

function dangerPanel(m, c) {
  if (!m.killer) return '';
  const ks = killerState(m, c);
  const who = me();
  const other = PLAYERS.find((p) => p !== who);
  const mine = ks.dead[who]
    ? `${icon('skull')} Você morreu na rodada ${ks.dead[who]}.`
    : `Seu perigo: <span class="dots">${'●'.repeat(ks.errors[who])}${'○'.repeat(ks.limit - ks.errors[who])}</span>`;
  const theirs = ks.dead[other] ? `${icon('skull')} ${esc(other)} morreu na rodada ${ks.dead[other]}.` : `${esc(other)} ainda está vivo.`;
  return `<section class="panel danger-panel"><p>${mine}</p><p class="muted">${theirs}</p></section>`;
}

const deathBox = (c, round) => `
  <div class="death">
    <p>${icon('skull')} <strong>O assassino pegou você na rodada ${round}.</strong></p>
    <p>${esc(c.killer?.deathText || 'Você chegou perto demais da verdade.')}</p>
    <p class="muted">Você ainda acompanha o caso, mas não responde mais.</p>
  </div>`;

function renderIntro() {
  const c = st.caseData, m = st.match, who = me();
  const ans = (m.answers || {})[0] || {};
  const bothDone = PLAYERS.every((p) => ans[p]);
  app.innerHTML = `
    ${caseHeader(c)}
    <section class="panel">
      <h2>${icon('menu_book')} Introdução</h2>
      <article class="doc depoimento intro">${paragraphs(c.intro?.text || c.synopsis, 'Introdução')}</article>
      <p class="muted hint">${icon('touch_app')} Segure o dedo sobre um trecho para selecionar e toque em "Salvar trecho".</p>
      ${ans[who]
        ? `<p class="status">${icon('check_circle')} Você leu.${bothDone ? '' : ' Aguardando o outro jogador…'}</p>`
        : `<button class="btn primary" data-act="ack-intro">${icon('check')} Li a introdução</button>`}
      ${bothDone
        ? `<p class="status ok">${icon('lock_open')} Os dois leram.</p>
           <button class="btn primary" data-act="next-round">Começar a rodada 1</button>`
        : ''}
    </section>
    ${snipsPanel()}`;
}

function renderRound() {
  const m = st.match, c = st.caseData, r = m.round, who = me();
  const rd = c.rounds.find((x) => x.number === r);
  const ans = (m.answers || {})[r] || {};
  const ks = killerState(m, c);
  const alive = PLAYERS.filter((p) => !ks.dead[p]);
  const allDone = alive.every((p) => ans[p]);
  const released = new Set(c.rounds.filter((x) => x.number <= r).flatMap((x) => x.clues || []));
  const clues = c.dossier.filter((d) => released.has(d.id));
  const q = rd.question;

  let action;
  if (ks.dead[who]) {
    action = deathBox(c, ks.dead[who]);
  } else if (ans[who]) {
    action = `<p class="status">${icon('check_circle')} Sua resposta está registrada.${allDone ? '' : ' Aguardando o outro jogador…'}</p>`;
  } else {
    const draft = st.draft?.round === r ? st.draft.value : null;
    action = `
      <form id="round-form">
        ${q.options.map((o) => `
          <label class="option"><input type="radio" name="choice" value="${esc(o)}" ${o === draft ? 'checked' : ''} required><span>${esc(o)}</span></label>`).join('')}
        <button class="btn primary" type="submit">${icon('lock')} Já sei minha resposta</button>
      </form>`;
  }

  const after = allDone
    ? `${rd.reveal ? `<div class="reveal-box"><p data-src="Descoberta da rodada ${r}">${icon('search')} ${esc(rd.reveal)}</p></div>` : ''}
       <button class="btn primary" data-act="next-round">${r < c.rounds.length ? 'Próxima rodada' : 'Ir para a acusação final'}</button>`
    : '';

  app.innerHTML = `
    ${caseHeader(c)}
    <section class="panel">
      <h2>${icon('gavel')} Rodada ${r} de ${c.rounds.length}</h2>
      <p class="muted">Você está jogando como <strong>${esc(who)}</strong>.</p>
    </section>
    ${dangerPanel(m, c)}
    <section class="panel">
      <h3>${esc(q.text)}</h3>
      ${action}
      ${after}
    </section>
    <section class="panel">
      <h3>Dossiê</h3>
      <div class="dossier">${clues.map(dossierItem).join('')}</div>
    </section>
    ${discoveriesPanel(c, r - 1)}
    <section class="panel">
      <h3>Suspeitos</h3>
      <ul class="suspects">${c.suspects.map((s) => `<li data-src="Suspeitos"><strong>${esc(s.name)}</strong> <span class="muted">· ${esc(s.role)}</span></li>`).join('')}</ul>
    </section>
    <details class="panel">
      <summary><strong>${icon('menu_book')} Reler a introdução</strong></summary>
      <article class="doc depoimento intro">${paragraphs(c.intro?.text || c.synopsis, 'Introdução')}</article>
    </details>
    ${snipsPanel()}`;
}

function renderFinal() {
  const c = st.caseData, m = st.match, who = me();
  const ks = killerState(m, c);
  let body;
  if (ks.dead[who]) {
    body = `${deathBox(c, ks.dead[who])}<p class="status">Aguardando a acusação de quem sobreviveu…</p>`;
  } else if ((m.finals || {})[who]) {
    body = `<p class="status">${icon('check_circle')} Sua acusação está registrada. Aguardando o outro jogador…</p>`;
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
        <button class="btn primary" type="submit">${icon('lock')} Confirmar acusação</button>
      </form>`;
  }
  app.innerHTML = `
    ${caseHeader(c)}
    <section class="panel">
      <h2>${icon('gavel')} Acusação final</h2>
      ${body}
    </section>
    ${dangerPanel(m, c)}
    ${discoveriesPanel(c, c.rounds.length)}
    ${snipsPanel()}`;
}

function accusationView(c, m, p, deadRound) {
  const f = (m.finals || {})[p];
  if (!f) {
    return `<div class="acc"><h4>${esc(p)}</h4><p class="muted">${deadRound ? `${icon('skull')} Morto na rodada ${deadRound}, sem acusação.` : 'Não respondeu.'}</p></div>`;
  }
  const row = (label, value, ok) => `<li>${esc(label)}: ${esc(value)} ${icon(ok ? 'check' : 'close')}</li>`;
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
  const verdict = killerWon ? 'Ninguém venceu: o assassino pegou os dois.' : tie ? 'Empate!' : `${rows[0].p} venceu.`;

  app.innerHTML = `
    ${caseHeader(c)}
    ${killerWon ? `<section class="panel death">${icon('skull')} <strong>O assassino venceu.</strong> Os dois foram pegos antes de fechar o caso.</section>` : ''}
    <section class="panel reveal">
      <h2>${icon('verified')} A verdade</h2>
      <dl>
        <dt>Culpado</dt><dd>${esc(suspectName(c, s.culprit))}</dd>
        <dt>Motivo</dt><dd>${esc(s.motive)}</dd>
        <dt>Arma</dt><dd>${esc(s.weapon)}</dd>
        <dt>Local</dt><dd>${esc(s.location)}</dd>
      </dl>
      ${s.explanation ? paragraphs(s.explanation, 'Solução') : ''}
    </section>
    <section class="panel">
      <h2>Placar</h2>
      <ol class="scoreboard">
        ${rows.map((r) => `<li><span>${esc(r.p)}${ks.dead[r.p] ? ` ${icon('skull')}` : ''} <span class="muted">(${r.rounds} acertos nas rodadas)</span></span><strong>${r.total} pts</strong></li>`).join('')}
      </ol>
      <p class="status ok">${esc(verdict)}</p>
    </section>
    <section class="panel">
      <h3>Acusações</h3>
      ${PLAYERS.map((p) => accusationView(c, m, p, ks.dead[p])).join('')}
    </section>
    ${discoveriesPanel(c, c.rounds.length)}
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
            <span class="muted">${new Date(h.finishedAt).toLocaleDateString('pt-BR')} · ${levelOf(h.level).name} · ${h.rounds} rodadas${h.killer ? ' · modo assassino' : ''}</span>
            <div>${ps.map((x) => `${esc(x.p)}: ${x.v} pts${dead.includes(x.p) ? ` ${icon('skull')}` : ''}`).join(' · ')}</div>
            <div class="status ok">${esc(verdict)}</div>
          </article>`;
      }).join('') : '<p class="muted">Nenhum caso finalizado ainda.</p>'}
    </section>`;
}

async function render() {
  const navItems = [['pick', 'home', 'Casos'], ['history', 'history', 'Histórico'], ['settings', 'settings', 'Configurações']];
  nav.innerHTML = unlocked && player
    ? navItems.map(([v, i, t]) => `<button class="icon-btn ${st.view === v ? 'on' : ''}" data-go="${v}" title="${t}" aria-label="${t}">${icon(i)}</button>`).join('')
    : '';
  if (!unlocked) return renderLogin();
  if (!player) return renderPlayer();
  if (st.view === 'settings') return renderSettings();
  if (st.view === 'history') return renderHistory();
  if (st.view === 'setup') return renderSetup();
  if (!st.match || st.view === 'pick') return renderPick();
  try {
    await ensureCase();
  } catch (e) {
    app.innerHTML = `${errorBox(e.message)}<button class="btn" data-go="pick">Ver casos</button>`;
    return;
  }
  const stage = stageOf();
  if (stage === 'intro') return renderIntro();
  if (stage === 'rounds') return renderRound();
  if (stage === 'final') return renderFinal();
  return renderResult();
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

async function startMatch(caseId, killer) {
  const m = st.match;
  const finished = m && st.caseData?.id === m.caseId && stageOf() === 'result';
  if (m && !finished && !confirm('Começar este caso substitui a partida atual. Continuar?')) return;
  st.match = newMatch(caseId, killer);
  st.draft = null;
  st.finalDraft = {};
  st.view = 'game';
  history.pushState({ view: 'game' }, '');
  await commit();
}

async function restartMatch() {
  if (!st.match) return;
  if (!confirm('Reiniciar esta história apaga as respostas dos dois e volta para a introdução. Continuar?')) return;
  st.match = { ...newMatch(st.match.caseId, st.match.killer), restarts: (st.match.restarts || 0) + 1 };
  st.draft = null;
  st.finalDraft = {};
  st.view = 'game';
  history.pushState({ view: 'game' }, '');
  await commit();
}

async function nextRound() {
  const m = st.match, c = st.caseData;
  const ans = (m.answers || {})[m.round] || {};
  const alive = m.round === 0 ? PLAYERS : aliveOf(m, c);
  if (!alive.every((p) => ans[p])) return toast('Os dois precisam responder antes.');
  m.round += 1;
  st.draft = null;
  window.scrollTo(0, 0);
  await commit();
}

async function ackIntro() {
  const m = st.match;
  m.answers ||= {};
  m.answers[0] ||= {};
  m.answers[0][me()] = 'ok';
  await commit();
}

async function answerRound(form) {
  const choice = new FormData(form).get('choice');
  if (!choice) return;
  const m = st.match, who = me();
  if (killerState(m, st.caseData).dead[who]) return render();
  m.answers ||= {};
  m.answers[m.round] ||= {};
  if (m.answers[m.round][who]) return render();
  m.answers[m.round][who] = choice;
  st.draft = null;
  await commit();
}

async function answerFinal(form) {
  const fd = new FormData(form);
  const vals = Object.fromEntries(FINAL_KEYS.map((k) => [k, fd.get(k)]));
  if (Object.values(vals).some((v) => !v)) return toast('Preencha todos os campos.');
  st.match.finals ||= {};
  st.match.finals[me()] = vals;
  st.finalDraft = {};
  await commit();
}

function storyPrompt(levelId) {
  const l = levelOf(levelId);
  return `Gerar uma nova história de nível ${l.name} (${l.min} a ${l.max} rodadas) para o Mystress - SS, seguindo docs/case-schema.md (versão 3): introdução detalhada, uma descoberta por rodada e pegadinhas de acordo com o nível. Salvar em cases/ e atualizar cases/index.json.`;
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
    return render();
  }
  unlocked = true;
  st.error = '';
  sessionStorage.setItem(KEYS.unlocked, '1');
  return boot();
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
    case 'restart': return restartMatch();
    case 'start': return startMatch(st.pendingCase, document.getElementById('killer-toggle')?.checked);
    case 'next-round': return nextRound();
    case 'ack-intro': return ackIntro();
    case 'zoom': openViewer(el.dataset.srcImg, el.dataset.title); return;
    case 'del-snip':
      delSnip(Number(el.dataset.i));
      return render();
    case 'story-level':
      st.storyLevel = el.dataset.level;
      return render();
    case 'gen-story': return genStory();
    case 'act-as':
      st.actingAs = el.dataset.who;
      st.draft = null;
      st.finalDraft = {};
      return render();
    case 'lock':
      sessionStorage.removeItem(KEYS.unlocked);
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
  }
}

// Guarda a escolha enquanto a tela é redesenhada por uma atualização do outro jogador.
function onChange(e) {
  const t = e.target;
  if (t.dataset?.setting) return handleSetting(t.dataset.setting, t.checked);
  if (t.name === 'choice') st.draft = { round: st.match?.round, value: t.value };
  if (t.form?.id === 'final-form') st.finalDraft = { ...st.finalDraft, [t.name]: t.value };
}

document.addEventListener('click', onClick);
document.addEventListener('submit', onSubmit);
document.addEventListener('change', onChange);

boot();
