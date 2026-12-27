import { Editor } from '@monaco-editor/react';
import { languageForPath } from '../lang';

interface MonacoEditorProps {
  path: string;
  value: string;
  onChange: (value: string) => void;
}

export default function MonacoEditor({ path, value, onChange }: MonacoEditorProps) {
  return (
    <Editor
      value={value}
      language={languageForPath(path)}
      theme="vs-dark"
      options={{
        automaticLayout: true,
        fontFamily: "'Cascadia Code', Consolas, monospace",
        fontSize: 14,
        minimap: { enabled: false },
        padding: { top: 12 },
        scrollBeyondLastLine: false,
      }}
      onChange={(v) => onChange(v ?? '')}
    />
  );
}
