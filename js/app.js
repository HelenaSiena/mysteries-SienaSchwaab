import config from './config.js';

const PLAYERS = ['Siena', 'Schwaab'];
const FINAL_KEYS = ['culprit', 'motive', 'weapon', 'location'];
const RULES = { round: 10, culprit: 40, motive: 20, weapon: 20, location: 20 };
const KEYS = {
  player: 'mystress.jogador',
  imported: 'mystress.casosImportados',
  unlocked: 'mystress.desbloqueado',
};
const DOC_ICON = { documento: 'description', depoimento: 'record_voice_over', foto: 'photo_camera', relatorio: 'assignment' };
const STORY_REQUEST = 'Gerar uma nova história de mistério para o Mystress - SS, no formato de docs/case-schema.md, modo hard com pegadinhas, salvar em cases/ e atualizar cases/index.json.';

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const toastEl = document.getElementById('toast');

const st = { view: 'game', match: null, caseData: null, registry: [], backend: null, synced: false, error: '' };
let player = localStorage.getItem(KEYS.player);
let unlocked = sessionStorage.getItem(KEYS.unlocked) === '1';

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
  toast.timer = setTimeout(() => { toastEl.hidden = true; }, 2800);
}
function errorBox(msg) {
  return `<section class="panel"><p class="error">${esc(msg)}</p></section>`;
}
const caseHeader = (c) => `
  <header class="case-head">
    <span class="tape"></span>
    <h1>${esc(c.title)}</h1>
    ${c.synopsis ? `<p class="muted">${esc(c.synopsis)}</p>` : ''}
  </header>`;
const suspectName = (c, id) => c.suspects.find((s) => s.id === id)?.name ?? id;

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

/* ---------- armazenamento da partida ---------- */

function localBackend() {
  const key = `mystress.partida.${config.matchId}`;
  return {
    async load() {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    },
    async save(match) {
      localStorage.setItem(key, JSON.stringify(match));
    },
    subscribe(cb) {
      const handler = (e) => { if (e.key === key && e.newValue) cb(JSON.parse(e.newValue)); };
      window.addEventListener('storage', handler);
      return () => window.removeEventListener('storage', handler);
    },
  };
}

async function firestoreBackend() {
  const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
  const { initializeApp } = await import(`${SDK}/firebase-app.js`);
  const auth = await import(`${SDK}/firebase-auth.js`);
  const fs = await import(`${SDK}/firebase-firestore.js`);
  const app = initializeApp(config.firebase);
  // Login anônimo: as regras do Firestore exigem request.auth != null.
  await auth.signInAnonymously(auth.getAuth(app));
  const db = fs.getFirestore(app);
  const ref = fs.doc(db, 'partidas', config.matchId);
  return {
    async load() {
      const snap = await fs.getDoc(ref);
      return snap.exists() ? snap.data() : null;
    },
    async save(match) {
      await fs.setDoc(ref, match);
    },
    subscribe(cb) {
      return fs.onSnapshot(ref, (snap) => { if (snap.exists()) cb(snap.data()); });
    },
  };
}

/* ---------- casos ---------- */

async function loadRegistry() {
  const res = await fetch('cases/index.json', { cache: 'no-cache' });
  const repoCases = res.ok ? (await res.json()).cases || [] : [];
  const imported = JSON.parse(localStorage.getItem(KEYS.imported) || '[]');
  return [
    ...repoCases.map((c) => ({ ...c })),
    ...imported.map((c) => ({ id: c.id, title: c.title, themes: c.themes || [], data: c })),
  ];
}

async function fetchCase(entry) {
  if (entry.data) return entry.data;
  const res = await fetch(`cases/${entry.file}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Não consegui abrir o caso (${res.status}).`);
  return res.json();
}

async function ensureCase() {
  if (!st.match) { st.caseData = null; return; }
  if (st.caseData && st.caseData.id === st.match.caseId) return;
  const entry = st.registry.find((c) => c.id === st.match.caseId);
  if (!entry) throw new Error('Este aparelho não tem o caso desta partida. Importe-o nas configurações.');
  st.caseData = await fetchCase(entry);
}

function validateCase(c) {
  for (const k of ['id', 'title', 'suspects', 'dossier', 'rounds', 'solution', 'options']) {
    if (!(k in c)) throw new Error(`falta o campo "${k}"`);
  }
  if (!c.rounds.length) throw new Error('o caso precisa de rodadas');
  if (!c.suspects.some((s) => s.id === c.solution.culprit)) throw new Error('culpado da solução não está na lista de suspeitos');
  c.rounds.forEach((r) => {
    if (!r.question || !r.question.options.includes(r.question.answer)) {
      throw new Error(`resposta fora das opções na rodada ${r.number}`);
    }
  });
}

/* ---------- partida ---------- */

async function startSync() {
  st.registry = await loadRegistry();
  st.backend = config.firebase?.apiKey ? await firestoreBackend() : localBackend();
  st.match = await st.backend.load();
  st.backend.subscribe((m) => { st.match = m; render(); });
  st.synced = true;
}

async function commit() {
  st.match.updated = new Date().toISOString();
  await st.backend.save(st.match);
  render();
}

function newMatch(caseId) {
  return { caseId, round: 0, answers: {}, finals: {}, createdAt: new Date().toISOString() };
}

function stageOf() {
  const m = st.match, c = st.caseData;
  if (m.round === 0) return 'intro';
  if (m.round <= c.rounds.length) return 'rounds';
  const f = m.finals || {};
  return PLAYERS.every((p) => f[p]) ? 'result' : 'final';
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
  FINAL_KEYS.forEach((k) => {
    const expected = k === 'culprit' ? c.solution.culprit : c.solution[k];
    if (f[k] && f[k] === expected) total += rules[k];
  });
  return { total, rounds };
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

function renderSettings() {
  app.innerHTML = `
    <section class="panel">
      <h2>Configurações</h2>
      <p>Jogador neste aparelho: <strong>${esc(player)}</strong></p>
      <div class="players">
        ${PLAYERS.map((p) => `<button class="player ${p === player ? 'on' : ''}" data-player="${p}">${p}</button>`).join('')}
      </div>
    </section>
    <section class="panel">
      <h3>Importar caso (JSON)</h3>
      <p class="muted">Cole o JSON gerado pela thread Histórias. Ele fica só neste aparelho; para os dois, o caso precisa estar em cases/.</p>
      <form id="import-form">
        <textarea name="json" rows="8" required placeholder="{ &quot;id&quot;: &quot;caso-...&quot;, ... }"></textarea>
        <button class="btn" type="submit">${icon('upload')} Importar</button>
      </form>
    </section>
    <section class="panel">
      <button class="btn danger" data-act="lock">${icon('lock')} Bloquear o app</button>
    </section>`;
}

function renderPick() {
  const list = st.registry.length
    ? `<ul class="case-list">${st.registry.map((c) => `
        <li><button class="case" data-case="${esc(c.id)}">
          <strong>${esc(c.title)}</strong>
          <span class="muted">${esc((c.themes || []).join(' · '))}</span>
        </button></li>`).join('')}</ul>`
    : '<p class="muted">Nenhum caso disponível ainda. Gere um na thread Histórias e importe nas configurações.</p>';
  app.innerHTML = `
    <section class="panel">
      <h2>${icon('folder_open')} Casos</h2>
      <p class="muted">Escolha um caso para começar uma nova partida.${st.match ? ' A partida atual será substituída.' : ''}</p>
      ${list}
      ${st.match ? `<button class="btn" data-act="continue">${icon('arrow_back')} Voltar para a partida atual</button>
        <button class="btn danger" data-act="restart">${icon('restart_alt')} Reiniciar esta história</button>` : ''}
    </section>
    <section class="panel">
      <h3>Gerar uma história extra</h3>
      <p class="muted">O app não chama a IA sozinho. Abra a thread Histórias, copie o pedido e cole lá.</p>
      ${config.storiesUrl
        ? `<a class="btn primary" href="${esc(config.storiesUrl)}" target="_blank" rel="noopener">${icon('open_in_new')} Abrir a thread Histórias</a>`
        : '<p class="muted">Link da thread Histórias ainda não configurado.</p>'}
      <textarea id="story-request" readonly rows="3">${esc(STORY_REQUEST)}</textarea>
      <button class="btn" data-act="copy-request">${icon('content_copy')} Copiar pedido</button>
    </section>`;
}

const destaquesKey = () => `mystress.destaques.${player}.${st.match.caseId}`;
const getDestaques = () => JSON.parse(localStorage.getItem(destaquesKey()) || '[]');

function toggleDestaque(id) {
  const list = getDestaques();
  const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  localStorage.setItem(destaquesKey(), JSON.stringify(next));
}

function starBtn(id) {
  const on = getDestaques().includes(id);
  return `<button class="star ${on ? 'on' : ''}" data-act="star" data-id="${esc(id)}" title="Destacar">${icon(on ? 'bookmark' : 'bookmark_border')}</button>`;
}

function destaquesPanel() {
  const c = st.caseData;
  const ids = getDestaques();
  const items = [{ id: 'intro', title: 'Introdução', body: c.intro.text }, ...c.dossier];
  const saved = items.filter((i) => ids.includes(i.id));
  return `
    <section class="panel">
      <h3>${icon('bookmark')} Meus destaques</h3>
      <p class="muted">Só você vê estes destaques, neste aparelho.</p>
      ${saved.length
        ? saved.map((i) => `<p><strong>${esc(i.title)}:</strong> ${esc(i.body)}</p>`).join('')
        : '<p class="muted">Nada salvo ainda. Use o marcador nas pistas.</p>'}
    </section>`;
}

function dossierItem(d) {
  let art = '';
  if (d.image) {
    art = `<img class="ill" data-act="zoom" data-src="${esc(d.image)}" data-title="${esc(d.title)}" src="${esc(d.image)}" alt="${esc(d.title)}" title="Toque para ampliar">`;
  } else if (d.type === 'foto') {
    art = `<div class="photo-art">${icon('photo_camera')}<span>${esc(d.caption || '')}</span></div>`;
  }
  const caption = d.image && d.caption ? `<p class="caption">${esc(d.caption)}</p>` : '';
  return `
    <article class="doc ${esc(d.type)}">
      <header>${icon(DOC_ICON[d.type] || 'folder')}<h4>${esc(d.title)}</h4>${starBtn(d.id)}</header>
      ${art}${caption}
      <p>${esc(d.body)}</p>
    </article>`;
}

function renderIntro() {
  const c = st.caseData, ans = (st.match.answers || {})[0] || {};
  const mine = ans[player];
  const bothDone = PLAYERS.every((p) => ans[p]);
  app.innerHTML = `
    ${caseHeader(c)}
    <section class="panel">
      <h2>${icon('menu_book')} Introdução</h2>
      <article class="doc depoimento">
        <header>${icon('menu_book')}<h4>O que aconteceu</h4>${starBtn('intro')}</header>
        <p>${esc(c.intro.text)}</p>
      </article>
      ${mine
        ? `<p class="status">${icon('check_circle')} Você leu. Aguardando o outro jogador…</p>`
        : `<button class="btn primary" data-act="ack-intro">${icon('check')} Li a introdução</button>`}
      ${bothDone
        ? `<p class="status ok">${icon('lock_open')} Os dois leram.</p>
           <button class="btn primary" data-act="next-round">Começar a rodada 1</button>`
        : ''}
    </section>`;
}

function renderRound() {
  const m = st.match, c = st.caseData, r = m.round;
  const rd = c.rounds.find((x) => x.number === r);
  const ans = (m.answers || {})[r] || {};
  const mine = ans[player];
  const bothDone = PLAYERS.every((p) => ans[p]);
  const released = new Set(c.rounds.filter((x) => x.number <= r).flatMap((x) => x.clues || []));
  const clues = c.dossier.filter((d) => released.has(d.id));
  const q = rd.question;

  app.innerHTML = `
    ${caseHeader(c)}
    <section class="panel">
      <h2>${icon('gavel')} Rodada ${r} de ${c.rounds.length}</h2>
      <p class="muted">Você está jogando como <strong>${esc(player)}</strong>.</p>
    </section>
    <section class="panel">
      <h3>Dossiê</h3>
      <div class="dossier">${clues.map(dossierItem).join('')}</div>
    </section>
    ${destaquesPanel()}
    <section class="panel">
      <h3>Suspeitos</h3>
      <ul class="suspects">${c.suspects.map((s) => `<li><strong>${esc(s.name)}</strong> <span class="muted">· ${esc(s.role)}</span></li>`).join('')}</ul>
    </section>
    <section class="panel">
      <h3>${esc(q.text)}</h3>
      ${mine
        ? `<p class="status">${icon('check_circle')} Sua resposta está registrada. Aguardando o outro jogador…</p>`
        : `<form id="round-form">
            ${q.options.map((o) => `
              <label class="option"><input type="radio" name="choice" value="${esc(o)}" required><span>${esc(o)}</span></label>`).join('')}
            <button class="btn primary" type="submit">${icon('lock')} Já sei minha resposta</button>
          </form>`}
      ${bothDone
        ? `<p class="status ok">${icon('lock_open')} Os dois responderam.</p>
           <button class="btn primary" data-act="next-round">${r < c.rounds.length ? 'Próxima rodada' : 'Ir para a acusação final'}</button>`
        : ''}
    </section>`;
}

function renderFinal() {
  const c = st.caseData, m = st.match;
  if ((m.finals || {})[player]) {
    app.innerHTML = `${caseHeader(c)}
      <section class="panel"><p class="status">${icon('check_circle')} Sua acusação está registrada. Aguardando o outro jogador…</p></section>`;
    return;
  }
  const fields = [
    { key: 'culprit', label: 'Culpado', opts: c.suspects.map((s) => ({ value: s.id, label: s.name })) },
    { key: 'motive', label: 'Motivo', opts: c.options.motives.map((v) => ({ value: v, label: v })) },
    { key: 'weapon', label: 'Arma', opts: c.options.weapons.map((v) => ({ value: v, label: v })) },
    { key: 'location', label: 'Local', opts: c.options.locations.map((v) => ({ value: v, label: v })) },
  ];
  app.innerHTML = `
    ${caseHeader(c)}
    <section class="panel">
      <h2>${icon('gavel')} Acusação final</h2>
      <p class="muted">Cada um responde sem contar ao outro. A solução só aparece quando os dois tiverem respondido.</p>
      <form id="final-form">
        ${fields.map((f) => `
          <label class="field"><span>${esc(f.label)}</span>
            <select name="${f.key}" required>
              <option value="">Escolha…</option>
              ${f.opts.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}
            </select>
          </label>`).join('')}
        <button class="btn primary" type="submit">${icon('lock')} Confirmar acusação</button>
      </form>
    </section>`;
}

function accusationView(c, m, p) {
  const f = (m.finals || {})[p];
  if (!f) return `<p class="muted">${esc(p)} não respondeu.</p>`;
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
  const rows = PLAYERS
    .map((p) => ({ p, ...scoreOf(c, m, p) }))
    .sort((a, b) => b.total - a.total);
  const tie = rows[0].total === rows[1].total;

  app.innerHTML = `
    ${caseHeader(c)}
    <section class="panel reveal">
      <h2>${icon('verified')} A verdade</h2>
      <dl>
        <dt>Culpado</dt><dd>${esc(suspectName(c, s.culprit))}</dd>
        <dt>Motivo</dt><dd>${esc(s.motive)}</dd>
        <dt>Arma</dt><dd>${esc(s.weapon)}</dd>
        <dt>Local</dt><dd>${esc(s.location)}</dd>
      </dl>
      ${s.explanation ? `<p class="muted">${esc(s.explanation)}</p>` : ''}
    </section>
    <section class="panel">
      <h2>Placar</h2>
      <ol class="scoreboard">
        ${rows.map((r) => `<li><span>${esc(r.p)} <span class="muted">(${r.rounds} acertos nas rodadas)</span></span><strong>${r.total} pts</strong></li>`).join('')}
      </ol>
      <p class="status ok">${tie ? 'Empate!' : `${esc(rows[0].p)} venceu.`}</p>
    </section>
    <section class="panel">
      <h3>Acusações</h3>
      ${PLAYERS.map((p) => accusationView(c, m, p)).join('')}
    </section>
    <section class="panel">
      <button class="btn primary" data-act="pick">${icon('add')} Nova partida</button>
    </section>`;
}

async function render() {
  nav.innerHTML = unlocked && player
    ? `<button class="icon-btn" data-act="home" title="Início">${icon('home')}</button>
       <button class="icon-btn" data-act="settings" title="Configurações">${icon('settings')}</button>`
    : '';
  if (!unlocked) return renderLogin();
  if (!player) return renderPlayer();
  if (st.view === 'settings') return renderSettings();
  if (!st.match || st.view === 'pick') return renderPick();
  try {
    await ensureCase();
  } catch (e) {
    app.innerHTML = errorBox(e.message);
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

async function startMatch(caseId) {
  if (st.match && !confirm('Começar uma nova partida substitui a atual. Continuar?')) return;
  st.match = newMatch(caseId);
  st.view = 'game';
  await commit();
}

// Visualizador de imagem em tela cheia, com zoom por botões ou pinça (touch-action).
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
    if (b.dataset.zoom === 'close') return v.remove();
    zoom = Math.min(4, Math.max(1, zoom + (b.dataset.zoom === 'in' ? 0.5 : -0.5)));
    document.getElementById('viewer-img').style.width = `${zoom * 100}%`;
  });
  document.body.appendChild(v);
}

// Reinicia o mesmo caso: volta para a introdução e apaga respostas e acusações.
// Os destaques de cada jogador continuam no aparelho.
async function restartMatch() {
  if (!st.match) return;
  if (!confirm('Reiniciar esta história apaga as respostas dos dois e volta para a introdução. Continuar?')) return;
  st.match = { ...newMatch(st.match.caseId), restarts: (st.match.restarts || 0) + 1 };
  st.view = 'game';
  await commit();
}

async function nextRound() {
  const m = st.match;
  const ans = (m.answers || {})[m.round] || {};
  if (!PLAYERS.every((p) => ans[p])) return toast('Os dois precisam responder antes.');
  m.round += 1;
  await commit();
}

async function answerRound(form) {
  const choice = new FormData(form).get('choice');
  if (!choice) return;
  const m = st.match;
  m.answers ||= {};
  m.answers[m.round] ||= {};
  if (m.answers[m.round][player]) return render();
  m.answers[m.round][player] = choice;
  await commit();
}

async function answerFinal(form) {
  const fd = new FormData(form);
  const vals = Object.fromEntries(FINAL_KEYS.map((k) => [k, fd.get(k)]));
  if (Object.values(vals).some((v) => !v)) return toast('Preencha todos os campos.');
  st.match.finals ||= {};
  st.match.finals[player] = vals;
  await commit();
}

async function importCase(form) {
  try {
    const data = JSON.parse(new FormData(form).get('json') || '');
    validateCase(data);
    const list = JSON.parse(localStorage.getItem(KEYS.imported) || '[]').filter((c) => c.id !== data.id);
    list.push(data);
    localStorage.setItem(KEYS.imported, JSON.stringify(list));
    st.registry = await loadRegistry();
    st.view = 'pick';
    toast(`Caso "${data.title}" importado.`);
    render();
  } catch (err) {
    toast(`Não importei: ${err.message}`);
  }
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

async function onClick(e) {
  const el = e.target.closest('[data-act],[data-player],[data-case]');
  if (!el) return;
  if (el.dataset.player) {
    player = el.dataset.player;
    localStorage.setItem(KEYS.player, player);
    st.view = 'game';
    return render();
  }
  if (el.dataset.case) return startMatch(el.dataset.case);
  switch (el.dataset.act) {
    case 'home': st.view = 'pick'; return render();
    case 'zoom': openViewer(el.dataset.src, el.dataset.title); return;
    case 'pick': st.view = 'pick'; return render();
    case 'continue': st.view = 'game'; return render();
    case 'settings': st.view = 'settings'; return render();
    case 'next-round': return nextRound();
    case 'restart': return restartMatch();
    case 'ack-intro': {
      const m = st.match;
      m.answers ||= {};
      m.answers[0] ||= {};
      m.answers[0][player] = 'ok';
      return commit();
    }
    case 'star':
      toggleDestaque(el.dataset.id);
      return render();
    case 'copy-request':
      try {
        await navigator.clipboard.writeText(STORY_REQUEST);
        toast('Pedido copiado.');
      } catch {
        document.getElementById('story-request')?.select();
        toast('Copie o texto marcado.');
      }
      return;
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
    case 'import-form': return importCase(form);
  }
}

document.addEventListener('click', onClick);
document.addEventListener('submit', onSubmit);

boot();
