import type { TreeNode, WorkspaceInfo } from './types';

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(input, init);
  if (!res.ok) {
    let message = `Request failed with status ${res.status}`;
    try {
      const body = await res.json();
      if (body && typeof body.error === 'string') {
        message = body.error;
      }
    } catch {
      // ignore body parse errors
    }
    throw new Error(message);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

const filesBase = (workspaceId: string) =>
  `/api/workspaces/${encodeURIComponent(workspaceId)}/files`;

export const api = {
  listWorkspaces(): Promise<{ workspaces: WorkspaceInfo[] }> {
    return request<{ workspaces: WorkspaceInfo[] }>('/api/workspaces');
  },

  createWorkspace(id?: string): Promise<{ id: string }> {
    const init: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    };
    if (id !== undefined) {
      init.body = JSON.stringify({ id });
    }
    return request<{ id: string }>('/api/workspaces', init);
  },

  deleteWorkspace(id: string): Promise<void> {
    return request<void>(`/api/workspaces/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  getFileTree(
    workspaceId: string,
    path?: string
  ): Promise<{ tree: TreeNode[] }> {
    const qs = path ? `?path=${encodeURIComponent(path)}` : '';
    return request<{ tree: TreeNode[] }>(`${filesBase(workspaceId)}/tree${qs}`);
  },

  getFileContent(
    workspaceId: string,
    path: string
  ): Promise<{ path: string; content: string }> {
    return request<{ path: string; content: string }>(
      `${filesBase(workspaceId)}/?path=${encodeURIComponent(path)}`
    );
  },

  saveFile(
    workspaceId: string,
    path: string,
    content: string
  ): Promise<{ path: string }> {
    return request<{ path: string }>(`${filesBase(workspaceId)}/`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, content }),
    });
  },

  createEntry(
    workspaceId: string,
    path: string,
    type: 'file' | 'folder',
    content?: string
  ): Promise<{ path: string; type: string }> {
    const body: Record<string, unknown> = { path, type };
    if (content !== undefined) {
      body.content = content;
    }
    return request<{ path: string; type: string }>(`${filesBase(workspaceId)}/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  },

  renameEntry(
    workspaceId: string,
    oldPath: string,
    newPath: string
  ): Promise<{ oldPath: string; newPath: string }> {
    return request<{ oldPath: string; newPath: string }>(`${filesBase(workspaceId)}/`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldPath, newPath }),
    });
  },

  deleteEntry(workspaceId: string, path: string): Promise<void> {
    return request<void>(`${filesBase(workspaceId)}/?path=${encodeURIComponent(path)}`, {
      method: 'DELETE',
    });
  },
};
