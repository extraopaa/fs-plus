import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const onHold = existsSync(new URL('../WINDOWS-HOLD.md',import.meta.url));

test('Développement local conservé, installation automatique et publication suspendues',{skip:!onHold},()=>{
  assert.ok(read('WINDOWS-HOLD.md').length);
  assert.match(read('build.ps1'),/if \(\$Install -or \$env:GITHUB_ACTIONS/);
  assert.match(read('release.ps1'),/WINDOWS-HOLD\.md/);
  assert.doesNotMatch(read('README.md'),/download\/[^/]+\/FS-Plus-Setup.exe/);
});

test('Diagnostic local sans communication, source inconnue et références connues',async()=>{
  const page=read('docs/diagnostic-windows.html');
  assert.match(page,/connect-src 'none'/);
  const els = {'#digest':{},'#file':{},'#result':{},'#log':{},'#when':{},'#timeline':{},form:{}};
  const context={document:{querySelector:s=>els[s]},crypto:webcrypto};
  vm.runInNewContext(page.split('<script>')[1].split('</script>')[0],context);
  const trace=context.events([
    '2027-01-01 15:40:58 mise à jour 1.1.13 installée',
    '2027-01-01 15:41:10 mise à jour : contenu privé',
    '2027-01-01 15:42:00 page prête',
    '2027-01-01 15:42:01 autre contenu privé',
    '2026-12-28 15:42:00 contrôle du PC prêt'
  ].join('\r\n'),'2027-01-01T15:41');
  assert.match(trace,/avant · mise à jour 1.1.13 installée/);
  assert.match(trace,/même minute · erreur de mise à jour/);
  assert.match(trace,/après · page prête/);
  assert.doesNotMatch(trace,/privé|contrôle/);
  const hash108='aa136650797ae5b7ca06571e2e3c8f2c5271f09bb2a26cf75b21119d880f5867';
  const report={
    Detections:[
      {Date:'2026-12-31T12:40:45',Fichier:'FS-Plus-Setup.exe',Statut:3,Succes:true,Provenance:'https://exemple.invalid/?prive'},
      {Date:'2026-12-30T17:02:50',Fichier:'FS-Plus-Setup.exe',Statut:4,Succes:true,Provenance:'GitHub v1.0.8'},
      {Date:'2026-12-30T16:05:01',Fichier:'prive',Statut:3,Succes:true},
    ],
    Fichiers:[{Fichier:'FS-Plus-Setup.exe',Hash:hash108}],
    Journal:[
      {value:'2026-12-30 17:02:59 page prête',PSPath:'C:\\Users\\prive\\journal'},
      '2026-12-30 17:07:01 mise à jour 1.0.9 installée',
      '2026-12-30 17:09:00 notes prive',
    ]
  };
  els['#log'].files=[new Blob(['\uFEFF'+JSON.stringify(report)])];
  await els['#log'].onchange({target:els['#log']});
  const summary=els['#timeline'].textContent;
  assert.equal(els['#when'].value,'2026-12-30T17:02');
  assert.match(summary,/même minute · page prête/);
  assert.match(summary,/après · mise à jour 1.0.9 installée/);
  assert.match(summary,/supprimé · téléchargement GitHub v1\.0\.8/);
  assert.match(summary,/en quarantaine/);
  assert.match(summary,/Installateur GitHub v1\.0\.8/);
  assert.doesNotMatch(summary,/https|prive|Users/);
  els['#when'].value='2026-12-30T17:07';
  await els['#when'].onchange({target:els['#when']});
  assert.match(els['#timeline'].textContent,/même minute · mise à jour/);
  assert.match(context.summarize('{"Menaces":[{"IsActive":true}],"Erreur":"prive"}',''),/Menace active/);
  assert.match(context.summarize('{"Erreur":"prive"}',''),/Diagnostic incomplet/);
  const identify=hash=>{
    els['#digest'].value=hash;
    els.form.onsubmit({preventDefault(){}});
    return els['#result'].textContent;
  };
  assert.match(identify('123'),/invalide/);
  assert.match(identify('0'.repeat(64)),/Aucune correspondance/);
  for(const path of ['docs/dossier-defender.md',...(onHold?['WINDOWS-HOLD.md']:[])]) {
    for(const hash of read(path).match(/[A-F0-9]{64}/g)??[]) {
      assert.match(identify(hash.toLowerCase()),/Correspondance exacte/);
    }
  }
  els['#file'].files=[new Blob(['abc'])];
  await els['#file'].onchange();
  assert.equal(els['#digest'].value,'BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD');
});
