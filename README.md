# Mysteries - SS

App de investigação criminal para Siena e Schwaab jogarem cada um no seu celular.
PWA: abra no navegador e use "Adicionar à tela inicial".

## Estrutura
- `index.html`, `css/style.css`, `js/app.js`: o app.
- `js/config.js`: PIN (em hash), ID da partida e configuração do Firebase.
- `cases/`: histórias em JSON e `index.json` (registro com nível e número de etapas).
- `fotos/`: fotografias periciais geradas por `tools/render-photos.py` a partir das cenas dos casos.
- `docs/case-schema.md`: formato dos casos, para a thread Histórias.
- `tools/hash-pin.mjs`: gera o hash de um novo PIN.
- `sw.js`, `manifest.webmanifest`: instalação e uso offline.

## Trocar o PIN
```
node tools/hash-pin.mjs "NOVO PIN"
```
Cole o resultado no bloco `pin` de `js/config.js`. Não guarde o PIN em texto puro no repositório.

## Firebase (sincronização entre os dois celulares)
1. No console do Firebase, crie um projeto e adicione um app Web.
2. Ative o Firestore Database (modo produção).
3. Copie o objeto `firebaseConfig` e cole em `firebase` dentro de `js/config.js`.
4. Nas regras do Firestore, permita leitura e escrita só na coleção `partidas`.

Sem o Firebase preenchido, a partida só sincroniza entre abas do mesmo aparelho.

## Publicação
GitHub Pages: Settings > Pages > Deploy from branch `main`, pasta `/ (root)`.

## Casos
- O caso de teste é `cases/caso-teste-001.json`.
- Histórias novas são geradas na thread Histórias e entram em `cases/` com a atualização de `index.json`.
- Valide os casos com `node tools/validate-cases.mjs`.

## Limitações conhecidas
- Como o site é estático, o PIN é verificado no próprio navegador. Serve para barrar quem não tem o PIN, mas não é segurança de servidor.
- A solução fica no JSON do caso. Se o repositório for público, qualquer um pode ver a resposta. Mantenha o repositório privado ou criptografe a solução numa próxima versão.
