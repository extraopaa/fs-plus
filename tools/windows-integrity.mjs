// Contrôle hors ligne des publications. Aucun fichier PE n'est chargé ou lancé.
import {createHash, createPublicKey, verify} from 'node:crypto';
import {existsSync, lstatSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = file => readFileSync(resolve(root,file),'utf8').trim();
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const names = ['FS-Plus-Setup.exe', 'msimg32.dll'];
const version = project => source(project+'/Cargo.toml').match(/^version = "([^"]+)"/m)?.[1];

function order(text) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|rc)\.(0|[1-9]\d*))?$/.exec(text);
  if (!match) throw new Error('Version invalide');
  const [, major,minor,patch,channel,n] = match;
  return [major,minor,patch,channel==='alpha'?0:channel==='rc'?1:2,n??0].map(v=>BigInt(v));
}

export function requireNewVersion(next, previous) {
  const newer = order(next), older = order(previous);
  for (let i=0; i<newer.length; i++) {
    if (newer[i] > older[i]) return;
    if (newer[i] < older[i]) break;
  }
  throw new Error('Numéro déjà attribué ou plus ancien que la publication signée : '+next);
}

export function checkPair(setup, dll) {
  if (!dll.length || dll.length > 30*1024*1024 || !setup.includes(dll)) {
    throw new Error('La DLL séparée ne correspond pas à celle de l’installateur.');
  }
  if (setup.indexOf(dll)!==setup.lastIndexOf(dll)) throw new Error('DLL présente plusieurs fois');
  return Object.fromEntries([[names[0],sha256(setup)],[names[1],sha256(dll)]]);
}

export function checkSums(sums, v, hashes) {
  const [header,...lines]=sums.trim().split(/\r?\n/);
  if (header !== '# FS Plus v'+v) throw new Error('Version absente ou incohérente dans SHA256SUMS.txt');
  for (const name of names) {
    const matches=lines.filter(line=>line.endsWith('  '+name));
    if (matches.length!==1 || matches[0]!==hashes[name]+'  '+name) throw new Error('Empreinte absente, dupliquée ou incorrecte pour '+name);
  }
}

export function signedVersion(manifest) {
  const fields = manifest.replace(/\r?\n$/,'').split(/\r?\n/);
  const [v,hash,url,sig]=fields;
  const key=source('loader/release.pub');
  if (fields.length!==4 || !/^[a-f0-9]{64}$/.test(key) || !/^[a-f0-9]{128}$/.test(sig) ||
      !/^[a-f0-9]{64}$/.test(hash) || url!=='https://github.com/hugoberl/fs-plus/releases/tag/v'+v) {
    throw new Error('Manifeste Windows invalide');
  }
  const pub=createPublicKey({key:Buffer.from('302a300506032b6570032100'+key,'hex'),format:'der',type:'spki'});
  const message=Buffer.from(['fs-plus',v,hash,url].join('\n'));
  if (!verify(null,message,pub,Buffer.from(sig,'hex'))) throw new Error('Signature invalide du manifeste précédent');
  return v;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const {values:args}=parseArgs({options:{
      dir:{type:'string'},release:{type:'boolean'},sums:{type:'boolean'},previous:{type:'string'},
    }});
    const v=version('loader');
    if (!v || version('setup')!==v) throw new Error('Versions loader et setup incohérentes');
    if (args.previous && !args.release) throw new Error('Contrôle de publication requis');
    if (args.release) {
      if (existsSync(resolve(root,'WINDOWS-HOLD.md'))) throw new Error('Publication Windows suspendue');
      requireNewVersion(v,signedVersion(readFileSync(resolve(root,'updates/fs-plus.txt'),'utf8')));
      if (args.previous) requireNewVersion(v,signedVersion(readFileSync(args.previous,'utf8')));
    }
    if (!args.dir && (!args.release || args.sums)) throw new Error('Dossier manquant');
    if (args.dir) {
      const read=(file,limit)=>{
        const path=resolve(args.dir,file), stat=lstatSync(path);
        if(!stat.isFile() || stat.size===0 || stat.size>limit) throw new Error('Fichier invalide : '+file);
        return readFileSync(path);
      };
      const hashes=checkPair(read(names[0],64*1024*1024),read(names[1],30*1024*1024));
      if(args.sums) checkSums(read('SHA256SUMS.txt',65536).toString('utf8'),v,hashes);
      console.log(JSON.stringify({version:v,sha256:hashes},null,2));
    }
  } catch (e) {
    console.error('FS Plus · '+e.message);
    process.exitCode=1;
  }
}
