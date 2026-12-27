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
      <div className="app-brand">
        <span className="app-brand-icon">CC</span>
        <span>CollabCode</span>
      </div>
      <div className="workspace-list" aria-label="Workspaces">
        {workspaces.map((ws) => (
          <button
            key={ws.id}
            type="button"
            title={ws.id}
            className={ws.id === activeId ? 'workspace active' : 'workspace'}
            onClick={() => onSelect(ws.id)}
          >
            {ws.id}
          </button>
        ))}
      </div>
      <div className="workspace-actions">
        <input
          value={idInput}
          onChange={(e) => setIdInput(e.target.value)}
          placeholder="Workspace ID"
          aria-label="Workspace ID"
        />
        <button
          className="primary-button"
          onClick={() => {
            onCreate(idInput.trim() || undefined);
            setIdInput('');
          }}
        >
          New Workspace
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
    </div>
  );
}
