'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ConnectError } from '@connectrpc/connect';

export const errorMessage = (reason: unknown) => ConnectError.from(reason).rawMessage;

export function useRemote<T>(load: (signal: AbortSignal) => Promise<T>, options?: { pollIntervalMs?: number }) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const pollIntervalMs = options?.pollIntervalMs;
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined); setError('');
    load(controller.signal).then(value => {
      if (!controller.signal.aborted) setData(value);
    }).catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)); });
    let inFlight = false;
    const timer = pollIntervalMs
      ? setInterval(() => {
          if (inFlight) return;
          inFlight = true;
          load(controller.signal).then(value => {
            if (!controller.signal.aborted) { setData(value); setError(''); }
          }).catch(reason => {
            if (!controller.signal.aborted) setError(errorMessage(reason));
          }).finally(() => { inFlight = false; });
        }, pollIntervalMs)
      : undefined;
    return () => { if (timer) clearInterval(timer); controller.abort(); };
  }, [load, attempt, pollIntervalMs]);
  return { data, error, reload: () => setAttempt(value => value + 1) };
}

export function RemoteState({ error, retry }: { error: string; retry: () => void }) {
  if (error) return <div className="notice error" role="alert"><p>{error}</p><button className="secondary" onClick={retry}>Try again</button></div>;
  return <p className="notice" role="status">Loading…</p>;
}

export function Table({ headings, rows, empty = 'No results found.' }: { headings: string[]; rows: { key: string; cells: ReactNode[] }[]; empty?: string }) {
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={`${headings[0]} results`}>
    <table><thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
      <tbody>{rows.length ? rows.map(row => <tr key={row.key}>{row.cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>) : <tr><td colSpan={headings.length} className="empty">{empty}</td></tr>}</tbody>
    </table>
  </div>;
}

export function usePage() {
  const [cursors, setCursors] = useState<string[]>(['']);
  return { cursor: cursors[cursors.length - 1], page: cursors.length, reset: () => setCursors(['']), back: () => setCursors(previous => previous.length > 1 ? previous.slice(0, -1) : previous), next: (cursor: string) => setCursors(previous => [...previous, cursor]) };
}

export function Pagination({ page, nextCursor, back, next }: { page: number; nextCursor?: string; back: () => void; next: (cursor: string) => void }) {
  return <div className="pagination"><button className="secondary" disabled={page === 1} onClick={back}>Previous</button><span>Page {page}</span><button className="secondary" disabled={!nextCursor} onClick={() => nextCursor && next(nextCursor)}>Next</button></div>;
}

export function formatDate(value?: { seconds: bigint; nanos: number }) {
  return value ? new Date(Number(value.seconds) * 1000 + Math.floor(value.nanos / 1_000_000)).toLocaleString() : '—';
}

export function Status({ value }: { value: string }) {
  return <span className={`status ${value.toLowerCase()}`}>{value.toLowerCase().replaceAll('_', ' ')}</span>;
}
