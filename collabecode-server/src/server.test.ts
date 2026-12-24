import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createApp } from './server.js'
import { FileSystemWorkspaceStore } from './storage/workspace-store.js'

async function withTestServer(
  run: (baseUrl: string, dataDirectory: string) => Promise<void>,
): Promise<void> {
  const dataDirectory = await mkdtemp(path.join(tmpdir(), 'collabcode-test-'))
  const server = createServer(createApp(new FileSystemWorkspaceStore(dataDirectory)))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')

  try {
    await run(`http://127.0.0.1:${address.port}`, dataDirectory)
  } finally {
    server.close()
    await once(server, 'close')
    await rm(dataDirectory, { recursive: true, force: true })
  }
}

test('seeds the starter workspace and preserves edits when recreated', async () => {
  await withTestServer(async (_baseUrl, dataDirectory) => {
    const firstStore = new FileSystemWorkspaceStore(dataDirectory)
    const workspaces = await firstStore.listWorkspaces()
    assert.deepEqual(workspaces, [{ id: 'starter', name: 'My project' }])

    await firstStore.writeFile('starter', 'main.js', 'console.log("saved");')

    const restartedStore = new FileSystemWorkspaceStore(dataDirectory)
    assert.equal(await restartedStore.readFile('starter', 'main.js'), 'console.log("saved");')
  })
})

test('workspace API supports file and folder operations', async () => {
  await withTestServer(async (baseUrl, dataDirectory) => {
    const createWorkspaceResponse = await fetch(`${baseUrl}/workspaces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Team project' }),
    })
    assert.equal(createWorkspaceResponse.status, 201)
    const workspace = (await createWorkspaceResponse.json()) as { id: string; name: string }
    assert.equal(workspace.name, 'Team project')

    const workspacesResponse = await fetch(`${baseUrl}/workspaces`)
    const workspaces = (await workspacesResponse.json()) as Array<{ name: string }>
    assert.deepEqual(workspaces.map((item) => item.name), ['My project', 'Team project'])

    const createFolderResponse = await fetch(`${baseUrl}/workspaces/${workspace.id}/files`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'src', kind: 'directory' }),
    })
    assert.equal(createFolderResponse.status, 201)

    const createFileResponse = await fetch(`${baseUrl}/workspaces/${workspace.id}/files`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'src/index.ts', kind: 'file', content: 'export const ok = true;' }),
    })
    assert.equal(createFileResponse.status, 201)

    const readResponse = await fetch(
      `${baseUrl}/workspaces/${workspace.id}/file?path=src%2Findex.ts`,
    )
    assert.deepEqual(await readResponse.json(), { content: 'export const ok = true;' })

    const updateResponse = await fetch(
      `${baseUrl}/workspaces/${workspace.id}/file?path=src%2Findex.ts`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'export const ok = false;' }),
      },
    )
    assert.equal(updateResponse.status, 200)

    const renameResponse = await fetch(
      `${baseUrl}/workspaces/${workspace.id}/file?path=src%2Findex.ts`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ newPath: 'src/main.ts' }),
      },
    )
    assert.equal(renameResponse.status, 200)

    const listingResponse = await fetch(`${baseUrl}/workspaces/${workspace.id}/files`)
    const entries = (await listingResponse.json()) as Array<{ path: string; kind: string }>
    assert.deepEqual(entries, [
      { path: 'src', name: 'src', kind: 'directory' },
      { path: 'src/main.ts', name: 'main.ts', kind: 'file' },
    ])

    const nonEmptyFolderDeleteResponse = await fetch(
      `${baseUrl}/workspaces/${workspace.id}/file?path=src`,
      { method: 'DELETE' },
    )
    assert.equal(nonEmptyFolderDeleteResponse.status, 409)

    const deletedFileResponse = await fetch(
      `${baseUrl}/workspaces/${workspace.id}/file?path=src%2Fmain.ts`,
      { method: 'DELETE' },
    )
    assert.equal(deletedFileResponse.status, 204)

    const deletedFolderResponse = await fetch(
      `${baseUrl}/workspaces/${workspace.id}/file?path=src`,
      { method: 'DELETE' },
    )
    assert.equal(deletedFolderResponse.status, 204)

    const persistedContents = await readFile(
      path.join(dataDirectory, workspace.id, 'workspace.json'),
      'utf8',
    )
    assert.equal(JSON.parse(persistedContents).name, 'Team project')
  })
})

test('rejects traversal paths and reports missing entries', async () => {
  await withTestServer(async (baseUrl) => {
    const traversalResponse = await fetch(`${baseUrl}/workspaces/starter/files`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: '../outside.txt', kind: 'file' }),
    })
    assert.equal(traversalResponse.status, 400)

    const missingResponse = await fetch(
      `${baseUrl}/workspaces/starter/file?path=does-not-exist.js`,
    )
    assert.equal(missingResponse.status, 404)
  })
})
