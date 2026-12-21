// Configuração do app. Não coloque aqui o PIN em texto puro:
// use `node tools/hash-pin.mjs "SEU PIN"` e cole o resultado em `pin`.
export default {
  // PIN salgado e com PBKDF2 (o PIN em si não aparece no repositório).
  pin: {
    salt: '7pFLSpncx0LT3g69ct21Gg==',
    iterations: 200000,
    hash: 'JmmU4mfjTZD1V4jEcYQbi/Wxlmdg+ZOooNJOxpoRmqY=',
  },

  // Link da thread Histórias do projeto (abre no celular pelo botão "Gerar história").
  // Deixe '' até o link ser conhecido.
  storiesUrl: 'https://claude.ai/code/project/chan_014AdvkziscYdoVswk2GswJv?overviewTab=parasol&parasolOver=cmsg_014AdvkziscYdoVswk2GswJvY7eb7GkCU8xcE7PBiFcomk',

  // Identificador da partida compartilhada entre Siena e Schwaab.
  matchId: 'partida-atual',

  // Firebase (Firestore). Enquanto for null, a partida é sincronizada só
  // entre abas do mesmo aparelho (modo de teste).
  // Exemplo: { apiKey: '...', authDomain: '...', projectId: '...', appId: '...' }
  firebase: {
    apiKey: 'AIzaSyDsbHKxiYhDGvJKX8x7wsVTd3tJR_JRGiM',
    authDomain: 'mystress-siena-e-schwaab.firebaseapp.com',
    projectId: 'mystress-siena-e-schwaab',
    storageBucket: 'mystress-siena-e-schwaab.firebasestorage.app',
    messagingSenderId: '26332156876',
    appId: '1:26332156876:web:ad8e776ba9a0d4e89fc369',
  },
};
