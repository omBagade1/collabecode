const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { getWorkspacePath, workspaceExists } = require('../utils/workspace');
const { startWatcher, stopWatcher } = require('../utils/watcher');
const {
  createTerminal,
  writeTerminal,
  resizeTerminal,
  killTerminal,
} = require('../utils/terminal');

const HEARTBEAT_MS = 30000;
const rooms = new Map();
let wssInstance = null;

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

function handleMessage(ws, connectionId, workspaceId, raw) {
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
    case 'terminal:start':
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
  const wss = new WebSocketServer({ server });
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
      startWatcher(workspaceId, (events) => {
        broadcast(workspaceId, { type: 'fs:events', events });
      });
    }

    send(ws, { type: 'connected', workspaceId });

    ws.on('message', (raw) => {
      handleMessage(ws, connectionId, workspaceId, raw);
    });

    ws.on('close', () => {
      killTerminal(connectionId);

      const room = rooms.get(workspaceId);
      if (!room) {
        return;
      }

      room.delete(ws);
      if (room.size === 0) {
        rooms.delete(workspaceId);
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
  closeWebSocket,
};
