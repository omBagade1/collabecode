const pty = require('node-pty');
const { getWorkspacePath } = require('./workspace');

const terminals = new Map();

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
  if (terminals.has(id)) {
    killTerminal(id);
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

  terminals.set(id, proc);

  proc.onData((data) => {
    if (onData) {
      onData(data);
    }
  });

  proc.onExit(({ exitCode }) => {
    if (terminals.get(id) === proc) {
      terminals.delete(id);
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
  try {
    proc.kill();
  } catch {
    // Ignore errors when the process has already exited.
  }
  return true;
}

function killAllTerminals() {
  for (const id of Array.from(terminals.keys())) {
    killTerminal(id);
  }
}

module.exports = {
  createTerminal,
  writeTerminal,
  resizeTerminal,
  killTerminal,
  killAllTerminals,
};
