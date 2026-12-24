import { randomUUID } from 'node:crypto'
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rmdir,
  rm,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'

export type EntryKind = 'file' | 'directory'

export interface Workspace {
  id: string
  name: string
}

export interface WorkspaceEntry {
  path: string
  name: string
  kind: EntryKind
}

export interface WorkspaceStore {
  listWorkspaces(): Promise<Workspace[]>
  createWorkspace(name: string): Promise<Workspace>
  listEntries(workspaceId: string): Promise<WorkspaceEntry[]>
  createEntry(
    workspaceId: string,
    entryPath: string,
    kind: EntryKind,
    content?: string,
  ): Promise<WorkspaceEntry>
  readFile(workspaceId: string, entryPath: string): Promise<string>
  writeFile(workspaceId: string, entryPath: string, content: string): Promise<void>
  renameEntry(workspaceId: string, entryPath: string, newPath: string): Promise<void>
  deleteEntry(workspaceId: string, entryPath: string, recursive?: boolean): Promise<void>
}

export class WorkspaceStoreError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message)
    this.name = 'WorkspaceStoreError'
  }
}

const MAX_FILE_BYTES = 1024 * 1024
const WORKSPACE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/
const INVALID_NAME_PATTERN = /[<>:"|?*\u0000-\u001f]/
const WINDOWS_RESERVED_NAME_PATTERN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

const starterFiles: Record<string, string> = {
  'main.js': `const greeting = "Hello, CollabCode!";

function sayHello(name) {
  return \`\${greeting} My name is \${name}.\`;
}

console.log(sayHello("developer"));
`,
  'styles.css': `:root {
  font-family: system-ui, sans-serif;
  color: #e5e7eb;
  background: #111827;
}

body {
  margin: 0;
  min-height: 100vh;
}
`,
  'README.md': `# My project

Welcome to your CollabCode workspace.

Edit a file from the explorer to get started.
`,
}

function validateWorkspaceName(name: string): string {
  const trimmedName = name.trim()
  if (!trimmedName || trimmedName.length > 50 || INVALID_NAME_PATTERN.test(trimmedName)) {
    throw new WorkspaceStoreError('Workspace name must be 1-50 valid characters.', 400)
  }
  return trimmedName
}

function validateWorkspaceId(workspaceId: string): void {
  if (!WORKSPACE_ID_PATTERN.test(workspaceId)) {
    throw new WorkspaceStoreError('Invalid workspace ID.', 400)
  }
}

function normalizeEntryPath(entryPath: string): string[] {
  if (
    !entryPath ||
    entryPath.startsWith('/') ||
    entryPath.includes('\\') ||
    entryPath.includes('\u0000')
  ) {
    throw new WorkspaceStoreError('A valid relative path is required.', 400)
  }

  const segments = entryPath.split('/')
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.trim() !== segment ||
        INVALID_NAME_PATTERN.test(segment) ||
        segment.endsWith('.') ||
        WINDOWS_RESERVED_NAME_PATTERN.test(segment),
    )
  ) {
    throw new WorkspaceStoreError('The path contains an invalid name.', 400)
  }

  if (segments.length === 1 && segments[0].toLowerCase() === 'workspace.json') {
    throw new WorkspaceStoreError('That path is reserved.', 400)
  }

  return segments
}

function getErrorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    return String(error.code)
  }
  return undefined
}

async function withFilesystemErrors<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof WorkspaceStoreError) {
      throw error
    }

    switch (getErrorCode(error)) {
      case 'ENOENT':
        throw new WorkspaceStoreError('Workspace entry was not found.', 404)
      case 'EEXIST':
      case 'ENOTEMPTY':
        throw new WorkspaceStoreError('The destination already exists or is not empty.', 409)
      case 'EISDIR':
      case 'ENOTDIR':
        throw new WorkspaceStoreError('The requested entry has the wrong type.', 400)
      case 'EACCES':
      case 'EPERM':
        throw new WorkspaceStoreError('The server cannot access that workspace entry.', 403)
      default:
        throw error
    }
  }
}

export class FileSystemWorkspaceStore implements WorkspaceStore {
  private initialization?: Promise<void>
  private readonly dataDirectory: string

  constructor(dataDirectory: string) {
    this.dataDirectory = path.resolve(dataDirectory)
  }

  private ensureInitialized(): Promise<void> {
    if (!this.initialization) {
      this.initialization = this.initializeStorage()
    }
    return this.initialization
  }

  private async initializeStorage(): Promise<void> {
    await mkdir(this.dataDirectory, { recursive: true })
    const starterDirectory = path.join(this.dataDirectory, 'starter')

    try {
      const starterStats = await lstat(starterDirectory)
      if (!starterStats.isDirectory() || starterStats.isSymbolicLink()) {
        throw new WorkspaceStoreError('The starter workspace path is not a directory.', 500)
      }
      return
    } catch (error) {
      if (getErrorCode(error) !== 'ENOENT') {
        throw error
      }
    }

    await mkdir(starterDirectory)
    await writeFile(
      path.join(starterDirectory, 'workspace.json'),
      JSON.stringify({ id: 'starter', name: 'My project' }),
      { flag: 'wx' },
    )
    await Promise.all(
      Object.entries(starterFiles).map(([fileName, content]) =>
        writeFile(path.join(starterDirectory, fileName), content, { flag: 'wx' }),
      ),
    )
  }

  private async workspaceRoot(workspaceId: string): Promise<string> {
    validateWorkspaceId(workspaceId)
    const root = path.join(this.dataDirectory, workspaceId)
    const stats = await lstat(root)
    if (!stats.isDirectory() || stats.isSymbolicLink()) {
      throw new WorkspaceStoreError('Workspace was not found.', 404)
    }
    return root
  }

  private async workspaceMetadata(workspaceId: string): Promise<Workspace> {
    const root = await this.workspaceRoot(workspaceId)
    const metadataPath = path.join(root, 'workspace.json')
    const metadataStats = await lstat(metadataPath)
    if (!metadataStats.isFile() || metadataStats.isSymbolicLink()) {
      throw new WorkspaceStoreError('Workspace metadata is invalid.', 500)
    }
    const metadata = JSON.parse(await readFile(metadataPath, 'utf8')) as Workspace
    if (metadata.id !== workspaceId || typeof metadata.name !== 'string') {
      throw new WorkspaceStoreError('Workspace metadata is invalid.', 500)
    }
    return metadata
  }

  private async resolveEntry(
    workspaceId: string,
    entryPath: string,
    allowMissingLeaf = false,
  ): Promise<{ root: string; absolutePath: string; segments: string[] }> {
    const segments = normalizeEntryPath(entryPath)
    const root = await this.workspaceRoot(workspaceId)
    const absolutePath = path.resolve(root, ...segments)
    if (!absolutePath.startsWith(`${root}${path.sep}`)) {
      throw new WorkspaceStoreError('The path is outside the workspace.', 400)
    }

    let currentPath = root
    for (let index = 0; index < segments.length; index += 1) {
      currentPath = path.join(currentPath, segments[index])
      try {
        const stats = await lstat(currentPath)
        if (stats.isSymbolicLink()) {
          throw new WorkspaceStoreError('Symbolic links are not allowed in workspaces.', 400)
        }
        if (index < segments.length - 1 && !stats.isDirectory()) {
          throw new WorkspaceStoreError('A parent path is not a directory.', 400)
        }
      } catch (error) {
        if (getErrorCode(error) === 'ENOENT' && allowMissingLeaf && index === segments.length - 1) {
          break
        }
        throw error
      }
    }

    return { root, absolutePath, segments }
  }

  async listWorkspaces(): Promise<Workspace[]> {
    await this.ensureInitialized()
    return withFilesystemErrors(async () => {
      const entries = await readdir(this.dataDirectory, { withFileTypes: true })
      const workspaces: Workspace[] = []
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.isSymbolicLink()) {
          continue
        }
        workspaces.push(await this.workspaceMetadata(entry.name))
      }
      return workspaces.sort((left, right) => left.name.localeCompare(right.name))
    })
  }

  async createWorkspace(name: string): Promise<Workspace> {
    await this.ensureInitialized()
    const workspace = { id: randomUUID(), name: validateWorkspaceName(name) }
    return withFilesystemErrors(async () => {
      const root = path.join(this.dataDirectory, workspace.id)
      await mkdir(root)
      await writeFile(path.join(root, 'workspace.json'), JSON.stringify(workspace), { flag: 'wx' })
      return workspace
    })
  }

  async listEntries(workspaceId: string): Promise<WorkspaceEntry[]> {
    await this.ensureInitialized()
    const root = await withFilesystemErrors(() => this.workspaceRoot(workspaceId))

    const entries: WorkspaceEntry[] = []
    const visit = async (directory: string, relativeDirectory: string): Promise<void> => {
      const children = await readdir(directory, { withFileTypes: true })
      for (const child of children) {
        if (!relativeDirectory && child.name === 'workspace.json') {
          continue
        }
        if (child.isSymbolicLink() || (!child.isFile() && !child.isDirectory())) {
          throw new WorkspaceStoreError('Unsupported filesystem entry in workspace.', 400)
        }

        const entryPath = relativeDirectory ? `${relativeDirectory}/${child.name}` : child.name
        entries.push({
          path: entryPath,
          name: child.name,
          kind: child.isDirectory() ? 'directory' : 'file',
        })
        if (child.isDirectory()) {
          await visit(path.join(directory, child.name), entryPath)
        }
      }
    }

    return withFilesystemErrors(async () => {
      await visit(root, '')
      return entries.sort((left, right) => left.path.localeCompare(right.path))
    })
  }

  async createEntry(
    workspaceId: string,
    entryPath: string,
    kind: EntryKind,
    content = '',
  ): Promise<WorkspaceEntry> {
    await this.ensureInitialized()
    if (kind !== 'file' && kind !== 'directory') {
      throw new WorkspaceStoreError('Entry kind must be file or directory.', 400)
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
      throw new WorkspaceStoreError('File content exceeds the 1 MB limit.', 413)
    }
    const { absolutePath, segments } = await withFilesystemErrors(() =>
      this.resolveEntry(workspaceId, entryPath, true),
    )

    await withFilesystemErrors(async () => {
      if (kind === 'directory') {
        await mkdir(absolutePath)
      } else {
        await writeFile(absolutePath, content, { flag: 'wx' })
      }
    })
    return { path: segments.join('/'), name: segments[segments.length - 1], kind }
  }

  async readFile(workspaceId: string, entryPath: string): Promise<string> {
    await this.ensureInitialized()
    return withFilesystemErrors(async () => {
      const { absolutePath } = await this.resolveEntry(workspaceId, entryPath)
      const stats = await lstat(absolutePath)
      if (!stats.isFile()) {
        throw new WorkspaceStoreError('The requested entry is not a file.', 400)
      }
      return readFile(absolutePath, 'utf8')
    })
  }

  async writeFile(workspaceId: string, entryPath: string, content: string): Promise<void> {
    await this.ensureInitialized()
    if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
      throw new WorkspaceStoreError('File content exceeds the 1 MB limit.', 413)
    }
    await withFilesystemErrors(async () => {
      const { absolutePath } = await this.resolveEntry(workspaceId, entryPath)
      const stats = await lstat(absolutePath)
      if (!stats.isFile()) {
        throw new WorkspaceStoreError('The requested entry is not a file.', 400)
      }
      await writeFile(absolutePath, content, 'utf8')
    })
  }

  async renameEntry(workspaceId: string, entryPath: string, newPath: string): Promise<void> {
    await this.ensureInitialized()
    const source = await withFilesystemErrors(() => this.resolveEntry(workspaceId, entryPath))
    const destination = await withFilesystemErrors(() =>
      this.resolveEntry(workspaceId, newPath, true),
    )
    const sourceStats = await withFilesystemErrors(() => lstat(source.absolutePath))
    if (
      sourceStats.isDirectory() &&
      destination.segments.join('/').startsWith(`${source.segments.join('/')}/`)
    ) {
      throw new WorkspaceStoreError('A directory cannot be moved inside itself.', 400)
    }
    await withFilesystemErrors(() => rename(source.absolutePath, destination.absolutePath))
  }

  async deleteEntry(
    workspaceId: string,
    entryPath: string,
    recursive = false,
  ): Promise<void> {
    await this.ensureInitialized()
    const { absolutePath } = await withFilesystemErrors(() =>
      this.resolveEntry(workspaceId, entryPath),
    )
    await withFilesystemErrors(async () => {
      const stats = await lstat(absolutePath)
      if (stats.isDirectory() && !recursive) {
        await rmdir(absolutePath)
      } else {
        await rm(absolutePath, { recursive, force: false })
      }
    })
  }
}
