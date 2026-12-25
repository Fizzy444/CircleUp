import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useChat } from '@circleup/circles';
import { ConnectError } from '@connectrpc/connect';
import type { ChatEntry } from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient, mediaClient, transport } from '../auth/grpc';
import { DiscordAvatar, DiscordIconButton } from '../../components/discord-ui';
import { mobileColors as c } from '../mobile-styles';

const MEDIA_TOKEN_RE = /^\[\[media:([0-9a-f-]{36})\]\]$/i;
const GIF_TOKEN_RE = /^\[\[gif:(https?:\/\/\S+)\]\]$/i;

function rewriteStorageUrl(url: string): string {
  const grpcUrl = process.env.EXPO_PUBLIC_GRPC_URL?.trim() ?? '';
  const host = grpcUrl.match(/^https?:\/\/([^/:]+)/i)?.[1];
  if (host && /^http:\/\/(localhost|127\.0\.0\.1)(?::|\/|$)/i.test(url)) {
    return url.replace(/^(http:\/\/)(localhost|127\.0\.0\.1)/i, `$1${host}`);
  }
  return url;
}

interface ChatRow {
  message: ChatEntry;
  day: string;
  time: string;
  showDay: boolean;
  burst: boolean;
}

function formatDay(date: Date): string {
  if (Number.isNaN(date.valueOf())) return '';
  return date.toLocaleDateString([], {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTime(date: Date): string {
  if (Number.isNaN(date.valueOf())) return '';
  return date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function buildRows(messages: ChatEntry[]): ChatRow[] {
  const rows: ChatRow[] = [];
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
      !m.replyTo &&
      Boolean(older) &&
      older!.author === m.author &&
      older!.mine === m.mine &&
      currentDate.getTime() - olderDate!.getTime() < 5 * 60_000;
    rows.push({
      message: m,
      day: formatDay(currentDate),
      time: formatTime(currentDate),
      showDay,
      burst,
    });
  }
  return rows;
}

export function CircleChat({
  groupId,
  token,
  onPressProfile,
}: {
  groupId: string;
  token: string;
  onPressProfile?: (member: { userId: string; displayName: string; isMe: boolean }) => void;
}) {
  const chat = useChat(transport, groupId, randomUUID, token);
  const input = useRef<TextInput>(null);
  const list = useRef<FlatList<ChatRow>>(null);
  const [menuMessage, setMenuMessage] = useState<ChatEntry>();
  const [inputHeight, setInputHeight] = useState(40);
  const [attachOpen, setAttachOpen] = useState(false);
  const [gifUrl, setGifUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [mediaMap, setMediaMap] = useState<Record<string, { url: string; thumbnail: string }>>({});

  const authHeaders = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);

  const loadMediaMap = useCallback(async () => {
    if (!groupId) return;
    try {
      const next: Record<string, { url: string; thumbnail: string }> = {};
      let cursor = '';
      for (let i = 0; i < 5; i += 1) {
        const res = await mediaClient.listPhotos(
          { groupId, cursor: cursor || undefined },
          { headers: authHeaders },
        );
        for (const p of res.photos) {
          next[p.assetId] = {
            url: rewriteStorageUrl(p.url),
            thumbnail: rewriteStorageUrl(p.thumbnail),
          };
        }
        if (!res.cursor) break;
        cursor = res.cursor;
      }
      setMediaMap(next);
    } catch {
      // Non-fatal if media service is offline.
    }
  }, [authHeaders, groupId]);

  const hasMediaTokens = useMemo(
    () => chat.messages.some(m => MEDIA_TOKEN_RE.test(m.body.trim())),
    [chat.messages],
  );

  useEffect(() => {
    if (!hasMediaTokens) return;
    void loadMediaMap();
    const timer = setInterval(() => void loadMediaMap(), 120_000);
    return () => clearInterval(timer);
  }, [hasMediaTokens, loadMediaMap]);

  const rows = useMemo(() => buildRows(chat.messages), [chat.messages]);
  const canSend = !chat.busy && !uploading && Boolean(chat.draft.trim());

  async function sendRawBody(body: string) {
    await groupsClient.sendMessage(
      { groupId, messageId: randomUUID(), body },
      { headers: authHeaders },
    );
    list.current?.scrollToOffset({ offset: 0, animated: true });
  }

  async function handlePickPhotoOrGif() {
    setUploadError('');
    setAttachOpen(false);
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      setUploading(true);
      const blob = await (await fetch(asset.uri)).blob();
      const rawMime = asset.mimeType || blob.type || 'image/jpeg';
      const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) {
        setUploadError('Choose a JPEG, PNG, WebP, or GIF image.');
        return;
      }
      const created = await mediaClient.createUpload(
        {
          groupId,
          filename: asset.fileName || (mime === 'image/gif' ? 'chat.gif' : 'chat.jpg'),
          sizeBytes: BigInt(blob.size),
          contentType: mime,
        },
        { headers: { ...authHeaders, 'idempotency-key': randomUUID() } },
      );
      const putUrl = rewriteStorageUrl(created.uploadUrl);
      const putRes = await fetch(putUrl, {
        method: 'PUT',
        body: blob,
        headers: { 'Content-Type': mime },
      });
      if (!putRes.ok) {
        throw new Error(`Upload failed (${putRes.status}). Check Floci storage endpoint.`);
      }
      const done = await mediaClient.completeUpload(
        { uploadId: created.uploadId },
        { headers: { ...authHeaders, 'idempotency-key': randomUUID() } },
      );
      await loadMediaMap();
      await sendRawBody(`[[media:${done.assetId}]]`);
    } catch (reason) {
      setUploadError(
        reason instanceof ConnectError
          ? reason.rawMessage
          : reason instanceof Error
            ? reason.message
            : 'Unable to send image.',
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleSendGifUrl() {
    const trimmed = gifUrl.trim();
    if (!/^https?:\/\/\S+/i.test(trimmed)) {
      setUploadError('Enter a valid http(s) GIF URL.');
      return;
    }
    setUploadError('');
    setUploading(true);
    try {
      await sendRawBody(`[[gif:${trimmed}]]`);
      setGifUrl('');
      setAttachOpen(false);
    } catch (reason) {
      setUploadError(reason instanceof Error ? reason.message : 'Unable to send GIF.');
    } finally {
      setUploading(false);
    }
  }

  function openActions(m: ChatEntry) {
    Keyboard.dismiss();
    setMenuMessage(m);
  }

  function handleAction(action: 'reply' | 'edit' | 'delete') {
    const m = menuMessage;
    setMenuMessage(undefined);
    if (!m) return;
    if (action === 'reply') {
      chat.start('reply', m);
      requestAnimationFrame(() => input.current?.focus());
    } else if (action === 'edit') {
      chat.start('edit', m);
      requestAnimationFrame(() => input.current?.focus());
    } else if (action === 'delete') {
      Alert.alert('Delete message?', m.body.slice(0, 100), [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void chat.submit(m) },
      ]);
    }
  }

  function renderMessageBody(m: ChatEntry) {
    const trimmed = m.body.trim();
    const mediaMatch = trimmed.match(MEDIA_TOKEN_RE);
    if (mediaMatch) {
      const asset = mediaMap[mediaMatch[1]!];
      if (!asset) {
        return <Text style={s.edited}>Loading photo…</Text>;
      }
      return (
        <Image
          source={{ uri: asset.url }}
          style={s.inlineMedia}
          contentFit="cover"
          transition={150}
        />
      );
    }
    const gifMatch = trimmed.match(GIF_TOKEN_RE);
    if (gifMatch) {
      return (
        <View style={s.gifWrap}>
          <Image
            source={{ uri: gifMatch[1]! }}
            style={s.inlineMedia}
            contentFit="cover"
            transition={150}
          />
          <View style={s.gifBadge}>
            <Text style={s.gifBadgeText}>GIF</Text>
          </View>
        </View>
      );
    }
    return (
      <Text style={s.body} selectable>
        {m.body}
        {m.edited ? <Text style={s.edited}>  (edited)</Text> : null}
      </Text>
    );
  }

  return (
    <View style={s.root}>
      {!rows.length ? (
        <View style={s.empty}>
          {chat.loading ? (
            <>
              <ActivityIndicator color={c.primary} />
              <Text style={s.emptySubtitle}>Loading messages…</Text>
            </>
          ) : (
            <>
              <View style={s.emptyHashCircle}>
                <Feather name="hash" size={30} color={c.ink} accessible={false} />
              </View>
              <Text style={s.emptyTitle}>
                {chat.problem ? chat.problem : 'Welcome to #chat'}
              </Text>
              <Text style={s.emptySubtitle}>
                {chat.problem
                  ? 'We will reconnect automatically when available.'
                  : 'This is the start of your circle conversation. Say hello!'}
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
          maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 60 }}
          ListFooterComponent={
            chat.more ? (
              <Pressable
                accessibilityRole="button"
                disabled={chat.loading}
                onPress={chat.loadOlder}
                style={({ pressed }) => [s.loadOlderBtn, pressed && { opacity: 0.7 }]}
              >
                <Text style={s.loadOlderText}>
                  {chat.loading ? 'Loading earlier messages…' : 'Load earlier messages'}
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

                <Pressable
                  onLongPress={() => openActions(m)}
                  delayLongPress={260}
                  style={({ pressed }) => [
                    s.messageRow,
                    burst && s.messageBurst,
                    pressed && s.messagePressed,
                  ]}
                  accessibilityActions={[
                    { name: 'messageActions', label: 'Message actions' },
                  ]}
                  onAccessibilityAction={({ nativeEvent }) => {
                    if (nativeEvent.actionName === 'messageActions') openActions(m);
                  }}
                >
                  {!burst ? (
                    <Pressable
                      accessibilityRole={onPressProfile ? 'button' : undefined}
                      accessibilityLabel={onPressProfile ? `View ${m.author}'s profile` : undefined}
                      hitSlop={4}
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
                    {m.replyTo ? (
                      <View style={s.quoteRow}>
                        <Feather
                          name="corner-up-left"
                          size={13}
                          color={c.secondary}
                          accessible={false}
                        />
                        <Text style={s.quoteText} numberOfLines={1}>
                          {m.quote || 'Original message unavailable'}
                        </Text>
                      </View>
                    ) : null}

                    {!burst ? (
                      <View style={s.authorRow}>
                        <Pressable
                          accessibilityRole={onPressProfile ? 'button' : undefined}
                          accessibilityLabel={onPressProfile ? `View ${m.author}'s profile` : undefined}
                          onPress={
                            onPressProfile
                              ? () => onPressProfile({ userId: m.authorId, displayName: m.author, isMe: m.mine })
                              : undefined
                          }
                        >
                          <Text style={s.author} numberOfLines={1}>
                            {m.author}
                          </Text>
                        </Pressable>
                        {m.mine ? (
                          <View style={s.youBadge}>
                            <Text style={s.youBadgeText}>YOU</Text>
                          </View>
                        ) : null}
                        <Text style={s.timestamp}>{time}</Text>
                      </View>
                    ) : null}

                    {renderMessageBody(m)}
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Message actions"
                    hitSlop={8}
                    onPress={() => openActions(m)}
                    style={({ pressed }) => [s.moreBtn, pressed && { opacity: 0.6 }]}
                  >
                    <Feather name="more-vertical" size={16} color={c.secondary} />
                  </Pressable>
                </Pressable>
              </View>
            );
          }}
        />
      )}

      {/* Footer / Composer */}
      <View style={s.footer}>
        {uploading ? (
          <View style={s.uploadingBanner}>
            <ActivityIndicator size="small" color={c.primary} />
            <Text style={s.uploadingText}>Uploading photo / GIF…</Text>
          </View>
        ) : null}

        {uploadError || chat.error || (chat.problem && rows.length > 0) ? (
          <View style={s.statusBanner}>
            <Feather name="alert-circle" size={14} color={c.danger} />
            <Text accessibilityRole="alert" style={s.statusText}>
              {uploadError || chat.error || chat.problem}
            </Text>
          </View>
        ) : null}

        {chat.target ? (
          <View style={s.targetBar}>
            <Feather
              name={chat.target.kind === 'edit' ? 'edit-2' : 'corner-up-left'}
              size={14}
              color={c.link}
            />
            <Text style={s.targetText} numberOfLines={1}>
              {chat.target.kind === 'edit'
                ? 'Editing message'
                : `Replying to ${chat.target.message.author}`}
              {chat.target.message.body ? ` · ${chat.target.message.body}` : ''}
            </Text>
            <DiscordIconButton
              name="x"
              label="Cancel"
              size={17}
              disabled={chat.busy}
              onPress={chat.cancel}
            />
          </View>
        ) : null}

        <View style={s.composer}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Attach photo or GIF"
            disabled={uploading || chat.busy}
            onPress={() => {
              Keyboard.dismiss();
              setUploadError('');
              setAttachOpen(true);
            }}
            style={s.attachBtn}
          >
            <Feather name="plus" size={20} color={c.body} />
          </Pressable>
          <TextInput
            ref={input}
            multiline
            maxLength={2000}
            style={[s.input, { height: inputHeight }]}
            placeholder={
              chat.target?.kind === 'edit' ? 'Edit your message…' : 'Message #chat'
            }
            placeholderTextColor={c.secondary}
            accessibilityLabel="Message"
            editable={!chat.busy}
            value={chat.draft}
            onChangeText={chat.setDraft}
            onContentSizeChange={({ nativeEvent }) =>
              setInputHeight(Math.max(40, Math.min(118, Math.ceil(nativeEvent.contentSize.height))))
            }
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={chat.target?.kind === 'edit' ? 'Save edit' : 'Send'}
            disabled={!canSend}
            style={({ pressed }) => [
              s.sendBtn,
              !canSend && s.sendBtnDisabled,
              pressed && canSend && { opacity: 0.85, transform: [{ scale: 0.96 }] },
            ]}
            onPress={() => {
              if (chat.target?.kind !== 'edit') {
                list.current?.scrollToOffset({ offset: 0, animated: true });
              }
              setInputHeight(40);
              void chat.submit();
            }}
          >
            <Feather
              name={chat.target?.kind === 'edit' ? 'check' : 'send'}
              size={18}
              color="#FFFFFF"
              accessible={false}
            />
          </Pressable>
        </View>
      </View>

      {/* Photo / GIF Attachment Modal */}
      <Modal
        visible={attachOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAttachOpen(false)}
      >
        <Pressable style={s.sheetBackdrop} onPress={() => setAttachOpen(false)}>
          <Pressable style={s.sheet} onPress={() => undefined}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>Send Photo or GIF</Text>

            <Pressable
              accessibilityRole="button"
              onPress={() => void handlePickPhotoOrGif()}
              style={({ pressed }) => [s.attachOption, pressed && s.sheetActionPressed]}
            >
              <View style={[s.attachIcon, { backgroundColor: c.primary }]}>
                <Feather name="image" size={20} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.sheetActionText}>Choose Photo or GIF</Text>
                <Text style={s.edited}>Pick from your device gallery</Text>
              </View>
            </Pressable>

            <View style={s.gifBox}>
              <Text style={s.gifLabel}>OR PASTE A GIF URL</Text>
              <View style={s.gifRow}>
                <TextInput
                  style={s.gifInput}
                  placeholder="https://media.tenor.com/....gif"
                  placeholderTextColor={c.secondary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={gifUrl}
                  onChangeText={setGifUrl}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={!gifUrl.trim() || uploading}
                  onPress={() => void handleSendGifUrl()}
                  style={[s.gifSendBtn, (!gifUrl.trim() || uploading) && { opacity: 0.45 }]}
                >
                  <Text style={s.gifSendText}>Send</Text>
                </Pressable>
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Message Action Sheet */}
      <Modal
        visible={Boolean(menuMessage)}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuMessage(undefined)}
      >
        <Pressable style={s.sheetBackdrop} onPress={() => setMenuMessage(undefined)}>
          <Pressable style={s.sheet} onPress={() => undefined}>
            <View style={s.sheetHandle} />
            {menuMessage ? (
              <View style={s.sheetPreview}>
                <DiscordAvatar name={menuMessage.author} size={32} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.sheetPreviewAuthor} numberOfLines={1}>
                    {menuMessage.author}
                  </Text>
                  <Text style={s.sheetPreviewBody} numberOfLines={2}>
                    {MEDIA_TOKEN_RE.test(menuMessage.body.trim())
                      ? 'Photo / GIF'
                      : GIF_TOKEN_RE.test(menuMessage.body.trim())
                        ? 'GIF'
                        : menuMessage.body}
                  </Text>
                </View>
              </View>
            ) : null}

            <View style={s.sheetActions}>
              {menuMessage && onPressProfile ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const m = menuMessage;
                    setMenuMessage(undefined);
                    onPressProfile({ userId: m.authorId, displayName: m.author, isMe: m.mine });
                  }}
                  style={({ pressed }) => [s.sheetAction, pressed && s.sheetActionPressed]}
                >
                  <Feather name="user" size={19} color={c.body} />
                  <Text style={s.sheetActionText}>View profile</Text>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                disabled={chat.busy}
                onPress={() => handleAction('reply')}
                style={({ pressed }) => [s.sheetAction, pressed && s.sheetActionPressed]}
              >
                <Feather name="corner-up-left" size={19} color={c.body} />
                <Text style={s.sheetActionText}>Reply</Text>
              </Pressable>

              {menuMessage?.mine &&
              !MEDIA_TOKEN_RE.test(menuMessage.body.trim()) &&
              !GIF_TOKEN_RE.test(menuMessage.body.trim()) ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={chat.busy}
                  onPress={() => handleAction('edit')}
                  style={({ pressed }) => [s.sheetAction, pressed && s.sheetActionPressed]}
                >
                  <Feather name="edit-2" size={19} color={c.body} />
                  <Text style={s.sheetActionText}>Edit message</Text>
                </Pressable>
              ) : null}

              {menuMessage?.canDelete ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={chat.busy}
                  onPress={() => handleAction('delete')}
                  style={({ pressed }) => [s.sheetAction, pressed && s.sheetActionPressed]}
                >
                  <Feather name="trash-2" size={19} color={c.danger} />
                  <Text style={[s.sheetActionText, { color: c.danger }]}>
                    Delete message
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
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
  emptyHashCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: c.selected,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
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
    paddingVertical: 2,
    paddingHorizontal: 4,
    borderRadius: 8,
  },
  messageBurst: { marginTop: 2, paddingLeft: 56 },
  messagePressed: { backgroundColor: c.hover },
  details: { flex: 1, minWidth: 0, gap: 2 },
  quoteRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  quoteText: { flex: 1, color: c.secondary, fontSize: 12 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  author: { color: c.ink, fontSize: 15, fontWeight: '700' },
  youBadge: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, backgroundColor: c.primary },
  youBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700', letterSpacing: 0.4 },
  timestamp: { color: c.secondary, fontSize: 11 },
  body: { color: c.body, fontSize: 15.5, lineHeight: 22 },
  edited: { color: c.secondary, fontSize: 11 },
  inlineMedia: {
    width: 220,
    height: 165,
    borderRadius: 12,
    marginTop: 4,
    backgroundColor: c.dock,
  },
  gifWrap: { position: 'relative', alignSelf: 'flex-start' },
  gifBadge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  gifBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  moreBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.55,
  },

  footer: {
    gap: 6,
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 10,
    backgroundColor: c.canvas,
    borderTopWidth: 1,
    borderColor: c.divider,
  },
  uploadingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: c.dock,
  },
  uploadingText: { color: c.body, fontSize: 12 },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: c.dangerSurface,
  },
  statusText: { flex: 1, color: c.danger, fontSize: 12 },
  targetBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 12,
    paddingRight: 2,
    minHeight: 38,
    borderRadius: 10,
    backgroundColor: c.dock,
    borderLeftWidth: 3,
    borderLeftColor: c.primary,
  },
  targetText: { flex: 1, color: c.body, fontSize: 13 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    backgroundColor: c.input,
    borderRadius: 22,
    paddingLeft: 6,
    paddingRight: 5,
    paddingVertical: 5,
  },
  attachBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: c.selected,
    alignItems: 'center',
    justifyContent: 'center',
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
  sendBtnDisabled: { opacity: 0.42 },

  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
  },
  sheet: {
    backgroundColor: c.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 12,
    borderTopWidth: 1,
    borderColor: c.divider,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.inputBorder,
  },
  sheetTitle: { color: c.ink, fontSize: 17, fontWeight: '700', paddingHorizontal: 4 },
  attachOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: c.dock,
    borderWidth: 1,
    borderColor: c.divider,
  },
  attachIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gifBox: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: c.dock,
    borderWidth: 1,
    borderColor: c.divider,
    gap: 8,
  },
  gifLabel: { color: c.secondary, fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  gifRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  gifInput: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: c.input,
    color: c.ink,
    fontSize: 13,
    paddingHorizontal: 10,
  },
  gifSendBtn: {
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: c.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gifSendText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  sheetPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: c.dock,
  },
  sheetPreviewAuthor: { color: c.ink, fontSize: 13, fontWeight: '700' },
  sheetPreviewBody: { color: c.secondary, fontSize: 13, marginTop: 1 },
  sheetActions: { backgroundColor: c.dock, borderRadius: 14, overflow: 'hidden' },
  sheetAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    minHeight: 50,
    borderBottomWidth: 1,
    borderColor: c.divider,
  },
  sheetActionPressed: { backgroundColor: c.hover },
  sheetActionText: { color: c.ink, fontSize: 15, fontWeight: '600' },
});
