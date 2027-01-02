const fs = require('fs/promises');
const path = require('path');
const {
  getWorkspacePath,
  resolveSafePath,
  toRelativePath,
  isIgnored,
} = require('./workspace');
const { AppError } = require('../middleware/errorHandler');

function requireNonEmptyPath(userPath, fieldName = 'path') {
  if (typeof userPath !== 'string' || !userPath.trim()) {
    throw new AppError(`${fieldName} is required`, 400);
  }
}

function assertFileSize(content) {
  const maxBytes = Number(process.env.MAX_FILE_SIZE_BYTES || 10_485_760);
  if (Buffer.byteLength(content, 'utf8') > maxBytes) {
    throw new AppError('File is too large', 413);
  }
}

function ensureNotRoot(workspaceId, targetPath) {
  if (targetPath === getWorkspacePath(workspaceId)) {
    throw new AppError('Operation is not allowed on workspace root', 400);
  }
}

function mapFsError(err) {
  if (err instanceof AppError) {
    return err;
  }
  if (err.code === 'ENOENT') {
    return new AppError('File or folder not found', 404);
  }
  if (err.code === 'EEXIST') {
    return new AppError('File or folder already exists', 409);
  }
  if (err.code === 'EISDIR') {
    return new AppError('Path is a directory', 400);
  }
  if (err.code === 'ENOTDIR') {
    return new AppError('Parent path is not a directory', 400);
  }
  if (err.code === 'EACCES' || err.code === 'EPERM') {
    return new AppError('Permission denied', 403);
  }
  return err;
}

async function buildTree(workspaceId, dirPath) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const items = [];

  for (const entry of entries) {
    if (isIgnored(entry.name)) {
      continue;
    }

    const fullPath = path.join(dirPath, entry.name);
    const relativePath = toRelativePath(workspaceId, fullPath);

    if (entry.isDirectory()) {
      const children = await buildTree(workspaceId, fullPath);
      items.push({
        name: entry.name,
        path: relativePath,
        type: 'folder',
        children,
      });
    } else if (entry.isFile()) {
      items.push({
        name: entry.name,
        path: relativePath,
        type: 'file',
      });
    }
  }

  items.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'folder' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });

  return items;
}

async function getFileTree(workspaceId, userPath = '') {
  const dirPath = resolveSafePath(workspaceId, userPath);
  try {
    const stat = await fs.stat(dirPath);
    if (!stat.isDirectory()) {
      throw new AppError('Path is not a directory', 400);
    }
    return await buildTree(workspaceId, dirPath);
  } catch (err) {
    throw mapFsError(err);
  }
}

async function readFile(workspaceId, userPath) {
  requireNonEmptyPath(userPath);
  const fullPath = resolveSafePath(workspaceId, userPath);
  ensureNotRoot(workspaceId, fullPath);

  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile()) {
      throw new AppError('Path is not a file', 400);
    }
    const maxBytes = Number(process.env.MAX_FILE_SIZE_BYTES || 10_485_760);
    if (stat.size > maxBytes) {
      throw new AppError('File is too large', 413);
    }
    const content = await fs.readFile(fullPath, 'utf8');
    return {
      path: toRelativePath(workspaceId, fullPath),
      content,
    };
  } catch (err) {
    throw mapFsError(err);
  }
}

async function writeFile(workspaceId, userPath, content) {
  requireNonEmptyPath(userPath);
  if (typeof content !== 'string') {
    throw new AppError('content must be a string', 400);
  }
  assertFileSize(content);

  const fullPath = resolveSafePath(workspaceId, userPath);
  ensureNotRoot(workspaceId, fullPath);

  try {
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, 'utf8');
    return { path: toRelativePath(workspaceId, fullPath) };
  } catch (err) {
    throw mapFsError(err);
  }
}

async function createEntry(workspaceId, userPath, type, content = '') {
  requireNonEmptyPath(userPath);
  if (type !== 'file' && type !== 'folder') {
    throw new AppError("type must be 'file' or 'folder'", 400);
  }

  const fullPath = resolveSafePath(workspaceId, userPath);
  ensureNotRoot(workspaceId, fullPath);

  try {
    if (type === 'folder') {
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.mkdir(fullPath, { recursive: false });
    } else {
      if (typeof content !== 'string') {
        throw new AppError('content must be a string', 400);
      }
      assertFileSize(content);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content, { encoding: 'utf8', flag: 'wx' });
    }

    return {
      path: toRelativePath(workspaceId, fullPath),
      type,
    };
  } catch (err) {
    throw mapFsError(err);
  }
}

async function renameEntry(workspaceId, oldPath, newPath) {
  requireNonEmptyPath(oldPath, 'oldPath');
  requireNonEmptyPath(newPath, 'newPath');

  const from = resolveSafePath(workspaceId, oldPath);
  const to = resolveSafePath(workspaceId, newPath);
  ensureNotRoot(workspaceId, from);
  ensureNotRoot(workspaceId, to);

  if (from === to) {
    return {
      oldPath: toRelativePath(workspaceId, from),
      newPath: toRelativePath(workspaceId, to),
    };
  }

  const nestedCheck = path.relative(from, to);
  if (
    nestedCheck &&
    nestedCheck !== '..' &&
    !nestedCheck.startsWith('..' + path.sep) &&
    !path.isAbsolute(nestedCheck)
  ) {
    throw new AppError('Cannot move a folder into itself', 400);
  }

  try {
    await fs.stat(from);

    try {
      await fs.stat(to);
      throw new AppError('Target path already exists', 409);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        throw err;
      }
    }

    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.rename(from, to);

    return {
      oldPath: toRelativePath(workspaceId, from),
      newPath: toRelativePath(workspaceId, to),
    };
  } catch (err) {
    throw mapFsError(err);
  }
}

async function deleteEntry(workspaceId, userPath) {
  requireNonEmptyPath(userPath);
  const fullPath = resolveSafePath(workspaceId, userPath);
  ensureNotRoot(workspaceId, fullPath);

  try {
    await fs.rm(fullPath, { recursive: true, force: false });
    return { path: toRelativePath(workspaceId, fullPath) };
  } catch (err) {
    throw mapFsError(err);
  }
}

module.exports = {
  getFileTree,
  readFile,
  writeFile,
  createEntry,
  renameEntry,
  deleteEntry,
};
