import { useCallback, useEffect, useRef, useState } from 'react';
import type { Terminal } from '@xterm/xterm';
import * as Y from 'yjs';
import { api } from './api';
import type {
  FsEvent,
  RoomParticipant,
  RemoteCursor,
  RemoteSelection,
  TreeNode,
  WsMessage,
  WorkspaceInfo,
} from './types';
import WorkspaceBar from './components/WorkspaceBar';
import FileExplorer from './components/FileExplorer';
import HomePage from './components/HomePage';
import MonacoEditor from './components/MonacoEditor';
import TerminalPanel from './components/TerminalPanel';

interface EditorTab {
  path: string;
  content: string;
  savedContent: string;
}

const RECENT_ROOMS_KEY = 'collabcode.recentRooms';
const DISPLAY_NAME_KEY = 'collabcode.displayName';
const REMOTE_ORIGIN = {};

function encodeBase64(value: Uint8Array) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < value.length; offset += chunkSize) {
    binary += String.fromCharCode(...value.subarray(offset, offset + chunkSize));
  }
  return window.btoa(binary);
}

function decodeBase64(value: string) {
  const binary = window.atob(value);
  const update = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    update[index] = binary.charCodeAt(index);
  }
  return update;
}

function getRecentRooms(): WorkspaceInfo[] {
  return (window.localStorage.getItem(RECENT_ROOMS_KEY) ?? '')
    .split(',')
    .filter(Boolean)
    .map((id) => ({ id }));
}

function rememberRoom(id: string): WorkspaceInfo[] {
  const rooms = [
    { id },
    ...getRecentRooms().filter((workspace) => workspace.id !== id),
  ].slice(0, 10);
  window.localStorage.setItem(
    RECENT_ROOMS_KEY,
    rooms.map((workspace) => workspace.id).join(',')
  );
  return rooms;
}

function getDisplayName() {
  const storedName = window.sessionStorage.getItem(DISPLAY_NAME_KEY);
  if (storedName) {
    return storedName;
  }
  const name = `Guest-${window.crypto.randomUUID().slice(0, 4)}`;
  window.sessionStorage.setItem(DISPLAY_NAME_KEY, name);
  return name;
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
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>(getRecentRooms);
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
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [remoteCursors, setRemoteCursors] = useState<RemoteCursor[]>([]);
  const [displayName, setDisplayName] = useState(
    getDisplayName
  );
  const [collabReady, setCollabReady] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const handlerRef = useRef<(data: WsMessage) => void>(() => {});
  const activeIdRef = useRef<string | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const collabDocRef = useRef<{
    workspaceId: string;
    path: string;
    doc: Y.Doc;
  } | null>(null);

  useEffect(() => {
    activeIdRef.current = activeId;
  });

  const activeFile = openFiles.find((file) => file.path === activeFilePath) ?? null;

  const showError = useCallback((message: string) => {
    setError(message);
  }, []);

  const sendWs = useCallback((msg: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const loadTree = useCallback(async (wsId: string) => {
    try {
      const res = await api.getFileTree(wsId);
      setTree(res.tree);
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  }, [showError]);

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
  }, [openFiles, showError]);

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
    setParticipants([]);
    setRemoteCursors([]);
    const url = new URL(window.location.href);
    url.searchParams.set('room', id);
    window.history.replaceState(null, '', url);
    void loadTree(id);
  };

  useEffect(() => {
    const roomId = new URLSearchParams(window.location.search).get('room');
    if (!roomId) {
      return;
    }
    api
      .getWorkspace(roomId)
      .then(() => {
        setWorkspaces(rememberRoom(roomId));
        selectWorkspace(roomId);
      })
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
        if (collabDocRef.current?.path === ev.path) {
          continue;
        }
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
        sendWs({
          type: 'presence:join',
          name: displayName.trim().slice(0, 32) || 'Guest',
        });
        if (activeIdRef.current) {
          void loadTree(activeIdRef.current);
        }
        break;
      case 'fs:events':
        handleFsEvents(data.events);
        break;
      case 'presence:update':
        setParticipants(data.participants);
        break;
      case 'collab:cursor':
        setRemoteCursors((cursors) => {
          const next = cursors.filter((cursor) => cursor.id !== data.participantId);
          if (!data.position) {
            return next;
          }
          return [
            ...next,
            {
              id: data.participantId,
              name: data.name,
              path: data.path,
              position: data.position,
              selection: data.selection,
            },
          ];
        });
        break;
      case 'collab:state':
      case 'collab:update': {
        const activeDoc = collabDocRef.current;
        if (activeDoc?.path !== data.path) {
          break;
        }
        try {
          Y.applyUpdate(activeDoc.doc, decodeBase64(data.update), REMOTE_ORIGIN);
          setCollabReady(true);
        } catch (e) {
          showError(e instanceof Error ? e.message : String(e));
        }
        break;
      }
      case 'collab:saved':
        setOpenFiles((files) =>
          files.map((file) =>
            file.path === data.path
              ? { ...file, savedContent: data.content }
              : file
          )
        );
        break;
      case 'collab:error':
        showError(data.error);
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
    const url = new URL('/ws', window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('workspaceId', activeId);
    const ws = new WebSocket(url);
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
      setParticipants([]);
      setRemoteCursors([]);
      setCollabReady(false);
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

  useEffect(() => {
    if (!activeId || !activeFilePath || !wsConnected) {
      setCollabReady(false);
      return;
    }

    const doc = new Y.Doc();
    const text = doc.getText('content');
    const currentDoc = { workspaceId: activeId, path: activeFilePath, doc };
    collabDocRef.current = currentDoc;
    setCollabReady(false);

    const handleUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin !== REMOTE_ORIGIN) {
        sendWs({
          type: 'collab:update',
          path: activeFilePath,
          update: encodeBase64(update),
        });
      }
    };
    const handleTextChange = () => {
      const content = text.toString();
      setOpenFiles((files) =>
        files.map((file) =>
          file.path === activeFilePath ? { ...file, content } : file
        )
      );
    };

    doc.on('update', handleUpdate);
    text.observe(handleTextChange);
    sendWs({ type: 'collab:join', path: activeFilePath });

    return () => {
      sendWs({ type: 'collab:leave', path: activeFilePath });
      doc.off('update', handleUpdate);
      text.unobserve(handleTextChange);
      if (collabDocRef.current === currentDoc) {
        collabDocRef.current = null;
      }
      doc.destroy();
    };
  }, [activeId, activeFilePath, wsConnected, sendWs]);

  const handleDisplayNameChange = (name: string) => {
    setDisplayName(name);
    window.sessionStorage.setItem(DISPLAY_NAME_KEY, name);
    if (wsConnected && name.trim() && name.trim().length <= 32) {
      sendWs({ type: 'presence:join', name: name.trim() });
    }
  };

  const handleCursorChange = useCallback(
    (position: { lineNumber: number; column: number }, selection: RemoteSelection | null) => {
      if (!activeFilePath || !wsConnected) {
        return;
      }
      sendWs({
        type: 'collab:cursor',
        path: activeFilePath,
        position,
        selection,
      });
    },
    [activeFilePath, sendWs, wsConnected]
  );

  const registerTerminal = useCallback((term: Terminal) => {
    terminalRef.current = term;
  }, []);

  const handleTerminalStart = useCallback(() => {
    setTerminalRunning(true);
    setTerminalExited(false);
  }, []);

  const handleSave = useCallback(async () => {
    if (!activeFile || !activeId || !wsConnected) {
      return;
    }
    sendWs({ type: 'collab:save', path: activeFile.path });
  }, [activeFile, activeId, sendWs, wsConnected]);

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
      await openFileByPath(entry.path);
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

  const handleCreateWorkspace = async () => {
    setError(null);
    try {
      const { id } = await api.createWorkspace();
      setWorkspaces(rememberRoom(id));
      selectWorkspace(id);
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleJoinWorkspace = async (id: string) => {
    setError(null);
    try {
      await api.getWorkspace(id);
      setWorkspaces(rememberRoom(id));
      selectWorkspace(id);
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCopyInvite = useCallback(async () => {
    if (!activeId) {
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('room', activeId);
    try {
      await navigator.clipboard.writeText(url.toString());
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 1500);
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  }, [activeId]);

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
      const rooms = getRecentRooms().filter((workspace) => workspace.id !== id);
      window.localStorage.setItem(
        RECENT_ROOMS_KEY,
        rooms.map((workspace) => workspace.id).join(',')
      );
      setWorkspaces(rooms);
      if (activeId === id) {
        setActiveId(null);
        const url = new URL(window.location.href);
        url.searchParams.delete('room');
        window.history.replaceState(null, '', url);
        setOpenFiles([]);
        setActiveFilePath(null);
        setSelectedPath(null);
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  };

  if (!activeId) {
    return (
      <HomePage
        workspaces={workspaces}
        error={error}
        onCreate={() => void handleCreateWorkspace()}
        onJoin={(id) => void handleJoinWorkspace(id)}
      />
    );
  }

  return (
    <div className="app">
      {error && <div className="error">{error}</div>}
      <WorkspaceBar
        workspaces={workspaces}
        activeId={activeId}
        displayName={displayName}
        participants={participants}
        onDisplayNameChange={handleDisplayNameChange}
        inviteCopied={inviteCopied}
        onCreate={handleCreateWorkspace}
        onJoin={(id) => void handleJoinWorkspace(id)}
        onDelete={handleDeleteWorkspace}
        onSelect={selectWorkspace}
        onCopyInvite={() => void handleCopyInvite()}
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
              <button
                onClick={() => void handleSave()}
                disabled={!activeFile || !wsConnected}
              >
                Save
              </button>
            </div>
            {activeFile ? (
              <MonacoEditor
                key={activeFile.path}
                path={activeFile.path}
                sharedText={
                  collabDocRef.current?.path === activeFile.path
                    ? collabDocRef.current.doc.getText('content')
                    : null
                }
                ready={collabReady}
                onError={showError}
                remoteCursors={remoteCursors.filter(
                  (cursor) => cursor.path === activeFile.path
                )}
                onCursorChange={handleCursorChange}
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
