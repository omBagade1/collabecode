const pty = require('node-pty');
const { getWorkspacePath } = require('./workspace');

const terminals = new Map();
const terminalWorkspaces = new Map();
const terminalExitWaiters = new Map();
const terminalStartedAt = new Map();
const MAX_TERMINAL_LIFETIME_MS = Number(process.env.TERMINAL_MAX_LIFETIME_MS || 3600000);

setInterval(() => {
  const now = Date.now();
  for (const [id, proc] of terminals) {
    if (now - (terminalStartedAt.get(id) || now) >= MAX_TERMINAL_LIFETIME_MS) {
      try {
        proc.kill();
      } catch {}
    }
  }
}, 60_000).unref();

function getDefaultShell() {
  if (process.platform === 'win32') {
    return 'powershell.exe';
  }
  return process.env.SHELL || '/bin/bash';
}

function clampDim(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return fallback;
  }
  return Math.max(1, Math.min(500, Math.floor(num)));
}

function createTerminal(id, workspaceId, options = {}, onData, onExit) {
  if (terminalExitWaiters.has(id)) {
    throw new Error('Terminal is already running or stopping');
  }

  const cwd = getWorkspacePath(workspaceId);
  const cols = clampDim(options.cols, 80);
  const rows = clampDim(options.rows, 24);
  const shell = getDefaultShell();

  const proc = pty.spawn(shell, [], {
    name: 'xterm-256color',
    cols,
    rows,
    cwd,
    env: process.env,
  });
  let resolveExit;
  const exitPromise = new Promise((resolve) => {
    resolveExit = resolve;
  });

  terminals.set(id, proc);
  terminalStartedAt.set(id, Date.now());
  terminalWorkspaces.set(id, { workspaceId, proc });
  terminalExitWaiters.set(id, { promise: exitPromise, resolve: resolveExit, proc });

  proc.onData((data) => {
    if (onData) {
      onData(data);
    }
  });

  proc.onExit(({ exitCode }) => {
    if (terminals.get(id) === proc) {
      terminals.delete(id);
    }
    terminalStartedAt.delete(id);
    if (terminalWorkspaces.get(id)?.proc === proc) {
      terminalWorkspaces.delete(id);
    }
    const waiter = terminalExitWaiters.get(id);
    if (waiter?.proc === proc) {
      terminalExitWaiters.delete(id);
      waiter.resolve();
    }
    if (onExit) {
      onExit(exitCode);
    }
  });

  return proc;
}

function writeTerminal(id, data) {
  const proc = terminals.get(id);
  if (!proc) {
    return false;
  }
  proc.write(data);
  return true;
}

function resizeTerminal(id, cols, rows) {
  const proc = terminals.get(id);
  if (!proc) {
    return false;
  }
  try {
    proc.resize(clampDim(cols, 80), clampDim(rows, 24));
    return true;
  } catch {
    return false;
  }
}

function killTerminal(id) {
  const proc = terminals.get(id);
  if (!proc) {
    return false;
  }
  terminals.delete(id);
  terminalStartedAt.delete(id);
  try {
    proc.kill();
  } catch {
    const waiter = terminalExitWaiters.get(id);
    if (waiter?.proc === proc) {
      terminalExitWaiters.delete(id);
      if (terminalWorkspaces.get(id)?.proc === proc) {
        terminalWorkspaces.delete(id);
      }
      waiter.resolve();
    }
  }
  return true;
}

async function killWorkspaceTerminals(workspaceId) {
  const ids = Array.from(terminalWorkspaces)
    .filter(([, record]) => record.workspaceId === workspaceId)
    .map(([id]) => id);
  const exits = ids
    .map((id) => terminalExitWaiters.get(id)?.promise)
    .filter(Boolean);

  for (const id of ids) {
    killTerminal(id);
  }
  await Promise.all(exits);
}

function killAllTerminals() {
  for (const id of Array.from(terminals.keys())) {
    killTerminal(id);
  }
}

function getWorkspaceTerminalIds(workspaceId) {
  return Array.from(terminalWorkspaces)
    .filter(([, record]) => record.workspaceId === workspaceId)
    .map(([id]) => id);
}

module.exports = {
  createTerminal,
  writeTerminal,
  resizeTerminal,
  killTerminal,
  killWorkspaceTerminals,
  killAllTerminals,
  getWorkspaceTerminalIds,
};
