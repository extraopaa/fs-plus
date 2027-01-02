// Tests de compatibilité Document Studio (docs.js + notes.js)
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

async function main() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const [rawDocs, notesSrc] = Buffer.concat(chunks).toString('utf8').split('\n<<<SPLIT>>>\n');

  const docsSrc = rawDocs.replace('/*MARKDOWN_IT*/', () => fs.readFileSync(__dirname + '/../vendor/markdown-it/markdown-it.min.js', 'utf8'));
  // 1. Syntaxe JS
  new vm.Script(docsSrc, { filename: 'docs.js' });
  new vm.Script(notesSrc, { filename: 'notes.js' });
  console.log('1. SYNTAX_OK');

  // 2. notes.js : DOC_INTENT + stripNotes
  const notesWin = { chrome: null };
  vm.runInNewContext(notesSrc, {
    window: notesWin,
    console,
    RegExp,
    Object,
    Array,
    String,
    Number,
    Boolean,
    JSON,
    Math,
  });
  const N = notesWin.__fspNotes;
  const apiUrl = 'https:' + '//api.francestudent.org/chats/stream';
  for (const prompt of [
    'fais moi un docs sur le BTS',
    'cree un google docs propre',
    'genere un word sur la recette',
    'exporte en pdf',
    'ouvre un canvas',
  ]) {
    const res = N.planRequest(
      apiUrl,
      JSON.stringify({
        chatId: '11111111-1111-1111-1111-111111111111',
        initialContent: prompt,
        clientTools: [],
      }),
      {},
    );
    assert(res && res.raw.includes('fs-doc'), 'DOC_INTENT failed: ' + prompt);
    assert.equal(N.stripNotes(JSON.parse(res.raw).initialContent), prompt, 'stripNotes failed: ' + prompt);
  }
  console.log('2. NOTES_INTENT_AND_STRIP_OK');

  // 3. Mini-DOM pour docs.js
  class TextNode {
    constructor(v) {
      this.nodeType = 3;
      this.nodeValue = String(v);
    }
    get textContent() {
      return this.nodeValue;
    }
  }
  class El {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = tag.toUpperCase();
      this.attrs = {};
      this.dataset = {};
      this.childNodes = [];
      this.style = {};
      this.className = '';
      this.parentElement = null;
      this.isConnected = true;
    }
    get children() {
      return this.childNodes.filter((c) => c.nodeType === 1);
    }
    get textContent() {
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.childNodes = [new TextNode(v)];
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
      if (k.startsWith('data-')) {
        this.dataset[k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] = String(v);
      }
    }
    getAttribute(k) {
      return k in this.attrs ? this.attrs[k] : null;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') this.childNodes.push(new TextNode(n));
        else {
          n.parentElement = this;
          this.childNodes.push(n);
        }
      }
    }
    prepend(...nodes) {
      for (const n of nodes.reverse()) {
        if (typeof n === 'string') this.childNodes.unshift(new TextNode(n));
        else {
          n.parentElement = this;
          this.childNodes.unshift(n);
        }
      }
    }
    insertAdjacentElement(pos, el) {
      if (pos === 'afterend' && this.parentElement) {
        const idx = this.parentElement.childNodes.indexOf(this);
        el.parentElement = this.parentElement;
        this.parentElement.childNodes.splice(idx + 1, 0, el);
      }
    }
    addEventListener() {}
    closest(sel) {
      let cur = this;
      while (cur) {
        if (sel.split(',').some((s) => cur.matches(s.trim()))) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const sels = sel.split(',').map((s) => s.trim());
      const walk = (n) => {
        for (const c of n.children) {
          if (sels.some((s) => c.matches(s))) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    matches(sel) {
      const s = sel.replace(/^:scope\s*>\s*/, '');
      if (s.includes(' ')) {
        const parts = s.split(/\s+/);
        if (!this.matches(parts[parts.length - 1])) return false;
        let cur = this.parentElement;
        for (let i = parts.length - 2; i >= 0; i--) {
          while (cur && !cur.matches(parts[i])) cur = cur.parentElement;
          if (!cur) return false;
          cur = cur.parentElement;
        }
        return true;
      }
      if (s.startsWith('.')) return this.className.split(/\s+/).includes(s.slice(1));
      if (s.startsWith('[')) {
        const attrRe = /\[([^=\]^]+)(\^)?(?:="([^"]*)")?\]/g;
        let ok = false;
        let m;
        while ((m = attrRe.exec(s))) {
          ok = true;
          const val = this.attrs[m[1]];
          if (val === undefined) return false;
          if (m[3] !== undefined) {
            if (m[2] === '^') {
              if (!val.startsWith(m[3])) return false;
            } else if (val !== m[3]) return false;
          }
        }
        return ok;
      }
      return this.tagName.toLowerCase() === s.toLowerCase();
    }
    cloneNode() {
      const c = new El(this.tagName);
      c.attrs = { ...this.attrs };
      c.dataset = { ...this.dataset };
      c.className = this.className;
      c.innerHTML = this.innerHTML;
      return c;
    }
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.childNodes.indexOf(this);
        if (idx >= 0) this.parentElement.childNodes.splice(idx, 1);
      }
    }
    set innerHTML(html) {
      this.childNodes = [];
      const stack = [this];
      const re = /<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
      const voidTags = new Set(['hr', 'br', 'img', 'input']);
      let m;
      while ((m = re.exec(html))) {
        if (m[4]) {
          const decoded = m[4]
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&');
          stack[stack.length - 1].append(new TextNode(decoded));
        } else if (m[1]) {
          if (stack.length > 1) stack.pop();
        } else {
          const tag = m[2].toLowerCase();
          const el = new El(tag);
          const attrRe = /([a-zA-Z0-9:-]+)="([^"]*)"/g;
          let am;
          while ((am = attrRe.exec(m[3]))) {
            const val = am[2]
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&amp;/g, '&');
            el.setAttribute(am[1], val);
          }
          stack[stack.length - 1].append(el);
          if (!voidTags.has(tag) && !m[3].trim().endsWith('/')) stack.push(el);
        }
      }
    }
    get innerHTML() {
      const ser = (n) => {
        if (n.nodeType === 3) {
          return n.nodeValue.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        }
        const attrs = Object.entries(n.attrs)
          .map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`)
          .join('');
        const tag = n.tagName.toLowerCase();
        if (['hr', 'br', 'img', 'input'].includes(tag)) return `<${tag}${attrs}>`;
        return `<${tag}${attrs}>${n.childNodes.map(ser).join('')}</${tag}>`;
      };
      return this.childNodes.map(ser).join('');
    }
  }

  const rootBody = new El('body');
  const fakeDoc = {
    readyState: 'complete',
    documentElement: new El('html'),
    head: new El('head'),
    body: rootBody,
    getElementById: () => null,
    createElement: (t) => new El(t),
    querySelectorAll: (s) => rootBody.querySelectorAll(s),
    querySelector: (s) => rootBody.querySelector(s),
    addEventListener: () => {},
  };
  const fakeWin = {
    document: fakeDoc,
    addEventListener: () => {},
    MutationObserver: class {
      observe() {}
    },
    Blob,
    TextEncoder,
    Uint8Array,
    Uint32Array,
    DataView,
    Map,
    Set,
    WeakMap,
    Promise,
    setTimeout,
    clearTimeout,
    console,
  };
  fakeWin.top = fakeWin;
  fakeWin.window = fakeWin;
  vm.runInNewContext(docsSrc, fakeWin);
  const api = fakeWin.__fspDocsApi;

  const linkUrl = 'https:' + '//ia.francestudent.org/guide';
  const sampleMd = [
    '# Rapport de Test FS Plus',
    '',
    `Un paragraphe avec **gras**, *italique*, ~~barré~~, \`code\` et un [lien officiel](${linkUrl}).`,
    '',
    '## Section Tableau',
    '',
    '| Outil | Compatibilité | Statut |',
    '| --- | --- | --- |',
    '| Word (.docx) | OpenXML natif | OK |',
    '| Google Docs | Copier + .docx | OK |',
    '',
    '#### Sous-section H4',
    '',
    '- Élément **un**',
    '- Élément *deux*',
    '',
    '> Citation importante',
    '',
    '---',
  ].join('\n');

  const html = api.mdToHtml(sampleMd);
  assert(html.includes('<h1 class="fsp-doc-block">Rapport de Test FS Plus</h1>'));
  assert(html.includes('<h4 class="fsp-doc-block">Sous-section H4</h4>'));
  assert(html.includes('<del>barré</del>'));
  assert(html.includes(`href="${linkUrl}"`));

  // Test traversée récursive des wrappers React France Student
  const wrappedHtml = `<div class="fs-react-wrap"><div>${html}</div></div>`;
  const tmp = fakeDoc.createElement('div');
  tmp.innerHTML = wrappedHtml;
  const roundtripMd = api.htmlToMd(tmp);
  assert(roundtripMd.includes('# Rapport de Test FS Plus'));
  assert(roundtripMd.includes('**gras**'));
  assert(roundtripMd.includes('*italique*'));
  assert(roundtripMd.includes('~~barré~~'));
  assert(roundtripMd.includes(`[lien officiel](${linkUrl})`));
  assert(roundtripMd.includes('| Outil | Compatibilité | Statut |'));
  console.log('3. MARKDOWN_AND_WRAPPER_ROUNDTRIP_OK');

  // Test détection Streamdown réelle (data-streamdown="code-block" data-language="fs-doc")
  rootBody.innerHTML =
    `<div data-testid="message-1" data-role="assistant"><div data-testid="message-content">` +
    `<div data-streamdown="code-block" data-language="fs-doc">` +
    `<div data-streamdown="code-block-header"><span>fs-doc</span></div>` +
    `<pre><code># Mon Doc Streamdown\n\nContenu test avec **gras**.</code></pre>` +
    `</div></div></div>`;
  api.scan();
  const sdBlock = rootBody.querySelector('[data-streamdown="code-block"]');
  const card = rootBody.querySelector('.fsp-doc-card');
  assert(sdBlock.style.display === 'none', 'Streamdown code-block non masqué');
  assert(card && card.textContent.includes('Mon Doc Streamdown'), 'Carte document non montée');
  assert(card.querySelector('[data-a="copy"]'), 'Bouton Copier manquant');
  console.log('4. STREAMDOWN_DETECTION_AND_CARD_OK');

  // Test barre rapide sur un message assistant France Student classique (sans bloc fs-doc)
  const longText = 'Voici une analyse détaillée de la compatibilité native des documents Word et Google Docs dans France Student. '.repeat(4);
  rootBody.innerHTML =
    `<div data-testid="message-2" data-role="assistant"><div data-testid="message-content">` +
    `<div><h2>Synthèse Projet</h2><p>${longText}</p></div></div></div>`;
  api.scan();
  assert(rootBody.querySelector('.fsp-doc-bar-inline'), 'Barre rapide Canvas/PDF/Word non injectée sur message-content');
  console.log('5. QUICK_BAR_REAL_DOM_OK');

  // Test génération .docx réel + validation binaire ZIP & OpenXML complète
  const docxBlob = await api.buildDocxBlobAsync(wrappedHtml);
  const buf = Buffer.from(await docxBlob.arrayBuffer());
  assert.equal(buf.readUInt32LE(0), 0x04034b50, 'Signature ZIP invalide');

  const entries = new Map();
  let off = 0;
  while (off + 30 <= buf.length && buf.readUInt32LE(off) === 0x04034b50) {
    const flags = buf.readUInt16LE(off + 6);
    assert.equal(flags & 0x0800, 0x0800, 'Flag UTF-8 ZIP manquant');
    const method = buf.readUInt16LE(off + 8);
    assert.equal(method, 0, 'Méthode ZIP inattendue');
    const compSize = buf.readUInt32LE(off + 18);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const name = buf.subarray(off + 30, off + 30 + nameLen).toString('utf8');
    const dataStart = off + 30 + nameLen + extraLen;
    const content = buf.subarray(dataStart, dataStart + compSize).toString('utf8');
    entries.set(name, content);
    off = dataStart + compSize;
  }
  assert(entries.has('[Content_Types].xml'), '[Content_Types].xml manquant');
  assert(entries.has('_rels/.rels'), '_rels/.rels manquant');
  assert(entries.has('word/_rels/document.xml.rels'), 'document.xml.rels manquant');
  assert(entries.has('word/styles.xml'), 'styles.xml manquant');
  assert(entries.has('word/document.xml'), 'document.xml manquant');

  const docXml = entries.get('word/document.xml');
  const relsXml = entries.get('word/_rels/document.xml.rels');
  const stylesXml = entries.get('word/styles.xml');
  const relsNs = 'http:' + '//schemas.openxmlformats.org/officeDocument/2006/relationships';
  assert(docXml.includes(`xmlns:r="${relsNs}"`), 'xmlns:r manquant');
  assert(docXml.includes('<w:tblGrid>'), 'w:tblGrid manquant');
  assert(docXml.includes('<w:tcW '), 'w:tcW manquant');
  assert(docXml.includes('<w:hyperlink r:id="rIdLink1">'), 'w:hyperlink manquant');
  assert(docXml.includes('w:val="Heading4"'), 'Heading4 manquant');
  assert(docXml.includes('<w:strike/>'), 'w:strike manquant');
  assert(relsXml.includes('relationships/hyperlink') && relsXml.includes('TargetMode="External"'), 'Relation hyperlink manquante');
  assert(stylesXml.includes('w:lang w:val="fr-FR"') && stylesXml.includes('w:styleId="Heading4"'), 'Styles fr-FR / Heading4 manquants');

  try {
    fs.unlinkSync(process.env.TEMP + '\\fsp_test_out.docx');
  } catch {}
  console.log('6. DOCX_ZIP_AND_OPENXML_OK (' + entries.size + ' entries, ' + buf.length + ' bytes)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
