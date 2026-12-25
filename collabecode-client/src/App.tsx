import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Editor from '@monaco-editor/react'
import {
  createWorkspace,
  createWorkspaceEntry,
  deleteWorkspaceEntry,
  listWorkspaceEntries,
  listWorkspaces,
  readWorkspaceFile,
  renameWorkspaceEntry,
  saveWorkspaceFile,
  type Workspace,
  type WorkspaceEntry,
} from './lib/workspace-api'
import './App.css'

const languages = [
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'json', label: 'JSON' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'plaintext', label: 'Plain Text' },
]

type PendingSave = {
  workspaceId: string
  path: string
  content: string
  version: number
}

type EntryDraft =
  | { type: 'new-file' | 'new-folder'; parentPath: string }
  | { type: 'rename'; entry: WorkspaceEntry }

function languageForPath(filePath: string): string {
  const extension = filePath.split('.').pop()?.toLowerCase()
  switch (extension) {
    case 'js':
    case 'jsx':
    case 'mjs':
      return 'javascript'
    case 'ts':
    case 'tsx':
      return 'typescript'
    case 'py':
      return 'python'
    case 'html':
    case 'htm':
      return 'html'
    case 'css':
      return 'css'
    case 'json':
      return 'json'
    case 'md':
      return 'markdown'
    default:
      return 'plaintext'
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function parentPathFor(entryPath: string): string {
  const separator = entryPath.lastIndexOf('/')
  return separator === -1 ? '' : entryPath.slice(0, separator)
}

function getVisibleEntries(
  entries: WorkspaceEntry[],
  collapsedPaths: Set<string>,
): WorkspaceEntry[] {
  const childrenByParent = new Map<string, WorkspaceEntry[]>()
  for (const entry of entries) {
    const parentPath = parentPathFor(entry.path)
    const children = childrenByParent.get(parentPath) ?? []
    children.push(entry)
    childrenByParent.set(parentPath, children)
  }

  const visible: WorkspaceEntry[] = []
  const visit = (parentPath: string) => {
    const children = childrenByParent.get(parentPath) ?? []
    children.sort((left, right) => {
      if (left.kind !== right.kind) {
        return left.kind === 'directory' ? -1 : 1
      }
      return left.name.localeCompare(right.name, undefined, { numeric: true })
    })

    for (const entry of children) {
      visible.push(entry)
      if (entry.kind === 'directory' && !collapsedPaths.has(entry.path)) {
        visit(entry.path)
      }
    }
  }
  visit('')
  return visible
}

function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [workspaceId, setWorkspaceId] = useState('')
  const [entries, setEntries] = useState<WorkspaceEntry[]>([])
  const [activePath, setActivePath] = useState('')
  const [selectedFolderPath, setSelectedFolderPath] = useState('')
  const [collapsedFolderPaths, setCollapsedFolderPaths] = useState<Set<string>>(new Set())
  const [isRootCollapsed, setIsRootCollapsed] = useState(false)
  const [entryDraft, setEntryDraft] = useState<EntryDraft | null>(null)
  const [draftName, setDraftName] = useState('')
  const [activeContent, setActiveContent] = useState('')
  const [language, setLanguage] = useState('javascript')
  const [activePanel, setActivePanel] = useState<'output' | 'problems'>('output')
  const [isLoading, setIsLoading] = useState(true)
  const [isFileLoading, setIsFileLoading] = useState(false)
  const [isFileReady, setIsFileReady] = useState(false)
  const [isConnected, setIsConnected] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [errorMessage, setErrorMessage] = useState('')
  const pendingSaveRef = useRef<PendingSave | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  const saveVersionRef = useRef(0)
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const openSequenceRef = useRef(0)
  const contentReadyRef = useRef(false)
  const draftInputRef = useRef<HTMLInputElement>(null)

  const flushPendingSave = useCallback(async () => {
    const pending = pendingSaveRef.current
    if (!pending) {
      return
    }

    pendingSaveRef.current = null
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }

    const saveOperation = saveQueueRef.current.then(() =>
      saveWorkspaceFile(pending.workspaceId, pending.path, pending.content),
    )
    saveQueueRef.current = saveOperation.then(
      () => undefined,
      () => undefined,
    )
    try {
      await saveOperation
      if (pending.version === saveVersionRef.current) {
        setSaveStatus('saved')
      }
    } catch (error) {
      if (pending.version === saveVersionRef.current) {
        setSaveStatus('error')
        setErrorMessage(errorText(error))
      }
      throw error
    }
  }, [])

  const openFile = useCallback(
    async (targetWorkspaceId: string, filePath: string) => {
      try {
        await flushPendingSave()
      } catch {
        return
      }
      const openSequence = ++openSequenceRef.current
      contentReadyRef.current = false
      setIsFileLoading(true)
      setIsFileReady(false)
      setActivePath(filePath)
      setActiveContent('')
      setLanguage(languageForPath(filePath))
      try {
        const content = await readWorkspaceFile(targetWorkspaceId, filePath)
        if (openSequence === openSequenceRef.current) {
          setActiveContent(content)
          contentReadyRef.current = true
          setIsFileLoading(false)
          setIsFileReady(true)
          setSaveStatus('saved')
          setErrorMessage('')
        }
      } catch (error) {
        if (openSequence === openSequenceRef.current) {
          setIsFileLoading(false)
          setErrorMessage(errorText(error))
        }
      }
    },
    [flushPendingSave],
  )

  const reloadEntries = useCallback(
    async (targetWorkspaceId: string, preferredPath?: string) => {
      const updatedEntries = await listWorkspaceEntries(targetWorkspaceId)
      setEntries(updatedEntries)
      const files = updatedEntries.filter((entry) => entry.kind === 'file')
      const nextFile =
        files.find((entry) => entry.path === preferredPath) ??
        files.find((entry) => entry.path === activePath) ??
        files[0]
      if (nextFile) {
        await openFile(targetWorkspaceId, nextFile.path)
      } else {
        contentReadyRef.current = false
        setActivePath('')
        setActiveContent('')
      }
    },
    [activePath, openFile],
  )

  useEffect(() => {
    let cancelled = false
    let hasWorkspace = false
    listWorkspaces()
      .then((loadedWorkspaces) => {
        if (cancelled) {
          return
        }
        hasWorkspace = loadedWorkspaces.length > 0
        setWorkspaces(loadedWorkspaces)
        setWorkspaceId(loadedWorkspaces[0]?.id ?? '')
        setIsConnected(true)
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(errorText(error))
        }
      })
      .finally(() => {
        if (!cancelled && !hasWorkspace) {
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!workspaceId) {
      return
    }

    let cancelled = false
    const loadWorkspace = async () => {
      try {
        const loadedEntries = await listWorkspaceEntries(workspaceId)
        if (cancelled) {
          return
        }
        setEntries(loadedEntries)
        const firstFile = loadedEntries.find((entry) => entry.kind === 'file')
        if (firstFile) {
          await openFile(workspaceId, firstFile.path)
        }
        if (!cancelled) {
          setIsConnected(true)
        }
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(errorText(error))
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }
    void loadWorkspace()

    return () => {
      cancelled = true
      openSequenceRef.current += 1
    }
  }, [openFile, workspaceId])

  useEffect(
    () => () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
      void flushPendingSave().catch((error: unknown) => {
        console.error('Failed to save workspace file before closing:', error)
      })
    },
    [flushPendingSave],
  )

  const fileEntries = entries.filter((entry) => entry.kind === 'file')
  const visibleEntries = useMemo(
    () => (isRootCollapsed ? [] : getVisibleEntries(entries, collapsedFolderPaths)),
    [collapsedFolderPaths, entries, isRootCollapsed],
  )
  const activeFile = fileEntries.find((entry) => entry.path === activePath)
  const activeLanguageLabel =
    languages.find((item) => item.value === language)?.label ?? 'Plain Text'
  const workspaceName =
    workspaces.find((workspace) => workspace.id === workspaceId)?.name ?? 'Workspace'

  useEffect(() => {
    if (entryDraft) {
      draftInputRef.current?.focus()
    }
  }, [entryDraft])

  function scheduleSave(content: string) {
    setActiveContent(content)
    if (!contentReadyRef.current || !workspaceId || !activePath) {
      return
    }

    const version = ++saveVersionRef.current
    pendingSaveRef.current = { workspaceId, path: activePath, content, version }
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
    }
    setSaveStatus('saving')
    setErrorMessage('')
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null
      void flushPendingSave().catch((error: unknown) => setErrorMessage(errorText(error)))
    }, 500)
  }

  async function addWorkspace() {
    const name = window.prompt('Name the new workspace')
    if (!name?.trim()) {
      return
    }

    try {
      await flushPendingSave()
      const workspace = await createWorkspace(name)
      setWorkspaces((current) => [...current, workspace])
      setIsLoading(true)
      contentReadyRef.current = false
      setEntries([])
      setActivePath('')
      setActiveContent('')
      setSelectedFolderPath('')
      setCollapsedFolderPaths(new Set())
      setIsRootCollapsed(false)
      cancelEntryDraft()
      setWorkspaceId(workspace.id)
      setErrorMessage('')
    } catch (error) {
      setErrorMessage(errorText(error))
    }
  }

  function startCreateEntry(kind: 'new-file' | 'new-folder') {
    if (!workspaceId) {
      return
    }
    if (selectedFolderPath) {
      setCollapsedFolderPaths((current) => {
        const next = new Set(current)
        next.delete(selectedFolderPath)
        return next
      })
    }
    setIsRootCollapsed(false)
    setEntryDraft({ type: kind, parentPath: selectedFolderPath })
    setDraftName('')
    setErrorMessage('')
  }

  function startRenameEntry(entry: WorkspaceEntry) {
    setEntryDraft({ type: 'rename', entry })
    setDraftName(entry.name)
    setErrorMessage('')
  }

  function cancelEntryDraft() {
    setEntryDraft(null)
    setDraftName('')
  }

  async function commitEntryDraft() {
    if (!workspaceId || !entryDraft || !draftName.trim()) {
      return
    }

    const name = draftName.trim()
    const parentPath =
      entryDraft.type === 'rename'
        ? parentPathFor(entryDraft.entry.path)
        : entryDraft.parentPath
    const nextPath = parentPath ? `${parentPath}/${name}` : name

    if (entryDraft.type === 'rename' && nextPath === entryDraft.entry.path) {
      cancelEntryDraft()
      return
    }

    try {
      if (entryDraft.type === 'rename') {
        const previousPath = entryDraft.entry.path
        await flushPendingSave()
        await renameWorkspaceEntry(workspaceId, previousPath, nextPath)
        const preferredPath =
          activePath === previousPath
            ? nextPath
            : activePath.startsWith(`${previousPath}/`)
              ? `${nextPath}${activePath.slice(previousPath.length)}`
              : activePath
        setCollapsedFolderPaths((current) => {
          const next = new Set<string>()
          for (const folderPath of current) {
            next.add(
              folderPath === previousPath || folderPath.startsWith(`${previousPath}/`)
                ? `${nextPath}${folderPath.slice(previousPath.length)}`
                : folderPath,
            )
          }
          return next
        })
        setSelectedFolderPath((current) =>
          current === previousPath || current.startsWith(`${previousPath}/`)
            ? `${nextPath}${current.slice(previousPath.length)}`
            : current,
        )
        await reloadEntries(workspaceId, preferredPath)
      } else {
        const created = await createWorkspaceEntry(
          workspaceId,
          nextPath,
          entryDraft.type === 'new-file' ? 'file' : 'directory',
        )
        await reloadEntries(
          workspaceId,
          entryDraft.type === 'new-file' ? created.path : activePath,
        )
        if (entryDraft.type === 'new-folder') {
          setSelectedFolderPath(created.path)
        }
      }
      cancelEntryDraft()
      setErrorMessage('')
    } catch (error) {
      setErrorMessage(errorText(error))
    }
  }

  async function removeEntry(entry: WorkspaceEntry) {
    if (!workspaceId) {
      return
    }
    const message =
      entry.kind === 'directory'
        ? `Delete ${entry.path} and everything inside it?`
        : `Delete ${entry.path}?`
    if (!window.confirm(message)) {
      return
    }

    try {
      await flushPendingSave()
      await deleteWorkspaceEntry(workspaceId, entry.path, entry.kind === 'directory')
      setCollapsedFolderPaths((current) => {
        const next = new Set(current)
        for (const folderPath of current) {
          if (folderPath === entry.path || folderPath.startsWith(`${entry.path}/`)) {
            next.delete(folderPath)
          }
        }
        return next
      })
      setSelectedFolderPath((current) =>
        current === entry.path || current.startsWith(`${entry.path}/`)
          ? parentPathFor(entry.path)
          : current,
      )
      await reloadEntries(workspaceId)
      setErrorMessage('')
    } catch (error) {
      setErrorMessage(errorText(error))
    }
  }

  async function changeWorkspace(nextWorkspaceId: string) {
    if (nextWorkspaceId === workspaceId) {
      return
    }
    try {
      await flushPendingSave()
      setIsLoading(true)
      setErrorMessage('')
      contentReadyRef.current = false
      setEntries([])
      setActivePath('')
      setActiveContent('')
      setSelectedFolderPath('')
      setCollapsedFolderPaths(new Set())
      setIsRootCollapsed(false)
      cancelEntryDraft()
      setWorkspaceId(nextWorkspaceId)
    } catch (error) {
      setErrorMessage(errorText(error))
    }
  }

  function toggleFolder(folderPath: string) {
    setSelectedFolderPath(folderPath)
    setCollapsedFolderPaths((current) => {
      const next = new Set(current)
      if (next.has(folderPath)) {
        next.delete(folderPath)
      } else {
        next.add(folderPath)
      }
      return next
    })
  }

  function renderEntryDraft(depth: number, kind: 'file' | 'directory') {
    const label =
      entryDraft?.type === 'rename'
        ? `Rename ${entryDraft.entry.path}`
        : kind === 'directory'
          ? 'New folder name'
          : 'New file name'
    const iconLanguage = kind === 'directory' ? 'folder' : languageForPath(draftName)

    return (
      <form
        className="file-row file-draft-row"
        onSubmit={(event) => {
          event.preventDefault()
          void commitEntryDraft()
        }}
        style={{ paddingLeft: `${27 + depth * 12}px` }}
      >
        <span className={`file-icon file-icon-${iconLanguage}`} aria-hidden="true">
          {kind === 'directory'
            ? '▸'
            : iconLanguage === 'javascript'
              ? 'JS'
              : iconLanguage === 'typescript'
                ? 'TS'
                : iconLanguage === 'css'
                  ? '#'
                  : iconLanguage === 'plaintext'
                    ? '·'
                    : 'M'}
        </span>
        <input
          aria-label={label}
          className="file-draft-input"
          onBlur={() => cancelEntryDraft()}
          onChange={(event) => setDraftName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              cancelEntryDraft()
            }
          }}
          placeholder={kind === 'directory' ? 'folder-name' : 'file.js'}
          ref={draftInputRef}
          type="text"
          value={draftName}
        />
      </form>
    )
  }

  return (
    <main className="ide-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="CollabCode home">
          <span className="brand-mark" aria-hidden="true">
            {'</>'}
          </span>
          <span>collabcode</span>
        </a>

        <div className="workspace-name">
          <span className="breadcrumb-muted">Workspace</span>
          <span className="breadcrumb-divider">/</span>
          <select
            aria-label="Select workspace"
            className="workspace-select"
            disabled={!workspaces.length}
            onChange={(event) => void changeWorkspace(event.target.value)}
            value={workspaceId}
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
          <span className="local-badge">SERVER</span>
        </div>

        <div className="topbar-actions">
          <span className="connection-status">
            <span className={`status-dot${isConnected ? ' connected' : ''}`} />
            {isConnected ? 'Server storage' : 'Connecting'}
          </span>
          <button className="share-button" onClick={addWorkspace} type="button">
            New workspace
          </button>
          <button className="avatar" type="button" aria-label="Your profile">
            Y
          </button>
        </div>
      </header>

      <div className="ide-body">
        <aside className="activity-bar" aria-label="Workspace navigation">
          <button className="activity-button selected" type="button" aria-label="Explorer">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3.5 5.5h6l2 2h9v11h-17z" />
              <path d="M3.5 8h17" />
            </svg>
          </button>
          <button className="activity-button" type="button" aria-label="Search" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.8" cy="10.8" r="6.3" />
              <path d="m15.4 15.4 4.1 4.1" />
            </svg>
          </button>
          <div className="activity-spacer" />
          <button className="activity-button" type="button" aria-label="Settings" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="m19.4 15 .1.1 1.1.9-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.7 1l-.2 1.4h-2.2l-.3-1.4a7.8 7.8 0 0 1-1.9 0l-.3 1.4H9.4l-.2-1.4a7.8 7.8 0 0 1-1.7-1l-1.3.5-1.1-1.9 1.1-.9a7.1 7.1 0 0 1-.3-1.9l-1.2-.7.7-2.1 1.4.1a7.6 7.6 0 0 1 1.2-1.5l-.3-1.4 2-1 1 1a7.5 7.5 0 0 1 1.9-.3l.7-1.2 2.1.7-.1 1.4a7.7 7.7 0 0 1 1.5 1.2l1.4-.3 1 2-1 1a7.5 7.5 0 0 1 .3 1.9l1.2.7-.7 2.1-1.4-.1" />
            </svg>
          </button>
        </aside>

        <aside className="file-explorer">
          <div className="explorer-heading">
            <span>EXPLORER</span>
            <button type="button" className="quiet-icon-button" aria-label="More explorer actions" disabled>
              ···
            </button>
          </div>
          <div className="project-heading">
            <button
              aria-expanded={!isRootCollapsed}
              className="project-toggle"
              onClick={() => {
                setSelectedFolderPath('')
                setIsRootCollapsed((current) => !current)
              }}
              title={workspaceName}
              type="button"
            >
              <span className={`chevron${isRootCollapsed ? ' collapsed' : ''}`} aria-hidden="true">
                ⌄
              </span>
              <span>{workspaceName.toUpperCase()}</span>
            </button>
            <button
              aria-label="Create file"
              className="explorer-action"
              disabled={!workspaceId}
              onClick={() => startCreateEntry('new-file')}
              title={selectedFolderPath ? `Create file in ${selectedFolderPath}` : 'Create file'}
              type="button"
            >
              +
            </button>
            <button
              aria-label="Create folder"
              className="explorer-action"
              disabled={!workspaceId}
              onClick={() => startCreateEntry('new-folder')}
              title={
                selectedFolderPath ? `Create folder in ${selectedFolderPath}` : 'Create folder'
              }
              type="button"
            >
              ▱
            </button>
          </div>
          <nav
            className="file-list"
            aria-label="Project files"
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                setSelectedFolderPath('')
              }
            }}
          >
            {!isRootCollapsed &&
              entryDraft &&
              entryDraft.type !== 'rename' &&
              entryDraft.parentPath === '' &&
              renderEntryDraft(0, entryDraft.type === 'new-folder' ? 'directory' : 'file')}
            {visibleEntries.map((entry) => {
              const isDirectory = entry.kind === 'directory'
              const isCollapsed = isDirectory && collapsedFolderPaths.has(entry.path)
              const isRenaming =
                entryDraft?.type === 'rename' && entryDraft.entry.path === entry.path
              const hasChildDraft =
                isDirectory &&
                entryDraft !== null &&
                entryDraft.type !== 'rename' &&
                entryDraft.parentPath === entry.path
              const entryLanguage = languageForPath(entry.path)
              const depth = entry.path.split('/').length - 1
              return (
                <Fragment key={entry.path}>
                  {isRenaming ? (
                    renderEntryDraft(depth, entry.kind)
                  ) : (
                    <div className="file-row">
                      <button
                        aria-expanded={isDirectory ? !isCollapsed : undefined}
                        className={`file-item${
                          entry.path === activePath
                            ? ' active'
                            : isDirectory && entry.path === selectedFolderPath
                              ? ' selected-folder'
                              : ''
                        }`}
                        onClick={() => {
                          if (isDirectory) {
                            toggleFolder(entry.path)
                          } else {
                            setSelectedFolderPath(parentPathFor(entry.path))
                            void openFile(workspaceId, entry.path)
                          }
                        }}
                        style={{ paddingLeft: `${27 + depth * 12}px` }}
                        title={entry.path}
                        type="button"
                      >
                        <span
                          className={`file-icon file-icon-${isDirectory ? 'folder' : entryLanguage}`}
                          aria-hidden="true"
                        >
                          {isDirectory
                            ? isCollapsed
                              ? '▸'
                              : '▾'
                            : entryLanguage === 'javascript'
                              ? 'JS'
                              : entryLanguage === 'typescript'
                                ? 'TS'
                                : entryLanguage === 'css'
                                  ? '#'
                                  : entryLanguage === 'plaintext'
                                    ? '·'
                                    : 'M'}
                        </span>
                        <span className="file-name">{entry.name}</span>
                      </button>
                      <div className="file-row-actions">
                        <button
                          aria-label={`Rename ${entry.path}`}
                          onClick={() => startRenameEntry(entry)}
                          title="Rename or move"
                          type="button"
                        >
                          ↗
                        </button>
                        <button
                          aria-label={`Delete ${entry.path}`}
                          onClick={() => void removeEntry(entry)}
                          title="Delete"
                          type="button"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  )}
                  {hasChildDraft &&
                    renderEntryDraft(
                      depth + 1,
                      entryDraft.type === 'new-folder' ? 'directory' : 'file',
                    )}
                </Fragment>
              )
            })}
          </nav>
          {errorMessage ? (
            <div className="workspace-error" role="alert">
              {errorMessage}
            </div>
          ) : (
            <div className="explorer-note">
              <span className="note-icon" aria-hidden="true">i</span>
              {isLoading ? 'Loading workspace…' : 'Stored on this server. Live collaboration is not enabled yet.'}
            </div>
          )}
        </aside>

        <section className="editor-workspace" aria-label="Code editor">
          <div className="editor-toolbar">
            <div className="editor-tabs" role="tablist" aria-label="Open files">
              {fileEntries.map((file) => (
                <button
                  aria-selected={file.path === activePath}
                  className={`editor-tab${file.path === activePath ? ' active' : ''}`}
                  key={file.path}
                  onClick={() => void openFile(workspaceId, file.path)}
                  role="tab"
                  type="button"
                >
                  <span className={`file-icon file-icon-${languageForPath(file.path)}`} aria-hidden="true">
                    {languageForPath(file.path) === 'javascript'
                      ? 'JS'
                      : languageForPath(file.path) === 'typescript'
                        ? 'TS'
                        : languageForPath(file.path) === 'css'
                          ? '#'
                          : 'M'}
                  </span>
                  {file.name}
                </button>
              ))}
            </div>
            <div className="editor-actions">
              <label className="language-select-label" htmlFor="language-select">
                Language
              </label>
              <select
                id="language-select"
                className="language-select"
                onChange={(event) => setLanguage(event.target.value)}
                value={language}
              >
                {languages.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
              <button
                className="run-button"
                disabled
                title="Code execution is not available in this milestone"
                type="button"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="m5 3.5 7 4.5-7 4.5z" />
                </svg>
                Run
              </button>
            </div>
          </div>

          <div className="editor-breadcrumbs">
            <span>{activeFile?.path ?? 'No file selected'}</span>
            {activeFile && (
              <>
                <span className="breadcrumb-divider">›</span>
                <span>{activeLanguageLabel}</span>
              </>
            )}
          </div>

          <div className="monaco-container">
            {activeFile && isFileReady ? (
              <Editor
                height="100%"
                language={language}
                onChange={(content) => scheduleSave(content ?? '')}
                options={{
                  automaticLayout: true,
                  fontFamily: "'Cascadia Code', Consolas, monospace",
                  fontSize: 14,
                  minimap: { enabled: false },
                  padding: { top: 18, bottom: 18 },
                  scrollBeyondLastLine: false,
                  tabSize: 2,
                  wordWrap: 'on',
                }}
                theme="vs-dark"
                value={activeContent}
              />
            ) : (
              <div className="empty-editor">
                {isLoading || isFileLoading
                  ? 'Loading workspace…'
                  : activeFile
                    ? 'Unable to load this file. Select it to retry.'
                    : 'Create or select a file to start editing.'}
              </div>
            )}
          </div>

          <section className="bottom-panel" aria-label="Output panel">
            <div className="panel-tabs" role="tablist" aria-label="Bottom panel">
              <button
                aria-selected={activePanel === 'output'}
                className={`panel-tab${activePanel === 'output' ? ' active' : ''}`}
                onClick={() => setActivePanel('output')}
                role="tab"
                type="button"
              >
                OUTPUT
              </button>
              <button
                aria-selected={activePanel === 'problems'}
                className={`panel-tab${activePanel === 'problems' ? ' active' : ''}`}
                onClick={() => setActivePanel('problems')}
                role="tab"
                type="button"
              >
                PROBLEMS
                <span className="problem-count">0</span>
              </button>
            </div>
            <div className="panel-content">
              {activePanel === 'output' ? (
                <>
                  <span className="output-prompt" aria-hidden="true">&gt;</span>
                  <p>Run is not connected yet. Code execution is intentionally disabled.</p>
                </>
              ) : (
                <p>No diagnostics are available in this first version.</p>
              )}
            </div>
          </section>

          <footer className="statusbar">
            <div className="statusbar-left">
              <span className="status-item">
                <span className="status-dot" />
                Server workspace
              </span>
              <span className="status-item">
                {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Unsaved' : 'Saved'}
              </span>
            </div>
            <div className="statusbar-right">
              <span>Ln 1, Col 1</span>
              <span>UTF-8</span>
              <span>{activeLanguageLabel}</span>
              <span>Spaces: 2</span>
            </div>
          </footer>
        </section>
      </div>
    </main>
  )
}

export default App
