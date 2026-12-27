import { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';

interface TerminalPanelProps {
  send: (msg: unknown) => void;
  registerTerm: (term: Terminal) => void;
  canStart: boolean;
  isRunning: boolean;
  onStart: () => void;
  isExited: boolean;
}

export default function TerminalPanel({
  send,
  registerTerm,
  canStart,
  isRunning,
  onStart,
  isExited,
}: TerminalPanelProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const autoStartedRef = useRef(false);
  const commandInputRef = useRef<HTMLInputElement | null>(null);
  const [command, setCommand] = useState('');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const term = new Terminal({
      cols: 80,
      rows: 24,
      fontFamily: "'Cascadia Code', Consolas, monospace",
      fontSize: 13,
      theme: {
        background: '#1e1e1e',
        foreground: '#cccccc',
        cursor: '#aeafad',
        selectionBackground: '#264f78',
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    terminalRef.current = term;
    registerTerm(term);
    term.onData((data) => {
      if (data) {
        send({ type: 'terminal:input', data });
      }
    });
    let disposed = false;
    const fitTerminal = () => {
      if (disposed || container.clientWidth === 0 || container.clientHeight === 0) {
        return;
      }
      fit.fit();
      send({ type: 'terminal:resize', cols: term.cols, rows: term.rows });
    };
    const initialFit = requestAnimationFrame(fitTerminal);
    const observer = new ResizeObserver(() => {
      fitTerminal();
    });
    observer.observe(container);
    return () => {
      disposed = true;
      cancelAnimationFrame(initialFit);
      observer.disconnect();
      terminalRef.current = null;
      term.dispose();
    };
  }, [registerTerm, send]);

  const startTerminal = useCallback(() => {
    const term = terminalRef.current;
    if (!canStart || !term) {
      return;
    }
    autoStartedRef.current = true;
    onStart();
    send({ type: 'terminal:start', cols: term.cols, rows: term.rows });
    term.focus();
  }, [canStart, onStart, send]);

  useEffect(() => {
    if (!canStart) {
      autoStartedRef.current = false;
      return;
    }
    if (!autoStartedRef.current) {
      startTerminal();
    }
  }, [canStart, startTerminal]);

  useEffect(() => {
    if (isRunning) {
      commandInputRef.current?.focus();
    }
  }, [isRunning]);

  return (
    <div className="terminal-panel">
      <div className="terminal-header">
        <span>TERMINAL</span>
        <div className="terminal-actions">
          <button
            onClick={startTerminal}
            disabled={!canStart || isRunning}
            title={!canStart ? 'Select a workspace first' : isRunning ? 'Terminal is running' : 'Start terminal'}
          >
            {isExited ? 'Restart' : 'Start'}
          </button>
          <button
            onClick={() => send({ type: 'terminal:kill' })}
            disabled={!isRunning}
          >
            Kill
          </button>
        </div>
      </div>
      <div
        className="terminal-container"
        ref={containerRef}
        onClick={() => terminalRef.current?.focus()}
      />
      <form
        className="terminal-command-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isRunning || !command.trim()) {
            return;
          }
          send({ type: 'terminal:input', data: `${command}\r` });
          setCommand('');
        }}
      >
        <span aria-hidden="true">&gt;</span>
        <input
          aria-label="Terminal command"
          autoComplete="off"
          disabled={!isRunning}
          onChange={(event) => setCommand(event.target.value)}
          placeholder={
            isRunning
              ? 'Type a command and press Enter'
              : 'Select a workspace to start the terminal'
          }
          ref={commandInputRef}
          spellCheck={false}
          value={command}
        />
      </form>
      {isExited && <div className="terminal-exited">Terminal exited</div>}
    </div>
  );
}

