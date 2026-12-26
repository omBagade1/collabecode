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
      onChange={(v) => onChange(v ?? '')}
    />
  );
}
