import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ConnectError } from '@connectrpc/connect';
import type { ChatEntry } from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import { DiscordAvatar } from '../../components/discord-ui';
import { mobileColors as c } from '../mobile-styles';

interface DmRow {
  message: ChatEntry;
  day: string;
  time: string;
  showDay: boolean;
  burst: boolean;
}

function buildRows(messages: ChatEntry[]): DmRow[] {
  const rows: DmRow[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i]!;
    const older = messages[i - 1];
    const currentDate = new Date(m.createdAt);
    const olderDate = older ? new Date(older.createdAt) : undefined;
    const showDay =
      !olderDate ||
      Number.isNaN(olderDate.valueOf()) ||
      currentDate.toDateString() !== olderDate.toDateString();
    const burst =
      !showDay &&
      Boolean(older) &&
      older!.authorId === m.authorId &&
      currentDate.getTime() - olderDate!.getTime() < 5 * 60_000;
    rows.push({
      message: m,
      day: Number.isNaN(currentDate.valueOf())
        ? ''
        : currentDate.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }),
      time: Number.isNaN(currentDate.valueOf())
        ? ''
        : currentDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
      showDay,
      burst,
    });
  }
  return rows;
}

export function DirectChat({
  peerId,
  peerName,
  accessToken,
  onMessageSent,
  onPressProfile,
}: {
  peerId: string;
  peerName: string;
  accessToken: string;
  onMessageSent?: () => void;
  onPressProfile?: (target: { userId: string; displayName: string; isMe: boolean }) => void;
}) {
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [more, setMore] = useState(false);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [inputHeight, setInputHeight] = useState(40);
  const list = useRef<FlatList<DmRow>>(null);
  const retryRef = useRef<{ id: string; body: string } | undefined>(undefined);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const headers = { Authorization: `Bearer ${accessToken}` };
        let before = '';
        let hasMore = false;
        let all: ChatEntry[] = [];
        for (let i = 0; i < pages; i += 1) {
          const res = await groupsClient.listDirectMessages(
            { peerId, before },
            { headers, signal },
          );
          all = [...res.messages, ...all];
          hasMore = res.more;
          if (!hasMore || !res.messages[0]) break;
          before = res.messages[0].messageId;
        }
        if (signal?.aborted) return;
        setMessages(all);
        setMore(hasMore);
        setError('');
      } catch (reason) {
        if (!signal?.aborted) {
          setError(ConnectError.from(reason).rawMessage || 'Unable to load direct messages.');
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [accessToken, peerId, pages],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await load(controller.signal);
      if (!controller.signal.aborted) {
        timer = setTimeout(() => void tick(), 3000);
      }
    };
    void tick();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [load]);

  async function send() {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!retryRef.current || retryRef.current.body !== body) {
        retryRef.current = { id: randomUUID(), body };
      }
      await groupsClient.sendDirectMessage(
        { peerId, messageId: retryRef.current.id, body },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      retryRef.current = undefined;
      setDraft('');
      setInputHeight(40);
      list.current?.scrollToOffset({ offset: 0, animated: true });
      await load();
      onMessageSent?.();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Unable to send message.');
    } finally {
      setBusy(false);
    }
  }

  const rows = useMemo(() => buildRows(messages), [messages]);
  const canSend = !busy && Boolean(draft.trim());

  return (
    <View style={s.root}>
      {!rows.length ? (
        <View style={s.empty}>
          {loading ? (
            <>
              <ActivityIndicator color={c.primary} />
              <Text style={s.emptySubtitle}>Loading messages…</Text>
            </>
          ) : (
            <>
              <DiscordAvatar name={peerName} size={68} online dotBorderColor={c.canvas} />
              <Text style={s.emptyTitle}>{peerName}</Text>
              <Text style={s.emptySubtitle}>
                This is the beginning of your direct message history with {peerName}.
              </Text>
            </>
          )}
        </View>
      ) : (
        <FlatList
          ref={list}
          inverted
          data={rows}
          keyExtractor={item => item.message.messageId}
          style={s.list}
          contentContainerStyle={s.listContent}
          keyboardShouldPersistTaps="handled"
          ListFooterComponent={
            more ? (
              <Pressable
                accessibilityRole="button"
                disabled={loading}
                onPress={() => {
                  setLoading(true);
                  setPages(n => n + 1);
                }}
                style={s.loadOlderBtn}
              >
                <Text style={s.loadOlderText}>
                  {loading ? 'Loading earlier messages…' : 'Load earlier messages'}
                </Text>
              </Pressable>
            ) : null
          }
          renderItem={({ item }) => {
            const { message: m, day, time, showDay, burst } = item;
            return (
              <View>
                {showDay && day ? (
                  <View style={s.dayWrap}>
                    <View style={s.dayLine} />
                    <Text style={s.dayLabel}>{day}</Text>
                    <View style={s.dayLine} />
                  </View>
                ) : null}
                <View style={[s.messageRow, burst && s.messageBurst]}>
                  {!burst ? (
                    <Pressable
                      accessibilityRole={onPressProfile ? 'button' : undefined}
                      onPress={
                        onPressProfile
                          ? () => onPressProfile({ userId: m.authorId, displayName: m.author, isMe: m.mine })
                          : undefined
                      }
                    >
                      <DiscordAvatar name={m.author} size={40} />
                    </Pressable>
                  ) : null}
                  <View style={s.details}>
                    {!burst ? (
                      <View style={s.authorRow}>
                        <Pressable
                          accessibilityRole={onPressProfile ? 'button' : undefined}
                          onPress={
                            onPressProfile
                              ? () => onPressProfile({ userId: m.authorId, displayName: m.author, isMe: m.mine })
                              : undefined
                          }
                        >
                          <Text style={s.author}>{m.author}</Text>
                        </Pressable>
                        {m.mine ? (
                          <View style={s.youBadge}>
                            <Text style={s.youBadgeText}>YOU</Text>
                          </View>
                        ) : null}
                        <Text style={s.timestamp}>{time}</Text>
                      </View>
                    ) : null}
                    <Text style={s.body} selectable>
                      {m.body}
                    </Text>
                  </View>
                </View>
              </View>
            );
          }}
        />
      )}

      <View style={s.footer}>
        {error ? (
          <View style={s.errorBanner}>
            <Feather name="alert-circle" size={14} color={c.danger} />
            <Text accessibilityRole="alert" style={s.errorText}>
              {error}
            </Text>
          </View>
        ) : null}
        <View style={s.composer}>
          <TextInput
            multiline
            maxLength={2000}
            style={[s.input, { height: inputHeight }]}
            placeholder={`Message @${peerName}`}
            placeholderTextColor={c.secondary}
            accessibilityLabel={`Message ${peerName}`}
            editable={!busy}
            value={draft}
            onChangeText={setDraft}
            onContentSizeChange={({ nativeEvent }) =>
              setInputHeight(Math.max(40, Math.min(118, Math.ceil(nativeEvent.contentSize.height))))
            }
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={!canSend}
            style={({ pressed }) => [
              s.sendBtn,
              !canSend && { opacity: 0.42 },
              pressed && canSend && { opacity: 0.85 },
            ]}
            onPress={() => void send()}
          >
            <Feather name="send" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.canvas },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14 },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 10,
  },
  emptyTitle: { color: c.ink, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  emptySubtitle: { color: c.secondary, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  loadOlderBtn: {
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginVertical: 10,
    borderRadius: 16,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.divider,
  },
  loadOlderText: { color: c.link, fontSize: 13, fontWeight: '600' },
  dayWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, marginBottom: 6 },
  dayLine: { flex: 1, height: 1, backgroundColor: c.divider },
  dayLabel: { color: c.secondary, fontSize: 12, fontWeight: '600' },
  messageRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginTop: 14,
    paddingHorizontal: 4,
  },
  messageBurst: { marginTop: 2, paddingLeft: 56 },
  details: { flex: 1, minWidth: 0, gap: 2 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  author: { color: c.ink, fontSize: 15, fontWeight: '700' },
  youBadge: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, backgroundColor: c.primary },
  youBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700' },
  timestamp: { color: c.secondary, fontSize: 11 },
  body: { color: c.body, fontSize: 15.5, lineHeight: 22 },
  footer: {
    gap: 6,
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 10,
    backgroundColor: c.canvas,
    borderTopWidth: 1,
    borderColor: c.divider,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: c.dangerSurface,
  },
  errorText: { flex: 1, color: c.danger, fontSize: 12 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    backgroundColor: c.input,
    borderRadius: 22,
    paddingLeft: 14,
    paddingRight: 5,
    paddingVertical: 5,
  },
  input: {
    flex: 1,
    color: c.ink,
    fontSize: 15.5,
    minHeight: 40,
    maxHeight: 118,
    paddingTop: 9,
    paddingBottom: 9,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: c.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
