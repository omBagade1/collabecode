const path = require('path');
const chokidar = require('chokidar');
const {
  getWorkspacePath,
  toRelativePath,
  isIgnored,
} = require('./workspace');

const DEBOUNCE_MS = 120;
const watchers = new Map();

function shouldIgnore(workspacePath, targetPath) {
  if (targetPath === workspacePath) {
    return false;
  }

  const relative = path.relative(workspacePath, targetPath);
  if (!relative) {
    return false;
  }

  return relative.split(path.sep).some((segment) => isIgnored(segment));
}

function startWatcher(workspaceId, onEvents) {
  if (watchers.has(workspaceId)) {
    return watchers.get(workspaceId);
  }

  const workspacePath = getWorkspacePath(workspaceId);
  const pending = new Map();
  let timer = null;

  const flush = () => {
    timer = null;
    if (pending.size === 0) {
      return;
    }

    const events = Array.from(pending.values());
    pending.clear();
    onEvents(events);
  };

  const enqueue = (event, targetPath, entryType) => {
    let relativePath;
    try {
      relativePath = toRelativePath(workspaceId, targetPath);
    } catch {
      return;
    }

    if (!relativePath) {
      return;
    }

    const existing = pending.get(relativePath);
    if (existing && existing.event === 'add' && event === 'change') {
      // Keep 'add' when a newly created file is immediately written.
    } else {
      pending.set(relativePath, { event, path: relativePath, entryType });
    }

    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(flush, DEBOUNCE_MS);
  };

  const watcher = chokidar.watch(workspacePath, {
    ignored: (targetPath) => shouldIgnore(workspacePath, targetPath),
    ignoreInitial: true,
  });

  watcher
    .on('add', (targetPath) => enqueue('add', targetPath, 'file'))
    .on('change', (targetPath) => enqueue('change', targetPath, 'file'))
    .on('unlink', (targetPath) => enqueue('unlink', targetPath, 'file'))
    .on('addDir', (targetPath) => enqueue('addDir', targetPath, 'folder'))
    .on('unlinkDir', (targetPath) => enqueue('unlinkDir', targetPath, 'folder'))
    .on('error', (err) => {
      console.error(`Watcher error for workspace "${workspaceId}":`, err);
    });

  const entry = {
    watcher,
    clearTimer: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      pending.clear();
    },
  };

  watchers.set(workspaceId, entry);
  return entry;
}

async function stopWatcher(workspaceId) {
  const entry = watchers.get(workspaceId);
  if (!entry) {
    return;
  }

  watchers.delete(workspaceId);
  entry.clearTimer();
  await entry.watcher.close();
}

async function stopAllWatchers() {
  const ids = Array.from(watchers.keys());
  await Promise.allSettled(ids.map((id) => stopWatcher(id)));
}

module.exports = {
  startWatcher,
  stopWatcher,
  stopAllWatchers,
};
