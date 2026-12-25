import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Code, ConnectError, createClient, type Transport } from '@connectrpc/connect';
import { GroupsService, type ChatEntry } from '@circleup/generated/web/groups/v1/groups_pb';

export function useChat(transport: Transport, groupId: string, uuid: () => string, token?: string) {
  const client = useMemo(() => createClient(GroupsService, transport), [transport]);
  const options = useMemo(() => ({
    headers: token ? { Authorization: 'Bearer ' + token } : undefined, timeoutMs: 10000,
  }), [token]);
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [target, setTarget] = useState<{ kind: 'reply' | 'edit'; message: ChatEntry }>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const retry = useRef<{ id: string; body: string; replyTo?: string } | undefined>(undefined);
  const [pages, setPages] = useState(1);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);

  useEffect(() => {
    if (!groupId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function sync() {
      try {
        let before = '';
        let hasMore = false;
        let rows: ChatEntry[] = [];
        for (let i = 0; i < pages; i++) {
          const page = await client.listMessages({ groupId, before }, { ...options, signal: controller.signal });
          rows = [...page.messages, ...rows];
          hasMore = page.more;
          if (!hasMore) break;
          before = page.messages[0].messageId;
        }
        if (controller.signal.aborted) return;
        setDenied(false);
        setMessages(rows);
        setMore(hasMore);
        setProblem('');
      } catch (e) {
        if (controller.signal.aborted) return;
        const code = ConnectError.from(e).code;
        if (code === Code.PermissionDenied || code === Code.Unauthenticated) {
          setDenied(true);
          setTarget(undefined);
          setDraft('');
          retry.current = undefined;
          setMessages([]);
          setMore(false);
          setProblem('Chat access unavailable.');
          return;
        }
        setProblem('Could not refresh chat. Reconnecting…');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
      if (!controller.signal.aborted) timer = setTimeout(sync, 3000);
    }
    void sync();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [groupId, client, options, pages, revision]);

  function cancel() {
    setTarget(undefined);
    setDraft('');
    setError('');
    retry.current = undefined;
  }

  async function submit(remove?: ChatEntry) {
    if (denied || pending.current || (!remove && !draft.trim())) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const body = draft.trim();
      if (remove) {
        await client.deleteMessage({ groupId, messageId: remove.messageId }, options);
        if (target?.message.messageId === remove.messageId) cancel();
      } else if (target?.kind === 'edit') {
        await client.editMessage({ groupId, messageId: target.message.messageId, body }, options);
        cancel();
      } else {
        const replyTo = target?.message.messageId;
        if (!retry.current || retry.current.body !== body || retry.current.replyTo !== replyTo) {
          retry.current = { id: uuid(), body, replyTo };
        }
        await client.sendMessage({ groupId, messageId: retry.current.id, body, replyTo }, options);
        cancel();
      }
      refresh();
    } catch (e) {
      setError(ConnectError.from(e).rawMessage || 'Message action failed. Try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return {
    messages, loading, more, problem, error, draft, setDraft, busy: busy || denied, target, cancel, submit,
    loadOlder: () => { setLoading(true); setPages(n => n + 1); },
    start(kind: 'reply' | 'edit', message: ChatEntry) {
      setTarget({ kind, message });
      setError('');
      if (kind === 'edit') setDraft(message.body);
      else if (target?.kind === 'edit') setDraft('');
    },
  };
}
