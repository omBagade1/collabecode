const express = require('express');
const requireWorkspace = require('../middleware/requireWorkspace');
const {
  getFileTree,
  readFile,
  writeFile,
  createEntry,
  renameEntry,
  deleteEntry,
} = require('../utils/fileSystem');
const { invalidateCollaborativeDocs } = require('../ws/server');
const { requireAuth } = require('../middleware/auth');

const router = express.Router({ mergeParams: true });

router.use(requireAuth);
router.use(requireWorkspace);

function requireEditor(req, res, next) {
  if (req.workspaceRole && req.workspaceRole === 'viewer') {
    res.status(403).json({ error: 'This workspace role cannot edit files' });
    return;
  }
  next();
}

router.get('/tree', async (req, res, next) => {
  try {
    const tree = await getFileTree(req.workspaceId, req.query.path);
    res.json({ tree });
  } catch (err) {
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const file = await readFile(req.workspaceId, req.query.path);
    res.json(file);
  } catch (err) {
    next(err);
  }
});

router.put('/', requireEditor, async (req, res, next) => {
  try {
    const { path, content } = req.body || {};
    const result = await writeFile(req.workspaceId, path, content);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/', requireEditor, async (req, res, next) => {
  try {
    const { path, type, content } = req.body || {};
    const result = await createEntry(req.workspaceId, path, type, content);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/', requireEditor, async (req, res, next) => {
  try {
    const { oldPath, newPath } = req.body || {};
    invalidateCollaborativeDocs(req.workspaceId, oldPath);
    const result = await renameEntry(req.workspaceId, oldPath, newPath);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.delete('/', requireEditor, async (req, res, next) => {
  try {
    invalidateCollaborativeDocs(req.workspaceId, req.query.path);
    await deleteEntry(req.workspaceId, req.query.path);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
