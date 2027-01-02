const fs = require('node:fs');
const read = file => fs.readFileSync(__dirname + '/../' + file, 'utf8');
const code = read('loader/src/docs.js').replace('/*MARKDOWN_IT*/', () => read('vendor/markdown-it/markdown-it.min.js'));
const page = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Atelier Markdown · FS Plus</title>
<style>
body{margin:0;background:#111520;color:#e3eaf5;font:16px/1.6 "Segoe UI",sans-serif}
main{width:min(34vw,440px);margin:7vh 4vw}main h1{font-size:clamp(28px,3vw,46px);line-height:1.13;letter-spacing:-.04em}
main p{color:#bac5d7}main small{color:#82d8c3;font-weight:600;letter-spacing:.14em}
main kbd,main code{background:#242d40;border-radius:4px;padding:2px 6px}
main button{border:0;background:#a5eddc;color:#101723;font:600 15px "Segoe UI";padding:11px 20px;border-radius:9px;cursor:pointer}
main aside{padding:16px;border:1px solid #384256;border-radius:12px;margin:26px 0}
@media(max-width:850px){main{width:85vw}}
[data-cv="addimg"],.fsp-pop-apply{display:none!important}
</style>
<main><small>FS PLUS · DÉMO LOCALE</small><h1>Atelier Markdown</h1>
<p>Modifie le texte en haut du panneau. L’aperçu suit la saisie. Sélectionne un mot puis utilise <kbd>Ctrl B</kbd> ou <kbd>Ctrl I</kbd>.</p>
<p>Colle une image dans la source ou dépose un fichier sur le texte. Le fichier est réencodé en WebP, avec une dimension maximale de 1 800 pixels.</p>
<aside data-testid="canvas-editor"><small>ÉDITEUR SIMULÉ</small><div contenteditable="true">Sélectionne **ces mots** pour essayer le formatage.</div></aside>
<button onclick="start()">Rouvrir l’exemple</button>
<p>Historique en mémoire uniquement. Exporte en MD pour conserver tes changements. Les services IA nécessitent l’application.</p></main>
<script>${code.replace(/<\/script/gi,'<\\/script')}
function start(){
  const md = ${JSON.stringify('# Carnet de terrain\n\n## Le bord de mer\n\nObserver **les marées**, noter *la lumière* et comparer les relevés.\n\n- [x] Préparer le matériel\n- [ ] Photographier la côte\n\n> Revenir au même endroit à marée haute.\n\n| Heure | Observation |\n| --- | --- |\n| 9 h | Sable humide |\n| 15 h | Rochers immergés |\n\n```js\nconst lieu = "La côte";\n```')};
  window.__fspDocsApi.openCanvas("Carnet de terrain",md,window.__fspDocsApi.mdToHtml(md),true);
}
start();</script></html>`;
fs.writeFileSync(__dirname + '/../dist/Canvas-demo.html',page);

