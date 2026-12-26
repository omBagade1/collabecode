import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';

interface TerminalPanelProps {
  send: (msg: unknown) => void;
  registerTerm: (term: Terminal) => void;
  isExited: boolean;
}

export default function TerminalPanel({ send, registerTerm, isExited }: TerminalPanelProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const term = new Terminal({ cols: 80, rows: 24 });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    fit.fit();
    registerTerm(term);
    term.onData((data) => {
      if (data) {
        send({ type: 'terminal:input', data });
      }
    });
    const observer = new ResizeObserver(() => {
      fit.fit();
      send({ type: 'terminal:resize', cols: term.cols, rows: term.rows });
    });
    observer.observe(container);
    send({ type: 'terminal:start', cols: term.cols, rows: term.rows });
    return () => {
      observer.disconnect();
      term.dispose();
    };
  }, [registerTerm, send]);

  return (
    <div className="terminal-panel">
      <div className="terminal-actions">
        <button
          onClick={() => send({ type: 'terminal:start', cols: 80, rows: 24 })}
        >
          Start
        </button>
        <button onClick={() => send({ type: 'terminal:kill' })}>Kill</button>
      </div>
      <div className="terminal-container" ref={containerRef} />
      {isExited && <div className="terminal-exited">Terminal exited</div>}
    </div>
  );
}

