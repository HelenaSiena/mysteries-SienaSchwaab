# Esquema dos casos (para a thread Histórias)

Cada história é um arquivo JSON em `cases/` e uma entrada em `cases/index.json`.
Use este formato exato para o app conseguir ler o caso.

**Versão do esquema: 4** (níveis, introdução longa, descobertas por rodada, modo assassino e mapa da cena `scene`, desenhado pelo app).

## Níveis
| `level`      | Nome no app | Rodadas | Pistas e pegadinhas |
|--------------|-------------|---------|---------------------|
| `easy`       | Easy        | 3 a 7   | Poucas pegadinhas, culpado dedutível com atenção. Bom para jogar rápido. |
| `medium`     | Medium      | 8 a 15  | Um falso culpado forte e pelo menos duas pegadinhas. |
| `hard`       | Hard        | 16 a 20 | Vários falsos culpados, depoimentos que se contradizem, pistas que só fazem sentido juntas. |
| `heavy-hard` | Heavy Hard  | 21 a 25 | Tudo do Hard, mais reviravoltas tardias e pelo menos uma pista plantada pelo culpado. |

O app mostra o nível e o número de rodadas na lista de casos.

## Ordem de uma partida
1. **Introdução** (`intro.text`): conta a história de verdade, em detalhes. Quem era a vítima (idade, profissão, há quanto tempo fazia o que fazia, com quem convivia), o lugar, o que aconteceu naquele dia, como e por quem a cena foi encontrada, o que a polícia sabe no começo. **Não diga quantos suspeitos existem.** Vários parágrafos, separados por linha em branco (`\n\n`).
2. **Rodadas**: em ordem. Cada rodada libera as pistas de `clues` e faz uma pergunta. Os dois respondem em sigilo. Quando os dois respondem, o app mostra a **descoberta** da rodada (`reveal`): um detalhe novo sobre o crime. A próxima rodada só abre depois disso.
3. **Acusação final**: culpado, motivo, arma e local.
4. **Revelação**: a solução e o placar.

Os jogadores podem selecionar e salvar trechos de qualquer texto (introdução, pistas, descobertas).

## Modo assassino (opcional, escolhido no início da partida)
Cada resposta errada numa rodada aumenta o perigo de quem errou. Ao chegar ao limite do nível (Easy 2, Medium 3, Hard 4, Heavy Hard 5 erros), o assassino mata o jogador, que para de responder. Se os dois morrerem, o assassino vence.
O caso pode trazer `killer.deathText`, o texto mostrado quando alguém morre (sem revelar o nome do culpado).

## Regras gerais
- Pistas pouco óbvias, de acordo com o nível.
- 4 a 8 suspeitos, conforme o nível.
- Uma pergunta por rodada; `answer` tem que estar exatamente em `options`. As perguntas variam: a arma, a hora da morte, quem mentiu, o que sumiu, de onde veio um objeto, quem tinha a chave.
- `reveal` de uma rodada não pode entregar a resposta da pergunta dessa mesma rodada para quem ainda não respondeu (ela só aparece depois que os dois responderam, mas não deve entregar respostas de rodadas futuras).
- A solução tem que ser única e coerente com as pistas e descobertas.
- Português do Brasil. Sem imagens geradas por IA. Para ilustrar, use `scene` (mapa desenhado pelo app). Não escreva SVG à mão: gasta muito mais do plano.
- Não repetir premissa, culpado, motivo ou arma de casos anteriores (veja `cases/index.json`).

## Campos
```json
{
  "id": "easy-001",
  "schema": 4,
  "level": "easy",
  "title": "Título do caso",
  "synopsis": "Uma frase, sem entregar a solução e sem número de suspeitos.",
  "intro": {
    "text": "Parágrafo 1...\n\nParágrafo 2...\n\nParágrafo 3...",
    "scene": { "...": "mapa opcional da cena, ver abaixo" }
  },
  "suspects": [
    { "id": "s1", "name": "Nome", "role": "Papel", "alibi": "O que diz ter feito." }
  ],
  "dossier": [
    {
      "id": "d1",
      "type": "documento | depoimento | foto | relatorio",
      "title": "Título",
      "body": "Texto da pista.",
      "caption": "Legenda (opcional; obrigatória para foto)",
      "scene": { "...": "mapa da cena (opcional), ver abaixo" }
    }
  ],
  "rounds": [
    {
      "number": 1,
      "clues": ["d1", "d2"],
      "question": {
        "text": "Pergunta da rodada?",
        "options": ["Opção A", "Opção B", "Opção C"],
        "answer": "Opção B"
      },
      "reveal": "O que vocês descobrem depois que os dois respondem."
    }
  ],
  "options": {
    "motives": ["..."],
    "weapons": ["..."],
    "locations": ["..."]
  },
  "killer": { "deathText": "Texto da morte do jogador, sem nomear o culpado." },
  "scoring": { "round": 10, "culprit": 40, "motive": 20, "weapon": 20, "location": 20 },
  "solution": {
    "culprit": "s1",
    "motive": "Um dos itens de options.motives",
    "weapon": "Um dos itens de options.weapons",
    "location": "Um dos itens de options.locations",
    "explanation": "Explicação, lida ao final."
  }
}
```

## Entrada em `cases/index.json`
```json
{ "id": "easy-001", "title": "Título", "file": "easy-001.json", "level": "easy", "rounds": 5 }
```
`rounds` é o número de itens de `rounds` no arquivo do caso.

## Checklist antes de salvar o caso
1. `id` novo, igual ao nome do arquivo, no padrão `<nível>-<número>` (ex.: `medium-004`).
2. `level` válido e número de rodadas dentro da faixa do nível.
3. `intro.text` detalhado e sem número de suspeitos.
4. Todo id em `rounds[].clues` existe em `dossier`; toda rodada tem `reveal`.
5. Rodadas numeradas de 1 em diante, sem pulos; todo `answer` está em `options`.
6. `solution.culprit` existe em `suspects`; motivo, arma e local existem em `options`.
7. Todo caso tem pelo menos um mapa `scene` (na pista da cena do crime ou em `intro.scene`), com tipos válidos e legendas.
8. Entrada em `cases/index.json` com `level` e `rounds`.
9. Validar com `node tools/validate-cases.mjs`.

## Mapa da cena (`scene`)
O app desenha um mapa visto de cima, no estilo de RPG, com legendas numeradas. Você só descreve o cômodo e o que há nele. Cada casa do mapa é um quadrado; `x` e `y` contam a partir do canto superior esquerdo do cômodo.

```json
"scene": {
  "w": 12, "h": 8,
  "floor": "wood",
  "light": "night",
  "walls": [[6, 0, 6, 3]],
  "items": [
    { "type": "spill", "x": 1.8, "y": 1.9, "w": 3.8, "h": 2.2, "color": "#2c5fb3", "label": "pigmento azul derramado" },
    { "type": "body", "x": 2.6, "y": 2.4, "w": 1.3, "h": 2.6, "rot": -25, "color": "#5a4a3a", "label": "corpo da vítima" },
    { "type": "door", "side": "right", "y": 5.2, "w": 1.2, "locked": true, "label": "porta trancada por dentro" },
    { "type": "window", "side": "top", "x": 5.6, "w": 2, "open": true, "label": "janela aberta" },
    { "type": "footprints", "points": [[4.6, 4.1], [3.4, 5.6], [1.6, 7.8]], "label": "pegadas" }
  ]
}
```

- `w` e `h`: tamanho do cômodo em casas (de 4 a 20 de largura, de 3 a 14 de altura).
- `floor`: `wood`, `tile`, `carpet`, `concrete`, `grass` ou `stone`.
- `light`: `night` (escuro, com brilho de lâmpadas e janelas), `dim` ou `day`.
- `walls`: paredes internas opcionais, de `[x1, y1]` a `[x2, y2]`.
- Itens: `x`, `y`, `w`, `h` em casas; `rot` em graus; `color` opcional; `label` opcional (vira número e legenda). Coloque manchas (`spill`, `blood`, `rug`) antes dos objetos que ficam por cima.
- `door` e `window` ficam na parede: `side` é `top`, `bottom`, `left` ou `right`; use `x` (paredes de cima e de baixo) ou `y` (paredes laterais) e `w` para o tamanho. `locked: true` desenha o ferrolho; `open: true` marca a janela aberta.
- `body` com `chalk: true` desenha só o contorno de giz.
- `footprints` usa `points`, a trilha das pegadas.

Tipos disponíveis: `table`, `desk`, `chair`, `sofa`, `bed`, `shelf`, `rack` (suporte de ferramentas com uma vaga vazia), `rug`, `plant`, `tree`, `lamp`, `candle`, `body`, `blood`, `spill`, `knife`, `gun`, `glass`, `bottle`, `clock`, `safe`, `box`, `bag`, `paper`, `phone`, `key`, `stairs`, `bathtub`, `counter`, `stove`, `fridge`, `tv`, `piano`, `easel`, `canvas`, `car`, `marker` (cone amarelo de evidência), `door`, `window`, `footprints`.

Mantenha de 6 a 15 itens e de 5 a 12 legendas. A legenda deve dizer o que é, sem entregar a solução.
