const { getWorkspacePath, workspaceExists } = require('../utils/workspace');
const { AppError } = require('./errorHandler');

async function requireWorkspace(req, res, next) {
  try {
    const { workspaceId } = req.params;
    const workspacePath = getWorkspacePath(workspaceId);
    const exists = await workspaceExists(workspaceId);

    if (!exists) {
      throw new AppError('Workspace not found', 404);
    }

    req.workspaceId = workspaceId;
    req.workspacePath = workspacePath;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = requireWorkspace;
