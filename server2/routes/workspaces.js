const express = require('express');
const {
  createWorkspace,
  deleteWorkspace,
} = require('../utils/workspace');
const requireWorkspace = require('../middleware/requireWorkspace');
const { stopWatcher } = require('../utils/watcher');
const { killWorkspaceTerminals } = require('../utils/terminal');
const { closeWorkspace, startWorkspaceWatcher } = require('../ws/server');

const router = express.Router();

router.post('/', async (req, res, next) => {
  try {
    const workspace = await createWorkspace();
    res.status(201).json({ id: workspace.id });
  } catch (err) {
    next(err);
  }
});

router.get('/:workspaceId', requireWorkspace, (req, res) => {
  res.json({ id: req.workspaceId });
});

router.delete('/:workspaceId', requireWorkspace, async (req, res, next) => {
  try {
    await killWorkspaceTerminals(req.workspaceId);
    await stopWatcher(req.workspaceId);
    try {
      await deleteWorkspace(req.workspaceId);
    } catch (err) {
      startWorkspaceWatcher(req.workspaceId);
      throw err;
    }
    closeWorkspace(req.workspaceId);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
