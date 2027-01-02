// Tests reproductibles sans application, navigateur, compte ou binaire Windows installé.
import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd = fileURLToPath(new URL('../', import.meta.url));
const files = readdirSync(new URL('./', import.meta.url))
  .filter(f=>f.endsWith('.test.mjs') || f==='canvas.test.cjs')
  .sort().map(f=>'tools/'+f);
const result = spawnSync(process.execPath,['--test',...files],{cwd,stdio:'inherit'});
if (result.error) throw result.error;
process.exitCode=result.status ?? 1;
