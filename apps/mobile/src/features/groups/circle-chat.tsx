import Feather from '@expo/vector-icons/Feather';
import { useMemo, useRef, useState } from 'react';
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
import type { ChatEntry } from '@circleup/generated/web/groups/v1/groups_pb';
import { transport } from '../auth/grpc';
import { DiscordAvatar, DiscordIconButton } from '../../components/discord-ui';
import { mobileColors as c } from '../mobile-styles';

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
  // `messages` is oldest -> newest; inverted FlatList wants newest -> oldest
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

  const rows = useMemo(() => buildRows(chat.messages), [chat.messages]);
  const canSend = !chat.busy && Boolean(chat.draft.trim());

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

                    <Text style={s.body} selectable>
                      {m.body}
                      {m.edited ? <Text style={s.edited}>  (edited)</Text> : null}
                    </Text>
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
        {chat.error || (chat.problem && rows.length > 0) ? (
          <View style={s.statusBanner}>
            <Feather name="alert-circle" size={14} color={c.danger} />
            <Text accessibilityRole="alert" style={s.statusText}>
              {chat.error || chat.problem}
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

      {/* Discord-style bottom action sheet for Reply / Edit / Delete */}
      <Modal
        visible={Boolean(menuMessage)}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuMessage(undefined)}
      >
        <Pressable
          style={s.sheetBackdrop}
          onPress={() => setMenuMessage(undefined)}
        >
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
                    {menuMessage.body}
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

              {menuMessage?.mine ? (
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
  emptyTitle: {
    color: c.ink,
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    color: c.secondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },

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

  dayWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
    marginBottom: 6,
  },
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
  messageBurst: {
    marginTop: 2,
    paddingLeft: 56,
  },
  messagePressed: {
    backgroundColor: c.hover,
  },
  details: { flex: 1, minWidth: 0, gap: 2 },
  quoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  quoteText: {
    flex: 1,
    color: c.secondary,
    fontSize: 12,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  author: { color: c.ink, fontSize: 15, fontWeight: '700' },
  youBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: c.primary,
  },
  youBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700', letterSpacing: 0.4 },
  timestamp: { color: c.secondary, fontSize: 11 },
  body: { color: c.body, fontSize: 15.5, lineHeight: 22 },
  edited: { color: c.secondary, fontSize: 11 },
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
  sheetActions: {
    backgroundColor: c.dock,
    borderRadius: 14,
    overflow: 'hidden',
  },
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
