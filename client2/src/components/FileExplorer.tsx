import type { TreeNode } from '../types';

interface FileExplorerProps {
  tree: TreeNode[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
  onOpenFile: (path: string) => void;
  onNewFile: () => void;
  onNewFolder: () => void;
  onRename: () => void;
  onDelete: () => void;
}

interface TreeRowProps {
  node: TreeNode;
  depth: number;
  selectedPath: string | null;
  onSelect: (path: string) => void;
  onOpenFile: (path: string) => void;
}

function TreeRow({ node, depth, selectedPath, onSelect, onOpenFile }: TreeRowProps) {
  return (
    <div>
      <div
        className={node.path === selectedPath ? 'tree-row selected' : 'tree-row'}
        style={{ paddingLeft: `${depth * 12}px` }}
        onClick={() => {
          onSelect(node.path);
          if (node.type === 'file') {
            onOpenFile(node.path);
          }
        }}
      >
        <span className={`tree-icon ${node.type}`} aria-hidden="true">
          {node.type === 'folder' ? '▾' : '·'}
        </span>
        {node.name}
      </div>
      {node.children?.map((child) => (
        <TreeRow
          key={child.path}
          node={child}
          depth={depth + 1}
          selectedPath={selectedPath}
          onSelect={onSelect}
          onOpenFile={onOpenFile}
        />
      ))}
    </div>
  );
}

export default function FileExplorer(props: FileExplorerProps) {
  return (
    <div className="file-explorer">
      <div className="explorer-title">EXPLORER</div>
      <div className="file-explorer-heading">WORKSPACE FILES</div>
      <div className="file-explorer-actions">
        <button onClick={props.onNewFile} title="New File">
          + File
        </button>
        <button onClick={props.onNewFolder} title="New Folder">
          + Folder
        </button>
        <button onClick={props.onRename} disabled={!props.selectedPath} title="Rename">
          Rename
        </button>
        <button onClick={props.onDelete} disabled={!props.selectedPath} title="Delete">
          Delete
        </button>
      </div>
      <div className="tree">
        {props.tree.map((node) => (
          <TreeRow
            key={node.path}
            node={node}
            depth={0}
            selectedPath={props.selectedPath}
            onSelect={props.onSelect}
            onOpenFile={props.onOpenFile}
          />
        ))}
      </div>
    </div>
  );
}
