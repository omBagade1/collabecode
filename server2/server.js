const http = require('http');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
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

app.disable('x-powered-by');
app.use(helmet());

const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error('Origin is not allowed'));
  },
  credentials: true,
}));

app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '1mb' }));

app.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin) {
      let allowed = false;
      try {
        allowed = new URL(origin).hostname === req.hostname;
      } catch {}
      const configured = allowedOrigins.includes(origin);
      if (!allowed && !configured) {
        res.status(403).json({ error: 'Origin is not allowed' });
        return;
      }
    }
  }
  next();
});

app.use((req, res, next) => {
  res.on('finish', () => {
    if (res.statusCode >= 400) {
      console.warn(JSON.stringify({
        event: 'http_error',
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        userId: req.user?.id,
        ip: req.ip,
      }));
    }
  });
  next();
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.API_RATE_LIMIT || 120),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
app.use('/api', apiLimiter);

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
