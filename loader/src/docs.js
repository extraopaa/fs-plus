// FS Plus Document Studio : prévisualisation intégrée (léger contour 1 px), Canvas écran partagé,
// modification ciblée par paragraphe avec l'IA, historique v1/v2, et export réel Word (.docx),
// PDF (A4 vectoriel), HTML et Markdown. Fonctionne dans le Chat France Student ET dans Work.
(() => {
  if (window.top !== window || window.__fspDocs || typeof document === 'undefined') return;
  window.__fspDocs = true;

  const FS_API = 'https://api.francestudent.org';
  const STYLE_ID = 'fsp-docs-style';
  const DRAWER_ID = 'fsp-docs-drawer';
  const POPOVER_ID = 'fsp-docs-popover';
  const LIGHTBOX_ID = 'fsp-docs-lightbox';
  const IMG_MODEL_KEY = 'fsp-docs:imgModel';
  const DOC_LANGS = new Set(['fs-doc', 'fsdoc', 'document', 'docx', 'pdf', 'rapport', 'doc']);
  const IMG_LANGS = new Set(['fs-img', 'fsimg', 'fs-image', 'image-gen', 'dalle', 'flux', 'imagen']);

  // Historique des versions en mémoire par titre normalisé.
  const versions = new Map(); // key -> [{ v, title, md, html, at }]
  let activeDoc = null; // { key, title, md, html, v, sourceEl, editable }
  let selectedBlock = null;
  let scanTimer = 0;

  // --- CSS (style natif France Student, léger contour 1 px dans le chat, split-screen propre) ---
  const CSS = `
.fsp-doc-card{position:relative;margin:14px 0;padding:20px 24px 22px;border-radius:12px;background:#0F121B;border:1px solid rgba(255,255,255,.09);color:#D5DAE6;font:14px/1.62 -apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;box-sizing:border-box;transition:border-color .15s ease}
.fsp-doc-card:hover{border-color:rgba(255,255,255,.15)}
.fsp-doc-bar{display:flex;align-items:center;justify-content:flex-end;gap:6px;margin:-4px 0 12px;flex-wrap:wrap}
.fsp-doc-bar-inline{display:inline-flex;align-items:center;gap:5px;margin:0 0 10px;float:right;position:relative;z-index:2}
.fsp-doc-btn{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:7px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09);color:#CBD2E1;font:500 11.5px/1.2 -apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;cursor:pointer;transition:background .12s,border-color .12s,color .12s}
.fsp-doc-btn:hover{background:rgba(255,255,255,.09);border-color:rgba(255,255,255,.18);color:#fff}
.fsp-doc-btn.is-primary{background:rgba(59,130,246,.16);border-color:rgba(59,130,246,.38);color:#93C5FD}
.fsp-doc-btn.is-primary:hover{background:rgba(59,130,246,.28);color:#fff}
.fsp-doc-scroll{max-height:520px;overflow-y:auto;padding-right:4px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.14) transparent}
.fsp-doc-scroll::-webkit-scrollbar{width:6px}
.fsp-doc-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:99px}
.fsp-doc-body h1{font-size:21px;font-weight:700;color:#F8FAFC;margin:0 0 8px;letter-spacing:-.015em;line-height:1.25}
.fsp-doc-body h2{font-size:16px;font-weight:650;color:#F1F5F9;margin:18px 0 8px;line-height:1.3}
.fsp-doc-body h3{font-size:14.5px;font-weight:600;color:#E2E8F0;margin:14px 0 6px}
.fsp-doc-body h4{font-size:13.5px;font-weight:600;color:#CBD5E1;margin:12px 0 4px}
.fsp-doc-body p{margin:0 0 10px;color:#CBD2E1}
.fsp-doc-body ul,.fsp-doc-body ol{margin:0 0 12px;padding-left:20px;color:#CBD2E1}
.fsp-doc-body li{margin:4px 0}
.fsp-doc-body blockquote{margin:10px 0;padding:8px 14px;border-left:2.5px solid #3B82F6;background:rgba(59,130,246,.06);border-radius:0 8px 8px 0;color:#D8E2F4}
.fsp-doc-body code{padding:1px 5px;border-radius:5px;background:rgba(255,255,255,.07);font:12.5px/1.4 ui-monospace,Consolas,monospace;color:#E2E8F0}
.fsp-doc-body table{width:100%;border-collapse:collapse;margin:12px 0 14px;font-size:13px}
.fsp-doc-body th{text-align:left;padding:8px 10px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#8E98AD;border-bottom:1px solid rgba(255,255,255,.12)}
.fsp-doc-body td{padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.06);color:#D5DAE6}
.fsp-doc-body tr:last-child td{border-bottom:0}
.fsp-doc-block{border-radius:6px;padding:3px 6px;margin-left:-6px;margin-right:-6px;transition:background .12s,box-shadow .12s;cursor:pointer}
.fsp-doc-block:hover{background:rgba(255,255,255,.03)}
.fsp-doc-block.is-selected{background:rgba(59,130,246,.14)!important;box-shadow:inset 2.5px 0 0 #3B82F6}

/* Split-screen Canvas Drawer (sans cadre blanc, fondu sur #0B0D14 avec séparateur 1 px) */
#${DRAWER_ID}{position:fixed;top:0;right:0;bottom:0;width:min(56vw,840px);min-width:380px;z-index:2147482000;background:#0B0D14;border-left:1px solid rgba(255,255,255,.09);display:flex;flex-direction:column;color:#E2E8F0;font:14px/1.6 -apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;box-shadow:-18px 0 48px rgba(0,0,0,.45);transform:translateX(100%);transition:transform .2s cubic-bezier(.22,1,.36,1)}
#${DRAWER_ID}.is-open{transform:translateX(0)}
.fsp-cv-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 18px;border-bottom:1px solid rgba(255,255,255,.08);flex-shrink:0}
.fsp-cv-title-wrap{display:flex;align-items:center;gap:8px;min-width:0}
.fsp-cv-title{font-size:13.5px;font-weight:600;color:#F8FAFC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsp-cv-badge{font-size:10.5px;font-weight:600;padding:2px 7px;border-radius:99px;background:rgba(59,130,246,.16);color:#93C5FD;border:1px solid rgba(59,130,246,.3);flex-shrink:0}
.fsp-cv-ver{appearance:none;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:#CBD2E1;border-radius:6px;padding:2px 7px;font-size:11.5px;cursor:pointer}
.fsp-cv-actions{display:flex;align-items:center;gap:6px;flex-shrink:0}
.fsp-cv-close{width:28px;height:28px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;background:transparent;border:1px solid transparent;color:#94A3B8;cursor:pointer;font-size:15px}
.fsp-cv-close:hover{background:rgba(255,255,255,.08);color:#fff}
.fsp-cv-sub{display:flex;align-items:center;justify-content:space-between;padding:7px 18px;border-bottom:1px solid rgba(255,255,255,.05);font-size:11.5px;color:#7D879C;flex-shrink:0}
.fsp-cv-body{flex:1;overflow-y:auto;padding:26px 36px 96px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.14) transparent}
.fsp-cv-body .fsp-doc-body{max-width:740px;margin:0 auto}
.fsp-cv-body[data-editing="1"] .fsp-doc-body{outline:none}

.fsp-cv-head,.fsp-cv-actions{flex-wrap:wrap;max-width:100%;box-sizing:border-box}
#${DRAWER_ID}{min-width:min(100vw,520px);max-width:100vw;box-sizing:border-box;overflow:auto}
.fsp-cv-body{min-height:110px}
.fsp-doc-body{overflow-wrap:anywhere}
.fsp-doc-body h5,.fsp-doc-body h6{margin:12px 0 6px;font-size:13px;font-weight:650}
.fsp-doc-body h6{color:#a6b4cb}
.fsp-doc-body pre{white-space:pre;overflow:auto;padding:14px;background:#070911;border-radius:8px}
.fsp-doc-body pre code{padding:0;background:none}
.fsp-doc-body img{max-width:100%;height:auto;cursor:zoom-in}
.fsp-doc-body ul{list-style:disc}
.fsp-doc-body ol{list-style:decimal}
.fsp-doc-body a{color:#90c4ff;text-decoration:underline}
.fsp-format,.fsp-status,.fsp-source,[data-mode="md"] .fsp-cv-hint,[data-mode="md"] [data-cv="addimg"]{display:none}
[data-mode="md"] .fsp-format,.fsp-native-tools{display:flex;gap:4px;padding:8px 14px;flex-wrap:wrap}
.fsp-native-tools{position:fixed;z-index:2147481999;background:#151926;border:1px solid #384256;border-radius:12px;max-width:90vw}
[data-mode="md"] .fsp-status{display:block;color:#a6b4cb;font-size:12px;padding:0 16px 6px}
[data-mode="md"] .fsp-source{display:block;flex:0 0 30%;min-height:96px;resize:none;box-sizing:border-box;background:#101521;color:#e4ecfc;border:1px solid #323d51;padding:14px 18px;font:14px/1.6 Consolas,monospace;overflow-wrap:anywhere}
.fsp-source:focus{outline:1px solid #729be2;outline-offset:-1px}
@media(max-width:680px){#${DRAWER_ID}{width:100vw}.fsp-cv-body{padding:16px}}

/* Bulle flottante « Modifier cette section » */
#${POPOVER_ID}{position:fixed;z-index:2147482500;width:min(460px,92vw);background:#12131C;border:1px solid rgba(255,255,255,.14);border-radius:11px;padding:10px;box-shadow:0 16px 40px rgba(0,0,0,.55);display:none;flex-direction:column;gap:8px;font:12.5px/1.35 -apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:#E2E8F0}
#${POPOVER_ID}.is-open{display:flex}
.fsp-pop-row{display:flex;align-items:center;gap:6px}
.fsp-pop-input{flex:1;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:7px 10px;color:#F8FAFC;font:12.5px/1.3 -apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;outline:none}
.fsp-pop-input:focus{border-color:#3B82F6;background:rgba(59,130,246,.08)}
.fsp-pop-chips{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.fsp-pop-chip{appearance:none;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:#CBD2E1;border-radius:7px;padding:4px 8px;font-size:11.5px;cursor:pointer}
.fsp-pop-chip:hover{background:rgba(255,255,255,.11);color:#fff}
.fsp-pop-apply{appearance:none;background:#2563EB;border:0;color:#fff;border-radius:8px;padding:6px 12px;font:600 12px/1.2 -apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;cursor:pointer}
.fsp-pop-apply:hover{background:#3B82F6}
.fsp-pop-x{appearance:none;background:transparent;border:0;color:#94A3B8;cursor:pointer;font-size:14px;padding:2px 6px}
.fsp-pop-x:hover{color:#fff}

/* Génération d'images IA (dans documents PDF/Word/Canvas + Chat + Work) */
@keyframes fspShimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
.fsp-doc-fig,.fsp-img-card{position:relative;margin:14px 0;border-radius:11px;background:#0D1018;border:1px solid rgba(255,255,255,.09);overflow:hidden}
.fsp-img-card{max-width:560px}
.fsp-img-stage{position:relative;min-height:190px;display:flex;align-items:center;justify-content:center;background:#0B0E16}
.fsp-img-stage.is-loading{background:linear-gradient(110deg,#0E121D 25%,#171E30 50%,#0E121D 75%);background-size:200% 100%;animation:fspShimmer 1.6s linear infinite}
.fsp-img-stage img{display:block;width:100%;max-height:420px;object-fit:contain;background:#090B11;cursor:zoom-in}
.fsp-img-status{display:flex;flex-direction:column;align-items:center;gap:6px;padding:26px 18px;text-align:center;color:#94A3B8;font-size:12.5px}
.fsp-img-status strong{color:#E2E8F0;font-weight:600}
.fsp-img-status.is-error{color:#FCA5A5}
.fsp-img-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 11px;border-top:1px solid rgba(255,255,255,.07);background:rgba(15,18,27,.9);font-size:11.5px;color:#8E98AD;flex-wrap:wrap}
.fsp-img-cap{flex:1;min-width:120px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#CBD2E1}
.fsp-img-tools{display:flex;align-items:center;gap:5px;flex-shrink:0}
.fsp-img-sel{appearance:none;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.11);color:#CBD2E1;border-radius:6px;padding:3px 7px;font-size:11px;cursor:pointer;max-width:150px}
.fsp-img-sel:hover{border-color:rgba(255,255,255,.22);color:#fff}
.fsp-cv-imgbar{display:none;align-items:center;gap:6px;padding:9px 18px;border-bottom:1px solid rgba(255,255,255,.08);background:#0F1320;flex-shrink:0}
.fsp-cv-imgbar.is-open{display:flex}
#${LIGHTBOX_ID}{position:fixed;inset:0;z-index:2147483000;background:rgba(5,7,12,.88);backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;padding:24px;cursor:zoom-out}
#${LIGHTBOX_ID}.is-open{display:flex}
#${LIGHTBOX_ID} img{max-width:92vw;max-height:90vh;border-radius:10px;box-shadow:0 24px 64px rgba(0,0,0,.65);border:1px solid rgba(255,255,255,.12)}
`;

  const ensureStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    (document.head || document.documentElement).append(s);
  };

  // --- Helpers HTML / Markdown -------------------------------------------------------------------
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  // Bibliothèque confinée au module, sans écraser les variables de l'application.
  const parser = (() => {
    const module = { exports: {} };
    const exports = module.exports;
    /*MARKDOWN_IT*/
    return module.exports({ html: false, breaks: true, maxNesting: 32 });
  })();
  const validLink = parser.validateLink;
  parser.validateLink = url => validLink(url) && /^(?:https?:\/\/|mailto:|#|data:image\/(?:jpeg|png|gif|webp);base64,)/i.test(url);
  const rules = parser.renderer.rules;
  rules.s_open = () => '<del>';
  rules.s_close = () => '</del>';
  rules.link_open = (tokens, i, options, env, self) => {
    const link = tokens[i];
    link.attrSet('target', '_blank');
    link.attrSet('rel', 'noopener noreferrer');
    return self.renderToken(tokens, i, options);
  };
  const renderImage = rules.image;
  rules.image = (tokens, i, options, env, self) => {
    const image = tokens[i];
    image.attrSet('referrerpolicy', 'no-referrer');
    const alt = esc(self.renderInlineAsText(image.children, options, env));
    if (!/^(?:https?:\/\/|data:image\/)/i.test(image.attrGet('src'))) return alt;
    const img = renderImage(tokens, i, options, env, self);
    return image.figure ? '<figure class="fsp-doc-fig fsp-doc-block" data-fsp-img-alt="' + alt +
      '"><div class="fsp-img-stage">' + img + '</div><figcaption class="fsp-img-bar">' + alt + '</figcaption></figure>\n' : img;
  };
  parser.block.ruler.before('paragraph', 'fsp_image', (state, line, end, silent) => {
    if (state.sCount[line] - state.blkIndent >= 4) return false;
    const raw = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]).trim();
    const m = /^!\[([^\]]*)\]\(fs-img:\s*(.+)\)$/i.exec(raw);
    if (!m) return false;
    if (silent) return true;
    const token = state.push('fsp_image', 'figure', 0);
    token.meta = { alt: m[1] || 'Illustration', prompt: m[2].trim() };
    state.line = line + 1;
    return true;
  }, { alt: ['paragraph'] });
  rules.fsp_image = (tokens, i) => {
    const { alt, prompt } = tokens[i].meta;
    return '<figure class="fsp-doc-fig fsp-doc-block" data-fsp-img-prompt="' + esc(prompt) +
      '" data-fsp-img-alt="' + esc(alt) + '"><div class="fsp-img-stage"><div class="fsp-img-status">' +
      esc(prompt) + '</div></div><div class="fsp-img-bar"><span class="fsp-img-cap">' + esc(alt) +
      '</span><div class="fsp-img-tools"></div></div></figure>\n';
  };
  parser.core.ruler.after('inline', 'fsp_blocks', state => {
    const tokens = state.tokens;
    tokens.forEach((token, i) => {
      if (token.nesting === 1 && token.level === 0) token.attrJoin('class', 'fsp-doc-block');
      if (token.type !== 'inline') return;
      const first = token.children[0];
      if (first?.type === 'image' && token.children.length === 1 && tokens[i - 1]?.type === 'paragraph_open') {
        first.figure = true;
        tokens[i - 1].hidden = tokens[i + 1].hidden = true;
      }
      if (tokens[i - 2]?.type === 'list_item_open' && first?.type === 'text') {
        first.content = first.content.replace(/^\[([ xX])\]\s+/, (_, mark) => mark === ' ' ? '☐ ' : '☑ ');
      }
    });
  });
  const mdToHtml = md => parser.render(String(md ?? ''));


  const inlineToMd = (node) => {
    let out = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        out += child.nodeValue || '';
      } else if (child.nodeType === 1) {
        const tag = child.tagName;
        if (tag === 'BR') {
          out += '\n';
          continue;
        }
        if (tag === 'IMG') { out += '![' + (child.alt || '') + '](' + child.getAttribute('src') + ')'; continue; }
        const inner = inlineToMd(child);
        if (!inner) continue;
        if (tag === 'STRONG' || tag === 'B') out += `**${inner}**`;
        else if (tag === 'EM' || tag === 'I') out += `*${inner}*`;
        else if (tag === 'DEL' || tag === 'S') out += `~~${inner}~~`;
        else if (tag === 'CODE') out += '`' + inner + '`';
        else if (tag === 'A') {
          const href = child.getAttribute('href') || '';
          out += /^https?:\/\//i.test(href) ? `[${inner}](${href})` : inner;
        } else out += inner;
      }
    }
    return out;
  };

  const htmlToMd = (root) => {
    const out = [];
    const walk = (container) => {
      for (const node of container.children) {
        const tag = node.tagName;
        if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'SVG' || tag === 'STYLE' || tag === 'SCRIPT') continue;
        const sd = node.getAttribute?.('data-streamdown');
        if (sd === 'code-block-header' || sd === 'code-block-actions') continue;
        if (tag === 'H1') out.push('# ' + inlineToMd(node).trim());
        else if (tag === 'H2') out.push('## ' + inlineToMd(node).trim());
        else if (tag === 'H3') out.push('### ' + inlineToMd(node).trim());
        else if (tag === 'H4' || tag === 'H5' || tag === 'H6') out.push('#'.repeat(Number(tag[1])) + ' ' + inlineToMd(node).trim());
        else if (tag === 'PRE') {
          const code = node.querySelector('code') || node;
          const fence = '`'.repeat(Math.max(3, ...(code.textContent.match(/`+/g) || []).map(x => x.length + 1)));
          out.push(fence + (code.className.match(/language-([\w+-]+)/)?.[1] || '') + '\n' + code.textContent.replace(/\n$/, '') + '\n' + fence);
        }
        else if (tag === 'HR') out.push('---');
        else if (tag === 'FIGURE') {
          const alt = node.dataset?.fspImgAlt || node.querySelector('img')?.alt || 'Illustration';
          const prompt = node.dataset?.fspImgPrompt;
          const src = node.querySelector('img')?.getAttribute('src') || '';
          if (prompt) out.push(`![${alt}](fs-img: ${prompt})`);
          else if (src) out.push(`![${alt}](${src})`);
        } else if (tag === 'IMG') {
          const alt = node.alt || 'Illustration';
          const src = node.getAttribute('src') || '';
          if (src) out.push(`![${alt}](${src})`);
        } else if (tag === 'P') {
          const t = inlineToMd(node).trim();
          if (t) out.push(t);
        } else if (tag === 'BLOCKQUOTE') {
          const t = inlineToMd(node).trim();
          if (t) out.push('> ' + t);
        } else if (tag === 'UL' || tag === 'OL') {
          const items = [...node.children].filter(li => li.tagName === 'LI');
          out.push(items.map((li, idx) => {
            const prefix = tag === 'UL' ? '- ' : (Number(node.getAttribute('start') || 1) + idx) + '. ';
            const nested = [...li.children].some(el => /^(UL|OL)$/.test(el.tagName));
            const parts = nested ? [...li.childNodes].map(el =>
              /^(UL|OL)$/.test(el.tagName) ? '\n' + htmlToMd({ children: [el] }) : inlineToMd({ childNodes: [el] })
            ).join('') : inlineToMd(li);
            return prefix + parts.trim().replace(/^☐ /, '[ ] ').replace(/^☑ /, '[x] ').replace(/\n+/g, '\n' + ' '.repeat(prefix.length));
          }).join('\n'));
        } else if (tag === 'TABLE') {
          const rows = [...node.querySelectorAll('tr')].map((tr) =>
            [...tr.children].map((td) => inlineToMd(td).replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')),
          );
          if (rows.length) {
            out.push('| ' + rows[0].join(' | ') + ' |');
            out.push('| ' + rows[0].map(() => '---').join(' | ') + ' |');
            for (const r of rows.slice(1)) out.push('| ' + r.join(' | ') + ' |');
          }
        } else if (node.querySelector?.('h1, h2, h3, h4, h5, h6, p, ul, ol, table, blockquote, figure, hr')) {
          walk(node);
        } else {
          const t = inlineToMd(node).trim();
          if (t) out.push(t);
        }
      }
    };
    walk(root);
    return out.filter(Boolean).join('\n\n');
  };

  const inferTitle = (md, fallback = 'Document') => {
    const m = /^\s*#\s+(.+)$/m.exec(String(md ?? ''));
    const raw = (m ? m[1] : fallback).replace(/[*_`#]/g, '').trim();
    return raw.slice(0, 80) || 'Document';
  };

  const safeFilename = (title, ext) =>
    (String(title || 'document')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'document') +
    '.' +
    ext;

  // --- Exporteur .docx natif 100 % hors-ligne (OpenXML + ZIP Store avec CRC32) -------------------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  const crc32 = (bytes) => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const makeZip = (files) => {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const [name, content] of files) {
      const nameBytes = enc.encode(name);
      const data = typeof content === 'string' ? enc.encode(content) : content;
      const crc = crc32(data);
      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);
      parts.push(lh, data);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      central.push(ch);
      offset += lh.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    return new Blob([...parts, ...central, eocd], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  };

  const xmlEsc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const runsXml = (node, style = {}, linkCollector = null) => {
    let xml = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const text = child.nodeValue || '';
        if (!text) continue;
        const rPr =
          (style.bold ? '<w:b/>' : '') +
          (style.italic ? '<w:i/>' : '') +
          (style.strike ? '<w:strike/>' : '') +
          (style.link ? '<w:color w:val="2563EB"/><w:u w:val="single"/>' : '') +
          (style.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/>' : '');
        xml += `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
      } else if (child.nodeType === 1) {
        const tag = child.tagName;
        if (tag === 'BR') {
          xml += '<w:r><w:br/></w:r>';
          continue;
        }
        if (tag === 'A' && linkCollector) {
          const href = child.getAttribute('href') || '';
          if (/^https?:\/\//i.test(href)) {
            const rId = linkCollector(href);
            xml += `<w:hyperlink r:id="${rId}">${runsXml(child, { ...style, link: true }, null)}</w:hyperlink>`;
            continue;
          }
        }
        xml += runsXml(
          child,
          {
            bold: style.bold || tag === 'STRONG' || tag === 'B',
            italic: style.italic || tag === 'EM' || tag === 'I',
            strike: style.strike || tag === 'DEL' || tag === 'S',
            code: style.code || tag === 'CODE',
            link: style.link,
          },
          linkCollector,
        );
      }
    }
    return xml;
  };

  const imageUrlToPng = async (src) => {
    const loadImg = (url) =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
      });
    try {
      let url = src;
      let revoke = false;
      if (/^https?:\/\//i.test(src)) {
        try {
          const res = await fetch(src);
          if (res.ok) {
            url = URL.createObjectURL(await res.blob());
            revoke = true;
          }
        } catch {}
      }
      const img = await loadImg(url);
      const w = img.naturalWidth || img.width || 800;
      const h = img.naturalHeight || img.height || 500;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      if (revoke) URL.revokeObjectURL(url);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return null;
      return { bytes: new Uint8Array(await blob.arrayBuffer()), width: w, height: h };
    } catch {
      return null;
    }
  };

  const docxDrawingXml = (rId, idNum, widthPx, heightPx, alt) => {
    const maxW = 5200000; // ~5.7 pouces (largeur utile A4)
    const maxH = 3800000;
    const ratio = Math.min(maxW / (widthPx * 9525), maxH / (heightPx * 9525), 1);
    const cx = Math.max(914400, Math.round(widthPx * 9525 * ratio));
    const cy = Math.max(600000, Math.round(heightPx * 9525 * ratio));
    return (
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="100"/></w:pPr><w:r><w:drawing>` +
      `<wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
      `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${idNum}" name="${xmlEsc(alt || 'Image')}"/>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
      `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:nvPicPr><pic:cNvPr id="${idNum}" name="${xmlEsc(alt || 'Image')}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
    );
  };

  const buildDocxBlobAsync = async (html) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = cleanExportHtml(html);
    const body = [];
    const mediaFiles = [];
    const extraRels = [];
    let imgIdx = 0;
    let linkIdx = 0;
    const addLinkRel = (href) => {
      linkIdx++;
      const rId = `rIdLink${linkIdx}`;
      extraRels.push(
        `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEsc(href)}" TargetMode="External"/>`,
      );
      return rId;
    };

    const emitElement = async (el) => {
      const tag = el.tagName;
      if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'SVG' || tag === 'STYLE' || tag === 'SCRIPT') return;
      const sd = el.getAttribute?.('data-streamdown');
      if (sd === 'code-block-header' || sd === 'code-block-actions') return;
      if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'H4' || tag === 'H5' || tag === 'H6') {
        const styleId = tag === 'H1' ? 'Heading1' : tag === 'H2' ? 'Heading2' : tag === 'H3' ? 'Heading3' : 'Heading4';
        body.push(`<w:p><w:pPr><w:pStyle w:val="${styleId}"/></w:pPr>${runsXml(el, {}, addLinkRel)}</w:p>`);
      } else if (tag === 'HR') {
        body.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="CBD5E1"/></w:pBdr></w:pPr></w:p>');
      } else if (tag === 'FIGURE' || tag === 'IMG') {
        const imgEl = tag === 'IMG' ? el : el.querySelector('img');
        const src = imgEl?.getAttribute('src') || '';
        const cap = el.dataset?.fspImgAlt || imgEl?.alt || '';
        if (src) {
          const png = await imageUrlToPng(src);
          if (png) {
            imgIdx++;
            const rId = `rIdImg${imgIdx}`;
            const target = `media/image${imgIdx}.png`;
            mediaFiles.push([`word/${target}`, png.bytes]);
            extraRels.push(
              `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${target}"/>`,
            );
            body.push(docxDrawingXml(rId, imgIdx + 10, png.width, png.height, cap));
            if (cap) {
              body.push(
                `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="140"/></w:pPr>` +
                  `<w:r><w:rPr><w:i/><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t xml:space="preserve">${xmlEsc(cap)}</w:t></w:r></w:p>`,
              );
            }
          }
        }
      } else if (tag === 'UL' || tag === 'OL') {
        const items = [...el.querySelectorAll('li')];
        items.forEach((li, idx) => {
          const prefix = tag === 'OL' ? `${idx + 1}. ` : '• ';
          body.push(
            `<w:p><w:pPr><w:ind w:left="420" w:hanging="220"/><w:spacing w:after="80"/></w:pPr>` +
              `<w:r><w:t xml:space="preserve">${xmlEsc(prefix)}</w:t></w:r>${runsXml(li, {}, addLinkRel)}</w:p>`,
          );
        });
      } else if (tag === 'BLOCKQUOTE') {
        body.push(
          `<w:p><w:pPr><w:ind w:left="420"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="3B82F6"/></w:pBdr><w:spacing w:after="140"/></w:pPr>${runsXml(el, { italic: true }, addLinkRel)}</w:p>`,
        );
      } else if (tag === 'TABLE') {
        const rows = [...el.querySelectorAll('tr')];
        const colCount = Math.max(1, ...rows.map((tr) => tr.children.length));
        const colW = Math.floor(9360 / colCount);
        const gridXml = '<w:tblGrid>' + Array(colCount).fill(`<w:gridCol w:w="${colW}"/>`).join('') + '</w:tblGrid>';
        const tblRows = rows.map((tr, rIdx) => {
          const cells = [...tr.children].map((cell) => {
            const isHead = rIdx === 0 && cell.tagName === 'TH';
            const shd = isHead ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF2FF"/>' : '';
            return (
              `<w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/>${shd}<w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:left w:w="130" w:type="dxa"/><w:right w:w="130" w:type="dxa"/></w:tcMar></w:tcPr>` +
              `<w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${runsXml(cell, { bold: isHead }, addLinkRel)}</w:p></w:tc>`
            );
          });
          return `<w:tr>${cells.join('')}</w:tr>`;
        });
        body.push(
          `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>` +
            `<w:top w:val="single" w:sz="4" w:color="D1D5DB"/><w:bottom w:val="single" w:sz="4" w:color="D1D5DB"/>` +
            `<w:insideH w:val="single" w:sz="4" w:color="E5E7EB"/><w:left w:val="none"/><w:right w:val="none"/><w:insideV w:val="none"/>` +
            `</w:tblBorders></w:tblPr>${gridXml}${tblRows.join('')}</w:tbl><w:p/>`,
        );
      } else if (el.querySelector?.('h1, h2, h3, h4, h5, h6, p, ul, ol, table, blockquote, figure, hr')) {
        for (const child of el.children) await emitElement(child);
      } else {
        if ((el.textContent || '').trim()) body.push(`<w:p><w:pPr><w:spacing w:after="140"/></w:pPr>${runsXml(el, {}, addLinkRel)}</w:p>`);
        for (const image of el.querySelectorAll('img')) await emitElement(image);
      }
    };

    for (const el of tmp.children) await emitElement(el);

    const contentTypes =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      (mediaFiles.length ? '<Default Extension="png" ContentType="image/png"/>' : '') +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '</Types>';

    const rels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>';

    const docRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      extraRels.join('') +
      '</Relationships>';

    const styles =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/><w:color w:val="1F2937"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="240" w:after="140"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:color w:val="0F172A"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:spacing w:before="220" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="1E3A8A"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:spacing w:before="160" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="334155"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:pPr><w:spacing w:before="140" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/><w:color w:val="475569"/></w:rPr></w:style>' +
      '</w:styles>';

    const docXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>' +
      body.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>' +
      '</w:body></w:document>';

    return makeZip([
      ['[Content_Types].xml', contentTypes],
      ['_rels/.rels', rels],
      ['word/_rels/document.xml.rels', docRels],
      ['word/styles.xml', styles],
      ['word/document.xml', docXml],
      ...mediaFiles,
    ]);
  };

  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1000);
  };

  const exportDocx = async (title, html) => {
    const blob = await buildDocxBlobAsync(html);
    downloadBlob(blob, safeFilename(title, 'docx'));
  };

  const exportMd = (title, md) => {
    downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), safeFilename(title, 'md'));
  };

  const cleanExportHtml = (html) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    tmp.querySelectorAll('.fsp-img-tools, .fsp-doc-bar, .fsp-doc-bar-inline, [data-streamdown="code-block-header"], [data-streamdown="code-block-actions"], button, select').forEach((n) => n.remove());
    return tmp.innerHTML;
  };

  const buildPrintHtml = (title, html) => `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@page { size: A4; margin: 18mm 18mm 20mm; }
body { font: 11pt/1.55 "Segoe UI", -apple-system, sans-serif; color: #111827; margin: 0; background: #fff; }
h1 { font-size: 20pt; color: #0F172A; margin: 0 0 10pt; border-bottom: 1.5pt solid #2563EB; padding-bottom: 6pt; }
h2 { font-size: 13.5pt; color: #1E3A8A; margin: 16pt 0 6pt; page-break-after: avoid; }
h3 { font-size: 11.5pt; color: #334155; margin: 12pt 0 4pt; page-break-after: avoid; }
h4 { font-size: 11pt; color: #475569; margin: 10pt 0 4pt; page-break-after: avoid; }
p { margin: 0 0 8pt; }
hr { border: 0; border-top: .75pt solid #CBD5E1; margin: 14pt 0; }
ul, ol { margin: 0 0 10pt; padding-left: 18pt; }
li { margin: 2pt 0; }
blockquote { margin: 10pt 0; padding: 6pt 12pt; border-left: 3pt solid #2563EB; background: #F8FAFC; color: #334155; }
table { width: 100%; border-collapse: collapse; margin: 10pt 0 12pt; font-size: 10pt; page-break-inside: avoid; }
th { text-align: left; padding: 6pt 8pt; background: #EEF2FF; color: #1E3A8A; border-bottom: 1pt solid #CBD5E1; font-weight: 600; }
td { padding: 6pt 8pt; border-bottom: .5pt solid #E2E8F0; }
code { font: 9.5pt Consolas, monospace; background: #F1F5F9; padding: 1pt 4pt; border-radius: 3pt; }
figure.fsp-doc-fig { margin: 12pt 0; text-align: center; page-break-inside: avoid; }
figure.fsp-doc-fig img { max-width: 100%; max-height: 115mm; object-fit: contain; border-radius: 6pt; }
.fsp-img-bar { margin-top: 4pt; font-size: 9pt; color: #64748B; font-style: italic; }
</style></head><body>${cleanExportHtml(html)}</body></html>`;

  const exportPdf = (title, html) => {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
    document.body.append(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow.document;
    doc.open();
    doc.write(buildPrintHtml(title, html));
    doc.close();
    const imgs = [...doc.querySelectorAll('img')];
    const waitImgs = Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise((res) => {
              img.onload = res;
              img.onerror = res;
              setTimeout(res, 3000);
            }),
      ),
    );
    const cleanup = () => {
      try { iframe.remove(); } catch {}
    };
    waitImgs.then(() => {
      setTimeout(() => {
        try {
          iframe.contentWindow.onafterprint = cleanup;
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
        } catch {}
        setTimeout(cleanup, 60000);
      }, 150);
    });
  };

  const exportHtml = (title, html) => {
    downloadBlob(new Blob([buildPrintHtml(title, html)], { type: 'text/html;charset=utf-8' }), safeFilename(title, 'html'));
  };

  const copyRichDoc = async (title, html, md, btnEl) => {
    const clean = buildPrintHtml(title, html);
    let ok = false;
    try {
      if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([clean], { type: 'text/html' }),
            'text/plain': new Blob([md || ''], { type: 'text/plain' }),
          }),
        ]);
        ok = true;
      }
    } catch {}
    if (!ok) {
      try {
        await navigator.clipboard.writeText(md || '');
        ok = true;
      } catch {}
    }
    if (ok && btnEl) {
      const prev = btnEl.textContent;
      btnEl.textContent = 'Copié ✓';
      setTimeout(() => { btnEl.textContent = prev; }, 1600);
    }
    return ok;
  };

  // --- Envoi de modification ciblée vers le compositeur actif (Chat OU Work) ---------------------
  const sendToComposer = (promptText) => {
    const candidates = [
      ...document.querySelectorAll('textarea[data-testid="multimodal-input"], .app-composer textarea, textarea.fsw-input, #fsw-input, .fsw-composer textarea, .fsw-composer-bar textarea'),
      ...document.querySelectorAll('textarea, [contenteditable="true"]'),
    ];
    const ta = candidates.find((el) => el.offsetParent !== null && !el.closest('#' + DRAWER_ID) && !el.closest('#' + POPOVER_ID)) || candidates[0];
    if (!ta) return false;
    if (ta.tagName === 'TEXTAREA') {
      try {
        const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
        desc.set.call(ta, promptText);
      } catch {
        ta.value = promptText;
      }
    } else {
      ta.textContent = promptText;
    }
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
    setTimeout(() => {
      const bar = ta.closest('.app-composer-bar, .app-composer, form, .fsw-composer, .fsw-composer-bar') || document;
      const btn = bar.querySelector('[data-testid="send-button"], #fsw-send, button[type="submit"]');
      if (btn && !btn.disabled) btn.click();
      else {
        ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      }
    }, 80);
    return true;
  };

  // --- Popover « Modifier cette section » --------------------------------------------------------
  let popEl = null;
  let popInput = null;

  const closePopover = () => {
    if (selectedBlock) selectedBlock.classList.remove('is-selected');
    selectedBlock = null;
    if (popEl) popEl.classList.remove('is-open');
  };

  const ensurePopover = () => {
    if (popEl && popEl.isConnected) return popEl;
    popEl = document.createElement('div');
    popEl.id = POPOVER_ID;
    popEl.innerHTML =
      '<div class="fsp-pop-row">' +
      '<input class="fsp-pop-input" type="text" placeholder="Modifier cette section… (ex: rends plus concis)">' +
      '<button type="button" class="fsp-pop-apply">Appliquer →</button>' +
      '<button type="button" class="fsp-pop-x" title="Fermer">✕</button>' +
      '</div>' +
      '<div class="fsp-pop-chips">' +
      '<button type="button" class="fsp-pop-chip" data-act="Raccourcis ce passage pour le rendre plus percutant.">Raccourcir</button>' +
      '<button type="button" class="fsp-pop-chip" data-act="Reformule ce passage dans un ton plus formel et professionnel.">Plus formel</button>' +
      '<button type="button" class="fsp-pop-chip" data-act="Développe ce passage avec plus de détails concrets.">Développer</button>' +
      '<button type="button" class="fsp-pop-chip" data-act="Transforme ou complète ce passage avec un tableau récapitulatif clair.">Ajouter un tableau</button>' +
      '</div>';
    document.body.append(popEl);
    popInput = popEl.querySelector('.fsp-pop-input');

    const submit = (instruction) => {
      const ask = String(instruction || popInput.value || '').trim();
      if (!ask || !selectedBlock) return;
      const excerpt = (selectedBlock.textContent || '').trim().slice(0, 600);
      const title = activeDoc?.title || 'le document';
      const prompt =
        `Dans le document "${title}", applique cette modification sur le passage ci-dessous puis renvoie le document complet mis à jour dans un bloc \`\`\`fs-doc :\n` +
        `Consigne : ${ask}\n` +
        `Passage ciblé : "${excerpt}"`;
      closePopover();
      sendToComposer(prompt);
    };

    popEl.querySelector('.fsp-pop-apply').addEventListener('click', () => submit());
    popEl.querySelector('.fsp-pop-x').addEventListener('click', closePopover);
    popInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      } else if (e.key === 'Escape') {
        closePopover();
      }
    });
    for (const chip of popEl.querySelectorAll('.fsp-pop-chip')) {
      chip.addEventListener('click', () => submit(chip.dataset.act));
    }
    return popEl;
  };

  const openPopoverFor = (block, docMeta) => {
    if (selectedBlock === block && popEl?.classList.contains('is-open')) {
      closePopover();
      return;
    }
    if (selectedBlock) selectedBlock.classList.remove('is-selected');
    selectedBlock = block;
    block.classList.add('is-selected');
    if (docMeta) activeDoc = docMeta;
    const pop = ensurePopover();
    const r = block.getBoundingClientRect();
    const top = Math.min(window.innerHeight - 115, Math.max(12, r.bottom + 8));
    const left = Math.min(window.innerWidth - 472, Math.max(12, r.left));
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
    pop.classList.add('is-open');
    popInput.value = '';
    popInput.focus();
  };

  // --- Moteur de génération d'images IA (modèles d'image France Student : DALL-E, Flux, Imagen…) -
  const imageCache = new Map(); // cacheKey -> { status: 'loading'|'done'|'error', url?, modelLabel?, error?, promise? }
  let discoveredImgModels = [];
  let imgModelsLoaded = false;
  let lightboxEl = null;

  const getPreferredImgModel = () => {
    try {
      return localStorage.getItem(IMG_MODEL_KEY) || 'auto';
    } catch {
      return 'auto';
    }
  };
  const setPreferredImgModel = (val) => {
    try {
      localStorage.setItem(IMG_MODEL_KEY, String(val || 'auto'));
    } catch {}
  };

  const openLightbox = (src, alt) => {
    if (!src) return;
    ensureStyle();
    if (!lightboxEl || !lightboxEl.isConnected) {
      lightboxEl = document.createElement('div');
      lightboxEl.id = LIGHTBOX_ID;
      lightboxEl.innerHTML = '<img alt="">';
      lightboxEl.addEventListener('click', () => lightboxEl.classList.remove('is-open'));
      document.body.append(lightboxEl);
    }
    const img = lightboxEl.querySelector('img');
    img.src = src;
    img.alt = alt || '';
    lightboxEl.classList.add('is-open');
  };

  const getSessionToken = async () => {
    try {
      const session = await window.__TAURI_INTERNALS__?.invoke?.('desktop_session');
      return typeof session?.accessToken === 'string' ? session.accessToken : '';
    } catch {
      return '';
    }
  };

  const isImgModelObj = (raw) => {
    const full = String(raw?.label ?? raw?.name ?? raw?.displayName ?? raw?.title ?? '').toLowerCase();
    const apiId = String(raw?.apiId ?? raw?.slug ?? raw?.model ?? raw?.code ?? '').toLowerCase();
    const kind = String(raw?.type ?? raw?.category ?? raw?.modality ?? raw?.capability ?? '').toLowerCase();
    const hay = `${full} ${apiId} ${raw?.provider ?? ''} ${kind}`;
    return (
      /dall[- ]?e|gpt[- ]?image|imagen|flux|ideogram|midjourney|recraft|seedream|nano[- ]?banana|stable[- ]?diffusion|sdxl|aurora|grok[- ]?image|image[-_ ]?gen/.test(
        hay,
      ) ||
      (kind.includes('image') && !/vision|multimodal/.test(kind))
    );
  };

  const discoverImageModels = async () => {
    const fromWork = window.fsWorkLogic?.listImageModels?.() || [];
    if (fromWork.length) {
      discoveredImgModels = fromWork.map((m) => ({ id: m.id, apiId: m.apiId, label: m.full || m.label }));
    }
    if (imgModelsLoaded && discoveredImgModels.length) return discoveredImgModels;
    imgModelsLoaded = true;
    const token = await getSessionToken();
    if (!token) return discoveredImgModels;
    for (const path of ['/agents', '/models']) {
      try {
        const res = await fetch(`${FS_API}${path}`, {
          headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
        });
        if (!res.ok) continue;
        const payload = await res.json().catch(() => null);
        const list = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.agents)
            ? payload.agents
            : Array.isArray(payload?.models)
              ? payload.models
              : Array.isArray(payload?.data)
                ? payload.data
                : null;
        if (!list?.length) continue;
        try {
          window.fsWorkLogic?.registerModels?.(list);
        } catch {}
        const found = [];
        for (const raw of list) {
          if (!raw || typeof raw !== 'object' || !isImgModelObj(raw)) continue;
          const id = Number(raw.id ?? raw.agentId ?? raw.modelId);
          if (!Number.isFinite(id) || id === 0) continue;
          const label = String(raw.label ?? raw.name ?? raw.displayName ?? raw.title ?? raw.apiId ?? `Image ${id}`).trim();
          const apiId = String(raw.apiId ?? raw.slug ?? raw.model ?? raw.code ?? '').trim();
          if (!found.some((x) => x.id === id)) found.push({ id, apiId, label });
        }
        if (found.length) {
          discoveredImgModels = found;
          break;
        }
      } catch {}
    }
    return discoveredImgModels;
  };

  const extractImageUrlFromAny = (obj) => {
    if (!obj) return '';
    if (typeof obj === 'string') {
      const dataUri = /data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/i.exec(obj);
      if (dataUri) return dataUri[0];
      const mdImg = /!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/i.exec(obj);
      if (mdImg) return mdImg[1];
      const directUrl = /(https?:\/\/[^\s"'<>)]+\.(?:png|jpe?g|webp|gif)(?:\?[^\s"'<>)]*)?)/i.exec(obj);
      if (directUrl) return directUrl[1];
      const cdnUrl = /(https?:\/\/[^\s"'<>)]*(?:image|img|dalle|oaidalleapiprodscus|fal\.media|replicate|storage|s3|r2|cdn|attachments|uploads)[^\s"'<>)]*)/i.exec(obj);
      if (cdnUrl) return cdnUrl[1];
      return '';
    }
    if (Array.isArray(obj)) {
      for (const item of obj) {
        const hit = extractImageUrlFromAny(item);
        if (hit) return hit;
      }
      return '';
    }
    if (typeof obj === 'object') {
      if (typeof obj.b64_json === 'string' && obj.b64_json.length > 64) {
        return `data:image/png;base64,${obj.b64_json}`;
      }
      if (typeof obj.base64 === 'string' && obj.base64.length > 64) {
        return obj.base64.startsWith('data:') ? obj.base64 : `data:image/png;base64,${obj.base64}`;
      }
      for (const k of ['imageUrl', 'image_url', 'url', 'src', 'publicUrl', 'signedUrl', 'downloadUrl', 'image', 'images', 'attachments', 'files', 'media', 'data', 'message', 'content', 'delta', 'text']) {
        if (k in obj) {
          const hit = extractImageUrlFromAny(obj[k]);
          if (hit) return hit;
        }
      }
    }
    return '';
  };

  const readImageFromStream = async (res) => {
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (ctype.startsWith('image/')) {
      const blob = await res.blob();
      return URL.createObjectURL(blob);
    }
    if (ctype.includes('application/json')) {
      const data = await res.json().catch(() => null);
      return extractImageUrlFromAny(data);
    }
    let accText = '';
    let foundUrl = '';
    const handleChunk = (block) => {
      if (foundUrl) return;
      for (const line of block.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const json = JSON.parse(payload);
          const hit = extractImageUrlFromAny(json);
          if (hit) {
            foundUrl = hit;
            return;
          }
          const delta = json?.delta ?? json?.content ?? json?.text ?? json?.choices?.[0]?.delta?.content ?? '';
          if (typeof delta === 'string') accText += delta;
        } catch {
          accText += payload;
        }
      }
    };
    const reader = res.body?.getReader?.();
    if (!reader) {
      const raw = await res.text();
      handleChunk(raw);
      return foundUrl || extractImageUrlFromAny(raw) || extractImageUrlFromAny(accText);
    }
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        handleChunk(buffer.slice(0, cut));
        buffer = buffer.slice(cut + 2);
      }
    }
    if (buffer.trim()) handleChunk(buffer);
    return foundUrl || extractImageUrlFromAny(accText);
  };

  const cleanupTempChat = (chatId, token) => {
    if (!chatId || !token) return;
    fetch(`${FS_API}/chats/${chatId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    }).catch(() => {});
  };

  const generateImage = async (prompt, preferredModelId = 'auto', force = false) => {
    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) throw new Error('Prompt vide.');
    const modelPref = String(preferredModelId || getPreferredImgModel() || 'auto');
    const cacheKey = `${modelPref}::${cleanPrompt}`;
    const cached = imageCache.get(cacheKey);
    if (!force && cached) {
      if (cached.status === 'done' && cached.url) return cached;
      if (cached.status === 'loading' && cached.promise) return cached.promise;
    }

    const job = (async () => {
      const token = await getSessionToken();
      if (!token) throw new Error('Session France Student introuvable.');
      const models = await discoverImageModels();
      const headers = {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'text/event-stream, application/json',
      };

      // 1. Essaie les modèles d'image découverts (préféré en premier, puis repli automatique).
      const ordered = [];
      if (modelPref !== 'auto') {
        const chosen = models.find((m) => String(m.id) === modelPref || m.apiId === modelPref);
        if (chosen) ordered.push(chosen);
      }
      for (const m of models) {
        if (!ordered.some((x) => x.id === m.id)) ordered.push(m);
      }

      let lastErr = '';
      for (const m of ordered) {
        const chatId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        try {
          const res = await fetch(`${FS_API}/chats/stream`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              agentId: m.id,
              chatId,
              enableCanvas: false,
              enableWebSearch: false,
              enableImageGeneration: true,
              initialContent: cleanPrompt,
              isIncognito: true,
              isPrivate: true,
            }),
          });
          if (!res.ok) {
            lastErr = `${m.label} (${res.status})`;
            cleanupTempChat(chatId, token);
            continue;
          }
          const url = await readImageFromStream(res);
          cleanupTempChat(chatId, token);
          if (url) {
            const done = { status: 'done', url, modelLabel: m.label, modelId: m.id };
            imageCache.set(cacheKey, done);
            return done;
          }
        } catch (e) {
          cleanupTempChat(chatId, token);
          lastErr = e?.message || String(e);
        }
      }

      // 2. Repli REST standard (/images/generate) si exposé par l'API.
      try {
        const res = await fetch(`${FS_API}/images/generate`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            prompt: cleanPrompt,
            ...(ordered[0]?.apiId ? { model: ordered[0].apiId } : {}),
          }),
        });
        if (res.ok) {
          const url = await readImageFromStream(res);
          if (url) {
            const done = { status: 'done', url, modelLabel: ordered[0]?.label || 'Modèle image' };
            imageCache.set(cacheKey, done);
            return done;
          }
        }
      } catch {}

      // 3. Repli Chat avec outil génération d'image activé (enableImageGeneration: true).
      const chatFallback = window.fsWorkLogic?.bestModelFor?.('sonnet', 'chatgpt', false) || { id: -1001, full: 'GPT Image' };
      const fbChatId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      try {
        const res = await fetch(`${FS_API}/chats/stream`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            agentId: chatFallback.id,
            chatId: fbChatId,
            enableCanvas: false,
            enableWebSearch: false,
            enableImageGeneration: true,
            initialContent: `Génère cette image : ${cleanPrompt}`,
            isIncognito: true,
            isPrivate: true,
          }),
        });
        if (res.ok) {
          const url = await readImageFromStream(res);
          cleanupTempChat(fbChatId, token);
          if (url) {
            const done = { status: 'done', url, modelLabel: chatFallback.full || 'Image IA' };
            imageCache.set(cacheKey, done);
            return done;
          }
        } else {
          lastErr = lastErr || `API ${res.status}`;
          cleanupTempChat(fbChatId, token);
        }
      } catch (e) {
        cleanupTempChat(fbChatId, token);
        lastErr = lastErr || e?.message || String(e);
      }

      const err = new Error(
        ordered.length
          ? `Impossible de générer l'image (${lastErr || 'quota atteint ou modèle indisponible'}).`
          : `Aucun modèle d'image disponible sur ce compte (${lastErr || 'vérifie ton quota images'}).`,
      );
      imageCache.set(cacheKey, { status: 'error', error: err.message });
      throw err;
    })();

    imageCache.set(cacheKey, { status: 'loading', promise: job });
    return job;
  };

  const populateModelSelect = (sel, currentVal) => {
    const opts = ['<option value="auto">Modèle image : Auto</option>'];
    for (const m of discoveredImgModels) {
      opts.push(`<option value="${esc(String(m.id))}">${esc(m.label)}</option>`);
    }
    sel.innerHTML = opts.join('');
    sel.value = discoveredImgModels.some((m) => String(m.id) === String(currentVal)) ? String(currentVal) : 'auto';
  };

  const hydrateImageNode = (fig, force = false, explicitModel = null) => {
    const prompt = (fig.dataset.fspImgPrompt || '').trim();
    if (!prompt) return;
    if (!force && fig.dataset.fspImgState === 'done' && fig.querySelector('.fsp-img-stage img')) return;
    if (!force && fig.dataset.fspImgState === 'loading') return;

    const alt = fig.dataset.fspImgAlt || prompt.slice(0, 72);
    const stage = fig.querySelector('.fsp-img-stage');
    const tools = fig.querySelector('.fsp-img-tools');
    if (!stage || !tools) return;

    const modelChoice = explicitModel ?? fig.dataset.fspImgModel ?? getPreferredImgModel();
    fig.dataset.fspImgModel = modelChoice;
    fig.dataset.fspImgState = 'loading';

    if (!tools.dataset.wired) {
      tools.dataset.wired = '1';
      tools.innerHTML =
        '<select class="fsp-img-sel" title="Modèle d\'image"></select>' +
        '<button type="button" class="fsp-doc-btn" data-ia="regen" title="Régénérer">↻</button>' +
        '<button type="button" class="fsp-doc-btn" data-ia="save" title="Télécharger PNG">PNG</button>';
      const sel = tools.querySelector('.fsp-img-sel');
      populateModelSelect(sel, modelChoice);
      sel.addEventListener('click', (e) => e.stopPropagation());
      sel.addEventListener('change', (e) => {
        e.stopPropagation();
        setPreferredImgModel(sel.value);
        hydrateImageNode(fig, true, sel.value);
      });
      tools.querySelector('[data-ia="regen"]').addEventListener('click', (e) => {
        e.stopPropagation();
        hydrateImageNode(fig, true, sel.value);
      });
      tools.querySelector('[data-ia="save"]').addEventListener('click', async (e) => {
        e.stopPropagation();
        const img = fig.querySelector('.fsp-img-stage img');
        if (!img?.src) return;
        const png = await imageUrlToPng(img.src);
        if (png) downloadBlob(new Blob([png.bytes], { type: 'image/png' }), safeFilename(alt, 'png'));
        else window.open(img.src, '_blank', 'noopener');
      });
    }

    stage.classList.add('is-loading');
    stage.innerHTML = `<div class="fsp-img-status"><strong>Génération d'image…</strong><span>${esc(alt)}</span></div>`;

    discoverImageModels().then(() => {
      const sel = tools.querySelector('.fsp-img-sel');
      if (sel) populateModelSelect(sel, fig.dataset.fspImgModel || getPreferredImgModel());
    });

    generateImage(prompt, modelChoice, force)
      .then((res) => {
        if (!fig.isConnected) return;
        fig.dataset.fspImgState = 'done';
        stage.classList.remove('is-loading');
        stage.innerHTML = `<img src="${esc(res.url)}" alt="${esc(alt)}">`;
        const img = stage.querySelector('img');
        img.addEventListener('click', (e) => {
          e.stopPropagation();
          openLightbox(res.url, alt);
        });
        const capEl = fig.querySelector('.fsp-img-cap');
        if (capEl && res.modelLabel) capEl.textContent = `${alt} · ${res.modelLabel}`;
      })
      .catch((err) => {
        if (!fig.isConnected) return;
        fig.dataset.fspImgState = 'error';
        stage.classList.remove('is-loading');
        stage.innerHTML = `<div class="fsp-img-status is-error"><strong>Génération indisponible</strong><span>${esc(err?.message || 'Erreur inconnue')}</span></div>`;
      });
  };

  const hydrateImages = (root) => {
    if (!root) return;
    for (const fig of root.querySelectorAll('[data-fsp-img-prompt]')) {
      hydrateImageNode(fig, false);
    }
    for (const img of root.querySelectorAll('img')) {
      if (img.fspZoom) continue;
      img.fspZoom = true;
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        openLightbox(img.src, img.alt);
      });
    }
  };

  // --- Panneau Canvas écran partagé --------------------------------------------------------------
  let drawerEl = null;

  const registerVersion = (title, md, html) => {
    const key = title.toLowerCase().replace(/\s+/g, ' ').trim();
    const list = versions.get(key) || [];
    const last = list[list.length - 1];
    if (last && last.md === md) return { key, entry: last, list };
    const entry = { v: list.length + 1, title, md, html, at: Date.now() };
    list.push(entry);
    versions.set(key, list);
    return { key, entry, list };
  };

  const ensureDrawer = () => {
    if (drawerEl && drawerEl.isConnected) return drawerEl;
    drawerEl = document.createElement('aside');
    drawerEl.id = DRAWER_ID;
    drawerEl.innerHTML =
      '<div class="fsp-cv-head">' +
      '<div class="fsp-cv-title-wrap">' +
      '<span class="fsp-cv-title"></span>' +
      '<select class="fsp-cv-ver" title="Version"></select>' +
      '<span class="fsp-cv-badge">FS PLUS</span>' +
      '</div>' +
      '<div class="fsp-cv-actions">' +
      '<button type="button" class="fsp-doc-btn" data-cv="addimg">+ Image IA</button>' +
      '<button type="button" class="fsp-doc-btn" data-cv="source">Markdown</button>' +
      '<button type="button" class="fsp-doc-btn" data-cv="edit">Éditer</button>' +
      '<button type="button" class="fsp-doc-btn" data-cv="copy" title="Copier formaté pour Google Docs / Word">Copier</button>' +
      '<button type="button" class="fsp-doc-btn" data-cv="pdf">PDF</button>' +
      '<button type="button" class="fsp-doc-btn is-primary" data-cv="docx">Word (.docx)</button>' +
      '<button type="button" class="fsp-doc-btn" data-cv="md">MD</button>' +
      '<button type="button" class="fsp-cv-close" title="Fermer">✕</button>' +
      '</div>' +
      '</div>' +
      '<div class="fsp-cv-imgbar">' +
      '<input class="fsp-pop-input" data-cv="imgprompt" type="text" placeholder="Décris l\'image à générer et insérer dans le document…">' +
      '<select class="fsp-img-sel" data-cv="imgmodel" title="Modèle d\'image"></select>' +
      '<button type="button" class="fsp-pop-apply" data-cv="imggen">Générer</button>' +
      '<button type="button" class="fsp-pop-x" data-cv="imgclose" title="Fermer">✕</button>' +
      '</div>' +
      '<div class="fsp-cv-sub">' +
      '<span class="fsp-cv-hint">Clique sur un paragraphe pour demander une modif ciblée à l\'IA</span>' +
      '<button type="button" class="fsp-doc-btn" data-cv="html">HTML</button>' +
      '</div>' +
      '<div class="fsp-format"><button class="fsp-doc-btn" data-cv="file">+ Fichier image</button><input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden></div>' +
      '<div class="fsp-status" role="status"></div>' +
      '<textarea class="fsp-source" aria-label="Source Markdown" placeholder="# Titre" spellcheck="false"></textarea>' +
      '<div class="fsp-cv-body"><div class="fsp-doc-body"></div></div>';
    document.body.append(drawerEl);

    const bodyWrap = drawerEl.querySelector('.fsp-cv-body');
    const docBody = drawerEl.querySelector('.fsp-doc-body');
    const editBtn = drawerEl.querySelector('[data-cv="edit"]');
    const verSel = drawerEl.querySelector('.fsp-cv-ver');
    const imgBar = drawerEl.querySelector('.fsp-cv-imgbar');
    const imgInput = drawerEl.querySelector('[data-cv="imgprompt"]');
    const imgModelSel = drawerEl.querySelector('[data-cv="imgmodel"]');

    drawerEl.querySelector('.fsp-cv-close').addEventListener('click', () => {
      closePopover();
      setMode('0');
      drawerEl.classList.remove('is-open');
    });

    drawerEl.querySelector('[data-cv="addimg"]').addEventListener('click', () => {
      const open = !imgBar.classList.contains('is-open');
      imgBar.classList.toggle('is-open', open);
      if (open) {
        discoverImageModels().then(() => populateModelSelect(imgModelSel, getPreferredImgModel()));
        populateModelSelect(imgModelSel, getPreferredImgModel());
        imgInput.focus();
      }
    });
    drawerEl.querySelector('[data-cv="imgclose"]').addEventListener('click', () => imgBar.classList.remove('is-open'));

    const insertGeneratedImage = () => {
      const prompt = (imgInput.value || '').trim();
      if (!prompt || !activeDoc) return;
      const modelVal = imgModelSel.value || getPreferredImgModel();
      setPreferredImgModel(modelVal);
      const fig = document.createElement('figure');
      fig.className = 'fsp-doc-fig fsp-doc-block';
      fig.dataset.fspImgPrompt = prompt;
      fig.dataset.fspImgAlt = prompt.slice(0, 80);
      fig.dataset.fspImgModel = modelVal;
      fig.innerHTML =
        `<div class="fsp-img-stage is-loading"><div class="fsp-img-status"><strong>Génération d'image…</strong><span>${esc(prompt.slice(0, 80))}</span></div></div>` +
        `<div class="fsp-img-bar"><span class="fsp-img-cap">${esc(prompt.slice(0, 80))}</span><div class="fsp-img-tools"></div></div>`;
      if (selectedBlock && docBody.contains(selectedBlock)) {
        selectedBlock.insertAdjacentElement('afterend', fig);
      } else {
        docBody.append(fig);
      }
      imgInput.value = '';
      imgBar.classList.remove('is-open');
      hydrateImageNode(fig, false, modelVal);
      activeDoc.html = docBody.innerHTML;
      activeDoc.md = htmlToMd(docBody);
      fig.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    drawerEl.querySelector('[data-cv="imggen"]').addEventListener('click', insertGeneratedImage);
    imgInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        insertGeneratedImage();
      } else if (e.key === 'Escape') {
        imgBar.classList.remove('is-open');
      }
    });

    const source = drawerEl.querySelector('.fsp-source');
    const status = drawerEl.querySelector('.fsp-status');
    const file = drawerEl.querySelector('[type=file]');
    const mode = () => bodyWrap.dataset.editing;
    const save = () => {
      if (!activeDoc || mode() === '0') return;
      const md = mode() === 'md' ? source.value : htmlToMd(docBody);
      const html = mode() === 'md' ? mdToHtml(md) : docBody.innerHTML;
      if (md !== activeDoc.md) {
        const { entry, list } = registerVersion(activeDoc.title, md, html);
        Object.assign(activeDoc, entry, { modified: true });
        verSel.innerHTML = list.map(e => '<option value="' + e.v + '">v' + e.v + '</option>').join('');
        verSel.value = String(entry.v);
      }
    };
    let originalBody;
    const preview = () => {
      docBody.innerHTML = mdToHtml(source.value);
      const generated = new Map([...originalBody.querySelectorAll('[data-fsp-img-prompt]')].map(fig => [fig.dataset.fspImgPrompt, fig]));
      for (const fig of docBody.querySelectorAll('[data-fsp-img-prompt]')) {
        const old = generated.get(fig.dataset.fspImgPrompt);
        const image = old?.querySelector('img');
        if (image) fig.querySelector('.fsp-img-stage').replaceChildren(image.cloneNode());
      }
      status.textContent = 'Aperçu en direct · Ctrl + Entrée pour terminer';
    };
    const mdBtn = drawerEl.querySelector('[data-cv="source"]');
    const setMode = next => {
      closePopover();
      const previous = mode();
      if (previous === 'md') {
        if (source.value === activeDoc.md) docBody.replaceChildren(...originalBody.childNodes);
        else {
          for (const fig of docBody.querySelectorAll('[data-fsp-img-prompt]')) {
            const old = [...originalBody.querySelectorAll('[data-fsp-img-prompt]')].find(item =>
              item.dataset.fspImgPrompt === fig.dataset.fspImgPrompt && item.dataset.fspImgAlt === fig.dataset.fspImgAlt);
            if (old) fig.replaceWith(old);
          }
        }
        originalBody = null;
      }
      save();
      bodyWrap.dataset.editing = next;
      drawerEl.dataset.mode = next;
      docBody.contentEditable = next === '1' ? 'true' : 'false';
      editBtn.textContent = next === '1' ? 'Terminer' : 'Éditer';
      editBtn.classList.toggle('is-primary', next === '1');
      mdBtn.textContent = next === 'md' ? 'Terminer' : 'Markdown';
      mdBtn.classList.toggle('is-primary', next === 'md');
      if (next === 'md') {
        originalBody = document.createElement('div');
        originalBody.append(...docBody.childNodes);
        imgBar.classList.remove('is-open');
        source.value = activeDoc.md;
        preview();
        source.focus();
      } else {
        if (previous === 'md') hydrateImages(docBody);
        if (next === '1') docBody.focus();
      }
    };
    drawerEl.finishEditing = () => setMode('0');
    editBtn.onclick = () => setMode(mode() === '1' ? '0' : '1');
    mdBtn.onclick = () => setMode(mode() === 'md' ? '0' : 'md');
    source.oninput = preview;
    const format = (prefix, suffix = '', sample = 'texte') => {
      const start = source.selectionStart, end = source.selectionEnd;
      const selected = source.value.slice(start, end) || sample;
      const lead = !suffix && start && source.value[start - 1] !== '\n' ? '\n' : '';
      source.focus();
      source.setRangeText(lead + prefix + selected + suffix, start, end, 'end');
      const pos = start + lead.length + prefix.length;
      source.setSelectionRange(pos, pos + selected.length);
      preview();
    };
    for (const [label, prefix, suffix, sample] of [
      ['Titre', '# ', '', 'Titre'], ['H2', '## ', '', 'Sous-titre'], ['Gras', '**', '**'], ['Italique', '*', '*'],
      ['Barré', '~~', '~~'], ['Liste', '- '], ['Tâche', '- [ ] '], ['Citation', '> '], ['Code', '\x60', '\x60'],
      ['Lien', '[', '](https://)'], ['Image URL', '![', '](https://)', 'Légende'],
    ]) {
      const btn = document.createElement('button');
      btn.className = 'fsp-doc-btn';
      btn.textContent = label;
      btn.onclick = () => format(prefix, suffix, sample);
      drawerEl.querySelector('.fsp-format').append(btn);
    }
    source.onkeydown = e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (!['b', 'i', 'enter'].includes(key)) return;
      e.preventDefault();
      if (key === 'enter') setMode('0');
      else format(key === 'b' ? '**' : '*', key === 'b' ? '**' : '*');
    };
    const importImage = async image => {
      if (!image) return;
      if (!/^image\/(png|jpeg|webp|gif)$/.test(image.type) || image.size > 5 * 1024 * 1024) {
        status.textContent = 'Choisis un PNG, JPEG, GIF ou WebP de 5 Mo maximum.';
        return;
      }
      const doc = activeDoc;
      try {
        const bitmap = await createImageBitmap(image);
        const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        if (doc !== activeDoc || mode() !== 'md') return;
        const url = canvas.toDataURL('image/webp', 0.88);
        format('\n\n![', '](' + url + ')\n\n', image.name.replace(/[\[\]\\\r\n]/g, ' '));
      } catch {
        status.textContent = 'Image illisible. Essaie un autre fichier.';
      }
    };
    file.onchange = () => { importImage(file.files[0]); file.value = ''; };
    drawerEl.querySelector('[data-cv="file"]').onclick = () => file.click();
    source.onpaste = e => {
      const image = e.clipboardData?.files[0];
      if (image) { e.preventDefault(); importImage(image); }
    };
    source.ondragover = e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); };
    source.ondrop = e => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      importImage(e.dataTransfer.files[0]);
    };
    const currentHtml = () => docBody.innerHTML;
    const currentMd = () => mode() === 'md' ? source.value : mode() === '1' ? htmlToMd(docBody) : activeDoc.md;


    const copyBtn = drawerEl.querySelector('[data-cv="copy"]');
    copyBtn.addEventListener('click', () => {
      if (activeDoc) copyRichDoc(activeDoc.title, currentHtml(), currentMd(), copyBtn);
    });
    drawerEl.querySelector('[data-cv="pdf"]').addEventListener('click', () => {
      if (activeDoc) exportPdf(activeDoc.title, currentHtml());
    });
    drawerEl.querySelector('[data-cv="docx"]').addEventListener('click', () => {
      if (activeDoc) exportDocx(activeDoc.title, currentHtml());
    });
    drawerEl.querySelector('[data-cv="md"]').addEventListener('click', () => {
      if (activeDoc) exportMd(activeDoc.title, currentMd());
    });
    drawerEl.querySelector('[data-cv="html"]').addEventListener('click', () => {
      if (activeDoc) exportHtml(activeDoc.title, currentHtml());
    });

    verSel.addEventListener('change', () => {
      if (!activeDoc) return;
      const list = versions.get(activeDoc.key) || [];
      const chosen = list.find((e) => String(e.v) === verSel.value);
      setMode('0');
      if (chosen) {
        verSel.value = String(chosen.v);
        activeDoc.v = chosen.v;
        activeDoc.md = chosen.md;
        activeDoc.html = chosen.html;
        docBody.innerHTML = chosen.html;
        hydrateImages(docBody);
      }
    });

    docBody.addEventListener('click', (e) => {
      if (bodyWrap.dataset.editing !== '0' || e.target.closest('a')) return;
      if (e.target.closest('.fsp-img-tools, img, button, select')) return;
      const block = e.target.closest('.fsp-doc-block, p, h1, h2, h3, ul, ol, table, blockquote');
      if (block && docBody.contains(block)) {
        e.stopPropagation();
        openPopoverFor(block, activeDoc);
      }
    });

    return drawerEl;
  };

  const openCanvas = (title, md, html, sourceMode = false) => {
    ensureStyle();
    drawerEl?.finishEditing?.();
    const { key, entry, list } = registerVersion(title, md, html);
    activeDoc = { key, title: entry.title, md: entry.md, html: entry.html, v: entry.v };
    const drawer = ensureDrawer();
    drawer.querySelector('.fsp-cv-title').textContent = entry.title;
    const verSel = drawer.querySelector('.fsp-cv-ver');
    verSel.innerHTML = list.map((e) => `<option value="${e.v}">v${e.v}</option>`).join('');
    verSel.value = String(entry.v);
    const bodyWrap = drawer.querySelector('.fsp-cv-body');
    const docBody = drawer.querySelector('.fsp-doc-body');
    bodyWrap.dataset.editing = '0';
    docBody.contentEditable = 'false';
    drawer.querySelector('[data-cv="edit"]').textContent = 'Éditer';
    drawer.querySelector('[data-cv="edit"]').classList.remove('is-primary');
    docBody.innerHTML = entry.html;
    if (sourceMode) drawer.querySelector('[data-cv="source"]').click();
    else hydrateImages(docBody);
    drawer.classList.add('is-open');
  };

  // --- Extraction propre du texte d'un bloc de code (sans les numéros de ligne) ------------------
  const extractCodeText = (container) => {
    const target = container.querySelector('code') || container.querySelector('pre') || container;
    const clone = target.cloneNode(true);
    // Retire les numéros de ligne (react-syntax-highlighter, Shiki, Prism, CodeMirror...).
    for (const bad of clone.querySelectorAll(
      '.linenumber, .react-syntax-highlighter-line-number, [class*="line-number"], [class*="linenumber"], [class*="gutter"], [aria-hidden="true"], button',
    )) {
      bad.remove();
    }
    // Retire aussi les spans de numéros en user-select: none ou purement numériques en début de ligne.
    for (const span of clone.querySelectorAll('span')) {
      const txt = (span.textContent || '').trim();
      if (!/^\d+$/.test(txt)) continue;
      if (span.style?.userSelect === 'none' || span.getAttribute('data-line-number') != null) {
        span.remove();
      }
    }
    // Préserve les sauts de ligne si le colorateur encapsule chaque ligne sans '\n' textuel.
    const lineNodes = clone.querySelectorAll('.line, .cm-line, tr');
    let raw = lineNodes.length >= 2 ? [...lineNodes].map((n) => n.textContent || '').join('\n') : clone.textContent || '';
    let text = raw.replace(/^\s*(?:<!--\s*fs-(?:doc|img)\s*-->|\[fs-(?:doc|img)\])\s*/i, '').trim();
    // Sécurité supplémentaire : si les numéros de ligne ont collé en début de ligne (ex: "1 # Titre\n2 ...").
    const lines = text.split('\n');
    if (lines.length >= 3 && lines.slice(0, 3).every((l, idx) => new RegExp(`^\\s*${idx + 1}\\s+`).test(l))) {
      text = lines.map((l) => l.replace(/^\s*\d+\s+/, '')).join('\n');
    }
    return text.trim();
  };

  // --- Détection robuste d'un bloc fs-doc ou fs-img + de son conteneur complet -------------------
  const findLangBlock = (pre, langSet, markerPrefix) => {
    const code = pre.querySelector('code') || pre;
    const sdWrap = pre.closest?.('[data-streamdown="code-block"]') || null;
    const dataLang = (
      (sdWrap && sdWrap.getAttribute('data-language')) ||
      pre.getAttribute?.('data-language') ||
      code.getAttribute?.('data-language') ||
      ''
    )
      .trim()
      .toLowerCase();
    if (dataLang && langSet.has(dataLang)) {
      return sdWrap || pre;
    }
    const cls = ((code.className || '') + ' ' + (pre.className || '')).toLowerCase();
    let matched = false;
    for (const lang of langSet) {
      if (cls.includes('language-' + lang) || cls.includes('lang-' + lang)) {
        matched = true;
        break;
      }
    }
    if (matched && sdWrap) return sdWrap;
    let wrapper = sdWrap || pre;
    let node = (sdWrap || pre).parentElement;
    for (let depth = 0; depth < 5 && node && node !== document.body; depth++) {
      if (
        node.matches(
          '[data-testid="message-content"], [data-testid^="message-"], [data-testid="message-assistant"], [role="log"], article, main, .prose, .markdown, .fsw-msg-text',
        )
      ) {
        break;
      }
      const headerHit = [...node.querySelectorAll('span, div, p')].some((el) => {
        if (pre.contains(el) || el.contains(pre)) return false;
        if (el.children.length > 0) return false;
        const txt = (el.textContent || '').trim().toLowerCase();
        return langSet.has(txt);
      });
      if (headerHit) {
        matched = true;
        wrapper = node;
        break;
      }
      if (matched && node.querySelectorAll('pre').length === 1 && node.children.length <= 3) {
        wrapper = node;
      }
      node = node.parentElement;
    }
    if (!matched && markerPrefix) {
      const txt = (code.textContent || '').trimStart();
      if (txt.startsWith(`<!-- ${markerPrefix}`) || txt.startsWith(`[${markerPrefix}]`)) matched = true;
    }
    return matched ? wrapper : null;
  };

  // --- Montage & mise à jour en direct (streaming temps réel) de la carte document ---------------
  const mountedCards = new WeakMap(); // wrapper -> { card, lastRaw, meta, entry }

  const mountOrUpdateDocCard = (wrapper, rawMd) => {
    const existing = mountedCards.get(wrapper);
    if (existing && existing.lastRaw === rawMd) return;

    const title = inferTitle(rawMd);
    const html = mdToHtml(rawMd);

    if (existing) {
      const prevKey = existing.meta.key;
      const nextKey = title.toLowerCase().replace(/\s+/g, ' ').trim();
      existing.lastRaw = rawMd;
      existing.entry.title = title;
      existing.entry.md = rawMd;
      existing.entry.html = html;
      if (nextKey !== prevKey) {
        const oldList = versions.get(prevKey);
        if (oldList) {
          const idx = oldList.indexOf(existing.entry);
          if (idx >= 0) oldList.splice(idx, 1);
          if (!oldList.length) versions.delete(prevKey);
        }
        const newList = versions.get(nextKey) || [];
        existing.entry.v = newList.length + 1;
        newList.push(existing.entry);
        versions.set(nextKey, newList);
      }
      existing.meta.key = nextKey;
      existing.meta.title = title;
      existing.meta.md = rawMd;
      existing.meta.html = html;
      existing.meta.v = existing.entry.v;
      existing.card.dataset.fspDocKey = nextKey;
      const bodyEl = existing.card.querySelector('.fsp-doc-body');
      if (bodyEl) {
        bodyEl.innerHTML = html;
        hydrateImages(bodyEl);
      }
      if (drawerEl?.classList.contains('is-open') && activeDoc && !activeDoc.modified && drawerEl.querySelector('.fsp-cv-body').dataset.editing === '0' && (activeDoc.key === prevKey || activeDoc.key === nextKey)) {
        activeDoc.key = nextKey;
        activeDoc.title = title;
        activeDoc.md = rawMd;
        activeDoc.html = html;
        activeDoc.v = existing.entry.v;
        const tEl = drawerEl.querySelector('.fsp-cv-title');
        if (tEl) tEl.textContent = title;
        const cvBody = drawerEl.querySelector('.fsp-doc-body');
        if (cvBody && drawerEl.querySelector('.fsp-cv-body')?.dataset.editing !== '1') {
          cvBody.innerHTML = html;
          hydrateImages(cvBody);
        }
      }
      return;
    }

    const { key, entry } = registerVersion(title, rawMd, html);
    const card = document.createElement('div');
    card.className = 'fsp-doc-card';
    card.dataset.fspDocKey = key;
    card.innerHTML =
      '<div class="fsp-doc-bar">' +
      '<button type="button" class="fsp-doc-btn is-primary" data-a="canvas">↗ Ouvrir Canvas</button>' +
      '<button type="button" class="fsp-doc-btn" data-a="copy" title="Copier formaté pour Google Docs / Word">Copier</button>' +
      '<button type="button" class="fsp-doc-btn" data-a="pdf">PDF</button>' +
      '<button type="button" class="fsp-doc-btn" data-a="docx">Word</button>' +
      '<button type="button" class="fsp-doc-btn" data-a="md">MD</button>' +
      '</div>' +
      `<div class="fsp-doc-scroll"><div class="fsp-doc-body">${html}</div></div>`;

    const bodyEl = card.querySelector('.fsp-doc-body');
    const meta = { key, title: entry.title, md: rawMd, html, v: entry.v };
    const cardCopyBtn = card.querySelector('[data-a="copy"]');
    card.querySelector('[data-a="canvas"]').addEventListener('click', () => openCanvas(meta.title, meta.md, bodyEl.innerHTML));
    cardCopyBtn.addEventListener('click', () => copyRichDoc(meta.title, bodyEl.innerHTML, meta.md, cardCopyBtn));
    card.querySelector('[data-a="pdf"]').addEventListener('click', () => exportPdf(meta.title, bodyEl.innerHTML));
    card.querySelector('[data-a="docx"]').addEventListener('click', () => exportDocx(meta.title, bodyEl.innerHTML));
    card.querySelector('[data-a="md"]').addEventListener('click', () => exportMd(meta.title, meta.md));
    bodyEl.addEventListener('click', (e) => {
      if (e.target.closest('.fsp-img-tools, img, button, select')) return;
      const block = e.target.closest('.fsp-doc-block');
      if (block) {
        e.stopPropagation();
        openPopoverFor(block, meta);
      }
    });

    wrapper.dataset.fspDocMounted = '1';
    wrapper.style.display = 'none';
    wrapper.insertAdjacentElement('afterend', card);
    mountedCards.set(wrapper, { card, lastRaw: rawMd, meta, entry });
    hydrateImages(bodyEl);

    if (drawerEl?.classList.contains('is-open') && activeDoc?.key === key) {
      openCanvas(entry.title, rawMd, html);
    }
  };

  // --- Montage des cartes d'image autonomes (Chat classique + Work) ------------------------------
  const mountedImgs = new WeakMap(); // wrapper -> { card, lastPrompt, timer }

  const buildStandaloneImageCard = (prompt, alt) => {
    const card = document.createElement('figure');
    card.className = 'fsp-img-card';
    card.dataset.fspImgPrompt = prompt;
    card.dataset.fspImgAlt = alt || prompt.slice(0, 72);
    card.innerHTML =
      `<div class="fsp-img-stage is-loading"><div class="fsp-img-status"><strong>Génération d'image…</strong><span>${esc(alt || prompt.slice(0, 80))}</span></div></div>` +
      `<div class="fsp-img-bar"><span class="fsp-img-cap">${esc(alt || prompt.slice(0, 80))}</span><div class="fsp-img-tools"></div></div>`;
    return card;
  };

  const mountOrUpdateImageCard = (wrapper, rawPrompt) => {
    const prompt = String(rawPrompt || '').replace(/\s+/g, ' ').trim();
    if (prompt.length < 4) return;
    const existing = mountedImgs.get(wrapper);
    if (existing) {
      if (existing.lastPrompt === prompt) return;
      existing.lastPrompt = prompt;
      existing.card.dataset.fspImgPrompt = prompt;
      existing.card.dataset.fspImgAlt = prompt.slice(0, 72);
      // Attend la fin du streaming du prompt (650 ms de calme) avant de lancer l'appel image.
      clearTimeout(existing.timer);
      existing.timer = setTimeout(() => hydrateImageNode(existing.card, false), 650);
      return;
    }
    const card = buildStandaloneImageCard(prompt, prompt.slice(0, 72));
    wrapper.dataset.fspImgMounted = '1';
    wrapper.style.display = 'none';
    wrapper.insertAdjacentElement('afterend', card);
    const timer = setTimeout(() => hydrateImageNode(card, false), 650);
    mountedImgs.set(wrapper, { card, lastPrompt: prompt, timer });
  };

  // Transforme aussi les balises texte ![Légende](fs-img: prompt) dans Chat et Work.
  const upgradeInlineImgSyntax = (container) => {
    if (!container || container.closest('#' + DRAWER_ID) || container.closest('.fsp-doc-card')) return;
    for (const p of container.querySelectorAll('p')) {
      if (p.dataset.fspImgParsed || p.closest('.fsp-doc-card, .fsp-img-card')) continue;
      const txt = (p.textContent || '').trim();
      const m = /^!\[([^\]]*)\]\(fs-img:\s*([^)]+)\)$/i.exec(txt);
      if (!m) continue;
      p.dataset.fspImgParsed = '1';
      const card = buildStandaloneImageCard(m[2].trim(), (m[1] || m[2]).trim().slice(0, 72));
      p.replaceWith(card);
      hydrateImageNode(card, false);
    }
  };

  const attachQuickBar = (container) => {
    if (container.dataset.fspQuickDoc) return;
    if (container.querySelector('.fsp-doc-card')) return;
    const textLen = (container.textContent || '').trim().length;
    if (textLen < 260) return;
    if (!container.querySelector('h1, h2, h3, table')) return;

    container.dataset.fspQuickDoc = '1';
    const bar = document.createElement('div');
    bar.className = 'fsp-doc-bar-inline';
    bar.innerHTML =
      '<button type="button" class="fsp-doc-btn" data-q="canvas">↗ Canvas</button>' +
      '<button type="button" class="fsp-doc-btn" data-q="pdf">PDF</button>' +
      '<button type="button" class="fsp-doc-btn" data-q="docx">Word</button>';

    const snapshot = () => {
      const clone = container.cloneNode(true);
      clone
        .querySelectorAll('.fsp-doc-bar-inline, [data-streamdown="code-block-header"], [data-streamdown="code-block-actions"], button, select, svg')
        .forEach((n) => n.remove());
      for (const b of clone.querySelectorAll('p, h1, h2, h3, h4, ul, ol, table, blockquote, figure')) {
        b.classList.add('fsp-doc-block');
      }
      const md = htmlToMd(clone);
      const title = inferTitle(md, 'Document France Student');
      return { title, md, html: clone.innerHTML };
    };

    bar.querySelector('[data-q="canvas"]').addEventListener('click', (e) => {
      e.stopPropagation();
      const s = snapshot();
      openCanvas(s.title, s.md, s.html);
    });
    bar.querySelector('[data-q="pdf"]').addEventListener('click', (e) => {
      e.stopPropagation();
      const s = snapshot();
      exportPdf(s.title, s.html);
    });
    bar.querySelector('[data-q="docx"]').addEventListener('click', (e) => {
      e.stopPropagation();
      const s = snapshot();
      exportDocx(s.title, s.html);
    });
    container.prepend(bar);
  };

  const scan = () => {
    ensureStyle();
    // 1. Blocs ```fs-doc et ```fs-img (Chat + Work), y compris en streaming temps réel
    const handledWrappers = new Set();
    for (const pre of document.querySelectorAll('pre, code')) {
      if (pre.tagName === 'CODE' && pre.closest('pre')) continue;
      if (pre.closest('#' + DRAWER_ID) || pre.closest('.fsp-doc-card') || pre.closest('.fsp-img-card')) continue;
      const docWrapper = findLangBlock(pre, DOC_LANGS, 'fs-doc');
      if (docWrapper && !handledWrappers.has(docWrapper)) {
        handledWrappers.add(docWrapper);
        const raw = extractCodeText(pre);
        if (raw.length >= 15) mountOrUpdateDocCard(docWrapper, raw);
        continue;
      }
      const imgWrapper = findLangBlock(pre, IMG_LANGS, 'fs-img');
      if (imgWrapper && !handledWrappers.has(imgWrapper)) {
        handledWrappers.add(imgWrapper);
        const raw = extractCodeText(pre);
        if (raw.length >= 4) mountOrUpdateImageCard(imgWrapper, raw);
      }
    }
    // 2. Syntaxes ![Légende](fs-img: prompt) + barre rapide Canvas / PDF / Word (Chat + Work)
    const containers = document.querySelectorAll(
      '[data-testid^="message-"][data-role="assistant"] [data-testid="message-content"], [data-testid="message-assistant"] .prose, [data-testid="message-assistant"] .markdown, .fsw-msg-assistant .fsw-md, .fsw-answer .fsw-md, .fsw-msg.is-ai .fsw-msg-text',
    );
    for (const c of containers) {
      upgradeInlineImgSyntax(c);
      attachQuickBar(c);
    }
  };

  // Ne pas modifier le DOM interne de l'éditeur géré par l'application.
  const nativeCanvas = '[data-testid*="canvas" i], [data-canvas], [aria-label*="canvas" i], [aria-label*="canevas" i], #canvas-editor, .canvas-editor';
  let nativeTools;
  document.addEventListener('focusin', e => {
    const editor = e.target.closest?.('textarea, [contenteditable="true"]');
    if (nativeTools?.contains(e.target)) return;
    nativeTools?.remove();
    if (!editor || editor.closest('#' + DRAWER_ID) || !editor.closest(nativeCanvas)) return;
    ensureStyle();
    const tools = document.createElement('div');
    tools.className = 'fsp-native-tools';
    nativeTools = tools;
    const add = (title, action) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'fsp-doc-btn';
      button.textContent = title;
      button.onmousedown = event => event.preventDefault();
      button.onclick = action;
      tools.append(button);
    };
    add('Markdown ↗', () => {
      const md = editor.tagName === 'TEXTAREA' ? editor.value :
        editor.querySelector('h1,h2,h3,h4,h5,h6,ul,ol,strong,em,pre,figure,img,table,blockquote,a') ?
          htmlToMd(editor) : editor.innerText || editor.textContent;
      tools.remove();
      openCanvas(inferTitle(md, 'Copie du Canvas'), md, mdToHtml(md), true);
    });
    if (editor.tagName !== 'TEXTAREA') {
      add('Formater la sélection', () => {
        const selection = window.getSelection();
        if (!selection.rangeCount || selection.isCollapsed || !editor.contains(selection.getRangeAt(0).commonAncestorContainer)) {
          tools.firstChild.nextSibling.textContent = 'Sélectionne du Markdown';
          return;
        }
        const html = mdToHtml(selection.toString());
        if (!document.execCommand('insertHTML', false, html)) tools.firstChild.nextSibling.textContent = 'Utilise Markdown ↗';
      });
    }
    add('×', () => tools.remove());
    document.body.append(tools);
    const rect = editor.getBoundingClientRect();
    tools.style.right = Math.max(8, innerWidth - rect.right + 8) + 'px';
    tools.style.bottom = Math.max(8, innerHeight - rect.bottom + 8) + 'px';
    editor.addEventListener('focusout', event => {
      if (!tools.contains(event.relatedTarget)) tools.remove();
    }, { once: true });
  });


  const scheduleScan = () => {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      try {
        scan();
      } catch {}
    }, 160);
  };

  document.addEventListener('click', (e) => {
    if (!popEl?.classList.contains('is-open')) return;
    if (popEl.contains(e.target) || selectedBlock?.contains(e.target)) return;
    closePopover();
  });

  if (window.__fspBus?.onDom) {
    window.__fspBus.onDom(scheduleScan);
  } else {
    new MutationObserver(scheduleScan).observe(document.documentElement, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', scheduleScan);
  else scheduleScan();

  window.__fspDocsApi = { openCanvas, exportDocx, exportPdf, exportMd, exportHtml, copyRichDoc, buildDocxBlobAsync, mdToHtml, htmlToMd, scan, generateImage, discoverImageModels };
})();
