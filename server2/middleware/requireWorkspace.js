const { getWorkspacePath, workspaceExists } = require('../utils/workspace');
const { AppError } = require('./errorHandler');
const { authRequired } = require('./auth');
const { getMembership } = require('../utils/memberships');

async function requireWorkspace(req, res, next) {
  try {
    const { workspaceId } = req.params;
    const workspacePath = getWorkspacePath(workspaceId);
    const exists = await workspaceExists(workspaceId);

    if (!exists) {
      throw new AppError('Workspace not found', 404);
    }

    if (authRequired()) {
      const role = req.user && getMembership(workspaceId, req.user.id);
      if (!role) {
        throw new AppError('Forbidden', 403);
      }
      req.workspaceRole = role;
    }

    req.workspaceId = workspaceId;
    req.workspacePath = workspacePath;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = requireWorkspace;
