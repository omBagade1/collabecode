const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const workspacesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'collabcode-security-'));
process.env.WORKSPACES_ROOT = workspacesRoot;

const {
  createWorkspace,
  resolveSafePath,
  ensureWorkspacesRoot,
} = require('../utils/workspace');
const { createEntry, readFile, writeFile } = require('../utils/fileSystem');

test('workspace paths reject traversal and absolute paths', async () => {
  await ensureWorkspacesRoot();
  const workspace = await createWorkspace();

  assert.throws(
    () => resolveSafePath(workspace.id, '../outside.txt'),
    (err) => err.statusCode === 400
  );
  assert.throws(
    () => resolveSafePath(workspace.id, path.resolve(workspacesRoot, 'outside.txt')),
    (err) => err.statusCode === 400
  );

  await createEntry(workspace.id, 'safe.txt', 'file', 'safe');
  assert.equal((await readFile(workspace.id, 'safe.txt')).content, 'safe');
});

test('file operations enforce the configured size limit', async () => {
  process.env.MAX_FILE_SIZE_BYTES = '4';
  const workspace = await createWorkspace();

  await assert.rejects(
    writeFile(workspace.id, 'large.txt', '12345'),
    (err) => err.statusCode === 413
  );
});

after(() => {
  fs.rmSync(workspacesRoot, { recursive: true, force: true });
});
