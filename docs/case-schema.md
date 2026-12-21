# Esquema dos casos (para a thread Histórias)

Cada história é um arquivo JSON em `cases/` e uma entrada em `cases/index.json`.
Use este formato exato para o app conseguir ler o caso.

**Versão do esquema: 2** (acrescenta `intro`, `image` nas pistas e até 15 rodadas).

## Ordem de uma partida
1. **Introdução**: o texto `intro.text` conta o que aconteceu e como a cena foi encontrada. Cada jogador lê e confirma. Ela não diz quantos suspeitos existem.
2. **Rodadas**: de 1 a 15, em ordem. Cada rodada libera as pistas de `clues` e faz uma pergunta. Os dois respondem em sigilo. A próxima rodada só abre quando os dois respondem.
3. **Acusação final**: culpado, motivo, arma e local.
4. **Revelação**: a solução e o placar.

Cada jogador pode marcar pistas e a introdução como destaque (fica só no aparelho dele).

## Regras gerais
- Modo **hard**: pistas pouco óbvias, pelo menos uma pegadinha e um falso culpado com motivo convincente.
- Até 15 rodadas. Use 3 a 6 para a maioria dos casos; a história pode pedir mais ou menos.
- 4 a 6 suspeitos. O número pode mudar de caso para caso.
- Cada pista (item do `dossier`) aparece em uma rodada, em `clues`. Uma pista pode aparecer só na rodada em que faz sentido.
- Uma pergunta por rodada. A resposta (`answer`) tem que estar exatamente na lista `options`.
- A rodada pode perguntar outras coisas além do culpado: a hora da morte, o objeto que sumiu, quem mentiu, de onde veio uma arma.
- A solução tem que ser única e coerente com as pistas.
- Textos em português do Brasil.
- Sem imagens geradas por IA. Ilustrações são arquivos SVG simples, em `ilustracoes/`, feitos à mão pela thread Histórias.
- Não repetir premissa, culpado, motivo ou arma de casos anteriores (veja `themes` e `id` em `cases/index.json`).

## Campos
```json
{
  "id": "caso-002",
  "title": "Título do caso",
  "difficulty": "hard",
  "synopsis": "Uma frase ou duas, sem entregar a solução e sem dizer quantos suspeitos há.",
  "themes": ["tema", "pegadinhas"],
  "intro": {
    "text": "O texto da introdução. Conta a cena, como foi encontrada, o que a polícia sabe. Sem número de suspeitos."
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
      "image": "ilustracoes/caso-002-d1.svg (opcional)"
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
      }
    }
  ],
  "options": {
    "motives": ["..."],
    "weapons": ["..."],
    "locations": ["..."]
  },
  "scoring": { "round": 10, "culprit": 40, "motive": 20, "weapon": 20, "location": 20 },
  "solution": {
    "culprit": "s1",
    "motive": "Um dos itens de options.motives",
    "weapon": "Um dos itens de options.weapons",
    "location": "Um dos itens de options.locations",
    "explanation": "Explicação curta, lida ao final."
  }
}
```

### Detalhes
- `intro` é obrigatório. `intro.text` pode ter vários parágrafos separados por linha em branco.
- `image` é opcional. Se existir, o app mostra o SVG no lugar da moldura de foto. Se não existir e o tipo for `foto`, o app mostra uma moldura com a legenda.
- Os textos das pistas aceitam quebras de linha.

## Checklist antes de salvar o caso
1. `id` novo e igual ao nome do arquivo.
2. `intro.text` existe e não diz quantos suspeitos há.
3. Todo id citado em `rounds[].clues` existe em `dossier`.
4. `rounds` tem de 1 a 15 itens, numerados de 1 em diante, sem pulos.
5. Todo `answer` está em `question.options`.
6. `solution.culprit` existe em `suspects`; motivo, arma e local existem em `options`.
7. Se houver `image`, o arquivo existe em `ilustracoes/`.
8. Adicionar o caso em `cases/index.json`.
9. Validar com `node -e "JSON.parse(require('fs').readFileSync('cases/NOME.json','utf8'))"`.
