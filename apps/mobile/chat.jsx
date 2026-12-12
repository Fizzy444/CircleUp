import Feather from "@expo/vector-icons/Feather";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { formatBytes, maxMessagePhotos, messageReactions } from "@circleup/shared/chat";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated from "react-native-reanimated";
import { colors } from "./colors";
import { MESSAGE_PAGE_SIZE, mergeMessages } from "./chat-cache";
import { MessageActions, SwipeToReply } from "./message-interactions";
import { sheetEnter } from "./motion";
import { Avatar, IconButton } from "./navigation";

const messageKey = (row) => row.message.id;
const messageType = (row) => (row.showDay ? "day" : row.burst ? "burst" : "message");
const emptyMessages = [];
const reactionNames = new Map(messageReactions.map(({ emoji, label }) => [emoji, label]));
const stampCache = new Map();

const s = StyleSheet.create({
  chat: { flex: 1, backgroundColor: colors.conversation },
  messages: {
    paddingHorizontal: 14,
    paddingTop: 18,
  },
  empty: { flex: 1, justifyContent: "center", alignItems: "center", gap: 4 },
  message: {
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
    marginTop: 14,
  },
  details: { flex: 1, minWidth: 0, gap: 3, paddingVertical: 1 },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginLeft: 52 },
  reactionButton: { minWidth: 44, minHeight: 44, justifyContent: "center" },
  reactionPill: { minHeight: 30, minWidth: 44, paddingHorizontal: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.dock, alignItems: "center", justifyContent: "center" },
  selectedReaction: { borderColor: colors.link, backgroundColor: colors.selected },
  burst: { marginTop: 0, marginLeft: 52 },
  dayWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 18,
    marginBottom: 2,
  },
  dayLine: { flex: 1, height: 1, backgroundColor: colors.divider },
  day: { fontSize: 12, fontWeight: "600", color: colors.mutedText },
  sender: { fontSize: 15, fontWeight: "700", color: colors.text },
  text: { color: colors.body, fontSize: 16, lineHeight: 23 },
  muted: {
    color: colors.mutedText,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  quote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 3,
  },
  quoteSender: {
    color: colors.link,
    fontSize: 12,
    fontWeight: "700",
    maxWidth: "45%",
  },
  footer: {
    gap: 6,
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 10,
    backgroundColor: colors.conversation,
  },
  row: { flexDirection: "row", gap: 6, alignItems: "center" },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 4,
    backgroundColor: colors.input,
    borderRadius: 18,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 112,
    paddingHorizontal: 2,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 16,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.accent,
    justifyContent: "center",
    alignItems: "center",
  },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#0009" },
  picker: {
    maxHeight: "85%",
    backgroundColor: colors.surface,
    padding: 12,
    gap: 8,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  pickerList: { flexGrow: 0 },
  pickerRow: {
    flexDirection: "row",
    minHeight: 48,
    gap: 8,
    alignItems: "center",
    paddingHorizontal: 4,
  },
  pickerImage: { width: 38, height: 38, borderRadius: 5 },
  grow: { flex: 1 },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
  photoCard: {
    width: "48%",
    backgroundColor: colors.surface,
    borderRadius: 8,
    overflow: "hidden",
  },
  photo: { width: "100%", aspectRatio: 4 / 3 },
  photoCaption: { paddingLeft: 6, flexDirection: "row", alignItems: "center" },
  pickerAction: { minHeight: 44, justifyContent: "center", padding: 6 },
});

function parseTimestamp(timestamp) {
  return new Date(
    timestamp.replace(
      /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.(\d+))?([+-]\d{2})(?::?(\d{2}))?$/,
      (_, day, time, fraction = "", offset, minutes = "00") =>
        `${day}T${time}.${fraction.padEnd(3, "0").slice(0, 3)}${offset}:${minutes}`,
    ),
  );
}

function messageStamp(timestamp) {
  const cached = stampCache.get(timestamp);
  if (cached) return cached;
  const date = parseTimestamp(timestamp);
  const value = {
    date,
    day: date.toLocaleDateString([], {
      month: "long",
      day: "numeric",
      year: "numeric",
    }),
    time: date.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    }),
  };
  if (stampCache.size > 1000) stampCache.clear();
  stampCache.set(timestamp, value);
  return value;
}

function buildRows(messages) {
  const rows = [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const olderMessage = messages[index - 1];
    const current = messageStamp(message.createdAt);
    const older = olderMessage ? messageStamp(olderMessage.createdAt) : null;
    const showDay =
      !older || current.date.toDateString() !== older.date.toDateString();
    const burst =
      !showDay &&
      !message.replyTo &&
      olderMessage.uid === message.uid &&
      current.date.getTime() - older.date.getTime() < 5 * 60_000;
    rows.push({
      message,
      day: current.day,
      time: current.time,
      showDay,
      burst,
    });
  }
  return rows;
}

function downloadPhoto(url) {
  Linking.openURL(url).catch(() => Alert.alert("Unable to open download"));
}

const PhotoGrid = memo(function PhotoGrid({ photos, base }) {
  if (!photos.length) return <Text style={s.muted}>Photos unavailable</Text>;
  return (
    <View style={s.photoGrid}>
      {photos.map((photo) => (
        <View key={photo.id} style={s.photoCard}>
          <Image
            source={{ uri: base + photo.thumbUrl }}
            accessibilityLabel={photo.filename}
            style={s.photo}
            contentFit="cover"
          />
          <View style={s.photoCaption}>
            <View style={s.grow}>
              <Text style={s.sender} numberOfLines={1}>
                {photo.filename}
              </Text>
              <Text style={s.muted}>{formatBytes(photo.sizeBytes)}</Text>
            </View>
            <IconButton
              name="download"
              label={"Download " + photo.filename}
              onPress={() => downloadPhoto(base + photo.downloadUrl)}
            />
          </View>
        </View>
      ))}
    </View>
  );
});

const MessageRow = memo(
  function MessageRow({
    row,
    base,
    canReply,
    canOpenProfile,
    onReply,
    onShowActions,
    onOpenProfile,
    onReact,
  }) {
    const { message: m, day, time, showDay, burst } = row;
    const openActions = useMemo(() => {
      if (!canReply && !m.body) return undefined;
      return () => onShowActions(m);
    }, [canReply, m, onShowActions]);
    const openProfile = useCallback(() => {
      if (onOpenProfile) onOpenProfile(m.uid);
    }, [m.uid, onOpenProfile]);
    const react = useCallback((emoji) => onReact(m, emoji), [m, onReact]);
    const avatar = !burst && (
      <Avatar
        name={m.senderName}
        avatarUrl={m.senderAvatarUrl}
        avatarColor={m.senderAvatarColor}
        base={base}
      />
    );
    return (
      <View>
        {showDay && (
          <View style={s.dayWrap}>
            <View style={s.dayLine} />
            <Text style={s.day}>{day}</Text>
            <View style={s.dayLine} />
          </View>
        )}
        <SwipeToReply enabled={canReply} message={m} onReply={onReply}>
          <View style={[s.message, burst && s.burst]}>
            {avatar && (
              <Pressable
                accessibilityRole={canOpenProfile ? "button" : undefined}
                accessibilityLabel={
                  canOpenProfile ? `View ${m.senderName}'s profile` : undefined
                }
                accessible={Boolean(canOpenProfile)}
                hitSlop={4}
                onPress={canOpenProfile ? openProfile : undefined}
                onLongPress={openActions}
              >
                {avatar}
              </Pressable>
            )}
            <Pressable
              style={s.details}
              onLongPress={openActions}
              accessibilityActions={[
                ...(canReply ? [{ name: "reply", label: "Reply" }] : []),
                ...(openActions
                  ? [{ name: "messageActions", label: "Message actions" }]
                  : []),
              ]}
              onAccessibilityAction={({ nativeEvent }) => {
                if (nativeEvent.actionName === "reply") onReply(m);
                else if (nativeEvent.actionName === "messageActions")
                  openActions?.();
              }}
            >
              {Boolean(m.replyTo) && (
                <View style={s.quote}>
                  <Feather
                    name="corner-up-left"
                    size={14}
                    color={colors.mutedText}
                    accessible={false}
                  />
                  <Text style={s.quoteSender} numberOfLines={1}>
                    {m.replySenderName || "Member"}
                  </Text>
                  <Text style={[s.muted, s.grow]} numberOfLines={1}>
                    {m.replyBody == null
                      ? "Original message deleted"
                      : m.replyBody || "Photo message"}
                  </Text>
                </View>
              )}
              {!burst && (
                <View style={[s.row, { flexWrap: "wrap" }]}>
                  <Text style={s.sender}>{m.senderName}</Text>
                  <Text style={s.muted}>{time}</Text>
                </View>
              )}
              {Boolean(m.body) && <Text style={s.text}>{m.body}</Text>}
              {m.editedAt && <Text style={s.muted}>Edited</Text>}
              {m.photos && <PhotoGrid photos={m.photos} base={base} />}
            </Pressable>
          </View>
        </SwipeToReply>
        {Boolean(m.reactions?.length) && (
          <View style={s.reactions}>
            {m.reactions.map(({ emoji, mine, count }) => (
              <Pressable
                key={emoji}
                accessibilityRole="button"
                accessibilityLabel={`${reactionNames.get(emoji) || emoji}, ${count} ${count === 1 ? "reaction" : "reactions"}`}
                accessibilityState={{ selected: mine, disabled: !canReply }}
                disabled={!canReply}
                style={s.reactionButton}
                onPress={() => react(emoji)}
              >
                <View style={[s.reactionPill, mine && s.selectedReaction]}>
                  <Text style={s.muted}>
                    {emoji} {count}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    );
  },
  (previous, next) =>
    previous.row === next.row &&
    previous.base === next.base &&
    previous.canReply === next.canReply &&
    previous.canOpenProfile === next.canOpenProfile &&
    previous.onReply === next.onReply &&
    previous.onShowActions === next.onShowActions &&
    previous.onOpenProfile === next.onOpenProfile &&
    previous.onReact === next.onReact,
);

const ChatComposer = memo(function ChatComposer({
  editing,
  replyTo,
  photoIds,
  isDm,
  locked,
  busy,
  albumEnabled,
  dmName,
  inputRef,
  onSend,
  onSaveEdit,
  onCancelEdit,
  onCancelReply,
  onClearPhotos,
  onOpenPicker,
}) {
  const [draft, setDraft] = useState("");
  const [editedBody, setEditedBody] = useState("");
  const [inputHeight, setInputHeight] = useState(44);
  const localInput = useRef(null);

  useImperativeHandle(
    inputRef,
    () => ({
      focus: () => localInput.current?.focus(),
    }),
    [inputRef],
  );

  useEffect(() => {
    setEditedBody(editing?.body || "");
    setInputHeight(44);
  }, [editing]);

  const text = editing ? editedBody : draft;
  const canSend =
    !busy &&
    (editing
      ? Boolean(editing.photos?.length || editedBody.trim())
      : Boolean(draft.trim() || photoIds.length));

  const submit = useCallback(async () => {
    if (busy || locked || !canSend) return;
    if (editing) {
      const saved = await onSaveEdit(editedBody.trim());
      if (saved) {
        setEditedBody("");
        setInputHeight(44);
      }
      return;
    }
    const sent = await onSend(draft.trim());
    if (sent) {
      setDraft("");
      setInputHeight(44);
    }
  }, [busy, canSend, draft, editedBody, editing, locked, onSaveEdit, onSend]);

  const changeText = useCallback(
    (value) => {
      if (editing) setEditedBody(value);
      else setDraft(value);
    },
    [editing],
  );

  const handleContentSize = useCallback(({ nativeEvent }) => {
    setInputHeight(
      Math.max(44, Math.min(112, Math.ceil(nativeEvent.contentSize.height))),
    );
  }, []);

  return (
    <View style={s.footer}>
      {locked ? (
        <Text style={s.muted}>This group is locked.</Text>
      ) : (
        <>
          {!editing && photoIds.length > 0 && (
            <View style={s.row}>
              <Text style={[s.muted, s.grow]}>
                {photoIds.length} {photoIds.length === 1 ? "photo" : "photos"}{" "}
                selected
              </Text>
              <IconButton
                name="x"
                label="Clear selected photos"
                onPress={onClearPhotos}
              />
            </View>
          )}
          {editing ? (
            <View style={s.row}>
              <Text style={[s.muted, s.grow]}>Editing message</Text>
              <IconButton name="x" label="Cancel edit" onPress={onCancelEdit} />
            </View>
          ) : (
            replyTo && (
              <View style={s.row}>
                <Text style={[s.muted, { flex: 1 }]} numberOfLines={1}>
                  Replying to {replyTo.senderName}
                </Text>
                <IconButton
                  name="x"
                  label="Cancel reply"
                  onPress={onCancelReply}
                />
              </View>
            )
          )}
          <View style={s.composer}>
            {!isDm && !editing && (
              <IconButton
                name="plus"
                label="Attach album photos"
                disabled={!albumEnabled}
                onPress={onOpenPicker}
              />
            )}
            <TextInput
              ref={localInput}
              accessibilityLabel="Message"
              style={[
                s.input,
                { height: inputHeight },
                (isDm || editing) && { paddingLeft: 10 },
              ]}
              placeholder={isDm ? "Message @" + dmName : "Message in Chat"}
              placeholderTextColor={colors.body}
              multiline
              maxLength={2000}
              value={text}
              onChangeText={changeText}
              onContentSizeChange={handleContentSize}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editing ? "Save edit" : "Send"}
              disabled={!canSend}
              style={[s.send, !canSend && { opacity: 0.5 }]}
              onPress={submit}
            >
              <Feather
                name={editing ? "check" : "send"}
                size={18}
                color={colors.accentInk}
                accessible={false}
              />
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
});

export const MobileChat = memo(function MobileChat({
  api,
  group,
  dm,
  user,
  data,
  album,
  onLoadAlbum,
  base,
  onOpenAlbum,
  onOpenProfile,
  reload,
  run,
  busy,
}) {
  const [replyTo, setReplyTo] = useState(null);
  const [photoIds, setPhotoIds] = useState([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuMessage, setMenuMessage] = useState(null);
  const [editing, setEditing] = useState(null);
  const [olderMessages, setOlderMessages] = useState(emptyMessages);
  const [hasMore, setHasMore] = useState(Boolean(data?.hasMore));
  const list = useRef(null);
  const input = useRef(null);
  const afterMenu = useRef(null);
  const loadingOlder = useRef(false);
  const loadedAll = useRef(false);

  const messages = useMemo(
    () => mergeMessages(olderMessages, data?.messages ?? emptyMessages),
    [olderMessages, data?.messages],
  );
  const rows = useMemo(() => buildRows(messages), [messages]);
  const memberIds = useMemo(
    () => new Set(group?.members?.map((member) => member.id)),
    [group?.members],
  );
  const isDm = Boolean(dm);
  const locked = Boolean(group?.locked);
  const basePath = isDm ? "/dms/" + dm.id : "/groups/" + group.id;
  const canReply = !busy && !locked;

  const finishEdit = useCallback(() => {
    setEditing(null);
  }, []);

  const finishMenuDismiss = useCallback(() => {
    const action = afterMenu.current;
    afterMenu.current = null;
    action?.();
  }, []);

  useEffect(() => {
    if (menuMessage || Platform.OS === "ios" || !afterMenu.current) return;
    const frame = requestAnimationFrame(finishMenuDismiss);
    return () => cancelAnimationFrame(frame);
  }, [menuMessage, finishMenuDismiss]);

  useEffect(() => {
    setOlderMessages(emptyMessages);
    setHasMore(Boolean(data?.hasMore));
    loadedAll.current = false;
  }, [basePath]);

  useEffect(() => {
    if (loadedAll.current) return;
    if (data?.hasMore != null) setHasMore(Boolean(data.hasMore));
  }, [data?.hasMore]);

  const replyToMessage = useCallback(
    (message, fromSwipe = false) => {
      if (locked || busy) return;
      setEditing(null);
      setReplyTo(message);
      if (fromSwipe) void Haptics.selectionAsync().catch(() => {});
      input.current?.focus();
    },
    [busy, locked],
  );

  const showMessageActions = useCallback((message) => {
    Keyboard.dismiss();
    setMenuMessage(message);
  }, []);

  const cancelReply = useCallback(() => setReplyTo(null), []);
  const clearPhotos = useCallback(() => setPhotoIds([]), []);
  const [albumError, setAlbumError] = useState("");
  const openPicker = useCallback(() => {
    setAlbumError("");
    setPickerOpen(true);
    void onLoadAlbum?.().catch((error) => setAlbumError(error.message));
  }, [onLoadAlbum]);
  const closePicker = useCallback(() => setPickerOpen(false), []);

  const sendMessage = useCallback(
    async (body) => {
      if (!body && !photoIds.length) return false;
      let sent = false;
      await run(async () => {
        await api.request(basePath + "/messages", "POST", {
          body,
          ...(replyTo ? { replyTo: replyTo.id } : {}),
          ...(!isDm && photoIds.length ? { photoIds } : {}),
        });
        setReplyTo(null);
        setPhotoIds([]);
        list.current?.scrollToOffset({ offset: 0, animated: false });
        await reload();
        sent = true;
      });
      return sent;
    },
    [api, basePath, isDm, photoIds, reload, replyTo, run],
  );

  const saveEdit = useCallback(
    async (body) => {
      if (!editing) return false;
      let saved = false;
      await run(async () => {
        await api.request(basePath + "/messages/" + editing.id, "PATCH", {
          body,
        });
        finishEdit();
        await reload();
        saved = true;
      });
      return saved;
    },
    [api, basePath, editing, finishEdit, reload, run],
  );

  const loadOlder = useCallback(async () => {
    if (!hasMore || loadingOlder.current) return;
    const oldest = messages[0];
    if (!oldest) return;
    loadingOlder.current = true;
    try {
      const page = await api.request(
        basePath +
          "/messages?limit=" +
          MESSAGE_PAGE_SIZE +
          "&before=" +
          encodeURIComponent(oldest.createdAt) +
          "&beforeId=" +
          encodeURIComponent(oldest.id),
      );
      const batch = page.messages ?? [];
      if (batch.length) {
        setOlderMessages((current) => mergeMessages(current, batch));
      }
      const more = Boolean(page.hasMore);
      setHasMore(more);
      if (!more) loadedAll.current = true;
    } catch {
    } finally {
      loadingOlder.current = false;
    }
  }, [api, basePath, hasMore, messages]);

  const actions = [];
  if (menuMessage) {
    const ownMessage = menuMessage.uid === user.id;
    if (!busy && !locked) {
      actions.push({ key: "reply", label: "Reply", icon: "corner-up-left" });
      if (ownMessage)
        actions.push({ key: "edit", label: "Edit message", icon: "edit-2" });
    }
    if (menuMessage.body)
      actions.push({ key: "copy", label: "Copy text", icon: "copy" });
    if (!busy && !locked && (ownMessage || group?.owner === user.id)) {
      actions.push({
        key: "delete",
        label: "Delete message",
        icon: "trash-2",
        destructive: true,
      });
    }
  }

  function selectMessageAction(action) {
    const message = menuMessage;
    if (!message) return;
    setMenuMessage(null);
    if (action === "reply") {
      afterMenu.current = () => replyToMessage(message);
    } else if (action === "edit") {
      setEditing(message);
      afterMenu.current = () => input.current?.focus();
    } else if (action === "copy") {
      void Clipboard.setStringAsync(message.body).catch(() =>
        Alert.alert("Unable to copy message"),
      );
    } else if (action === "delete") {
      afterMenu.current = () =>
        Alert.alert("Delete this message?", undefined, [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () =>
              run(async () => {
                await api.request(
                  basePath + "/messages/" + message.id,
                  "DELETE",
                );
                if (editing?.id === message.id) finishEdit();
                if (replyTo?.id === message.id) setReplyTo(null);
                await reload();
              }),
          },
        ]);
    }
  }

  const reactToMessage = useCallback(
    (message, emoji) => {
      if (locked || busy) return;
      const selected = !message.reactions?.some(
        (reaction) => reaction.emoji === emoji && reaction.mine,
      );
      setMenuMessage(null);
      run(async () => {
        await api.request(
          basePath + "/messages/" + message.id + "/reaction",
          "PUT",
          { emoji, selected },
        );
        await reload();
      });
    },
    [api, basePath, busy, locked, reload, run],
  );

  const renderMessage = useCallback(
    ({ item }) => (
      <MessageRow
        row={item}
        base={base}
        canReply={canReply}
        canOpenProfile={Boolean(
          onOpenProfile && memberIds.has(item.message.uid),
        )}
        onReply={replyToMessage}
        onShowActions={showMessageActions}
        onOpenProfile={onOpenProfile}
        onReact={reactToMessage}
      />
    ),
    [
      base,
      canReply,
      memberIds,
      onOpenProfile,
      reactToMessage,
      replyToMessage,
      showMessageActions,
    ],
  );

  return (
    <View style={s.chat}>
      {rows.length ? (
        <FlashList
          ref={list}
          data={rows}
          inverted
          keyExtractor={messageKey}
          renderItem={renderMessage}
          getItemType={messageType}
          contentContainerStyle={s.messages}
          drawDistance={800}
          onEndReached={loadOlder}
          onEndReachedThreshold={0.4}
          keyboardShouldPersistTaps="handled"
        />
      ) : (
        <View style={s.empty}>
          <Text style={s.muted}>
            {isDm
              ? "Start a private chat with " + dm.peer.name
              : "No messages yet"}
          </Text>
          {!locked && <Text style={s.muted}>Send the first message.</Text>}
        </View>
      )}
      <ChatComposer
        editing={editing}
        replyTo={replyTo}
        photoIds={photoIds}
        isDm={isDm}
        locked={locked}
        busy={busy}
        albumEnabled={Boolean(album?.enabled ?? group?.rules["feature.images_enabled"])}
        dmName={dm?.peer.name}
        inputRef={input}
        onSend={sendMessage}
        onSaveEdit={saveEdit}
        onCancelEdit={finishEdit}
        onCancelReply={cancelReply}
        onClearPhotos={clearPhotos}
        onOpenPicker={openPicker}
      />
      <MessageActions
        message={menuMessage}
        actions={actions}
        onClose={() => setMenuMessage(null)}
        onDismiss={finishMenuDismiss}
        onAction={selectMessageAction}
        onReact={
          !busy && !locked
            ? (emoji) => reactToMessage(menuMessage, emoji)
            : undefined
        }
      />
      <Modal visible={pickerOpen} transparent onRequestClose={closePicker}>
        <SafeAreaView style={s.backdrop}>
          <Animated.View
            entering={sheetEnter}
            style={s.picker}
            accessibilityViewIsModal
          >
            <View style={s.row}>
              <Text style={[s.sender, s.grow]}>Attach album photos</Text>
              <IconButton
                name="x"
                label="Close photo picker"
                onPress={closePicker}
              />
            </View>
            {!album ? (
              <Text style={s.muted}>{albumError || "Loading album…"}</Text>
            ) : album.photos.length ? (
              <ScrollView style={s.pickerList}>
                {album.photos.map((photo) => {
                  const selected = photoIds.includes(photo.id);
                  const disabled =
                    !selected && photoIds.length >= maxMessagePhotos;
                  return (
                    <Pressable
                      key={photo.id}
                      style={s.pickerRow}
                      accessibilityRole="checkbox"
                      accessibilityLabel={photo.filename}
                      accessibilityState={{ checked: selected, disabled }}
                      disabled={disabled}
                      onPress={() =>
                        setPhotoIds(
                          selected
                            ? photoIds.filter((id) => id !== photo.id)
                            : [...photoIds, photo.id],
                        )
                      }
                    >
                      <Image
                        source={{ uri: base + photo.thumbUrl }}
                        style={s.pickerImage}
                      />
                      <Text style={[s.text, s.grow]} numberOfLines={1}>
                        {photo.filename}
                      </Text>
                      <Feather
                        name={selected ? "check-square" : "square"}
                        size={18}
                        color={colors.body}
                      />
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : (
              <Text style={s.muted}>No photos in this album yet.</Text>
            )}
            <View style={s.row}>
              <Pressable
                accessibilityRole="button"
                style={s.pickerAction}
                onPress={() => {
                  setPickerOpen(false);
                  onOpenAlbum();
                }}
              >
                <Text style={s.text}>Open album</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={s.pickerAction}
                onPress={closePicker}
              >
                <Text style={s.text}>Done</Text>
              </Pressable>
            </View>
          </Animated.View>
        </SafeAreaView>
      </Modal>
    </View>
  );
});
