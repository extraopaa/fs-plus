import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkPair,checkSums,requireNewVersion,signedVersion} from './windows-integrity.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const dll=Buffer.from('non-executable test fixture');
const setup=Buffer.concat([Buffer.from('header'),dll,Buffer.from('footer')]);

test('La référence de publication doit porter la signature de FS Plus',()=>{
  const text=readFileSync(join(root,'updates','fs-plus.txt'),'utf8').trimEnd();
  const v=text.split(/\r?\n/)[0];
  assert.equal(signedVersion(text),v);
  assert.equal(signedVersion(text.replace(/\r?\n/g,'\r\n')+'\r\n'),v);
  assert.throws(()=>signedVersion(text.replace(/\b[a-f0-9]{64}\b/,'0'.repeat(64))));
  assert.throws(()=>signedVersion(text.replace('github.com','example.org')));
  assert.throws(()=>signedVersion(text+'\n\n'));
});

test('Publication unique, y compris les préversions et les nombres à plusieurs chiffres',()=>{
  for(const [candidate,old] of [
    ['1.1.13','1.1.13'],['1.1.9','1.1.13'],['1.1.14-rc.1','1.1.14'],
    ['2.0.0-alpha.11','2.0.0-rc.1'],['02.0.0','1.0.0'],['1.2.0-beta.2','1.1.13']
  ]) assert.throws(()=>requireNewVersion(candidate,old));
  requireNewVersion('1.1.14','1.1.13');
  requireNewVersion('1.1.14-alpha.11','1.1.14-alpha.9');
  requireNewVersion('1.1.14-rc.1','1.1.14-alpha.11');
  requireNewVersion('1.1.14','1.1.14-rc.1');
});

test('Même contenu dans la mise à jour et l’installateur, contrôle de chaque somme',()=>{
  assert.throws(()=>checkPair(setup,Buffer.from('foreign')));
  assert.throws(()=>checkPair(setup,Buffer.alloc(0)));
  assert.throws(()=>checkPair(Buffer.concat([setup,dll]),dll));
  const hashes=checkPair(setup,dll);
  const [exe,lib]=Object.entries(hashes).map(([name,digest])=>digest+'  '+name);
  const sums=['# FS Plus v1.1.14',exe,lib].join('\r\n');
  checkSums(sums,'1.1.14',hashes);
  for(const bad of [sums.replace(exe,''),sums.replace(lib,''),sums+'\n'+lib,sums.replace(/\b[a-f0-9]{64}/,'x')]) {
    assert.throws(()=>checkSums(bad,'1.1.14',hashes));
  }
  assert.throws(()=>checkSums(sums,'1.1.15',hashes));
});

test('La commande de publication refuse un dossier incohérent et respecte la suspension',t=>{
  const dir=mkdtempSync(join(tmpdir(),'fs-integrity-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const run=(...args)=>spawnSync(process.execPath,['tools/windows-integrity.mjs','--dir',dir,...args],{cwd:root,encoding:'utf8'});
  writeFileSync(join(dir,'FS-Plus-Setup.exe'),setup);
  writeFileSync(join(dir,'msimg32.dll'),dll);
  const valid=run();
  assert.equal(valid.status,0,valid.stderr);
  assert.deepEqual(JSON.parse(valid.stdout).sha256,checkPair(setup,dll));
  if(existsSync(join(root,'WINDOWS-HOLD.md'))) {
    const blocked=run('--release');
    assert.equal(blocked.status,1);
    assert.match(blocked.stderr,/suspendue/);
  }
  writeFileSync(join(dir,'msimg32.dll'),'wrong');
  assert.equal(run().status,1);
});
