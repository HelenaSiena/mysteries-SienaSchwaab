// Configuração do app. Não coloque aqui o PIN em texto puro:
// use `node tools/hash-pin.mjs "SEU PIN"` e cole o resultado em `pin`.
export default {
  // PIN salgado e com PBKDF2 (o PIN em si não aparece no repositório).
  pin: {
    salt: '7pFLSpncx0LT3g69ct21Gg==',
    iterations: 200000,
    hash: 'JmmU4mfjTZD1V4jEcYQbi/Wxlmdg+ZOooNJOxpoRmqY=',
  },

  // Identificador da partida compartilhada entre Siena e Schwaab.
  matchId: 'partida-atual',

  // Firebase (Firestore). Enquanto for null, a partida é sincronizada só
  // entre abas do mesmo aparelho (modo de teste).
  // Exemplo: { apiKey: '...', authDomain: '...', projectId: '...', appId: '...' }
  firebase: null,
};
