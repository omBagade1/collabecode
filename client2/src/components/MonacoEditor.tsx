import { useEffect, useState } from 'react';
import { Editor } from '@monaco-editor/react';
import type { editor as Monaco } from 'monaco-editor';
import type { MonacoBinding as MonacoBindingType } from 'y-monaco';
import type { Text } from 'yjs';
import { languageForPath } from '../lang';

interface MonacoEditorProps {
  path: string;
  sharedText: Text | null;
  ready: boolean;
  onError: (message: string) => void;
}

export default function MonacoEditor({
  path,
  sharedText,
  ready,
  onError,
}: MonacoEditorProps) {
  const [editor, setEditor] = useState<Monaco.IStandaloneCodeEditor | null>(null);

  useEffect(() => {
    if (!ready || !sharedText || !editor) {
      return;
    }
    let disposed = false;
    let binding: MonacoBindingType | null = null;
    void import('y-monaco')
      .then(({ MonacoBinding }) => {
        if (disposed) {
          return;
        }
        const model = editor.getModel();
        if (!model) {
          onError('Unable to bind the shared document to Monaco');
          return;
        }
        binding = new MonacoBinding(sharedText, model, new Set([editor]));
      })
      .catch((e: unknown) => {
        onError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      disposed = true;
      binding?.destroy();
    };
  }, [editor, onError, ready, sharedText]);

  if (!ready || !sharedText) {
    return <div className="editor-empty">Joining room...</div>;
  }

  return (
    <Editor
      defaultValue={sharedText.toString()}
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
      onMount={(instance) => setEditor(instance)}
    />
  );
}
