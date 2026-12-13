// Small shared pieces: page header, chips, notices, icons.
import type { ReactNode } from 'react';
import { href } from './lib/router';

export function Page(props: { title: string; kicker?: string; back?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <main className="page">
      <header className="page-head">
        {props.back && (
          <a className="round" href={href(props.back)} aria-label="Back">
            <Icon name="back" />
          </a>
        )}
        <div className="page-title">
          {props.kicker && <span className="kicker">{props.kicker}</span>}
          <h1>{props.title}</h1>
        </div>
        {props.action}
      </header>
      {props.children}
    </main>
  );
}

export function Chip(props: { on: boolean; onClick: () => void; children: ReactNode; label?: string }) {
  return (
    <button type="button" className={'chip' + (props.on ? ' on' : '')} aria-pressed={props.on} aria-label={props.label} onClick={props.onClick}>
      {props.children}
    </button>
  );
}

export function Notice(props: { kind?: 'error' | 'ok' | 'info'; children: ReactNode }) {
  if (!props.children) return null;
  return (
    <p className={'notice ' + (props.kind ?? 'info')} role={props.kind === 'error' ? 'alert' : 'status'}>
      {props.children}
    </p>
  );
}

export function Loading() {
  return <p className="muted">Loading…</p>;
}

const paths: Record<string, ReactNode> = {
  back: <path d="M15 18l-6-6 6-6" />,
  receipt: (
    <>
      <path d="M6 2h12v20l-3-2-3 2-3-2-3 2z" />
      <path d="M9 7h6M9 11h6" />
    </>
  ),
  cup: (
    <>
      <path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" />
      <path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 2v3M12 2v3" />
    </>
  ),
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  book: (
    <>
      <path d="M4 4h10a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z" />
      <path d="M8 8h6M8 12h6" />
    </>
  ),
  shelf: <path d="M3 5h18M3 12h18M3 19h18M6 5v-0M7 9V5M11 9V5M15 12v-3M7 19v-4M17 19v-4" />,
  person: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M18 13.5a7 7 0 0 1 4 6.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  up: <path d="M6 15l6-6 6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
};

export function Icon({ name, size = 20 }: { name: keyof typeof paths | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
