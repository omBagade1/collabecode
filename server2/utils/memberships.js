const fs = require('fs');
const path = require('path');
const { WORKSPACES_ROOT } = require('../config/workspace');

const STORE_PATH = path.join(WORKSPACES_ROOT, '.collabcode-memberships.json');

function readStore() {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return { workspaces: {} };
    }
    return JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
  } catch {
    return { workspaces: {} };
  }
}

function writeStore(store) {
  fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function addMembership(workspaceId, userId, role = 'owner') {
  const store = readStore();
  store.workspaces[workspaceId] = store.workspaces[workspaceId] || {};
  store.workspaces[workspaceId][userId] = role;
  writeStore(store);
}

function getMembership(workspaceId, userId) {
  const store = readStore();
  return store.workspaces[workspaceId]?.[userId] || null;
}

function removeWorkspace(workspaceId) {
  const store = readStore();
  delete store.workspaces[workspaceId];
  writeStore(store);
}

module.exports = {
  addMembership,
  getMembership,
  removeWorkspace,
};
