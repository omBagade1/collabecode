export type Workspace = {
  id: string
  name: string
}

export type WorkspaceEntry = {
  path: string
  name: string
  kind: 'file' | 'directory'
}

async function requestResponse(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`/api${url}`, init)
  if (!response.ok) {
    const body = (await response.json()) as { error?: unknown }
    throw new Error(
      typeof body.error === 'string' ? body.error : `Request failed (${response.status}).`,
    )
  }
  return response
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await requestResponse(url, init)
  return (await response.json()) as T
}

async function requestWithoutBody(url: string, init?: RequestInit): Promise<void> {
  await requestResponse(url, init)
}

function jsonBody(value: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  }
}

export function listWorkspaces(): Promise<Workspace[]> {
  return request('/workspaces')
}

export function createWorkspace(name: string): Promise<Workspace> {
  return request('/workspaces', jsonBody({ name }))
}

export function listWorkspaceEntries(workspaceId: string): Promise<WorkspaceEntry[]> {
  return request(`/workspaces/${encodeURIComponent(workspaceId)}/files`)
}

export function createWorkspaceEntry(
  workspaceId: string,
  entryPath: string,
  kind: WorkspaceEntry['kind'],
): Promise<WorkspaceEntry> {
  return request(`/workspaces/${encodeURIComponent(workspaceId)}/files`, {
    ...jsonBody({ path: entryPath, kind }),
  })
}

export async function readWorkspaceFile(workspaceId: string, entryPath: string): Promise<string> {
  const result = await request<{ content: string }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/file?path=${encodeURIComponent(entryPath)}`,
  )
  return result.content
}

export function saveWorkspaceFile(
  workspaceId: string,
  entryPath: string,
  content: string,
): Promise<{ ok: boolean }> {
  return request(
    `/workspaces/${encodeURIComponent(workspaceId)}/file?path=${encodeURIComponent(entryPath)}`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content }),
    },
  )
}

export function renameWorkspaceEntry(
  workspaceId: string,
  entryPath: string,
  newPath: string,
): Promise<{ ok: boolean }> {
  return request(
    `/workspaces/${encodeURIComponent(workspaceId)}/file?path=${encodeURIComponent(entryPath)}`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ newPath }),
    },
  )
}

export function deleteWorkspaceEntry(
  workspaceId: string,
  entryPath: string,
  recursive: boolean,
): Promise<void> {
  return requestWithoutBody(
    `/workspaces/${encodeURIComponent(workspaceId)}/file?path=${encodeURIComponent(entryPath)}&recursive=${recursive}`,
    { method: 'DELETE' },
  )
}
