import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const source = readFileSync(new URL('../loader/src/work/lumo.js', import.meta.url), 'utf8');

for (const enabled of [true, false]) {
  test('Lumo avant création de la page, préférence ' + enabled, () => {
    const dom = new JSDOM('<html lang="fr"><body></body></html>', {
      url: 'https://app.test/', runScripts: 'outside-only',
    });
    const {window: w} = dom;
    try {
      const doc = w.document;
      const root = doc.documentElement;
      w.localStorage.setItem('fsp-extras:lumo', enabled ? 'on' : 'off');
      root.remove();
      assert.equal(doc.documentElement, null);
      w.eval(source);
      assert.equal(w.fsLumo.enabled, enabled);
      doc.append(root);
      doc.dispatchEvent(new w.Event('DOMContentLoaded'));
      assert.equal(root.hasAttribute('data-fs-lumo'), enabled);
      w.fsLumo.set(!enabled);
      assert.equal(root.hasAttribute('data-fs-lumo'), !enabled);
      w.fsLumo.set(false);
      assert.equal(root.classList.contains('dark'), false);
    } finally { w.close(); }
  });
}

test('Lumo conserve le thème sombre déjà actif', () => {
  const dom = new JSDOM('<html class="dark"><body></body></html>', {
    url:'https://app.test/',runScripts:'outside-only',
  });
  const {window: w}=dom;
  try {
    w.localStorage.setItem('fsp-extras:lumo','on');
    w.eval(source);
    w.fsLumo.set(false);
    assert(w.document.documentElement.classList.contains('dark'));
  } finally {w.close();}
});
