import { useCallback, useEffect, useRef, useState } from 'react';
import type { Terminal } from '@xterm/xterm';
import { api } from './api';
import type { FsEvent, TreeNode, WsMessage, WorkspaceInfo } from './types';
import WorkspaceBar from './components/WorkspaceBar';
import FileExplorer from './components/FileExplorer';
import MonacoEditor from './components/MonacoEditor';
import TerminalPanel from './components/TerminalPanel';

interface OpenFileState {
  path: string;
  content: string;
}

export default function App() {
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [openFile, setOpenFile] = useState<OpenFileState | null>(null);
  const [editorValue, setEditorValue] = useState('');
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [reloadNotice, setReloadNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [terminalExited, setTerminalExited] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const handlerRef = useRef<(data: WsMessage) => void>(() => {});
  const openFileRef = useRef<OpenFileState | null>(null);
  const editorValueRef = useRef('');
  const activeIdRef = useRef<string | null>(null);
  const terminalRef = useRef<Terminal | null>(null);

  useEffect(() => {
    openFileRef.current = openFile;
  });

  useEffect(() => {
    editorValueRef.current = editorValue;
  });

  useEffect(() => {
    activeIdRef.current = activeId;
  });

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
    try {
      const f = await api.getFileContent(wsId, path);
      setOpenFile(f);
      setEditorValue(f.content);
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const selectWorkspace = (id: string) => {
    setActiveId(id);
    setOpenFile(null);
    setEditorValue('');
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

  const handleFsEvents = (events: FsEvent[]) => {
    const current = openFileRef.current;
    for (const ev of events) {
      if (current && ev.path === current.path) {
        if (ev.event === 'unlink') {
          setOpenFile(null);
          setEditorValue('');
        } else if (ev.event === 'change') {
          if (editorValueRef.current !== current.content) {
            setReloadNotice('File changed on disk (unsaved edits present)');
          } else {
            const wsId = activeIdRef.current;
            if (wsId) {
              api
                .getFileContent(wsId, ev.path)
                .then((f) => {
                  setOpenFile(f);
                  setEditorValue(f.content);
                })
                .catch((e) => showError(e instanceof Error ? e.message : String(e)));
            }
          }
        }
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
        setTerminalExited(true);
        break;
      case 'error':
        showError(data.error);
        break;
    }
  };

  useEffect(() => {
    handlerRef.current = handleWsMessage;
  });

  useEffect(() => {
    if (!activeId) {
      return;
    }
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
      if (ev.code === 1008) {
        showError('Workspace not found');
      }
    };
    return () => {
      ws.close();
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

  const handleSave = useCallback(async () => {
    const f = openFile;
    if (!f || !activeId) {
      return;
    }
    try {
      await api.saveFile(activeId, f.path, editorValue);
      setOpenFile({ ...f, content: editorValue });
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e));
    }
  }, [openFile, editorValue, activeId]);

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

  const handleNewFile = () => {
    const path = window.prompt('Path (e.g., src/index.ts)');
    if (!path || !activeId) {
      return;
    }
    api
      .createEntry(activeId, path, 'file')
      .then(() => {
        void loadTree(activeId);
      })
      .catch((e) => showError(e instanceof Error ? e.message : String(e)));
  };

  const handleNewFolder = () => {
    const path = window.prompt('Path (e.g., src)');
    if (!path || !activeId) {
      return;
    }
    api
      .createEntry(activeId, path, 'folder')
      .then(() => {
        void loadTree(activeId);
      })
      .catch((e) => showError(e instanceof Error ? e.message : String(e)));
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
        const current = openFileRef.current;
        if (current && current.path === selectedPath) {
          setOpenFile({ ...current, path: newPath });
        }
        void loadTree(activeId);
      })
      .catch((e) => showError(e instanceof Error ? e.message : String(e)));
  };

  const handleDelete = () => {
    if (!selectedPath || !activeId) {
      return;
    }
    if (!window.confirm(`Delete ${selectedPath}?`)) {
      return;
    }
    api
      .deleteEntry(activeId, selectedPath)
      .then(() => {
        setSelectedPath(null);
        const current = openFileRef.current;
        if (current && current.path === selectedPath) {
          setOpenFile(null);
          setEditorValue('');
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
    try {
      await api.deleteWorkspace(id);
      const list = await api.listWorkspaces();
      setWorkspaces(list.workspaces);
      if (activeId === id) {
        setActiveId(null);
        setOpenFile(null);
        setEditorValue('');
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
        <div className="editor-panel">
          {reloadNotice && <div className="notice">{reloadNotice}</div>}
          <div className="editor-toolbar">
            <span>{openFile ? openFile.path : 'No file open'}</span>
            <button onClick={() => void handleSave()} disabled={!openFile}>
              Save
            </button>
          </div>
          {openFile ? (
            <MonacoEditor
              key={openFile.path}
              path={openFile.path}
              value={editorValue}
              onChange={setEditorValue}
            />
          ) : (
            <div className="editor-empty">Select a file</div>
          )}
        </div>
      </div>
      <TerminalPanel
        send={sendWs}
        registerTerm={registerTerminal}
        isExited={terminalExited}
      />
    </div>
  );
}
