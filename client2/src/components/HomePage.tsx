import { useState } from 'react';
import type { WorkspaceInfo } from '../types';

interface HomePageProps {
  workspaces: WorkspaceInfo[];
  error: string | null;
  onCreate: () => void;
  onJoin: (id: string) => void;
}

export default function HomePage({
  workspaces,
  error,
  onCreate,
  onJoin,
}: HomePageProps) {
  const [roomId, setRoomId] = useState('');

  const joinRoom = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const id = roomId.trim();
    if (id) {
      onJoin(id);
    }
  };

  return (
    <div className="app home-app">
      {error && <div className="error">{error}</div>}
      <header className="workspace-bar">
        <div className="app-brand">
          <span className="app-brand-icon">CC</span>
          <span>CollabCode</span>
        </div>
        <span className="home-bar-context">Welcome</span>
      </header>

      <div className="app-main home-main">
        <aside className="file-explorer home-sidebar">
          <div className="explorer-title">START</div>
          <div className="file-explorer-heading">JOIN A ROOM</div>
          <form className="home-join-form" onSubmit={joinRoom}>
            <label htmlFor="room-id">Room ID or invite code</label>
            <div className="home-join-controls">
              <input
                id="room-id"
                autoComplete="off"
                value={roomId}
                onChange={(event) => setRoomId(event.target.value)}
                placeholder="Paste room ID"
              />
              <button type="submit" disabled={!roomId.trim()}>
                Join
              </button>
            </div>
          </form>
          <div className="file-explorer-heading">RECENT ROOMS</div>
          <div className="tree home-room-list">
            {workspaces.length > 0 ? (
              workspaces.map((workspace) => (
                <button
                  className="tree-row home-room"
                  key={workspace.id}
                  onClick={() => onJoin(workspace.id)}
                  title={`Open room ${workspace.id}`}
                >
                  <span className="tree-icon file" aria-hidden="true">#</span>
                  <span className="home-room-id">{workspace.id}</span>
                </button>
              ))
            ) : (
              <p className="home-empty">Rooms you open will appear here.</p>
            )}
          </div>
        </aside>

        <main className="code-workbench home-workbench">
          <div className="editor-toolbar">
            <span>WELCOME</span>
            <span>CollabCode</span>
          </div>
          <section className="home-welcome-area">
            <div className="home-welcome">
              <p className="home-kicker">COLLABORATIVE WORKSPACE</p>
              <h1>Build together.</h1>
              <p className="home-description">
                Open a room to share files and edit code live with your team.
              </p>
              <button className="home-create-button" onClick={onCreate}>
                New room <span aria-hidden="true">→</span>
              </button>
              <div className="home-capabilities" aria-label="Workspace features">
                <span>Live editing</span>
                <span>Shared files</span>
                <span>Room presence</span>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
