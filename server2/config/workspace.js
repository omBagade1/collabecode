const path = require('path');

const WORKSPACES_ROOT = path.resolve(
  process.env.WORKSPACES_ROOT || path.join(__dirname, '..', 'workspaces')
);

const IGNORED_NAMES = new Set(['node_modules', '.git', 'dist']);

const WORKSPACE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

module.exports = {
  WORKSPACES_ROOT,
  IGNORED_NAMES,
  WORKSPACE_ID_PATTERN,
};
