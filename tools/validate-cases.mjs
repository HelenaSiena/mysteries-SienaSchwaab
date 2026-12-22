// Valida todos os casos de cases/index.json contra o esquema v5 (e aceita os v4 ainda não convertidos).
// Uso: node tools/validate-cases.mjs
import { readFileSync, existsSync } from 'node:fs';
import { SCENE_TYPES } from '../js/scene.js';

const TYPES = new Set(SCENE_TYPES());
const checkScene = (scene, where, problems) => {
  if (!scene) return;
  (scene.items || []).forEach((it, i) => { if (!TYPES.has(it.type)) problems.push(`${where}: item ${i} com tipo desconhecido "${it.type}"`); });
};

const LEVELS = { easy: [3, 7], medium: [8, 15], hard: [16, 20], 'heavy-hard': [21, 25] };
const PHASES = new Set(['descoberta', 'cena', 'testemunhas', 'laboratorio', 'interrogatorio', 'rastreamento', 'reviravolta', 'reconstituicao']);
const index = JSON.parse(readFileSync('cases/index.json', 'utf8'));
let failed = 0;

function checkV5(c, problems) {
  if (!c.intro?.scene) problems.push('falta intro.scene');
  if (!c.victim?.name) problems.push('falta victim');
  if (c.rounds[0].phase !== 'descoberta') problems.push('a etapa 1 precisa ser descoberta');
  if (!c.rounds.slice(0, 2).some((r) => r.phase === 'cena' || r.report?.length >= 3)) problems.push('falta a perícia da cena (report) na etapa 1 ou 2');
  c.suspects.forEach((s) => { ['name', 'role', 'bio', 'alibi', 'truth'].forEach((k) => { if (!s[k]) problems.push(`suspeito ${s.id}: falta ${k}`); }); });
  if (c.closing) {
    ['debate', 'recap'].forEach((k) => {
      const list = c.closing[k];
      if (list && !(Array.isArray(list) && list.length && list.every((x) => typeof x === 'string'))) problems.push(`closing.${k} precisa ser uma lista de textos`);
    });
  }
  const used = new Set(c.rounds.flatMap((r) => r.clues || []));
  c.dossier.forEach((d) => {
    if (!used.has(d.id)) problems.push(`pista ${d.id} não aparece em nenhuma etapa`);
    if (d.type !== 'foto') return;
    const scene = d.photo?.scene || c.intro?.scene;
    checkScene(d.photo?.scene, `foto ${d.id}`, problems);
    if (!d.photo) problems.push(`foto ${d.id}: falta photo`);
    else if (!d.photo.scene && !d.photo.focus) problems.push(`foto ${d.id}: precisa de focus ou scene`);
    if (d.photo?.focus && !scene?.items?.some((it) => it.id === d.photo.focus)) problems.push(`foto ${d.id}: focus "${d.photo.focus}" não existe na cena`);
  });
}

for (const entry of index.cases) {
  const problems = [];
  const path = `cases/${entry.file}`;
  if (!existsSync(path)) { console.log(`✗ ${entry.id}: arquivo ${path} não existe`); failed++; continue; }
  let c;
  try { c = JSON.parse(readFileSync(path, 'utf8')); } catch (e) { console.log(`✗ ${entry.id}: JSON inválido (${e.message})`); failed++; continue; }

  if (c.id !== entry.id) problems.push('id do arquivo diferente do index');
  const range = LEVELS[c.level];
  if (!range) problems.push(`level inválido: ${c.level}`);
  if (entry.level !== c.level) problems.push('level do index diferente do arquivo');
  if (!c.intro?.text) problems.push('falta intro.text');
  if (!Array.isArray(c.rounds) || !c.rounds.length) problems.push('sem rodadas');
  else {
    if (range && (c.rounds.length < range[0] || c.rounds.length > range[1])) problems.push(`${c.rounds.length} rodadas fora da faixa ${range.join('–')}`);
    if (entry.rounds !== c.rounds.length) problems.push('rounds do index diferente do arquivo');
    const ids = new Set((c.dossier || []).map((d) => d.id));
    c.rounds.forEach((r, i) => {
      if (r.number !== i + 1) problems.push(`rodada ${i + 1} com number ${r.number}`);
      (r.clues || []).forEach((x) => { if (!ids.has(x)) problems.push(`rodada ${r.number}: pista ${x} não existe`); });
      if (c.schema >= 5) {
        if (r.question) problems.push(`etapa ${r.number}: question não existe mais no esquema 5`);
        if (!PHASES.has(r.phase)) problems.push(`etapa ${r.number}: phase inválida "${r.phase}"`);
        ['title', 'when', 'text'].forEach((k) => { if (!r[k]) problems.push(`etapa ${r.number}: falta ${k}`); });
        if (!Array.isArray(r.debate) || r.debate.length < 2) problems.push(`etapa ${r.number}: debate precisa de 2 ou 3 perguntas`);
        if (r.phase === 'cena' && !(r.report?.length >= 3)) problems.push(`etapa ${r.number}: cena sem report completo`);
        (r.report || []).forEach((x) => { if (!x.label || !x.text) problems.push(`etapa ${r.number}: item de report incompleto`); });
        (r.timeline || []).forEach((t) => { if (!t.when || !t.what || Number.isNaN(Date.parse(t.at))) problems.push(`etapa ${r.number}: item de timeline incompleto ou com at inválido`); });
      } else if (!r.question?.options?.includes(r.question?.answer)) problems.push(`rodada ${r.number}: answer fora de options`);
      if (!r.reveal) problems.push(`rodada ${r.number}: falta reveal`);
    });
    (c.dossier || []).forEach((d) => {
      if (d.image && !existsSync(d.image)) problems.push(`imagem ${d.image} não existe`);
      checkScene(d.scene, `pista ${d.id}`, problems);
    });
    checkScene(c.intro?.scene, 'introdução', problems);
    if (c.schema >= 5) checkV5(c, problems);
  }
  const s = c.solution || {};
  if (!(c.suspects || []).some((x) => x.id === s.culprit)) problems.push('culpado fora de suspects');
  if (!c.options?.motives?.includes(s.motive)) problems.push('motivo fora de options');
  if (!c.options?.weapons?.includes(s.weapon)) problems.push('arma fora de options');
  if (!c.options?.locations?.includes(s.location)) problems.push('local fora de options');

  if (problems.length) { failed++; console.log(`✗ ${entry.id}:\n  - ${problems.join('\n  - ')}`); }
  else console.log(`✓ ${entry.id} (${c.level}, ${c.rounds.length} etapas)`);
}

process.exit(failed ? 1 : 0);
