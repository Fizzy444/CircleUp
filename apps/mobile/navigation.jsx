import Feather from "@expo/vector-icons/Feather";
import { Image } from "expo-image";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { initials } from "@circleup/shared/chat";
import Animated from "react-native-reanimated";
import { colors } from "./colors";
import { useSectionTransition } from "./motion";

const circleTools = [
  ["Overview", "grid"],
  ["Events", "calendar"],
  ["Map", "map-pin"],
  ["Album", "image"],
  ["Expenses", "credit-card"],
];

function shortTime(iso) {
  if (!iso) return "";
  const d = new Date(
    String(iso).replace(
      /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.(\d+))?([+-]\d{2})(?::?(\d{2}))?$/,
      (_, day, time, fraction = "", offset, minutes = "00") =>
        `${day}T${time}.${fraction.padEnd(3, "0").slice(0, 3)}${offset}:${minutes}`,
    ),
  );
  if (Number.isNaN(d.valueOf())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function IconButton({
  name,
  label,
  onPress,
  disabled,
  color = colors.body,
  expanded,
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, expanded }}
      disabled={disabled}
      style={({ pressed }) => [
        s.iconButton,
        disabled && s.disabled,
        pressed && s.iconButtonPressed,
      ]}
      onPress={onPress}
    >
      <Feather name={name} size={21} color={color} accessible={false} />
    </Pressable>
  );
}

export function Avatar({
  name,
  size = 40,
  selected,
  online,
  avatarUrl,
  avatarColor,
  base = "",
}) {
  const radius = selected ? 15 : Math.round(size / 2);
  const bg = avatarColor || (selected ? colors.accent : colors.selected);
  const uri = avatarUrl
    ? avatarUrl.startsWith("http")
      ? avatarUrl
      : base + avatarUrl
    : "";
  return (
    <View
      accessible={false}
      style={[
        s.avatar,
        { width: size, height: size, borderRadius: radius, backgroundColor: bg },
      ]}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: size, height: size, borderRadius: radius }}
          contentFit="cover"
        />
      ) : (
        <Text
          style={{
            color: colors.text,
            fontSize: size < 32 ? 10 : size >= 60 ? 24 : 14,
            fontWeight: "700",
          }}
        >
          {initials(name)}
        </Text>
      )}
      {online && <View style={s.onlineDot} />}
    </View>
  );
}

export function ChannelBrowser({
  menuScope = "dms",
  group,
  groups,
  user,
  base = "",
  section,
  activeCall,
  availableCall,
  enabled,
  busy,
  dms = [],
  friendsData = { friends: [], incoming: [], outgoing: [] },
  activeDmId,
  hasActiveConversation,
  onClose,
  onGroup,
  onSection,
  onHome,
  onCreateGroup,
  onOpenDm,
  onSendFriendRequest,
  onAcceptFriend,
  onDeclineFriend,
  onCancelFriend,
  onJoin,
  onDisconnect,
  onSettings,
}) {
  const [search, setSearch] = useState("");
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [friendContact, setFriendContact] = useState("");
  const [friendStatus, setFriendStatus] = useState("");

  const participants =
    availableCall?.participants.filter((p) => p.status === "joined") ?? [];
  const incoming = friendsData?.incoming ?? [];
  const outgoing = friendsData?.outgoing ?? [];
  const query = search.trim().toLowerCase();
  const filteredDms = dms.filter(
    (t) =>
      !query ||
      t.peer.name.toLowerCase().includes(query) ||
      (t.lastMessage?.body || "").toLowerCase().includes(query),
  );
  const showingDms = menuScope === "dms" || !group;
  const channelMotion = useSectionTransition(
    showingDms ? "dms" : `group:${group.id}`,
  );

  async function submitFriendRequest() {
    const trimmed = friendContact.trim();
    if (!trimmed || busy) return;
    setFriendStatus("");
    const result = await onSendFriendRequest({ contact: trimmed });
    if (result) {
      setFriendContact("");
      setFriendStatus(
        result.status === "accepted"
          ? "Friend request accepted! Added to DMs."
          : "Friend request sent to " + result.name + ".",
      );
    }
  }

  function sectionButton(label, icon, title = label, live = false) {
    const selected = section === label;
    const color = live ? colors.live : selected ? colors.text : colors.body;
    return (
      <Pressable
        key={label}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => onSection(label)}
        style={[s.channel, selected && s.activeChannel]}
        android_ripple={{ color: colors.divider }}
      >
        <Feather name={icon} size={19} color={color} accessible={false} />
        <Text
          style={[s.channelLabel, selected && s.activeChannelLabel]}
          numberOfLines={1}
        >
          {title}
        </Text>
        {live && <View style={s.liveDot} />}
      </Pressable>
    );
  }

  return (
    <View style={s.browser}>
      <View style={s.browserBody}>
        <View style={s.rail}>
          <View style={s.railRow}>
            {showingDms && <View style={s.activePill} />}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Direct Messages"
              accessibilityState={{ selected: showingDms }}
              disabled={busy || Boolean(activeCall)}
              onPress={onHome}
              style={s.groupButton}
            >
              <View style={[s.homeIcon, showingDms && s.homeIconActive]}>
                <Feather
                  name="message-circle"
                  size={21}
                  color={colors.text}
                  accessible={false}
                />
                {incoming.length > 0 && (
                  <View style={s.railBadge}>
                    <Text style={s.railBadgeText}>
                      {incoming.length > 9 ? "9+" : incoming.length}
                    </Text>
                  </View>
                )}
              </View>
            </Pressable>
          </View>
          <View style={s.railDivider} />
          <ScrollView style={s.railScroll} contentContainerStyle={s.railList}>
            {groups.map((g) => {
              const isSelected = !showingDms && group?.id === g.id;
              return (
                <View key={g.id} style={s.railRow}>
                  {isSelected && <View style={s.activePill} />}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={g.name}
                    accessibilityState={{ selected: isSelected }}
                    style={s.groupButton}
                    disabled={busy || Boolean(activeCall && group?.id !== g.id)}
                    onPress={() => onGroup(g.id)}
                  >
                    <Avatar name={g.name} size={44} selected={isSelected} />
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
          <IconButton
            name="plus"
            label="Create a circle"
            disabled={busy || Boolean(activeCall)}
            onPress={onCreateGroup}
          />
        </View>

        <Animated.View style={[s.channelPanel, channelMotion]}>
          {showingDms ? (
            <>
              <View style={s.heading}>
                <Text accessibilityRole="header" style={s.name} numberOfLines={1}>
                  Messages
                </Text>
                {hasActiveConversation && (
                  <IconButton
                    name="arrow-right"
                    label="Return to conversation"
                    onPress={onClose}
                  />
                )}
              </View>

              <View style={s.searchRow}>
                <View style={s.searchPill}>
                  <Feather
                    name="search"
                    size={16}
                    color={colors.mutedText}
                    accessible={false}
                  />
                  <TextInput
                    accessibilityLabel="Search DMs and friends"
                    placeholder="Search"
                    placeholderTextColor={colors.mutedText}
                    style={s.searchInput}
                    value={search}
                    onChangeText={setSearch}
                  />
                  {Boolean(search) && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Clear search"
                      onPress={() => setSearch("")}
                    >
                      <Feather name="x" size={16} color={colors.mutedText} />
                    </Pressable>
                  )}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add Friend"
                  accessibilityState={{ expanded: addFriendOpen }}
                  onPress={() => {
                    setAddFriendOpen(!addFriendOpen);
                    setFriendStatus("");
                  }}
                  style={[
                    s.addFriendIconBtn,
                    addFriendOpen && s.addFriendIconBtnActive,
                  ]}
                >
                  <Feather
                    name="user-plus"
                    size={18}
                    color={colors.text}
                    accessible={false}
                  />
                </Pressable>
              </View>

              <ScrollView
                style={s.channelList}
                contentContainerStyle={s.channelContent}
                keyboardShouldPersistTaps="handled"
              >
                {addFriendOpen && (
                  <View style={s.addFriendCard}>
                    <Text style={s.addFriendTitle}>Send Friend Request</Text>
                    <Text style={s.addFriendHint}>
                      Add a user by their registered email.
                    </Text>
                    <TextInput
                      accessibilityLabel="Friend email"
                      placeholder="friend@example.com"
                      placeholderTextColor={colors.mutedText}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={s.addFriendInput}
                      value={friendContact}
                      onChangeText={setFriendContact}
                    />
                    {Boolean(friendStatus) && (
                      <Text style={s.friendStatusText}>{friendStatus}</Text>
                    )}
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy || !friendContact.trim()}
                      onPress={submitFriendRequest}
                      style={[
                        s.addFriendSubmit,
                        (busy || !friendContact.trim()) && s.disabled,
                      ]}
                    >
                      <Text style={s.addFriendSubmitText}>
                        Send Friend Request
                      </Text>
                    </Pressable>
                  </View>
                )}

                {(incoming.length > 0 || outgoing.length > 0) && (
                  <View style={s.requestsBlock}>
                    <Text accessibilityRole="header" style={s.sectionTitle}>
                      Friend Requests · {incoming.length + outgoing.length}
                    </Text>
                    {incoming.map((req) => (
                      <View key={req.id} style={s.requestRow}>
                        <Avatar
                          name={req.name}
                          size={36}
                          avatarUrl={req.avatarUrl}
                          avatarColor={req.avatarColor}
                          base={base}
                        />
                        <View style={s.dmMeta}>
                          <Text style={s.dmName} numberOfLines={1}>
                            {req.name}
                          </Text>
                          <Text style={s.dmPreview} numberOfLines={1}>
                            Incoming friend request
                          </Text>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={"Accept " + req.name}
                          disabled={busy}
                          onPress={() => onAcceptFriend(req.id)}
                          style={s.acceptBtn}
                        >
                          <Feather name="check" size={16} color={colors.rail} />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={"Decline " + req.name}
                          disabled={busy}
                          onPress={() => onDeclineFriend(req.id)}
                          style={s.declineBtn}
                        >
                          <Feather name="x" size={16} color={colors.body} />
                        </Pressable>
                      </View>
                    ))}
                    {outgoing.map((req) => (
                      <View key={req.id} style={s.requestRow}>
                        <Avatar
                          name={req.name}
                          size={36}
                          avatarUrl={req.avatarUrl}
                          avatarColor={req.avatarColor}
                          base={base}
                        />
                        <View style={s.dmMeta}>
                          <Text style={s.dmName} numberOfLines={1}>
                            {req.name}
                          </Text>
                          <Text style={s.dmPreview} numberOfLines={1}>
                            Pending · Sent
                          </Text>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={"Cancel request to " + req.name}
                          disabled={busy}
                          onPress={() => onCancelFriend(req.id)}
                          style={s.declineBtn}
                        >
                          <Feather name="x" size={16} color={colors.body} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}

                <Text accessibilityRole="header" style={s.sectionTitle}>
                  Direct Messages
                </Text>
                {filteredDms.map((thread) => {
                  const selected = activeDmId === thread.id;
                  const preview = thread.lastMessage
                    ? (thread.lastMessage.uid === user.id ? "You: " : "") +
                      thread.lastMessage.body
                    : "Tap to open private chat";
                  return (
                    <Pressable
                      key={thread.id}
                      accessibilityRole="button"
                      accessibilityLabel={"Direct message " + thread.peer.name}
                      accessibilityState={{ selected }}
                      onPress={() => onOpenDm(thread.id)}
                      style={[s.dmRow, selected && s.activeChannel]}
                      android_ripple={{ color: colors.divider }}
                    >
                      <Avatar
                        name={thread.peer.name}
                        size={38}
                        selected={selected}
                        avatarUrl={thread.peer.avatarUrl}
                        avatarColor={thread.peer.avatarColor}
                        base={base}
                        online
                      />
                      <View style={s.dmMeta}>
                        <View style={s.dmTopLine}>
                          <Text style={s.dmName} numberOfLines={1}>
                            {thread.peer.name}
                          </Text>
                          {Boolean(thread.lastMessage?.createdAt) && (
                            <Text style={s.dmTime}>
                              {shortTime(thread.lastMessage.createdAt)}
                            </Text>
                          )}
                        </View>
                        <Text style={s.dmPreview} numberOfLines={1}>
                          {preview}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
                {!filteredDms.length && (
                  <View style={s.emptyDms}>
                    <Text style={s.emptyDmsText}>
                      {query
                        ? "No matching private chats."
                        : "No private chats yet. Add a friend to start messaging."}
                    </Text>
                    {!query && !addFriendOpen && (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setAddFriendOpen(true)}
                        style={s.emptyAddBtn}
                      >
                        <Feather
                          name="user-plus"
                          size={15}
                          color={colors.accentInk}
                        />
                        <Text style={s.addFriendSubmitText}>Add Friend</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </ScrollView>
            </>
          ) : (
            <>
              <View style={s.heading}>
                <Text accessibilityRole="header" style={s.name} numberOfLines={2}>
                  {group?.name ?? "CircleUp"}
                </Text>
                <IconButton
                  name="arrow-right"
                  label={"Return to " + section}
                  onPress={onClose}
                />
              </View>
              <ScrollView
                style={s.channelList}
                contentContainerStyle={s.channelContent}
              >
                <Text accessibilityRole="header" style={s.sectionTitle}>
                  Channel
                </Text>
                {sectionButton("Chat", "hash")}
                <Text accessibilityRole="header" style={s.sectionTitle}>
                  Circle tools
                </Text>
                {circleTools.map(([label, icon]) => sectionButton(label, icon))}
                <Text accessibilityRole="header" style={s.sectionTitle}>
                  Voice
                </Text>
                <View style={s.channelLine}>
                  {sectionButton(
                    "Calls",
                    "volume-2",
                    availableCall?.eventTitle || "Group call",
                    Boolean(availableCall),
                  )}
                  {enabled && !activeCall && availableCall && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Join group call"
                      onPress={() => onJoin(availableCall.id)}
                      disabled={busy}
                      style={s.join}
                    >
                      <Text style={s.joinText}>Join</Text>
                    </Pressable>
                  )}
                </View>
                {participants.length > 0 && (
                  <View style={s.voiceMembersBox}>
                    {participants.map((p) => (
                      <View key={p.uid} style={s.participant}>
                        <Avatar name={p.name} size={24} />
                        <Text style={s.participantName} numberOfLines={1}>
                          {p.name}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </ScrollView>
            </>
          )}
        </Animated.View>
      </View>
      {activeCall && (
        <View style={s.voiceDock}>
          <View style={s.liveDot} />
          <Text style={s.voiceDockText}>Voice connected</Text>
          <IconButton
            name="phone-off"
            label="Disconnect"
            color={colors.dangerText}
            disabled={busy}
            onPress={() => onDisconnect(activeCall.call.id)}
          />
        </View>
      )}
      <View style={s.userDock}>
        <Avatar
          name={user.name}
          size={36}
          avatarUrl={user.avatarUrl}
          avatarColor={user.avatarColor}
          base={base}
          online
        />
        <View style={{ flex: 1 }}>
          <Text style={s.userName} numberOfLines={1}>
            {user.name}
          </Text>
          <Text style={s.profileStatus} numberOfLines={1}>
            {activeCall ? "In voice" : user.statusText || "Online"}
          </Text>
        </View>
        {incoming.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Friend requests notification"
            onPress={onHome}
            style={s.bellBtn}
          >
            <Feather name="bell" size={18} color={colors.text} />
            <View style={s.bellBadge}>
              <Text style={s.railBadgeText}>
                {incoming.length > 9 ? "9+" : incoming.length}
              </Text>
            </View>
          </Pressable>
        )}
        <IconButton
          name="settings"
          label="Profile settings"
          onPress={onSettings}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  profileStatus: { color: colors.mutedText, fontSize: 12 },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
  },
  iconButtonPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.97 }],
  },
  disabled: { opacity: 0.45 },
  avatar: {
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.selected,
  },
  activeAvatar: { backgroundColor: colors.accent, borderRadius: 15 },
  onlineDot: {
    width: 12,
    height: 12,
    borderWidth: 2,
    borderColor: colors.dock,
    borderRadius: 6,
    backgroundColor: colors.live,
    position: "absolute",
    bottom: 0,
    right: 0,
  },
  browser: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.rail,
  },
  browserBody: { flex: 1, flexDirection: "row" },
  homeIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.selected,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  homeIconActive: {
    backgroundColor: colors.accent,
    borderRadius: 15,
  },
  railBadge: {
    position: "absolute",
    right: -3,
    bottom: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.rail,
    alignItems: "center",
    justifyContent: "center",
  },
  railBadgeText: {
    color: colors.accentInk,
    fontSize: 10,
    fontWeight: "700",
  },
  rail: {
    width: 66,
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 8,
    backgroundColor: colors.rail,
  },
  railDivider: {
    width: 32,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.divider,
    marginVertical: 8,
  },
  railScroll: { flex: 1, width: "100%" },
  railList: { gap: 10, paddingBottom: 8, alignItems: "center" },
  railRow: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  activePill: {
    position: "absolute",
    left: 0,
    width: 4,
    height: 28,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
    backgroundColor: colors.text,
  },
  groupButton: {
    width: 50,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  channelPanel: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderBottomLeftRadius: 20,
  },
  heading: {
    minHeight: 58,
    paddingLeft: 16,
    paddingRight: 6,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderColor: colors.divider,
  },
  name: { flex: 1, color: colors.text, fontSize: 20, fontWeight: "700" },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
  },
  searchPill: {
    flex: 1,
    minHeight: 40,
    borderRadius: 20,
    backgroundColor: colors.rail,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    paddingVertical: 6,
  },
  addFriendIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.rail,
    alignItems: "center",
    justifyContent: "center",
  },
  addFriendIconBtnActive: {
    backgroundColor: colors.accent,
  },
  addFriendCard: {
    margin: 6,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.dock,
    borderWidth: 1,
    borderColor: colors.divider,
    gap: 8,
  },
  addFriendTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  addFriendHint: {
    color: colors.mutedText,
    fontSize: 12,
  },
  addFriendInput: {
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.divider,
    paddingHorizontal: 12,
    color: colors.text,
    fontSize: 14,
  },
  friendStatusText: {
    color: colors.live,
    fontSize: 13,
    fontWeight: "600",
  },
  addFriendSubmit: {
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  emptyAddBtn: {
    marginTop: 8,
    minHeight: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  addFriendSubmitText: {
    color: colors.accentInk,
    fontSize: 14,
    fontWeight: "700",
  },
  requestsBlock: { gap: 4 },
  requestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.dock,
    marginBottom: 4,
  },
  acceptBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.live,
    alignItems: "center",
    justifyContent: "center",
  },
  declineBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.selected,
    alignItems: "center",
    justifyContent: "center",
  },
  dmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
    marginBottom: 2,
  },
  dmMeta: { flex: 1, minWidth: 0, gap: 2 },
  dmTopLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  dmName: { flex: 1, color: colors.text, fontSize: 15, fontWeight: "600" },
  dmTime: { color: colors.mutedText, fontSize: 11 },
  dmPreview: { color: colors.mutedText, fontSize: 13 },
  emptyDms: {
    paddingHorizontal: 12,
    paddingVertical: 24,
    alignItems: "center",
  },
  emptyDmsText: {
    color: colors.mutedText,
    fontSize: 14,
    textAlign: "center",
  },
  channelList: { flex: 1 },
  channelContent: { padding: 10, paddingBottom: 16 },
  sectionTitle: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: "700",
    marginTop: 12,
    marginBottom: 6,
    marginHorizontal: 8,
  },
  channelLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  channel: {
    minHeight: 44,
    borderRadius: 10,
    flexGrow: 1,
    flexShrink: 1,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  activeChannel: { backgroundColor: colors.selected },
  channelLabel: {
    flex: 1,
    color: colors.body,
    fontSize: 15,
    fontWeight: "500",
  },
  activeChannelLabel: { color: colors.text, fontWeight: "600" },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.live,
  },
  join: {
    paddingHorizontal: 12,
    minHeight: 36,
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: colors.live,
  },
  joinText: { color: colors.rail, fontWeight: "700", fontSize: 13 },
  voiceMembersBox: {
    marginLeft: 12,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderColor: colors.divider,
    gap: 6,
    paddingVertical: 4,
  },
  participant: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 2,
  },
  participantName: { flex: 1, color: colors.body, fontSize: 13 },
  voiceDock: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#1b2822",
    borderTopWidth: 1,
    borderColor: colors.divider,
  },
  voiceDockText: {
    flex: 1,
    color: colors.live,
    fontSize: 13,
    fontWeight: "700",
  },
  userDock: {
    marginHorizontal: 10,
    marginVertical: 8,
    borderRadius: 15,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  userName: { color: colors.text, fontSize: 14, fontWeight: "700" },
  bellBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.dock,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  bellBadge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
});
