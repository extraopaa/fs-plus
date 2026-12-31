// Briques d'interface du mode Work : éléments, icônes vectorielles, différences, code,
// états vides et notifications. Aucun contenu dynamique n'est posé en HTML.
(() => {
  const NS = 'http://www.w3.org/2000/svg';

  // Tracés de Lucide 1.97.0 (https://lucide.dev, licence ISC : vendor/lucide/LICENSE).
  const ICONS = {
    gauge: 'M12 14l4-4M3.34 19a10 10 0 1 1 17.32 0',
    shield: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
    monitor: 'M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-16a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2zM8 21L16 21M12 17L12 21',
    chat: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719',
    work: 'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2z',
    folder: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
    chevron: 'M6 9l6 6 6-6',
    changes: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM9 10h6M12 13V7M9 17h6',
    files: 'M15 2h-4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8M16.706 2.706A2.4 2.4 0 0 0 15 2v5a1 1 0 0 0 1 1h5a2.4 2.4 0 0 0-.706-1.706zM5 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 1.732-1',
    actions: 'M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13',
    clock: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0zM12 6v6l4 2',
    users: 'M14 22v-1a3 3 0 0 0-3-3H5a3 3 0 0 0-3 3v1M22 16v-1a3 3 0 0 0-3-3h-4M13 5a3 3 0 1 0 6 0a3 3 0 1 0 -6 0zM5 11a3 3 0 1 0 6 0a3 3 0 1 0 -6 0z',
    terminal: 'M7 11l2-2-2-2M11 13h4M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z',
    browse: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0zM12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20',
    back: 'M12 19l-7-7 7-7M19 12H5',
    forward: 'M5 12h14M12 5l7 7-7 7',
    reload: 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5',
    close: 'M18 6 6 18M6 6l12 12',
    plus: 'M5 12h14M12 5v14',
    copy: 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
    external: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
    search: 'M21 21l-4.34-4.34M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0z',
    undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11',
    stop: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z',
    panel: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM15 3v18',
    trash: 'M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
    check: 'M20 6 9 17l-5-5',
    alert: 'M21.73 18l-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01',
    block: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0zM4.929 4.929 19.07 19.071',
    play: 'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z',
    dot: 'M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0zM2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0z',
    file: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5',
    info: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0zM12 16v-4M12 8h.01',
    snowflake: 'M10 20l-1.25-2.5L6 18M10 4 8.75 6.5 6 6M14 20l1.25-2.5L18 18M14 4l1.25 2.5L18 6M17 21l-3-6h-4M17 3l-3 6 1.5 3M2 12h6.5L10 9M20 10l-1.5 2 1.5 2M22 12h-6.5L14 15M4 10l1.5 2L4 14M7 21l3-6-1.5-3M7 3l3 6h4',
    pet: 'M9 4a2 2 0 1 0 4 0a2 2 0 1 0 -4 0zM16 8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0zM18 16a2 2 0 1 0 4 0a2 2 0 1 0 -4 0zM9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045q-.64-2.065-2.7-2.705A3.5 3.5 0 0 1 5.5 10Z',
    download: 'M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5',
    upload: 'M12 3v12M17 8l-5-5-5 5M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
    activity: 'M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2',
    branch: 'M15 6a9 9 0 0 0-9 9V3M15 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0zM3 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0z',
    expand: 'M7 15l5 5 5-5M7 9l5-5 5 5',
    collapse: 'M7 20l5-5 5 5M7 4l5 5 5-5',
    edit: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4',
    read: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M10 9H8M16 13H8M16 17H8',
    tool: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z',
    shieldQuestion: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zM9.1 9a3 3 0 0 1 5.82 1c0 2-3 3-3 3M12 17h.01',
    shieldCheck: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zM9 12l2 2 4-4',
    shieldAlert: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zM12 8v4M12 16h.01',
    shieldOff: 'M2 2l20 20M5 5a1 1 0 0 0-1 1v7c0 5 3.5 7.5 7.67 8.94a1 1 0 0 0 .67.01c2.35-.82 4.48-1.97 5.9-3.71M9.309 3.652A12.252 12.252 0 0 0 11.24 2.28a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1v7a9.784 9.784 0 0 1-.08 1.264',
    filePen: 'M12.5 22H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v9.5M14 2v4a2 2 0 0 0 2 2h4M13.378 15.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z',
    monitorCheck: 'M9 10l2 2 4-4M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM12 17v4M8 21h8',
    monitorOff: 'M17 17H4a2 2 0 0 1-2-2V5c0-1.5 1-2 1-2M22 15V5a2 2 0 0 0-2-2H9M8 21h8M12 17v4M2 2l20 20',
    monitorDot: 'M19 6a3 3 0 1 0 0 .001M22 12v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9M12 17v4M8 21h8',
    hand: 'M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15',
    folderOpen: 'M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2',
    compass: 'M16.24 7.76l-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265zM12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z',
    hammer: 'M15 12l-8.373 8.373a1 1 0 1 1-3-3L12 9M18 15l4-4M21.5 11.5l-1.914-1.914A2 2 0 0 1 19 8.172V7l-2.26-2.26a6 6 0 0 0-4.202-1.756L9 2.96l.92.82A6.18 6.18 0 0 1 12 8.4V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5',
    code: 'M16 18l6-6-6-6M8 6l-6 6 6 6',
    eye: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    flask: 'M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2M6.453 15h11.094M8.5 2h7',
    sparkles: 'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0zM20 3v4M22 5h-4M4 17v2M5 18H3',
    box: 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z M3.3 7l8.7 5 8.7-5M12 22V12',
    penTool: 'M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414zM18 13l-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18M2.3 2.3l7.286 7.286M11 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    fileSpreadsheet: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z M14 2v4a2 2 0 0 0 2 2h4M8 13h2M14 13h2M8 17h2M14 17h2',
    pause: 'M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM6 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z',
    bookmark: 'M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z',
  };

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /// Bouton qui ne répond qu'à un vrai clic de la personne.
  const button = (text, className, action, options = {}) => {
    const node = el('button', className, text);
    node.type = 'button';
    if (options.title) node.title = options.title;
    if (options.label) node.setAttribute('aria-label', options.label);
    if (options.disabled) node.disabled = true;
    if (action) node.addEventListener('click', (e) => e.isTrusted && action(e));
    return node;
  };

  const icon = (name, className) => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name] ?? ICONS.dot);
    svg.append(path);
    return svg;
  };

  const iconButton = (name, title, action, className) => {
    const node = button('', `fsw-icon ${className ?? ''}`.trim(), action, { title, label: title });
    node.append(icon(name));
    return node;
  };

  const empty = (iconName, title, hint) => {
    const box = el('div', 'fsw-empty');
    const badge = el('span', 'fsw-empty-icon');
    badge.append(icon(iconName));
    box.append(badge, el('b', '', title));
    if (hint) box.append(el('p', '', hint));
    return box;
  };

  const note = (text, problem) => el('p', problem ? 'fsw-note fsw-problem' : 'fsw-note', text);

  const plusMinus = (added, removed) => {
    const box = el('span', 'fsw-counts');
    box.append(el('i', 'fsw-plus', `+${added ?? 0}`), el('i', 'fsw-minus', `−${removed ?? 0}`));
    return box;
  };

  /// Différence colorée avec numéros de ligne. `lines` : `[' ', '-' ou '+', texte]`.
  const diffView = (lines, labels) => {
    const box = el('div', 'fsw-diff');
    box.setAttribute('role', 'table');
    if (!lines || !lines.length) {
      box.append(el('div', 'fsw-drow fsw-ctx', labels?.empty ?? 'Aucune différence.'));
      return box;
    }
    const limit = 1200;
    let before = 1;
    let after = 1;
    for (const [sign, text] of lines.slice(0, limit)) {
      const row = el('div', `fsw-drow ${sign === '+' ? 'fsw-add' : sign === '-' ? 'fsw-del' : 'fsw-ctx'}`);
      row.setAttribute('role', 'row');
      const left = sign === '+' ? '' : String(before++);
      const right = sign === '-' ? '' : String(after++);
      row.append(el('span', 'fsw-ln', left), el('span', 'fsw-ln', right));
      row.append(el('span', 'fsw-sign', sign === ' ' ? '' : sign));
      row.append(el('code', 'fsw-code-line', text === '' ? ' ' : text));
      box.append(row);
    }
    if (lines.length > limit) {
      box.append(el('div', 'fsw-drow fsw-more', (labels?.hidden ?? '… {n} lignes masquées').replace('{n}', lines.length - limit)));
    }
    return box;
  };

  /// Aperçu de fichier avec numéros de ligne.
  const codeView = (text, labels) => {
    const box = el('div', 'fsw-code');
    const lines = String(text ?? '').split(/\r?\n/);
    const limit = 1500;
    for (let i = 0; i < Math.min(lines.length, limit); i++) {
      const row = el('div', 'fsw-cline');
      row.append(el('span', 'fsw-ln', String(i + 1)), el('code', '', lines[i] === '' ? ' ' : lines[i]));
      box.append(row);
    }
    if (lines.length > limit) {
      box.append(el('div', 'fsw-cline fsw-more', (labels?.hidden ?? '… {n} lignes masquées').replace('{n}', lines.length - limit)));
    }
    return box;
  };

  /// Notifications : 4 cartes au plus, avec icône selon le genre, croix de fermeture et barre de
  /// temps restant. Le délai dépend du genre et de la longueur du texte ; il se met en pause au
  /// survol ou au focus. Un message identique déjà affiché relance son délai au lieu de se doubler.
  /// Les erreurs restent plus longtemps (role alert), le reste est discret (role status).
  const toastState = new WeakMap();
  const TOAST_MAX = 4;
  const TOAST_ICONS = { ok: 'check', error: 'alert', info: 'info' };

  const calmMotion = () => {
    try {
      return matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  };

  const toastBar = (item) => {
    if (!item.bar || typeof item.bar.animate !== 'function') return;
    if (item.anim) item.anim.cancel();
    item.anim = item.bar.animate(
      [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
      { duration: item.duration, easing: 'linear', fill: 'forwards' },
    );
  };

  const toastArm = (item) => {
    if (item.closed) return;
    clearTimeout(item.timer);
    item.deadline = performance.now() + item.remaining;
    item.timer = setTimeout(() => toastDismiss(item, true), item.remaining);
  };

  const toastPause = (item) => {
    if (item.closed || !item.timer) return;
    clearTimeout(item.timer);
    item.timer = 0;
    item.remaining = Math.max(0, item.deadline - performance.now());
    if (item.anim && item.anim.playState === 'running') item.anim.pause();
  };

  const toastResume = (item) => {
    if (item.closed || item.timer) return;
    if (item.anim && item.anim.playState === 'paused') item.anim.play();
    toastArm(item);
  };

  const toastRestart = (item) => {
    if (item.closed) return;
    item.remaining = item.duration;
    toastBar(item);
    toastArm(item);
    item.node.classList.remove('fsw-toast-pulse');
    void item.node.offsetWidth;
    item.node.classList.add('fsw-toast-pulse');
  };

  const toastDismiss = (item, animate) => {
    if (item.closed) return;
    item.closed = true;
    clearTimeout(item.timer);
    item.timer = 0;
    if (item.anim) item.anim.cancel();
    const state = toastState.get(item.host);
    if (state) state.items = state.items.filter((it) => it !== item);
    if (animate && !calmMotion()) {
      item.node.classList.remove('fsw-toast-pulse');
      item.node.classList.add('fsw-toast-out');
      setTimeout(() => item.node.remove(), 170);
    } else {
      item.node.remove();
    }
  };

  const toast = (host, text, kind, options = {}) => {
    if (!host) return;
    const message = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!message) return;
    const type = kind === 'error' ? 'error' : kind === 'ok' || kind === 'success' ? 'ok' : 'info';
    let state = toastState.get(host);
    if (!state) {
      state = { items: [] };
      toastState.set(host, state);
    }
    const twin = state.items.find((it) => it.type === type && it.text === message);
    if (twin) {
      toastRestart(twin);
      return;
    }
    if (state.items.length >= TOAST_MAX) toastDismiss(state.items[0], true);

    const node = el('div', `fsw-toast fsw-toast-${type}`);
    node.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const badge = el('span', 'fsw-toast-icon');
    badge.append(icon(TOAST_ICONS[type]));
    const body = el('span', 'fsw-toast-text', message);
    const closeLabel = options.closeLabel || 'Fermer la notification';
    const close = button('', 'fsw-toast-close', () => toastDismiss(item, true), {
      title: closeLabel,
      label: closeLabel,
    });
    close.append(icon('close'));
    node.append(badge, body, close);
    const item = {
      type,
      text: message,
      host,
      node,
      close,
      timer: 0,
      remaining: 0,
      deadline: 0,
      duration: 0,
      bar: null,
      anim: null,
      closed: false,
    };
    const base = type === 'error' ? 6000 : 3200;
    const perChar = type === 'error' ? 30 : 20;
    const cap = type === 'error' ? 10000 : 6000;
    item.duration = Math.min(cap, base + message.length * perChar);
    item.remaining = item.duration;
    if (!calmMotion()) {
      item.bar = el('i', 'fsw-toast-bar');
      node.append(item.bar);
    }
    host.append(node);
    state.items.push(item);
    node.addEventListener('mouseenter', () => toastPause(item));
    node.addEventListener('mouseleave', () => toastResume(item));
    node.addEventListener('focusin', () => toastPause(item));
    node.addEventListener('focusout', (e) => {
      if (!node.contains(e.relatedTarget)) toastResume(item);
    });
    toastBar(item);
    toastArm(item);
  };

  window.fsWorkUi = { el, button, icon, iconButton, empty, note, plusMinus, diffView, codeView, toast };
})();
