import { useState } from 'react';
import type { WorkspaceInfo } from '../types';

interface WorkspaceBarProps {
  workspaces: WorkspaceInfo[];
  activeId: string | null;
  onCreate: (id?: string) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string) => void;
}

export default function WorkspaceBar({
  workspaces,
  activeId,
  onCreate,
  onDelete,
  onSelect,
}: WorkspaceBarProps) {
  const [idInput, setIdInput] = useState('');

  return (
    <div className="workspace-bar">
      <div className="workspace-list">
        {workspaces.map((ws) => (
          <span
            key={ws.id}
            className={ws.id === activeId ? 'workspace active' : 'workspace'}
            onClick={() => onSelect(ws.id)}
          >
            {ws.id}
          </span>
        ))}
      </div>
      <input
        value={idInput}
        onChange={(e) => setIdInput(e.target.value)}
        placeholder="optional id"
      />
      <button
        onClick={() => {
          onCreate(idInput.trim() || undefined);
          setIdInput('');
        }}
      >
        Create
      </button>
      <button
        onClick={() => {
          if (activeId && window.confirm(`Delete workspace ${activeId}?`)) {
            onDelete(activeId);
          }
        }}
        disabled={!activeId}
      >
        Delete
      </button>
    </div>
  );
}
