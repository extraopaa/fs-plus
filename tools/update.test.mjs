import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPublicKey, verify } from 'node:crypto';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').trim();
const version = dir => read(`${dir}/Cargo.toml`).match(/^version = "([^"]+)"/m)[1];
const key = createPublicKey({
  key: Buffer.from('302a300506032b6570032100' + read('loader/release.pub'), 'hex'),
  format: 'der', type: 'spki',
});
// Clé historique conservée uniquement pour valider l'annonce macOS v1.0.13 tant que macOS n'a pas été republié.
const legacyMacKey = createPublicKey({
  key: Buffer.from('302a300506032b657003210007e400231b23cd350d13f0e1eef9270ee5ae83602fad0ec8f481448bf0efd8a5', 'hex'),
  format: 'der', type: 'spki',
});

test('versions des composants et adresse de mise à jour', () => {
  for (const dir of ['setup', 'mac', 'linux']) assert.equal(version(dir), version('loader'), dir);
  assert.equal(read('loader/update-url.txt'), 'https://raw.githubusercontent.com/hugoberl/fs-plus/main/updates');
});

for (const domain of ['fs-plus', 'fs-plus-mac']) {
  test(`annonce signée ${domain} (peut précéder le build local)`, () => {
    const lines = read(`updates/${domain}.txt`).split(/\r?\n/);
    assert.equal(lines.length, 4);
    const [v, hash, page, sig] = lines;
    assert.match(v, /^\d+\.\d+\.\d+(?:-(?:alpha|rc)\.\d+)?$/);
    assert.equal(page, `https://github.com/hugoberl/fs-plus/releases/tag/v${v}`);
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.match(sig, /^[a-f0-9]{128}$/);
    const payload = Buffer.from([domain, v, hash, page].join('\n'));
    const expectedKey = domain === 'fs-plus-mac' && v === '1.0.13' ? legacyMacKey : key;
    assert.ok(verify(null, payload, expectedKey, Buffer.from(sig, 'hex')), `Signature invalide : ${domain} ${v}`);
  });
}
