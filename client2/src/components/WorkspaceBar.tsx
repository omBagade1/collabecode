import { useState } from 'react';
import type { RoomParticipant, WorkspaceInfo } from '../types';

interface WorkspaceBarProps {
  workspaces: WorkspaceInfo[];
  activeId: string | null;
  displayName: string;
  participants: RoomParticipant[];
  inviteCopied: boolean;
  onDisplayNameChange: (name: string) => void;
  onCreate: () => void;
  onJoin: (id: string) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string) => void;
  onCopyInvite: () => void;
}

export default function WorkspaceBar({
  workspaces,
  activeId,
  displayName,
  participants,
  inviteCopied,
  onDisplayNameChange,
  onCreate,
  onJoin,
  onDelete,
  onSelect,
  onCopyInvite,
}: WorkspaceBarProps) {
  const [roomInput, setRoomInput] = useState('');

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
      <div className="room-presence" aria-label="Room participants">
        <input
          aria-label="Your display name"
          className="display-name-input"
          maxLength={32}
          onChange={(event) => onDisplayNameChange(event.target.value)}
          placeholder="Your name"
          value={displayName}
        />
        {activeId &&
          participants.map((participant) => (
            <span className="room-participant" key={participant.id}>
              {participant.name}
            </span>
          ))}
      </div>
      <div className="workspace-actions">
        <input
          value={roomInput}
          onChange={(e) => setRoomInput(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && roomInput.trim()) {
              onJoin(roomInput.trim());
              setRoomInput('');
            }
          }}
          placeholder="Room ID or invite code"
          aria-label="Room ID or invite code"
        />
        <button
          className="primary-button"
          onClick={onCreate}
        >
          New Room
        </button>
        <button
          onClick={() => {
            if (roomInput.trim()) {
              onJoin(roomInput.trim());
              setRoomInput('');
            }
          }}
          disabled={!roomInput.trim()}
        >
          Join
        </button>
        <button onClick={onCopyInvite} disabled={!activeId}>
          {inviteCopied ? 'Copied!' : 'Copy Invite'}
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
