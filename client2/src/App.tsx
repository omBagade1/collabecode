import { useCallback, useEffect, useRef, useState } from 'react';
import type { Terminal } from '@xterm/xterm';
import { api } from './api';
import type { FsEvent, TreeNode, WsMessage, WorkspaceInfo } from './types';
import WorkspaceBar from './components/WorkspaceBar';
import FileExplorer from './components/FileExplorer';
import MonacoEditor from './components/MonacoEditor';
import TerminalPanel from './components/TerminalPanel';

interface EditorTab {
  path: string;
  content: string;
  savedContent: string;
}

function findTreeNode(nodes: TreeNode[], path: string): TreeNode | undefined {
  for (const node of nodes) {
    if (node.path === path) {
      return node;
    }
    const child = node.children && findTreeNode(node.children, path);
    if (child) {
      return child;
    }
  }
  return undefined;
}

function getCreationDirectory(tree: TreeNode[], selectedPath: string | null) {
  if (!selectedPath) {
    return '';
  }

  const selected = findTreeNode(tree, selectedPath);
  if (!selected) {
    return '';
  }
  if (selected.type === 'folder') {
    return selected.path;
  }

  const separator = selected.path.lastIndexOf('/');
  return separator === -1 ? '' : selected.path.slice(0, separator);
}

export default function App() {
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [openFiles, setOpenFiles] = useState<EditorTab[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [reloadNotice, setReloadNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [terminalExited, setTerminalExited] = useState(false);
  const [terminalRunning, setTerminalRunning] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const handlerRef = useRef<(data: WsMessage) => void>(() => {});
  const activeIdRef = useRef<string | null>(null);
  const terminalRef = useRef<Terminal | null>(null);

  useEffect(() => {
    activeIdRef.current = activeId;
  });

  const activeFile = openFiles.find((file) => file.path === activeFilePath) ?? null;

  const showError = (message: string) => {
    setError(message);
  };

  const loadTree = useCallback(async (wsId: string) => {
    try {
      const res = await api.getFileTree(wsId);
      setTree(res.tree);
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const openFileByPath = useCallback(async (path: string) => {
    const wsId = activeIdRef.current;
    if (!wsId) {
      return;
    }
    if (openFiles.some((file) => file.path === path)) {
      setActiveFilePath(path);
      return;
    }
    try {
      const f = await api.getFileContent(wsId, path);
      if (activeIdRef.current !== wsId) {
        return;
      }
      setOpenFiles((files) =>
        files.some((file) => file.path === f.path)
          ? files
          : [...files, { ...f, savedContent: f.content }]
      );
      setActiveFilePath(f.path);
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  }, [openFiles]);

  const selectWorkspace = (id: string) => {
    if (id === activeId) {
      return;
    }
    if (
      openFiles.some((file) => file.content !== file.savedContent) &&
      !window.confirm('Discard unsaved changes before switching workspaces?')
    ) {
      return;
    }
    setActiveId(id);
    setOpenFiles([]);
    setActiveFilePath(null);
    setSelectedPath(null);
    setReloadNotice(null);
    void loadTree(id);
  };

  useEffect(() => {
    api
      .listWorkspaces()
      .then((res) => setWorkspaces(res.workspaces))
      .catch((e) => showError(e instanceof Error ? e.message : String(e)));
  }, []);

  const closeTab = (path: string, confirmUnsaved = true) => {
    const current = openFiles.find((file) => file.path === path);
    if (
      confirmUnsaved &&
      current &&
      current.content !== current.savedContent &&
      !window.confirm(`Discard unsaved changes to ${path}?`)
    ) {
      return;
    }

    const index = openFiles.findIndex((file) => file.path === path);
    const nextFiles = openFiles.filter((file) => file.path !== path);
    setOpenFiles(nextFiles);
    if (activeFilePath === path) {
      setActiveFilePath(nextFiles[Math.min(index, nextFiles.length - 1)]?.path ?? null);
    }
  };

  const handleFsEvents = (events: FsEvent[]) => {
    const deletedCleanFiles = new Set<string>();
    for (const ev of events) {
      const current = openFiles.find((file) => file.path === ev.path);
      if (current && ev.event === 'unlink') {
        if (current.content !== current.savedContent) {
          setReloadNotice(`File deleted on disk; unsaved changes to ${ev.path} remain open`);
        } else {
          deletedCleanFiles.add(ev.path);
        }
      } else if (current && ev.event === 'change') {
        if (current.content !== current.savedContent) {
          setReloadNotice('File changed on disk (unsaved edits present)');
        } else {
          const wsId = activeIdRef.current;
          if (wsId) {
            api
              .getFileContent(wsId, ev.path)
              .then((f) => {
                setOpenFiles((files) =>
                  files.map((file) =>
                    file.path === f.path
                      ? { ...file, content: f.content, savedContent: f.content }
                      : file
                  )
                );
              })
              .catch((e) => showError(e instanceof Error ? e.message : String(e)));
          }
        }
      }
    }
    if (deletedCleanFiles.size > 0) {
      const nextFiles = openFiles.filter((file) => !deletedCleanFiles.has(file.path));
      setOpenFiles(nextFiles);
      if (activeFilePath && deletedCleanFiles.has(activeFilePath)) {
        const index = openFiles.findIndex((file) => file.path === activeFilePath);
        setActiveFilePath(nextFiles[Math.min(index, nextFiles.length - 1)]?.path ?? null);
      }
    }
    const wsId = activeIdRef.current;
    if (wsId) {
      void loadTree(wsId);
    }
  };

  const handleWsMessage = (data: WsMessage) => {
    switch (data.type) {
      case 'connected':
        setWsConnected(true);
        if (activeIdRef.current) {
          void loadTree(activeIdRef.current);
        }
        break;
      case 'fs:events':
        handleFsEvents(data.events);
        break;
      case 'terminal:output':
        terminalRef.current?.write(data.data);
        break;
      case 'terminal:exit':
        setTerminalRunning(false);
        setTerminalExited(true);
        terminalRef.current?.writeln(
          `\r\n[Process exited with code ${data.exitCode}]`
        );
        break;
      case 'error':
        setTerminalRunning(false);
        terminalRef.current?.writeln(
          `\r\n\x1b[31m[Terminal error]\x1b[0m ${data.error}`
        );
        showError(data.error);
        break;
    }
  };

  useEffect(() => {
    handlerRef.current = handleWsMessage;
  });

  useEffect(() => {
    if (!activeId) {
      setWsConnected(false);
      setTerminalRunning(false);
      return;
    }
    setWsConnected(false);
    setTerminalRunning(false);
    const ws = new WebSocket(
      `ws://localhost:3000?workspaceId=${encodeURIComponent(activeId)}`
    );
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string) as WsMessage;
        handlerRef.current(data);
      } catch {
        // ignore malformed messages
      }
    };
    ws.onclose = (ev) => {
      setWsConnected(false);
      setTerminalRunning(false);
      if (ev.code === 1008) {
        showError('Workspace not found');
      }
    };
    return () => {
      ws.close();
      setWsConnected(false);
      setTerminalRunning(false);
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
    };
  }, [activeId]);

  const sendWs = useCallback((msg: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const registerTerminal = useCallback((term: Terminal) => {
    terminalRef.current = term;
  }, []);

  const handleTerminalStart = useCallback(() => {
    setTerminalRunning(true);
    setTerminalExited(false);
  }, []);

  const handleSave = useCallback(async () => {
    if (!activeFile || !activeId) {
      return;
    }
    const contentToSave = activeFile.content;
    try {
      await api.saveFile(activeId, activeFile.path, contentToSave);
      setOpenFiles((files) =>
        files.map((file) =>
          file.path === activeFile.path
            ? { ...file, savedContent: contentToSave }
            : file
        )
      );
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  }, [activeFile, activeId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSave]);

  const handleNewFile = async () => {
    const directory = getCreationDirectory(tree, selectedPath);
    const path = window.prompt(
      `File name or relative path (inside ${directory || 'workspace root'})`
    );
    if (!path || !activeId) {
      return;
    }
    try {
      const entryPath = directory ? `${directory}/${path}` : path;
      const entry = await api.createEntry(activeId, entryPath, 'file');
      setSelectedPath(entry.path);
      await loadTree(activeId);
      const file = await api.getFileContent(activeId, entry.path);
      setOpenFiles((files) =>
        files.some((openFile) => openFile.path === file.path)
          ? files
          : [...files, { ...file, savedContent: file.content }]
      );
      setActiveFilePath(file.path);
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleNewFolder = async () => {
    const directory = getCreationDirectory(tree, selectedPath);
    const path = window.prompt(
      `Folder name or relative path (inside ${directory || 'workspace root'})`
    );
    if (!path || !activeId) {
      return;
    }
    try {
      const entryPath = directory ? `${directory}/${path}` : path;
      const entry = await api.createEntry(activeId, entryPath, 'folder');
      setSelectedPath(entry.path);
      await loadTree(activeId);
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleRename = () => {
    if (!selectedPath || !activeId) {
      return;
    }
    const newPath = window.prompt('New path', selectedPath);
    if (!newPath || newPath === selectedPath) {
      return;
    }
    api
      .renameEntry(activeId, selectedPath, newPath)
      .then(() => {
        setSelectedPath(newPath);
        setOpenFiles((files) =>
          files.map((file) =>
            file.path === selectedPath || file.path.startsWith(`${selectedPath}/`)
              ? { ...file, path: `${newPath}${file.path.slice(selectedPath.length)}` }
              : file
          )
        );
        setActiveFilePath((path) =>
          path === selectedPath || path?.startsWith(`${selectedPath}/`)
            ? `${newPath}${path.slice(selectedPath.length)}`
            : path
        );
        void loadTree(activeId);
      })
      .catch((e) => showError(e instanceof Error ? e.message : String(e)));
  };

  const handleDelete = () => {
    if (!selectedPath || !activeId) {
      return;
    }
    const isInDeletedEntry = (path: string) =>
      path === selectedPath || path.startsWith(`${selectedPath}/`);
    const removedFiles = openFiles.filter((file) => isInDeletedEntry(file.path));
    const hasUnsavedChanges = removedFiles.some(
      (file) => file.content !== file.savedContent
    );
    const message = hasUnsavedChanges
      ? `Delete ${selectedPath} and discard unsaved changes in its open files?`
      : `Delete ${selectedPath}?`;
    if (!window.confirm(message)) {
      return;
    }
    api
      .deleteEntry(activeId, selectedPath)
      .then(() => {
        setSelectedPath(null);
        const nextFiles = openFiles.filter((file) => !isInDeletedEntry(file.path));
        setOpenFiles(nextFiles);
        if (activeFilePath && isInDeletedEntry(activeFilePath)) {
          setActiveFilePath(nextFiles[nextFiles.length - 1]?.path ?? null);
        }
        void loadTree(activeId);
      })
      .catch((e) => showError(e instanceof Error ? e.message : String(e)));
  };

  const handleCreateWorkspace = async (id?: string) => {
    try {
      await api.createWorkspace(id);
      const list = await api.listWorkspaces();
      setWorkspaces(list.workspaces);
      if (id) {
        selectWorkspace(id);
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDeleteWorkspace = async (id: string) => {
    if (
      id === activeId &&
      openFiles.some((file) => file.content !== file.savedContent) &&
      !window.confirm('Delete this workspace and discard its unsaved changes?')
    ) {
      return;
    }
    try {
      await api.deleteWorkspace(id);
      const list = await api.listWorkspaces();
      setWorkspaces(list.workspaces);
      if (activeId === id) {
        setActiveId(null);
        setOpenFiles([]);
        setActiveFilePath(null);
        setSelectedPath(null);
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="app">
      {error && <div className="error">{error}</div>}
      <WorkspaceBar
        workspaces={workspaces}
        activeId={activeId}
        onCreate={handleCreateWorkspace}
        onDelete={handleDeleteWorkspace}
        onSelect={selectWorkspace}
      />
      <div className="app-main">
        <FileExplorer
          tree={tree}
          selectedPath={selectedPath}
          onSelect={setSelectedPath}
          onOpenFile={(path) => {
            void openFileByPath(path);
          }}
          onNewFile={handleNewFile}
          onNewFolder={handleNewFolder}
          onRename={handleRename}
          onDelete={handleDelete}
        />
        <div className="code-workbench">
          <div className="editor-panel">
            {reloadNotice && <div className="notice">{reloadNotice}</div>}
            <div className="editor-tabs" role="tablist" aria-label="Open files">
              {openFiles.map((file) => (
                <div
                  key={file.path}
                  className={
                    file.path === activeFilePath ? 'editor-tab active' : 'editor-tab'
                  }
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={file.path === activeFilePath}
                    title={file.path}
                    onClick={() => setActiveFilePath(file.path)}
                  >
                    {file.path.split('/').pop()}
                    {file.content !== file.savedContent ? ' •' : ''}
                  </button>
                  <button
                    type="button"
                    className="editor-tab-close"
                    aria-label={`Close ${file.path}`}
                    onClick={() => closeTab(file.path)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <div className="editor-toolbar">
              <span>{activeFile ? activeFile.path : 'No file open'}</span>
              <button onClick={() => void handleSave()} disabled={!activeFile}>
                Save
              </button>
            </div>
            {activeFile ? (
              <MonacoEditor
                key={activeFile.path}
                path={activeFile.path}
                value={activeFile.content}
                onChange={(content) =>
                  setOpenFiles((files) =>
                    files.map((file) =>
                      file.path === activeFile.path ? { ...file, content } : file
                    )
                  )
                }
              />
            ) : (
              <div className="editor-empty">Select a file</div>
            )}
          </div>
          <TerminalPanel
            send={sendWs}
            registerTerm={registerTerminal}
            canStart={wsConnected}
            isRunning={terminalRunning}
            onStart={handleTerminalStart}
            isExited={terminalExited}
          />
        </div>
      </div>
    </div>
  );
}
