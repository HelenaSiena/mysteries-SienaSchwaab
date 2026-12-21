# Esquema dos casos (para a thread Histórias)

Cada história é um arquivo JSON em `cases/` e uma entrada em `cases/index.json`.
Use este formato exato para o app conseguir ler o caso.

## Regras gerais
- Modo **hard**: pistas pouco óbvias, pelo menos uma pegadinha e um falso culpado com motivo convincente.
- 3 a 5 rodadas. De 4 a 6 suspeitos. O número pode mudar de caso para caso.
- Cada pista (item do `dossier`) aparece numa rodada, em `clues`.
- Uma pergunta por rodada. A resposta (`answer`) tem que estar exatamente na lista `options`.
- A solução tem que ser única e coerente com as pistas.
- Textos em português do Brasil. Sem imagens geradas por IA: as "fotos" são descrições e legendas.
- Não repetir premissa, culpado, motivo ou arma de casos anteriores (veja `themes` e `id` em `cases/index.json`).

## Campos
```json
{
  "id": "caso-002",
  "title": "Título do caso",
  "difficulty": "hard",
  "synopsis": "Uma frase ou duas, sem entregar a solução.",
  "themes": ["tema", "pegadinhas"],
  "suspects": [
    { "id": "s1", "name": "Nome", "role": "Papel", "alibi": "O que diz ter feito." }
  ],
  "dossier": [
    { "id": "d1", "type": "documento | depoimento | foto | relatorio", "title": "Título", "body": "Texto.", "caption": "Só para foto" }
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

## Checklist antes de salvar o caso
1. `id` novo e igual ao nome do arquivo.
2. Todo id citado em `rounds[].clues` existe em `dossier`.
3. Todo `answer` está em `question.options`.
4. `solution.culprit` existe em `suspects`; motivo, arma e local existem em `options`.
5. Adicionar o caso em `cases/index.json`.
6. Rodar `node -e "JSON.parse(require('fs').readFileSync('cases/NOME.json','utf8'))"` para validar.
