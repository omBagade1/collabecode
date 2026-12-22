import { useState } from 'react'
import Editor from '@monaco-editor/react'
import './App.css'

type CodeFile = {
  id: string
  name: string
  language: string
  content: string
}

const initialFiles: CodeFile[] = [
  {
    id: 'main',
    name: 'main.js',
    language: 'javascript',
    content: `const greeting = "Hello, CollabCode!";

function sayHello(name) {
  return \`\${greeting} My name is \${name}.\`;
}

console.log(sayHello("developer"));
`,
  },
  {
    id: 'styles',
    name: 'styles.css',
    language: 'css',
    content: `:root {
  font-family: system-ui, sans-serif;
  color: #e5e7eb;
  background: #111827;
}

body {
  margin: 0;
  min-height: 100vh;
}
`,
  },
  {
    id: 'readme',
    name: 'README.md',
    language: 'markdown',
    content: `# My project

Welcome to your CollabCode workspace.

Edit a file from the explorer to get started.
`,
  },
]

const languages = [
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'json', label: 'JSON' },
  { value: 'markdown', label: 'Markdown' },
]

function App() {
  const [files, setFiles] = useState(initialFiles)
  const [activeFileId, setActiveFileId] = useState(initialFiles[0].id)
  const [activePanel, setActivePanel] = useState<'output' | 'problems'>('output')
  const activeFile = files.find((file) => file.id === activeFileId) ?? files[0]

  function updateActiveFile(update: Partial<CodeFile>) {
    setFiles((currentFiles) =>
      currentFiles.map((file) =>
        file.id === activeFile.id ? { ...file, ...update } : file,
      ),
    )
  }

  return (
    <main className="ide-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="CollabCode home">
          <span className="brand-mark" aria-hidden="true">
            {'</>'}
          </span>
          <span>collabcode</span>
        </a>

        <div className="workspace-name">
          <span className="breadcrumb-muted">Workspace</span>
          <span className="breadcrumb-divider">/</span>
          <span>My project</span>
          <span className="local-badge">LOCAL</span>
        </div>

        <div className="topbar-actions">
          <span className="connection-status">
            <span className="status-dot" />
            Single-user
          </span>
          <button className="share-button" type="button" disabled title="Sharing will be added in a later milestone">
            Share
          </button>
          <button className="avatar" type="button" aria-label="Your profile">
            Y
          </button>
        </div>
      </header>

      <div className="ide-body">
        <aside className="activity-bar" aria-label="Workspace navigation">
          <button className="activity-button selected" type="button" aria-label="Explorer">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3.5 5.5h6l2 2h9v11h-17z" />
              <path d="M3.5 8h17" />
            </svg>
          </button>
          <button className="activity-button" type="button" aria-label="Search" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.8" cy="10.8" r="6.3" />
              <path d="m15.4 15.4 4.1 4.1" />
            </svg>
          </button>
          <div className="activity-spacer" />
          <button className="activity-button" type="button" aria-label="Settings" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="m19.4 15 .1.1 1.1.9-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.7 1l-.2 1.4h-2.2l-.3-1.4a7.8 7.8 0 0 1-1.9 0l-.3 1.4H9.4l-.2-1.4a7.8 7.8 0 0 1-1.7-1l-1.3.5-1.1-1.9 1.1-.9a7.1 7.1 0 0 1-.3-1.9l-1.2-.7.7-2.1 1.4.1a7.6 7.6 0 0 1 1.2-1.5l-.3-1.4 2-1 1 1a7.5 7.5 0 0 1 1.9-.3l.7-1.2 2.1.7-.1 1.4a7.7 7.7 0 0 1 1.5 1.2l1.4-.3 1 2-1 1a7.5 7.5 0 0 1 .3 1.9l1.2.7-.7 2.1-1.4-.1" />
            </svg>
          </button>
        </aside>

        <aside className="file-explorer">
          <div className="explorer-heading">
            <span>EXPLORER</span>
            <button type="button" className="quiet-icon-button" aria-label="More explorer actions" disabled>
              ···
            </button>
          </div>
          <div className="project-heading">
            <span className="chevron">⌄</span>
            <span>MY PROJECT</span>
          </div>
          <nav className="file-list" aria-label="Project files">
            {files.map((file) => (
              <button
                className={`file-item${file.id === activeFile.id ? ' active' : ''}`}
                key={file.id}
                onClick={() => setActiveFileId(file.id)}
                type="button"
              >
                <span className={`file-icon file-icon-${file.language}`} aria-hidden="true">
                  {file.language === 'javascript'
                    ? 'JS'
                    : file.language === 'css'
                      ? '#'
                      : 'M'}
                </span>
                <span>{file.name}</span>
              </button>
            ))}
          </nav>
          <div className="explorer-note">
            <span className="note-icon" aria-hidden="true">i</span>
            Changes stay in this browser session for now.
          </div>
        </aside>

        <section className="editor-workspace" aria-label="Code editor">
          <div className="editor-toolbar">
            <div className="editor-tabs" role="tablist" aria-label="Open files">
              {files.map((file) => (
                <button
                  aria-selected={file.id === activeFile.id}
                  className={`editor-tab${file.id === activeFile.id ? ' active' : ''}`}
                  key={file.id}
                  onClick={() => setActiveFileId(file.id)}
                  role="tab"
                  type="button"
                >
                  <span className={`file-icon file-icon-${file.language}`} aria-hidden="true">
                    {file.language === 'javascript'
                      ? 'JS'
                      : file.language === 'css'
                        ? '#'
                        : 'M'}
                  </span>
                  {file.name}
                </button>
              ))}
            </div>
            <div className="editor-actions">
              <label className="language-select-label" htmlFor="language-select">
                Language
              </label>
              <select
                id="language-select"
                className="language-select"
                onChange={(event) => updateActiveFile({ language: event.target.value })}
                value={activeFile.language}
              >
                {languages.map((language) => (
                  <option key={language.value} value={language.value}>
                    {language.label}
                  </option>
                ))}
              </select>
              <button
                className="run-button"
                disabled
                title="Code execution is not available in this milestone"
                type="button"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="m5 3.5 7 4.5-7 4.5z" />
                </svg>
                Run
              </button>
            </div>
          </div>

          <div className="editor-breadcrumbs">
            <span>{activeFile.name}</span>
            <span className="breadcrumb-divider">›</span>
            <span>{languages.find((language) => language.value === activeFile.language)?.label}</span>
          </div>

          <div className="monaco-container">
            <Editor
              height="100%"
              language={activeFile.language}
              onChange={(content) => updateActiveFile({ content: content ?? '' })}
              options={{
                automaticLayout: true,
                fontFamily: "'Cascadia Code', Consolas, monospace",
                fontSize: 14,
                minimap: { enabled: false },
                padding: { top: 18, bottom: 18 },
                scrollBeyondLastLine: false,
                tabSize: 2,
                wordWrap: 'on',
              }}
              theme="vs-dark"
              value={activeFile.content}
            />
          </div>

          <section className="bottom-panel" aria-label="Output panel">
            <div className="panel-tabs" role="tablist" aria-label="Bottom panel">
              <button
                aria-selected={activePanel === 'output'}
                className={`panel-tab${activePanel === 'output' ? ' active' : ''}`}
                onClick={() => setActivePanel('output')}
                role="tab"
                type="button"
              >
                OUTPUT
              </button>
              <button
                aria-selected={activePanel === 'problems'}
                className={`panel-tab${activePanel === 'problems' ? ' active' : ''}`}
                onClick={() => setActivePanel('problems')}
                role="tab"
                type="button"
              >
                PROBLEMS
                <span className="problem-count">0</span>
              </button>
            </div>
            <div className="panel-content">
              {activePanel === 'output' ? (
                <>
                  <span className="output-prompt" aria-hidden="true">&gt;</span>
                  <p>Run is not connected yet. Code execution is intentionally disabled.</p>
                </>
              ) : (
                <p>No diagnostics are available in this first version.</p>
              )}
            </div>
          </section>

          <footer className="statusbar">
            <div className="statusbar-left">
              <span className="status-item">
                <span className="status-dot" />
                Local workspace
              </span>
              <span className="status-item">main</span>
            </div>
            <div className="statusbar-right">
              <span>Ln 1, Col 1</span>
              <span>UTF-8</span>
              <span>{languages.find((language) => language.value === activeFile.language)?.label}</span>
              <span>Spaces: 2</span>
            </div>
          </footer>
        </section>
      </div>
    </main>
  )
}

export default App
