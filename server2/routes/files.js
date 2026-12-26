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

const router = express.Router({ mergeParams: true });

router.use(requireWorkspace);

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

router.put('/', async (req, res, next) => {
  try {
    const { path, content } = req.body || {};
    const result = await writeFile(req.workspaceId, path, content);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { path, type, content } = req.body || {};
    const result = await createEntry(req.workspaceId, path, type, content);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/', async (req, res, next) => {
  try {
    const { oldPath, newPath } = req.body || {};
    const result = await renameEntry(req.workspaceId, oldPath, newPath);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.delete('/', async (req, res, next) => {
  try {
    await deleteEntry(req.workspaceId, req.query.path);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
