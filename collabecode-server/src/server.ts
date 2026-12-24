import express, {
  type ErrorRequestHandler,
  type Request,
} from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FileSystemWorkspaceStore,
  WorkspaceStoreError,
  type EntryKind,
  type WorkspaceStore,
} from './storage/workspace-store.js'

function requestBody(request: Request): Record<string, unknown> {
  if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) {
    throw new WorkspaceStoreError('A JSON object body is required.', 400)
  }
  return request.body as Record<string, unknown>
}

function requiredString(body: Record<string, unknown>, field: string): string {
  const value = body[field]
  if (typeof value !== 'string') {
    throw new WorkspaceStoreError(`${field} must be a string.`, 400)
  }
  return value
}

function queryPath(request: Request): string {
  const entryPath = request.query.path
  if (typeof entryPath !== 'string') {
    throw new WorkspaceStoreError('A single path query parameter is required.', 400)
  }
  return entryPath
}

export function createApp(store: WorkspaceStore) {
  const app = express()
  app.use(express.json({ limit: '1mb' }))

  app.get('/', (_request, response) => {
    response.json({ message: 'CollabCode API' })
  })

  app.get('/health', (_request, response) => {
    response.json({ status: 'ok' })
  })

  app.get('/workspaces', async (_request, response) => {
    response.json(await store.listWorkspaces())
  })

  app.post('/workspaces', async (request, response) => {
    const workspace = await store.createWorkspace(requiredString(requestBody(request), 'name'))
    response.status(201).json(workspace)
  })

  app.get('/workspaces/:workspaceId/files', async (request, response) => {
    response.json(await store.listEntries(request.params.workspaceId))
  })

  app.post('/workspaces/:workspaceId/files', async (request, response) => {
    const body = requestBody(request)
    if (body.kind !== 'file' && body.kind !== 'directory') {
      throw new WorkspaceStoreError('kind must be file or directory.', 400)
    }
    if (body.content !== undefined && typeof body.content !== 'string') {
      throw new WorkspaceStoreError('content must be a string.', 400)
    }

    const entry = await store.createEntry(
      request.params.workspaceId,
      requiredString(body, 'path'),
      body.kind as EntryKind,
      body.content as string | undefined,
    )
    response.status(201).json(entry)
  })

  app.get('/workspaces/:workspaceId/file', async (request, response) => {
    const content = await store.readFile(request.params.workspaceId, queryPath(request))
    response.json({ content })
  })

  app.put('/workspaces/:workspaceId/file', async (request, response) => {
    const body = requestBody(request)
    const content = requiredString(body, 'content')
    await store.writeFile(request.params.workspaceId, queryPath(request), content)
    response.json({ ok: true })
  })

  app.patch('/workspaces/:workspaceId/file', async (request, response) => {
    const newPath = requiredString(requestBody(request), 'newPath')
    await store.renameEntry(request.params.workspaceId, queryPath(request), newPath)
    response.json({ ok: true })
  })

  app.delete('/workspaces/:workspaceId/file', async (request, response) => {
    const recursive = request.query.recursive === 'true'
    await store.deleteEntry(request.params.workspaceId, queryPath(request), recursive)
    response.status(204).end()
  })

  app.use((_request, response) => {
    response.status(404).json({ error: 'Route not found.' })
  })

  const errorHandler: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) {
      next(error)
      return
    }

    if (error instanceof WorkspaceStoreError) {
      response.status(error.statusCode).json({ error: error.message })
      return
    }

    if (
      error &&
      typeof error === 'object' &&
      'status' in error &&
      typeof error.status === 'number' &&
      error.status >= 400 &&
      error.status < 500
    ) {
      response.status(error.status).json({ error: error.message })
      return
    }

    console.error(error)
    response.status(500).json({ error: 'Internal server error.' })
  }
  app.use(errorHandler)

  return app
}

async function startServer(): Promise<void> {
  const dataDirectory = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data')
  const store = new FileSystemWorkspaceStore(dataDirectory)
  await store.listWorkspaces()

  const port = Number(process.env.PORT) || 3000
  createApp(store).listen(port, '127.0.0.1', () => {
    console.log(`CollabCode API listening on http://localhost:${port}`)
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer().catch((error: unknown) => {
    console.error('Failed to start CollabCode API:', error)
    process.exitCode = 1
  })
}
