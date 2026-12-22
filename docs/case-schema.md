# Esquema dos casos (para a thread Histórias)

Cada história é um arquivo JSON em `cases/` e uma entrada em `cases/index.json`.
Use este formato exato para o app conseguir ler o caso.

**Versão do esquema: 5.** O que mudou em relação à 4: as rodadas viraram **etapas de uma investigação**, com hora, narrativa, relatório e linha do tempo; saiu a pergunta de múltipla escolha; em toda etapa cada jogador aponta um suspeito; a cena virou **fotografia pericial**, gerada a partir de `scene`.

## Como se joga
1. Um jogador convoca o outro para um caso. A partida só começa quando o outro aceita.
2. **Introdução**: quem era a vítima, o lugar e o chamado à polícia.
3. **Etapas**: cada uma traz a narrativa, as pistas novas e perguntas para **debater em voz alta**. Depois, em segredo, cada um aponta quem acha que é o culpado (sempre todos os suspeitos como opções). Dá para corrigir o palpite até os dois confirmarem a próxima etapa.
4. A **descoberta** (`reveal`) aparece no começo da etapa seguinte, quando ninguém mais pode mudar o palpite.
5. **Fechamento**: culpado, motivo, arma e local.
6. **Veredito**: a verdade, os pontos e o vencedor.

O app não diz se um palpite está certo durante a partida. Os textos também não podem dizer.

### Pontos (calculados pelo app, não vão no arquivo)
- Investigação: até 100, divididos igualmente entre as etapas. Quem aponta o culpado mais vezes, e mais cedo, soma mais.
- Fechamento: até 100 (culpado 40, motivo 20, arma 20, local 20).

## Níveis
| `level`      | Etapas  | Suspeitos | Dificuldade |
|--------------|---------|-----------|-------------|
| `easy`       | 3 a 7   | 4         | Dá para deduzir com atenção. Um falso culpado. |
| `medium`     | 8 a 15  | 4 a 5     | Um falso culpado forte e duas pegadinhas. |
| `hard`       | 16 a 20 | 5 a 6     | Vários falsos culpados e depoimentos que se contradizem. |
| `heavy-hard` | 21 a 25 | 6 a 8     | Tudo do Hard, com reviravoltas tardias e uma pista plantada. |

## A linha da investigação
Conte como numa série policial ou num caso real, em ordem cronológica. As fases (`phase`):

| `phase`          | O que acontece |
|------------------|----------------|
| `descoberta`     | Quem achou o corpo, o chamado, quem estava lá quando a polícia chegou. |
| `cena`           | Perícia no local. Obrigatório ter `report` com posição do corpo, roupas, ferimentos, objetos e ambiente. |
| `testemunhas`    | Vizinhos, colegas, quem viu ou ouviu algo. |
| `laboratorio`    | Autópsia, digitais, DNA, toxicologia, perícia de celular. |
| `interrogatorio` | Suspeitos na delegacia, álibis confrontados. |
| `rastreamento`   | Câmeras, extratos, ligações, deslocamentos. |
| `reviravolta`    | Algo muda a leitura do caso. |
| `reconstituicao` | A noite do crime refeita passo a passo. |

A etapa 1 é sempre `descoberta`. A `cena` vem na 1 ou na 2. Casos longos repetem fases.

## Regras de escrita
- **Nada de interpretação de texto.** A resposta nunca está escrita numa pista. O jogador cruza informações: um horário que não fecha, um objeto fora do lugar, alguém que sabe o que não devia.
- **O culpado tem que ser defensável desde cedo, mas nunca óbvio.** Em cada etapa, pelo menos dois suspeitos precisam continuar plausíveis; só o conjunto final fecha em um.
- Pistas e descobertas trazem fatos, não conclusões ("a trava foi forçada por dentro", e não "logo, foi alguém da casa").
- `debate`: 2 ou 3 perguntas **abertas**, sem resposta certa, que façam os dois discordarem ("Quem ganha se a porta parecer arrombada?").
- Toda pista plantada para enganar precisa ter explicação no final (`suspects[].truth`).
- **Não diga quantos suspeitos existem** na introdução.
- Não repetir premissa, culpado, motivo ou arma de casos anteriores.
- Violência descrita com sobriedade, como num laudo. Português do Brasil.

## Campos
```json
{
  "id": "easy-001",
  "schema": 5,
  "level": "easy",
  "title": "Título do caso",
  "synopsis": "Uma frase, sem entregar a solução.",
  "victim": { "name": "Nome", "age": 64, "role": "Dono do mercado" },
  "intro": {
    "text": "Vários parágrafos separados por linha em branco (\n\n).",
    "scene": { "...": "cena principal, ver abaixo" }
  },
  "suspects": [
    {
      "id": "s1", "name": "Nome", "age": 41, "role": "Relação com a vítima",
      "bio": "Quem é, em 1 ou 2 frases.",
      "alibi": "O que diz ter feito.",
      "truth": "O que essa pessoa fazia de verdade e por que parecia (ou era) culpada. Só aparece no veredito."
    }
  ],
  "dossier": [
    {
      "id": "d1",
      "type": "documento | depoimento | foto | relatorio",
      "title": "Título",
      "body": "Texto da pista.",
      "caption": "Legenda da foto (só para foto)",
      "photo": { "focus": "faca" }
    }
  ],
  "rounds": [
    {
      "number": 1,
      "phase": "descoberta",
      "title": "O vapor na porta dos fundos",
      "when": "Quinta-feira, 21h10",
      "text": "Narrativa da etapa, 2 a 4 parágrafos.",
      "report": [
        { "label": "Posição do corpo", "text": "..." },
        { "label": "Roupas", "text": "..." }
      ],
      "timeline": [
        { "at": "2026-03-12T19:00", "when": "Quinta, 19h00", "what": "O mercado fecha as portas." }
      ],
      "clues": ["d1", "d2"],
      "debate": ["Pergunta aberta?", "Outra pergunta aberta?"],
      "reveal": "Fato novo, mostrado no começo da próxima etapa."
    }
  ],
  "options": { "motives": ["..."], "weapons": ["..."], "locations": ["..."] },
  "killer": { "deathText": "Texto da morte do jogador, sem nomear o culpado." },
  "solution": {
    "culprit": "s1",
    "motive": "Um dos itens de options.motives",
    "weapon": "Um dos itens de options.weapons",
    "location": "Um dos itens de options.locations",
    "explanation": "A reconstituição completa, em ordem, citando as pistas que provam."
  }
}
```

- `report` é opcional fora da fase `cena`.
- `timeline`: só o que os investigadores **já sabem** naquela etapa. O app junta tudo e ordena por `at`. Mentira de suspeito entra como declaração ("Beto diz que entrou no cinema").
- `options`: 4 itens em cada lista.
- `closing` (opcional): usado no debate de 10 minutos antes da conclusão. `debate` traz 2 ou 3 perguntas abertas e `recap` traz de 3 a 6 fatos curtos já revelados, sem apontar o culpado. Sem ele, o app usa perguntas genéricas.

```json
"closing": { "debate": ["Qual álibi não se sustenta?"], "recap": ["A porta estava trancada por dentro."] }
```

## Fotos (`scene` e `photo`)
O app não usa mais o mapa. A ferramenta `tools/render-photos.py` lê `scene` e gera uma fotografia pericial para cada caso. **Você só descreve a cena; quem gera as fotos é a thread do app.**

- A foto da introdução sai de `intro.scene`. Cada item com `label` ganha uma placa numerada na foto e uma linha na legenda.
- Uma pista `foto` usa `photo.focus`, com o `id` de um item da cena principal (foto de perto), ou `photo.scene`, com uma cena própria (outro lugar), que pode vir junto com `focus`.
- Dê `id` aos itens que terão foto de perto.
- Pelo menos uma pista `foto` a cada três etapas.
- De 6 a 12 itens e de 3 a 8 legendas. Deixe espaço entre os itens. O que fica **sobre** outro (faca na mesa) usa as mesmas coordenadas do móvel.
- O corpo aparece coberto por um lençol. Posição e roupas ficam no `report`.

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

Tipos disponíveis: `table`, `desk`, `chair`, `sofa`, `bed`, `shelf`, `rack` (suporte de ferramentas com uma vaga vazia), `rug`, `plant`, `tree`, `lamp`, `candle`, `body`, `blood`, `spill`, `knife`, `gun`, `glass`, `bottle`, `clock`, `safe`, `box`, `bag`, `paper`, `phone`, `key`, `stairs`, `bathtub`, `counter`, `stove`, `fridge`, `tv`, `piano`, `easel`, `canvas`, `car`, `marker` (qualquer outro objeto: é desenhado pelo começo do rótulo, como martelo, chave de roda, cabo, corda, barra, machado, gancho, estátua, haltere, tubo, cone, tripé; sem desenho próprio, vira um saco de evidência), `door`, `window`, `footprints`.


## Entrada em `cases/index.json`
```json
{ "id": "easy-001", "title": "Título", "file": "easy-001.json", "level": "easy", "rounds": 5, "schema": 5, "synopsis": "A mesma frase do caso." }
```

## Checklist
1. `id` igual ao nome do arquivo; `level` e número de etapas dentro da faixa.
2. Etapa 1 é `descoberta`; existe uma etapa `cena` com `report`, na 1 ou na 2.
3. Toda etapa tem `phase`, `title`, `when`, `text`, `debate` e `reveal`; não existe `question`.
4. Todo id de `clues` existe, e toda pista aparece em alguma etapa.
5. Solução dentro de `options` e culpado em `suspects`; todo suspeito tem `truth`.
6. Nenhum texto antes do veredito afirma quem é o culpado.
7. `node tools/validate-cases.mjs` sem erros.
