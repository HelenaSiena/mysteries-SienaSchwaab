// Valida todos os casos de cases/index.json contra o esquema v3.
// Uso: node tools/validate-cases.mjs
import { readFileSync, existsSync } from 'node:fs';
import { SCENE_TYPES } from '../js/scene.js';

const TYPES = new Set(SCENE_TYPES());
const checkScene = (scene, where, problems) => {
  if (!scene) return;
  (scene.items || []).forEach((it, i) => { if (!TYPES.has(it.type)) problems.push(`${where}: item ${i} com tipo desconhecido "${it.type}"`); });
};

const LEVELS = { easy: [3, 7], medium: [8, 15], hard: [16, 20], 'heavy-hard': [21, 25] };
const index = JSON.parse(readFileSync('cases/index.json', 'utf8'));
let failed = 0;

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
      if (!r.question?.options?.includes(r.question?.answer)) problems.push(`rodada ${r.number}: answer fora de options`);
      if (!r.reveal) problems.push(`rodada ${r.number}: falta reveal`);
    });
    (c.dossier || []).forEach((d) => {
      if (d.image && !existsSync(d.image)) problems.push(`imagem ${d.image} não existe`);
      checkScene(d.scene, `pista ${d.id}`, problems);
    });
    checkScene(c.intro?.scene, 'introdução', problems);
  }
  const s = c.solution || {};
  if (!(c.suspects || []).some((x) => x.id === s.culprit)) problems.push('culpado fora de suspects');
  if (!c.options?.motives?.includes(s.motive)) problems.push('motivo fora de options');
  if (!c.options?.weapons?.includes(s.weapon)) problems.push('arma fora de options');
  if (!c.options?.locations?.includes(s.location)) problems.push('local fora de options');

  if (problems.length) { failed++; console.log(`✗ ${entry.id}:\n  - ${problems.join('\n  - ')}`); }
  else console.log(`✓ ${entry.id} (${c.level}, ${c.rounds.length} rodadas)`);
}

process.exit(failed ? 1 : 0);
