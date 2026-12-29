// Contrôle des consignes FS Plus : bloc des instructions personnalisées et nettoyage des
// anciennes consignes collées aux messages (sans l'application) : node --test tools/notes.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/notes.js', import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(source, { window });
const N = window.__fspNotes;

test('instructions personnalisées : ajout, mise à jour et retrait du bloc FS Plus', () => {
  const note = N.notesText(true, ['Roblox_Studio', 'blender']);
  assert.match(note, /FS Plus est installé sur mon PC/);
  // Contrôle du PC : capture à la demande seulement, texte d'abord.
  assert.match(note, /n'envoient pas de capture par défaut/);
  assert.match(note, /ajoute une ligne `screenshot` ou `zoom/);
  assert.match(note, /utilise `elements` \(positions exactes\), `read`, `windows` ou `waitfor`/);
  assert.doesNotMatch(note, /Chaque commande renvoie une capture/);
  assert.match(note, /Roblox_Studio, blender/);
  assert.match(note, /list_roblox_studios/);
  // Blender : capture de la vue 3D à la demande, seulement quand l'IA en a besoin.
  assert.match(note, /fsmcp call blender get_viewport_screenshot '\{\}'/);
  assert.match(note, /seulement quand tu as besoin de voir la scène/);
  assert.doesNotMatch(N.mcpNote(['Roblox_Studio']), /get_viewport_screenshot/);

  const value = N.mergeInstructions('', note);
  assert.equal(value.startsWith('<fsplus>\n'), true);
  assert.equal(value.endsWith('\n</fsplus>'), true);
  assert.match(value, /Quand ton outil run_command est disponible/);

  // Le texte personnel reste, le bloc est remplacé sans doublon.
  const merged = N.mergeInstructions('Réponds en français.\n\n' + value, note);
  assert.equal(merged.startsWith('Réponds en français.\n\n<fsplus>\n'), true);
  assert.equal(merged.split('<fsplus>').length, 2);
  const changed = N.mergeInstructions(merged, N.notesText(false, ['blender']));
  assert.match(changed, /^Réponds en français\.\n\n<fsplus>\n/);
  assert.doesNotMatch(changed, /FS Plus est installé sur mon PC/);
  assert.match(changed, /branchés dans FS Plus : blender\./);
  assert.doesNotMatch(changed, /Roblox_Studio/);

  // Plus aucune consigne : le bloc disparaît, le texte personnel reste.
  assert.equal(N.mergeInstructions(changed, ''), 'Réponds en français.');
  assert.equal(N.mergeInstructions('<fsplus>\nx\n</fsplus>', ''), '');
  assert.equal(N.mergeInstructions('', ''), '');
  assert.equal(N.mcpNote([]), '');
  assert.equal(N.notesText(false, []), '');
});

test('nettoyage des anciennes consignes collées à la fin des messages', () => {
  const pc =
    "\n\n(FS Plus est installé sur mon PC et j'ai activé son contrôle du PC. Ton outil run_command " +
    'lance les commandes sur ce PC : avec la commande `fsplus`, tu vois mon écran (ou `zoom reset`). ' +
    "Si ma demande en a besoin, `fsplus help` explique comment faire.)";
  const mcp =
    '\n\n(Des serveurs MCP locaux sont installés sur mon PC et branchés dans FS Plus : ' +
    'Roblox_Studio, blender. Ton outil run_command peut les utiliser ; si un appel échoue, ' +
    'dis-le simplement.)';
  assert.equal(N.stripNotes('Utilise mon PC devant moi.' + mcp + pc), 'Utilise mon PC devant moi.');
  assert.equal(N.stripNotes('Utilise mon PC devant moi.' + pc), 'Utilise mon PC devant moi.');
  assert.equal(N.stripNotes('Utilise mon PC devant moi.' + mcp), 'Utilise mon PC devant moi.');
  // Un message normal avec des parenthèses reste intact.
  const normal = 'Explique-moi (en bref) les fractions.\n\n(Note : je suis en 4e.)';
  assert.equal(N.stripNotes(normal), normal);
  assert.equal(N.stripNotes('Calcule (2 + 3) x 4'), 'Calcule (2 + 3) x 4');
  assert.equal(N.stripNotes('Question (sans réponse)' + pc), 'Question (sans réponse)');
  assert.equal(N.stripNotes(''), '');
  assert.equal(N.stripNotes(null), '');
});

test('nettoyage des messages de la conversation (GET /chats/{id})', () => {
  const data = {
    id: 'c1',
    chatMessages: [
      {
        role: 'user',
        content:
          'Utilise mon PC.' +
          "\n\n(FS Plus est installé sur mon PC et j'ai activé son contrôle du PC. Ton outil run_command lance les commandes.)",
      },
      { role: 'assistant', content: 'OK' },
      { role: 'user', content: 'Explique (en bref).' },
    ],
  };
  assert.equal(N.stripChat(data), true);
  assert.equal(data.chatMessages[0].content, 'Utilise mon PC.');
  assert.equal(data.chatMessages[2].content, 'Explique (en bref).');
  assert.equal(N.stripChat(data), false);
  assert.equal(N.stripChat(null), false);
  assert.equal(N.stripChat({ chatMessages: 'x' }), false);
});
