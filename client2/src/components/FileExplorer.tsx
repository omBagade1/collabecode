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
  selected: boolean;
  onSelect: (path: string) => void;
  onOpenFile: (path: string) => void;
}

function TreeRow({ node, depth, selected, onSelect, onOpenFile }: TreeRowProps) {
  return (
    <div>
      <div
        className={selected ? 'tree-row selected' : 'tree-row'}
        style={{ paddingLeft: `${depth * 12}px` }}
        onClick={() => {
          onSelect(node.path);
          if (node.type === 'file') {
            onOpenFile(node.path);
          }
        }}
      >
        {node.name}
      </div>
      {node.children?.map((child) => (
        <TreeRow
          key={child.path}
          node={child}
          depth={depth + 1}
          selected={selected}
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
      <div className="file-explorer-actions">
        <button onClick={props.onNewFile}>New File</button>
        <button onClick={props.onNewFolder}>New Folder</button>
        <button onClick={props.onRename} disabled={!props.selectedPath}>
          Rename
        </button>
        <button onClick={props.onDelete} disabled={!props.selectedPath}>
          Delete
        </button>
      </div>
      <div className="tree">
        {props.tree.map((node) => (
          <TreeRow
            key={node.path}
            node={node}
            depth={0}
            selected={node.path === props.selectedPath}
            onSelect={props.onSelect}
            onOpenFile={props.onOpenFile}
          />
        ))}
      </div>
    </div>
  );
}
