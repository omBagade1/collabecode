const express = require('express');
const {
  createWorkspace,
  deleteWorkspace,
} = require('../utils/workspace');
const requireWorkspace = require('../middleware/requireWorkspace');
const { stopWatcher } = require('../utils/watcher');
const { killWorkspaceTerminals } = require('../utils/terminal');
const {
  closeWorkspace,
  invalidateWorkspaceCollaborativeDocs,
  startWorkspaceWatcher,
} = require('../ws/server');
const { authRequired, requireAuth } = require('../middleware/auth');
const {
  addMembership,
  removeWorkspace,
} = require('../utils/memberships');
const { AppError } = require('../middleware/errorHandler');

const router = express.Router();

router.use(requireAuth);

router.post('/', async (req, res, next) => {
  try {
    const workspace = await createWorkspace();
    addMembership(workspace.id, req.user.id, 'owner');
    res.status(201).json({ id: workspace.id });
  } catch (err) {
    next(err);
  }
});

router.get('/:workspaceId', requireWorkspace, (req, res) => {
  res.json({ id: req.workspaceId });
});

router.post('/:workspaceId/members', requireWorkspace, (req, res, next) => {
  try {
    if (authRequired() && req.workspaceRole !== 'owner') {
      throw new AppError('Only workspace owners can manage members', 403);
    }
    const { userId, role } = req.body || {};
    if (
      typeof userId !== 'string' ||
      !userId.trim() ||
      !['owner', 'editor', 'viewer'].includes(role)
    ) {
      throw new AppError('A valid userId and role are required', 400);
    }
    addMembership(req.workspaceId, userId.trim(), role);
    res.status(201).json({ userId: userId.trim(), role });
  } catch (err) {
    next(err);
  }
});

router.delete('/:workspaceId', requireWorkspace, async (req, res, next) => {
  try {
    if (authRequired() && req.workspaceRole !== 'owner') {
      throw new AppError('Only workspace owners can delete workspaces', 403);
    }
    invalidateWorkspaceCollaborativeDocs(req.workspaceId);
    await killWorkspaceTerminals(req.workspaceId);
    await stopWatcher(req.workspaceId);
    try {
      await deleteWorkspace(req.workspaceId);
    } catch (err) {
      startWorkspaceWatcher(req.workspaceId);
      throw err;
    }
    removeWorkspace(req.workspaceId);
    closeWorkspace(req.workspaceId);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
