const express = require('express');
const {
  createWorkspace,
  listWorkspaces,
  deleteWorkspace,
} = require('../utils/workspace');
const requireWorkspace = require('../middleware/requireWorkspace');

const router = express.Router();

router.post('/', async (req, res, next) => {
  try {
    const { id } = req.body || {};
    const workspace = await createWorkspace(id);
    res.status(201).json({ id: workspace.id });
  } catch (err) {
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const workspaces = await listWorkspaces();
    res.json({ workspaces });
  } catch (err) {
    next(err);
  }
});

router.get('/:workspaceId', requireWorkspace, (req, res) => {
  res.json({ id: req.workspaceId });
});

router.delete('/:workspaceId', requireWorkspace, async (req, res, next) => {
  try {
    await deleteWorkspace(req.workspaceId);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
