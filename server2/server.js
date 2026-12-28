const http = require('http');
const express = require('express');
const { ensureWorkspacesRoot } = require('./utils/workspace');
const { stopAllWatchers } = require('./utils/watcher');
const { killAllTerminals } = require('./utils/terminal');
const { setupWebSocket, closeWebSocket } = require('./ws/server');
const workspacesRouter = require('./routes/workspaces');
const filesRouter = require('./routes/files');
const { errorHandler } = require('./middleware/errorHandler');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1';

app.use(express.json());

app.get('/', (req, res) => {
  res.send('Server is running');
});

app.use('/api/workspaces', workspacesRouter);
app.use('/api/workspaces/:workspaceId/files', filesRouter);

app.use(errorHandler);

const server = http.createServer(app);
setupWebSocket(server);

async function shutdown() {
  killAllTerminals();
  closeWebSocket();
  await stopAllWatchers();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

async function start() {
  await ensureWorkspacesRoot();
  server.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
