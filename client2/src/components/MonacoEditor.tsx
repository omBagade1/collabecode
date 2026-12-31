import { useEffect, useRef, useState } from 'react';
import { Editor } from '@monaco-editor/react';
import type { editor as Monaco } from 'monaco-editor';
import type { MonacoBinding as MonacoBindingType } from 'y-monaco';
import type { Text } from 'yjs';
import { languageForPath } from '../lang';
import type { RemoteCursor, RemoteSelection } from '../types';

interface MonacoEditorProps {
  path: string;
  sharedText: Text | null;
  ready: boolean;
  onError: (message: string) => void;
  remoteCursors: RemoteCursor[];
  onCursorChange: (
    position: { lineNumber: number; column: number },
    selection: RemoteSelection | null
  ) => void;
}

export default function MonacoEditor({
  path,
  sharedText,
  ready,
  onError,
  remoteCursors,
  onCursorChange,
}: MonacoEditorProps) {
  const [editor, setEditor] = useState<Monaco.IStandaloneCodeEditor | null>(null);
  const decorationIds = useRef<string[]>([]);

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

  useEffect(() => {
    if (!editor) {
      return;
    }
    const decorations = remoteCursors.map((remote) => {
      const selection = remote.selection;
      if (selection) {
        return {
          range: selection,
          options: {
            className: 'remote-selection',
            afterContentClassName: 'remote-cursor-label',
            after: { content: ` ${remote.name}` },
            stickiness: 1,
          },
        };
      }
      return {
        range: {
          startLineNumber: remote.position.lineNumber,
          startColumn: remote.position.column,
          endLineNumber: remote.position.lineNumber,
          endColumn: remote.position.column,
        },
        options: {
          className: 'remote-cursor',
          afterContentClassName: 'remote-cursor-label',
          after: { content: ` ${remote.name}` },
        },
      };
    });

    decorationIds.current = editor.deltaDecorations(
      decorationIds.current,
      decorations
    );
    return () => {
      decorationIds.current = editor.deltaDecorations(
        decorationIds.current,
        []
      );
    };
  }, [editor, remoteCursors]);

  useEffect(() => {
    if (!editor) {
      return;
    }
    const subscription = editor.onDidChangeCursorSelection((event) => {
      const position = event.selection.getPosition();
      const selection = event.selection.isEmpty()
        ? null
        : {
            startLineNumber: event.selection.startLineNumber,
            startColumn: event.selection.startColumn,
            endLineNumber: event.selection.endLineNumber,
            endColumn: event.selection.endColumn,
          };
      onCursorChange(
        { lineNumber: position.lineNumber, column: position.column },
        selection
      );
    });
    return () => subscription.dispose();
  }, [editor, onCursorChange]);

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
