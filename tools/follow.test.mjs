// Contrôle la logique pure du suivi des tâches de conversation (lecture du flux SSE et état
// d'une tâche en cours), sans l'application : node --test tools/follow.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/follow.js', import.meta.url), 'utf8');
const window = {
  fetch: () => Promise.resolve(),
  addEventListener: () => {},
  chrome: { webview: { postMessage: () => {} } },
};
vm.runInNewContext(source, { window });
const F = window.__fspFollow;
const plain = (value) => JSON.parse(JSON.stringify(value));

test('lecture SSE : morceaux coupés, événements et type déduit du nom', () => {
  const sse = F.createSse();
  const first = F.feedSse(sse, 'id:1\nevent:stream.open\ndata:{"type":"stream.open","chat_id":"x"}\n\nid:2\nevent:respons');
  assert.equal(first.length, 1);
  assert.equal(first[0].data.type, 'stream.open');
  const second = F.feedSse(sse, 'e.created\r\ndata:{"chat_id":"x","chat":{"title":"Projet"}}\r\n\r\n');
  assert.equal(second.length, 1);
  assert.equal(second[0].data.type, 'response.created');
  assert.equal(second[0].data.chat.title, 'Projet');
});

test('lecture SSE : plusieurs événements, commentaires et lignes data multiples', () => {
  const sse = F.createSse();
  const events = F.feedSse(
    sse,
    ': ping\nid:3\nevent: response.output_text.delta\ndata:{"type":"response.output_text.delta","delta":"B"}\n\n' +
      'event: fin\ndata:{"a":1}\n\n'
  );
  assert.equal(events.length, 2);
  assert.equal(events[0].data.delta, 'B');
  assert.equal(events[1].data.type, 'fin');
});

test('texte en direct puis réponse terminée', () => {
  const live = F.newLive('c1', {}, 1000);
  F.applyEvent(live, { type: 'response.created', chat: { title: 'Projet' } }, 1100);
  assert.equal(live.title, 'Projet');
  assert.equal(F.headingOf(live), 'Réponse en cours');
  assert.equal(F.stepOf(live), 'Analyse de la demande…');
  F.applyEvent(live, { type: 'response.reasoning_summary_text.delta', delta: 'je réfléchis' }, 1150);
  assert.equal(F.stepOf(live), 'Réflexion…');
  F.applyEvent(live, { type: 'response.output_text.delta', delta: 'Bon' }, 1200);
  F.applyEvent(live, { type: 'response.output_text.delta', delta: 'jour' }, 1300);
  assert.equal(live.text, 'Bonjour');
  assert.equal(F.stepOf(live), '');
  F.applyEvent(live, { type: 'completed', message: { role: 'assistant', content: 'Bonjour', toolCalls: [] } }, 1500);
  assert.equal(live.status, 'done');
  assert.equal(live.finished, true);
  assert.equal(live.doneAt, 1500);
  assert.equal(F.headingOf(live), 'Terminé');
  assert.equal(F.stepOf(live), '');
});

test('appel d’outil : la tâche continue après le tour', () => {
  const live = F.newLive('c2', {}, 1000);
  F.applyEvent(live, { type: 'response.created', chat: { title: 'Travaux' } }, 1050);
  F.applyEvent(
    live,
    { type: 'response.output_item.added', item: { type: 'function_call', name: 'run_command', call_id: 't1', arguments: '' } },
    1100
  );
  assert.equal(F.stepOf(live), 'Commande…');
  F.applyEvent(
    live,
    {
      type: 'response.output_item.done',
      item: { type: 'function_call', name: 'run_command', call_id: 't1', arguments: '{"command":"ping -n 4 127.0.0.1"}' },
    },
    1200
  );
  assert.equal(F.stepOf(live), 'Commande · ping -n 4 127.0.0.1…');
  F.applyEvent(
    live,
    {
      type: 'completed',
      message: {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 't1', name: 'run_command', arguments: '{"command":"ping -n 4 127.0.0.1"}' }],
      },
    },
    1300
  );
  assert.equal(live.status, 'tool');
  assert.equal(live.finished, false);
  assert.equal(live.tools.length, 1);
  assert.equal(live.tools[0].id, 't1');
  assert.deepEqual(plain(live.tools[0].args), { command: 'ping -n 4 127.0.0.1' });
  assert.equal(F.headingOf(live), 'Tâche en cours');
  assert.equal(F.stepOf(live), 'Commande · ping -n 4 127.0.0.1');

  // Tour suivant après le résultat de l'outil : le texte repart de zéro, l'historique reste.
  F.applyEvent(live, { type: 'response.created' }, 2000);
  assert.equal(live.status, 'run');
  assert.deepEqual(plain(live.active), []);
  assert.equal(live.text, '');
  assert.equal(live.tools.length, 1);
  F.applyEvent(live, { type: 'response.output_text.delta', delta: 'Fini' }, 2100);
  F.applyEvent(live, { type: 'completed', message: { role: 'assistant', content: 'Fini', toolCalls: [] } }, 2200);
  assert.equal(live.status, 'done');
  assert.equal(live.finished, true);
  assert.equal(live.text, 'Fini');
});

test('échec du flux', () => {
  const live = F.newLive('c3', {}, 1000);
  F.applyEvent(live, { type: 'response.failed', response: { error: { message: 'Limite atteinte' } } }, 1400);
  assert.equal(live.status, 'error');
  assert.equal(live.finished, true);
  assert.equal(live.error, 'Limite atteinte');
  assert.equal(F.headingOf(live), 'Échec');
  assert.equal(F.stepOf(live), '');
});

test('libellés des outils', () => {
  assert.equal(F.toolLine(F.callOf({ name: 'run_command', arguments: '{"command":"npm test"}' })), 'Commande · npm test');
  assert.equal(F.toolLine({ name: 'edit_file', args: { path: 'src/app.js' } }), 'Modification · src/app.js');
  assert.equal(F.toolLine({ name: 'list_directory', args: {} }), 'Dossier');
  assert.equal(F.toolLine({ name: 'search_files', args: { query: 'suivi' } }), 'Recherche · suivi');
  assert.equal(F.toolLine({ name: 'outil_inconnu', args: { a: 1 } }), 'outil_inconnu · {"a":1}');
  const long = F.toolLine({ name: 'run_command', args: { command: 'x'.repeat(300) } });
  assert.ok(long.length <= 'Commande · '.length + 110);
  assert.ok(long.endsWith('…'));
  // Objet d'arguments déjà parsé par l'API.
  assert.deepEqual(plain(F.callOf({ callId: 'c9', name: 'read_file', arguments: { path: 'a.txt' } }).args), { path: 'a.txt' });
});

test('durée affichée', () => {
  assert.equal(F.formatDuration(0), '0:00');
  assert.equal(F.formatDuration(42_000), '0:42');
  assert.equal(F.formatDuration(61_000), '1:01');
  assert.equal(F.formatDuration(3_725_000), '1:02:05');
  assert.equal(F.formatDuration(-5), '0:00');
});
