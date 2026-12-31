export type TreeNodeType = 'file' | 'folder';

export interface TreeNode {
  name: string;
  path: string;
  type: TreeNodeType;
  children?: TreeNode[];
}

export type FsEventName = 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';

export interface FsEvent {
  event: FsEventName;
  path: string;
  entryType: 'file' | 'folder';
}

export interface WorkspaceInfo {
  id: string;
}

export interface RoomParticipant {
  id: string;
  name: string;
}

export interface RemoteSelection {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export interface RemoteCursor {
  id: string;
  name: string;
  path: string;
  position: {
    lineNumber: number;
    column: number;
  };
  selection: RemoteSelection | null;
}

export type WsMessage =
  | { type: 'connected'; workspaceId: string }
  | { type: 'fs:events'; events: FsEvent[] }
  | { type: 'presence:update'; participants: RoomParticipant[] }
  | { type: 'collab:cursor'; participantId: string; name: string; path: string; position: { lineNumber: number; column: number } | null; selection: RemoteSelection | null }
  | { type: 'collab:state'; path: string; update: string }
  | { type: 'collab:update'; path: string; update: string }
  | { type: 'collab:saved'; path: string; content: string; version: number }
  | { type: 'collab:error'; error: string }
  | { type: 'terminal:output'; data: string }
  | { type: 'terminal:exit'; exitCode: number }
  | { type: 'error'; error: string };
