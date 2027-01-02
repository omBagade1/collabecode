const crypto = require('crypto');
const fs = require('fs/promises');
const fsSync = require('fs');
const path = require('path');
const {
  WORKSPACES_ROOT,
  IGNORED_NAMES,
  WORKSPACE_ID_PATTERN,
} = require('../config/workspace');
const { AppError } = require('../middleware/errorHandler');

async function ensureWorkspacesRoot() {
  await fs.mkdir(WORKSPACES_ROOT, { recursive: true });
}

function isPathInside(parentPath, targetPath) {
  const relative = path.relative(parentPath, targetPath);
  return (
    relative === '' ||
    (!relative.startsWith('..' + path.sep) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  );
}

function assertNoSymlinks(workspacePath, targetPath) {
  const relative = path.relative(workspacePath, targetPath);
  if (!relative) {
    return;
  }

  let current = workspacePath;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      if (fsSync.lstatSync(current).isSymbolicLink()) {
        throw new AppError('Symbolic links are not allowed in workspace paths', 400);
      }
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      if (err.code !== 'ENOENT') {
        throw err;
      }
      break;
    }
  }
}

function isValidWorkspaceId(workspaceId) {
  return (
    typeof workspaceId === 'string' && WORKSPACE_ID_PATTERN.test(workspaceId)
  );
}

function getWorkspacePath(workspaceId) {
  if (!isValidWorkspaceId(workspaceId)) {
    throw new AppError('Invalid workspace ID', 400);
  }

  const target = path.resolve(WORKSPACES_ROOT, workspaceId);
  const relative = path.relative(WORKSPACES_ROOT, target);

  if (
    !relative ||
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative)
  ) {
    throw new AppError('Invalid workspace ID', 400);
  }

  return target;
}

async function workspaceExists(workspaceId) {
  const workspacePath = getWorkspacePath(workspaceId);
  try {
    const stat = await fs.stat(workspacePath);
    return stat.isDirectory();
  } catch (err) {
    if (err.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

async function createWorkspace() {
  const id = crypto.randomUUID();
  const workspacePath = getWorkspacePath(id);

  try {
    await fs.mkdir(workspacePath, { recursive: false });
  } catch (err) {
    if (err.code === 'EEXIST') {
      throw new AppError('Workspace already exists', 409);
    }
    throw err;
  }

  return { id, path: workspacePath };
}

async function deleteWorkspace(workspaceId) {
  const workspacePath = getWorkspacePath(workspaceId);
  await fs.rm(workspacePath, { recursive: true, force: false });
}

function resolveSafePath(workspaceId, userPath = '') {
  if (typeof userPath !== 'string' || userPath.includes('\0')) {
    throw new AppError('Invalid path', 400);
  }

  const workspacePath = getWorkspacePath(workspaceId);

  if (path.isAbsolute(userPath)) {
    throw new AppError('Path must be relative to workspace', 400);
  }

  const resolved = path.resolve(workspacePath, userPath);
  const relative = path.relative(workspacePath, resolved);

  if (
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative)
  ) {
    throw new AppError('Path escapes workspace root', 400);
  }

  assertNoSymlinks(workspacePath, resolved);

  try {
    if (fsSync.existsSync(resolved)) {
      const realWorkspace = fsSync.realpathSync(workspacePath);
      const realTarget = fsSync.realpathSync(resolved);
      if (!isPathInside(realWorkspace, realTarget)) {
        throw new AppError('Path escapes workspace root', 400);
      }
    } else {
      let existingParent = path.dirname(resolved);
      while (!fsSync.existsSync(existingParent)) {
        const parent = path.dirname(existingParent);
        if (parent === existingParent) {
          break;
        }
        existingParent = parent;
      }
      const realWorkspace = fsSync.realpathSync(workspacePath);
      const realParent = fsSync.realpathSync(existingParent);
      if (!isPathInside(realWorkspace, realParent)) {
        throw new AppError('Path escapes workspace root', 400);
      }
    }
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    if (err.code === 'ENOENT') {
      throw new AppError('File or folder not found', 404);
    }
    throw err;
  }

  return resolved;
}

function toRelativePath(workspaceId, fullPath) {
  const workspacePath = getWorkspacePath(workspaceId);
  const relative = path.relative(workspacePath, fullPath);

  if (
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative)
  ) {
    throw new AppError('Path escapes workspace root', 400);
  }

  return relative.split(path.sep).join('/');
}

function isIgnored(name) {
  return IGNORED_NAMES.has(name);
}

module.exports = {
  ensureWorkspacesRoot,
  isValidWorkspaceId,
  getWorkspacePath,
  workspaceExists,
  createWorkspace,
  deleteWorkspace,
  resolveSafePath,
  toRelativePath,
  isIgnored,
};
