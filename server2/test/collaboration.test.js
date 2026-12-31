const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const WebSocket = require('ws');
const Y = require('yjs');

const workspacesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'collabcode-v1-'));
process.env.WORKSPACES_ROOT = workspacesRoot;

const { createWorkspace, ensureWorkspacesRoot } = require('../utils/workspace');
const { createEntry, readFile } = require('../utils/fileSystem');
const { setupWebSocket, closeWebSocket } = require('../ws/server');

let server;
let wsUrl;
const clients = [];

function waitForMessage(client, predicate, timeoutMs = 5000) {
  const index = client.messages.findIndex(predicate);
  if (index >= 0) {
    return Promise.resolve(client.messages.splice(index, 1)[0]);
  }

  return new Promise((resolve, reject) => {
    const waiter = {
      predicate,
      resolve,
      reject,
      timer: setTimeout(() => {
        client.waiters = client.waiters.filter((entry) => entry !== waiter);
        reject(new Error('Timed out waiting for WebSocket message'));
      }, timeoutMs),
    };
    client.waiters.push(waiter);
  });
}

async function connectClient(workspaceId) {
  const socket = new WebSocket(`${wsUrl}?workspaceId=${encodeURIComponent(workspaceId)}`);
  const client = { socket, messages: [], waiters: [] };
  clients.push(client);
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString());
    const index = client.waiters.findIndex((waiter) => waiter.predicate(message));
    if (index >= 0) {
      const [waiter] = client.waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      client.messages.push(message);
    }
  });
  const connected = waitForMessage(client, (message) => message.type === 'connected');
  await connected;
  return client;
}

function send(client, message) {
  client.socket.send(JSON.stringify(message));
}

function encode(update) {
  return Buffer.from(update).toString('base64');
}

before(async () => {
  await ensureWorkspacesRoot();
  server = http.createServer();
  setupWebSocket(server);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  wsUrl = `ws://127.0.0.1:${server.address().port}/ws`;
});

after(async () => {
  closeWebSocket();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(workspacesRoot, { recursive: true, force: true });
});

test('room presence is isolated and concurrent edits converge and persist', async () => {
  const roomA = await createWorkspace();
  const roomB = await createWorkspace();
  await createEntry(roomA.id, 'shared.js', 'file', 'hello');
  await createEntry(roomB.id, 'shared.js', 'file', 'private');

  const a = await connectClient(roomA.id);
  send(a, { type: 'presence:join', name: 'Alice' });
  await waitForMessage(
    a,
    (message) =>
      message.type === 'presence:update' &&
      message.participants.some((participant) => participant.name === 'Alice')
  );

  const b = await connectClient(roomA.id);
  send(b, { type: 'presence:join', name: 'Bob' });
  const aSeesBob = waitForMessage(
    a,
    (message) =>
      message.type === 'presence:update' &&
      message.participants.some((participant) => participant.name === 'Bob')
  );
  const bSeesAlice = waitForMessage(
    b,
    (message) =>
      message.type === 'presence:update' &&
      message.participants.some((participant) => participant.name === 'Alice')
  );
  await Promise.all([aSeesBob, bSeesAlice]);

  const otherRoomClient = await connectClient(roomB.id);
  send(otherRoomClient, { type: 'presence:join', name: 'Charlie' });
  const otherRoomPresence = await waitForMessage(
    otherRoomClient,
    (message) =>
      message.type === 'presence:update' &&
      message.participants.some((participant) => participant.name === 'Charlie')
  );
  assert.deepEqual(
    otherRoomPresence.participants.map((participant) => participant.name),
    ['Charlie']
  );

  const aState = waitForMessage(
    a,
    (message) => message.type === 'collab:state' && message.path === 'shared.js'
  );
  send(a, { type: 'collab:join', path: 'shared.js' });
  const bState = waitForMessage(
    b,
    (message) => message.type === 'collab:state' && message.path === 'shared.js'
  );
  send(b, { type: 'collab:join', path: 'shared.js' });
  const [aInitial, bInitial] = await Promise.all([aState, bState]);

  const bCursor = waitForMessage(
    b,
    (message) =>
      message.type === 'collab:cursor' &&
      message.path === 'shared.js' &&
      message.name === 'Alice'
  );
  send(a, {
    type: 'collab:cursor',
    path: 'shared.js',
    position: { lineNumber: 1, column: 3 },
    selection: {
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: 1,
      endColumn: 3,
    },
  });
  const receivedCursor = await bCursor;
  assert.deepEqual(receivedCursor.position, { lineNumber: 1, column: 3 });
  assert.equal(receivedCursor.selection.endColumn, 3);

  const c = await connectClient(roomA.id);
  const cState = waitForMessage(
    c,
    (message) => message.type === 'collab:state' && message.path === 'shared.js'
  );
  send(c, { type: 'collab:join', path: 'shared.js' });
  await cState;
  const existingCursor = await waitForMessage(
    c,
    (message) =>
      message.type === 'collab:cursor' &&
      message.participantId === receivedCursor.participantId
  );
  assert.deepEqual(existingCursor.position, { lineNumber: 1, column: 3 });

  const aDoc = new Y.Doc();
  const bDoc = new Y.Doc();
  Y.applyUpdate(aDoc, Buffer.from(aInitial.update, 'base64'));
  Y.applyUpdate(bDoc, Buffer.from(bInitial.update, 'base64'));
  const aText = aDoc.getText('content');
  const bText = bDoc.getText('content');
  let aUpdate;
  let bUpdate;
  aDoc.on('update', (update, origin) => {
    if (origin === 'local') aUpdate = update;
  });
  bDoc.on('update', (update, origin) => {
    if (origin === 'local') bUpdate = update;
  });
  aDoc.transact(() => aText.insert(0, 'A'), 'local');
  bDoc.transact(() => bText.insert(bText.length, 'B'), 'local');

  const aReceivesB = waitForMessage(
    a,
    (message) => message.type === 'collab:update' && message.path === 'shared.js'
  );
  const bReceivesA = waitForMessage(
    b,
    (message) => message.type === 'collab:update' && message.path === 'shared.js'
  );
  const aSaved = waitForMessage(
    a,
    (message) =>
      message.type === 'collab:saved' &&
      message.path === 'shared.js' &&
      message.content.includes('A') &&
      message.content.includes('B')
  );
  send(a, { type: 'collab:update', path: 'shared.js', update: encode(aUpdate) });
  send(b, { type: 'collab:update', path: 'shared.js', update: encode(bUpdate) });

  const [aRemoteUpdate, bRemoteUpdate] = await Promise.all([aReceivesB, bReceivesA]);
  Y.applyUpdate(aDoc, Buffer.from(aRemoteUpdate.update, 'base64'));
  Y.applyUpdate(bDoc, Buffer.from(bRemoteUpdate.update, 'base64'));
  const saved = await aSaved;
  const persisted = await readFile(roomA.id, 'shared.js');

  assert.equal(aText.toString(), bText.toString());
  assert.equal(aText.toString(), saved.content);
  assert.equal(persisted.content, saved.content);
  assert.match(saved.content, /^AhelloB$/);
  assert.equal((await readFile(roomB.id, 'shared.js')).content, 'private');

  const externalContent = 'updated outside the editor';
  fs.writeFileSync(path.join(workspacesRoot, roomA.id, 'shared.js'), externalContent);
  const externalStatePromise = waitForMessage(
    a,
    (message) => message.type === 'collab:state' && message.path === 'shared.js'
  );
  const externalSavedPromise = waitForMessage(
    a,
    (message) =>
      message.type === 'collab:saved' &&
      message.path === 'shared.js' &&
      message.content === externalContent
  );
  const [externalState, externalSaved] = await Promise.all([
    externalStatePromise,
    externalSavedPromise,
  ]);
  Y.applyUpdate(aDoc, Buffer.from(externalState.update, 'base64'));

  assert.equal(aText.toString(), externalContent);
  assert.equal(externalSaved.content, externalContent);
  assert.equal((await readFile(roomA.id, 'shared.js')).content, externalContent);

  const cursorCleared = waitForMessage(
    b,
    (message) =>
      message.type === 'collab:cursor' &&
      message.participantId === receivedCursor.participantId &&
      message.position === null
  );
  send(a, { type: 'collab:leave', path: 'shared.js' });
  await cursorCleared;

  aDoc.destroy();
  bDoc.destroy();
});
