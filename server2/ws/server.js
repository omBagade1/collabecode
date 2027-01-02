const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const Y = require('yjs');
const { getWorkspacePath, workspaceExists } = require('../utils/workspace');
const { readFile, writeFile } = require('../utils/fileSystem');
const { startWatcher, stopWatcher } = require('../utils/watcher');
const {
  createTerminal,
  writeTerminal,
  resizeTerminal,
  killTerminal,
  getWorkspaceTerminalIds,
} = require('../utils/terminal');
const { authRequired, verifyWebSocketToken } = require('../middleware/auth');
const { getMembership } = require('../utils/memberships');

const HEARTBEAT_MS = 30000;
const COLLAB_SAVE_DELAY_MS = 250;
const rooms = new Map();
const participants = new Map();
const collaborativeDocs = new Map();
let wssInstance = null;
let shuttingDownWorkspaces = new Set();

function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(workspaceId, payload) {
  const clients = rooms.get(workspaceId);
  if (!clients || clients.size === 0) {
    return;
  }

  const data = JSON.stringify(payload);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

function broadcastPresence(workspaceId) {
  const roomParticipants = participants.get(workspaceId);
  broadcast(workspaceId, {
    type: 'presence:update',
    participants: roomParticipants
      ? Array.from(roomParticipants, ([id, name]) => ({ id, name }))
      : [],
  });
}

function getCollabKey(workspaceId, filePath) {
  return `${workspaceId}\0${filePath}`;
}

function broadcastCollab(state, payload, except) {
  for (const client of state.clients) {
    if (client !== except) {
      send(client, payload);
    }
  }
}

async function getCollaborativeDoc(workspaceId, filePath) {
  const key = getCollabKey(workspaceId, filePath);
  let state = collaborativeDocs.get(key);
  if (!state) {
    const doc = new Y.Doc();
    state = {
      key,
      workspaceId,
      filePath,
      doc,
      clients: new Set(),
      cursors: new Map(),
      saveTimer: null,
      saveChain: Promise.resolve(),
      version: 0,
      savedVersion: 0,
      savedContent: '',
      invalidated: false,
    };
    state.ready = readFile(workspaceId, filePath).then((file) => {
      state.savedContent = file.content;
      if (file.content) {
        doc.getText('content').insert(0, file.content);
      }
      return state;
    }).catch((err) => {
      collaborativeDocs.delete(key);
      doc.destroy();
      throw err;
    });
    collaborativeDocs.set(key, state);
  }
  await state.ready;
  return state;
}

function persistCollaborativeDoc(state) {
  if (state.invalidated) {
    return state.saveChain;
  }
  const content = state.doc.getText('content').toString();
  const version = state.version;
  state.saveChain = state.saveChain.then(async () => {
    if (state.invalidated) {
      return;
    }
    await writeFile(state.workspaceId, state.filePath, content);
    state.savedContent = content;
    state.savedVersion = version;
    broadcastCollab(state, {
      type: 'collab:saved',
      path: state.filePath,
      content,
      version,
    });
  }).catch((err) => {
    const message = `Failed to save ${state.filePath}: ${err.message}`;
    broadcastCollab(state, { type: 'collab:error', error: message });
    console.error(message, err);
  });
  return state.saveChain;
}

function scheduleCollaborativeSave(state) {
  if (state.saveTimer) {
    clearTimeout(state.saveTimer);
  }
  state.saveTimer = setTimeout(() => {
    state.saveTimer = null;
    void persistCollaborativeDoc(state);
  }, COLLAB_SAVE_DELAY_MS);
}

async function syncExternalFile(workspaceId, event) {
  if (event.event !== 'change' || event.entryType !== 'file') {
    return;
  }
  const state = collaborativeDocs.get(getCollabKey(workspaceId, event.path));
  if (!state || state.invalidated) {
    return;
  }

  try {
    const file = await readFile(workspaceId, event.path);
    if (file.content === state.savedContent) {
      return;
    }
    const text = state.doc.getText('content');
    if (file.content !== text.toString()) {
      state.doc.transact(() => {
        if (text.length > 0) {
          text.delete(0, text.length);
        }
        if (file.content) {
          text.insert(0, file.content);
        }
      });
      state.version += 1;
      broadcastCollab(state, {
        type: 'collab:state',
        path: state.filePath,
        update: Buffer.from(Y.encodeStateAsUpdate(state.doc)).toString('base64'),
      });
    }
    state.savedContent = file.content;
    state.savedVersion = state.version;
    broadcastCollab(state, {
      type: 'collab:saved',
      path: state.filePath,
      content: file.content,
      version: state.version,
    });
  } catch (err) {
    broadcastCollab(state, {
      type: 'collab:error',
      error: `Failed to reload ${event.path}: ${err.message}`,
    });
    console.error(`Failed to reload collaborative file "${event.path}":`, err);
  }
}

function startWorkspaceWatcher(workspaceId) {
  if (!rooms.has(workspaceId)) {
    return;
  }
  startWatcher(workspaceId, (events) => {
    for (const event of events) {
      void syncExternalFile(workspaceId, event);
    }
    broadcast(workspaceId, { type: 'fs:events', events });
  });
}

function closeWorkspace(workspaceId) {
  const clients = rooms.get(workspaceId);
  if (!clients) {
    return;
  }
  for (const client of clients) {
    client.close(1001, 'Workspace deleted');
  }
}

function invalidateWorkspaceCollaborativeDocs(workspaceId) {
  shuttingDownWorkspaces.add(workspaceId);
  for (const [key, state] of collaborativeDocs) {
    if (state.workspaceId !== workspaceId) {
      continue;
    }
    if (state.saveTimer) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    state.invalidated = true;
    collaborativeDocs.delete(key);
    state.doc.destroy();
  }
}

function invalidateCollaborativeDocs(workspaceId, pathPrefix) {
  if (typeof pathPrefix !== 'string' || !pathPrefix) {
    return;
  }
  for (const [key, state] of collaborativeDocs) {
    const matches =
      state.workspaceId === workspaceId &&
      (state.filePath === pathPrefix ||
        state.filePath.startsWith(`${pathPrefix}/`));
    if (!matches) {
      continue;
    }
    if (state.saveTimer) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    state.invalidated = true;
    collaborativeDocs.delete(key);
    state.doc.destroy();
  }
}

async function releaseCollaborativeDoc(state, ws) {
  const cursor = state.cursors.get(ws.collabParticipantId);
  if (cursor) {
    state.cursors.delete(ws.collabParticipantId);
    broadcastCollab(state, {
      ...cursor,
      position: null,
      selection: null,
    }, ws);
  }
  state.clients.delete(ws);
  ws.collabDocuments.delete(state.key);
  if (state.clients.size > 0) {
    return;
  }
  if (state.saveTimer) {
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
  }
  if (state.version > state.savedVersion) {
    await persistCollaborativeDoc(state);
  }
  await state.saveChain;
  if (
    state.clients.size === 0 &&
    state.savedVersion === state.version &&
    collaborativeDocs.get(state.key) === state
  ) {
    collaborativeDocs.delete(state.key);
    state.doc.destroy();
  }
}

async function handleMessage(ws, connectionId, workspaceId, raw) {
  if (raw.length > 3_000_000) {
    send(ws, { type: 'error', error: 'WebSocket message is too large' });
    return;
  }
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    send(ws, { type: 'error', error: 'Invalid JSON' });
    return;
  }

  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
    send(ws, { type: 'error', error: 'Message must include a string type' });
    return;
  }

  switch (msg.type) {
    case 'presence:join': {
      if (
        typeof msg.name !== 'string' ||
        !msg.name.trim() ||
        msg.name.trim().length > 32
      ) {
        send(ws, { type: 'error', error: 'Display name must be 1-32 characters' });
        return;
      }
      let roomParticipants = participants.get(workspaceId);
      if (!roomParticipants) {
        roomParticipants = new Map();
        participants.set(workspaceId, roomParticipants);
      }
      roomParticipants.set(connectionId, msg.name.trim());
      ws.collabParticipantId = connectionId;
      ws.collabParticipantName = msg.name.trim();
      broadcastPresence(workspaceId);
      break;
    }

    case 'collab:cursor': {
      if (
        typeof msg.path !== 'string' ||
        !msg.path.trim() ||
        (msg.position !== null &&
          (!msg.position ||
            !Number.isInteger(msg.position.lineNumber) ||
            !Number.isInteger(msg.position.column) ||
            msg.position.lineNumber < 1 ||
            msg.position.column < 1))
      ) {
        send(ws, { type: 'collab:error', error: 'Invalid cursor position' });
        return;
      }
      const state = collaborativeDocs.get(getCollabKey(workspaceId, msg.path));
      if (!state || !ws.collabDocuments.has(state.key)) {
        send(ws, { type: 'collab:error', error: 'Join the file before sharing a cursor' });
        return;
      }
      const validSelection = msg.selection === null || (
        msg.selection &&
        Number.isInteger(msg.selection.startLineNumber) &&
        Number.isInteger(msg.selection.startColumn) &&
        Number.isInteger(msg.selection.endLineNumber) &&
        Number.isInteger(msg.selection.endColumn) &&
        msg.selection.startLineNumber >= 1 &&
        msg.selection.startColumn >= 1 &&
        msg.selection.endLineNumber >= 1 &&
        msg.selection.endColumn >= 1
      );
      if (!validSelection) {
        send(ws, { type: 'collab:error', error: 'Invalid cursor selection' });
        return;
      }
      const selection = msg.selection;
      const cursor = {
        type: 'collab:cursor',
        participantId: connectionId,
        name: ws.collabParticipantName || 'Guest',
        path: state.filePath,
        position: msg.position,
        selection,
      };
      if (msg.position) {
        state.cursors.set(connectionId, cursor);
      } else {
        state.cursors.delete(connectionId);
      }
      broadcastCollab(state, cursor, ws);
      break;
    }

    case 'collab:join': {
      if (typeof msg.path !== 'string' || !msg.path.trim()) {
        send(ws, { type: 'collab:error', error: 'File path is required' });
        return;
      }
      const state = await getCollaborativeDoc(workspaceId, msg.path);
      if (ws.readyState !== WebSocket.OPEN) {
        return;
      }
      state.clients.add(ws);
      ws.collabDocuments.add(state.key);
      send(ws, {
        type: 'collab:state',
        path: state.filePath,
        update: Buffer.from(Y.encodeStateAsUpdate(state.doc)).toString('base64'),
      });
      for (const cursor of state.cursors.values()) {
        send(ws, cursor);
      }
      break;
    }

    case 'collab:leave': {
      if (typeof msg.path !== 'string') {
        return;
      }
      const state = collaborativeDocs.get(getCollabKey(workspaceId, msg.path));
      if (state) {
        await releaseCollaborativeDoc(state, ws);
      }
      break;
    }

    case 'collab:update': {
      if (ws.workspaceRole === 'viewer') {
        send(ws, { type: 'collab:error', error: 'Viewer role cannot edit files' });
        return;
      }
      if (
        typeof msg.path !== 'string' ||
        typeof msg.update !== 'string' ||
        msg.update.length > 2_800_000
      ) {
        send(ws, { type: 'collab:error', error: 'Invalid collaborative update' });
        return;
      }
      const state = collaborativeDocs.get(getCollabKey(workspaceId, msg.path));
      if (!state || !ws.collabDocuments.has(state.key)) {
        send(ws, { type: 'collab:error', error: 'Join the file before editing' });
        return;
      }
      try {
        const update = Buffer.from(msg.update, 'base64');
        Y.applyUpdate(state.doc, update, ws);
        state.version += 1;
        broadcastCollab(
          state,
          { type: 'collab:update', path: state.filePath, update: msg.update },
          ws
        );
        scheduleCollaborativeSave(state);
      } catch (err) {
        send(ws, { type: 'collab:error', error: 'Invalid collaborative update' });
      }
      break;
    }

    case 'collab:save': {
      if (typeof msg.path !== 'string') {
        send(ws, { type: 'collab:error', error: 'File path is required' });
        return;
      }
      const state = collaborativeDocs.get(getCollabKey(workspaceId, msg.path));
      if (!state || !ws.collabDocuments.has(state.key)) {
        send(ws, { type: 'collab:error', error: 'Join the file before saving' });
        return;
      }
      if (state.saveTimer) {
        clearTimeout(state.saveTimer);
        state.saveTimer = null;
      }
      await persistCollaborativeDoc(state);
      break;
    }

    case 'terminal:start':
      if (ws.workspaceRole === 'viewer') {
        send(ws, { type: 'error', error: 'Viewer role cannot use terminals' });
        return;
      }
      const workspaceTerminalCount = getWorkspaceTerminalIds(workspaceId).length;
      if (workspaceTerminalCount >= Number(process.env.MAX_TERMINALS_PER_WORKSPACE || 5)) {
        send(ws, { type: 'error', error: 'Workspace terminal limit reached' });
        return;
      }
      try {
        createTerminal(
          connectionId,
          workspaceId,
          { cols: msg.cols, rows: msg.rows },
          (data) => send(ws, { type: 'terminal:output', data }),
          (exitCode) => send(ws, { type: 'terminal:exit', exitCode })
        );
      } catch (err) {
        send(ws, { type: 'error', error: 'Failed to start terminal' });
        console.error(`Terminal start failed in "${workspaceId}":`, err);
      }
      break;

    case 'terminal:input':
      if (typeof msg.data !== 'string') {
        send(ws, { type: 'error', error: 'terminal:input requires string data' });
        return;
      }
      if (!writeTerminal(connectionId, msg.data)) {
        send(ws, { type: 'error', error: 'Terminal is not running' });
      }
      break;

    case 'terminal:resize':
      resizeTerminal(connectionId, msg.cols, msg.rows);
      break;

    case 'terminal:kill':
      killTerminal(connectionId);
      break;

    default:
      send(ws, { type: 'error', error: `Unknown message type: ${msg.type}` });
      break;
  }
}

function setupWebSocket(server) {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 3_000_000,
  });
  wssInstance = wss;

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, HEARTBEAT_MS);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  wss.on('connection', async (ws, req) => {
    const connectionId = crypto.randomUUID();
    ws.isAlive = true;
    ws.collabDocuments = new Set();
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    let workspaceId;

    try {
      const url = new URL(req.url || '/', 'http://localhost');
      workspaceId = url.searchParams.get('workspaceId');
      getWorkspacePath(workspaceId);
      const exists = await workspaceExists(workspaceId);

      if (!exists) {
        ws.close(1008, 'Workspace not found');
        return;
      }

      const origin = req.headers.origin;
      if (
        origin &&
        process.env.CORS_ORIGINS &&
        !process.env.CORS_ORIGINS.split(',').map((item) => item.trim()).includes(origin)
      ) {
        ws.close(1008, 'Origin not allowed');
        return;
      }

      const token = url.searchParams.get('access_token');
      const user = await verifyWebSocketToken(token);
      ws.userId = user.id;
      ws.workspaceRole = authRequired()
        ? getMembership(workspaceId, user.id)
        : 'owner';
      if (authRequired() && !ws.workspaceRole) {
        ws.close(1008, 'Forbidden');
        return;
      }
    } catch (err) {
      ws.close(1008, err.statusCode === 400 ? err.message : 'Invalid workspace');
      return;
    }

    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }

    let clients = rooms.get(workspaceId);
    if (!clients) {
      clients = new Set();
      rooms.set(workspaceId, clients);
    }

    clients.add(ws);

    if (clients.size === 1) {
      startWorkspaceWatcher(workspaceId);
    }

    send(ws, { type: 'connected', workspaceId });
    const roomParticipants = participants.get(workspaceId);
    send(ws, {
      type: 'presence:update',
      participants: roomParticipants
        ? Array.from(roomParticipants, ([id, name]) => ({ id, name }))
        : [],
    });

    ws.on('message', (raw) => {
      void handleMessage(ws, connectionId, workspaceId, raw).catch((err) => {
        console.error(`WebSocket message failed in workspace "${workspaceId}":`, err);
        send(ws, { type: 'error', error: 'Failed to process WebSocket message' });
      });
    });

    ws.on('close', async () => {
      killTerminal(connectionId);
      for (const key of ws.collabDocuments) {
        const state = collaborativeDocs.get(key);
        if (state) {
          await releaseCollaborativeDoc(state, ws);
        }
      }
      ws.collabDocuments.clear();

      const room = rooms.get(workspaceId);
      if (!room) {
        return;
      }

      room.delete(ws);
      const roomParticipants = participants.get(workspaceId);
      if (roomParticipants && roomParticipants.delete(connectionId)) {
        broadcastPresence(workspaceId);
      }
      if (room.size === 0) {
        rooms.delete(workspaceId);
        participants.delete(workspaceId);
        stopWatcher(workspaceId).catch((err) => {
          console.error(`Failed to stop watcher for "${workspaceId}":`, err);
        });
      }
    });

    ws.on('error', (err) => {
      console.error(`WebSocket error in workspace "${workspaceId}":`, err);
    });
  });

  return wss;
}

function closeWebSocket() {
  if (!wssInstance) {
    return;
  }

  for (const client of wssInstance.clients) {
    client.close(1001, 'Server shutting down');
  }
  wssInstance.close();
  wssInstance = null;
}

module.exports = {
  setupWebSocket,
  broadcast,
  startWorkspaceWatcher,
  closeWorkspace,
  invalidateCollaborativeDocs,
  invalidateWorkspaceCollaborativeDocs,
  closeWebSocket,
};
