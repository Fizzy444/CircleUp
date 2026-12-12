import { colors } from "./colors";
import { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from "react";
import Feather from "@expo/vector-icons/Feather";
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Image,
  InteractionManager,
  Keyboard,
  Modal,
  KeyboardAvoidingView,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  Share,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  StyleSheet,
} from "react-native";
import Constants from "expo-constants";
import { router, Stack, useFocusEffect } from "expo-router";
import { GestureDetector } from "react-native-gesture-handler";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { createClient, watchRules } from "@circleup/shared/client";
import { createConversationCache, MESSAGE_PAGE_SIZE, mergeLatest } from "./chat-cache";
import LoadingMark from "./loading-mark";
import { MobileEmailVerification } from "./email-verification";
import { preloadSession, sessionStore } from "./session-store";
import {
  clearStartupCache,
  readStartupCache,
  writeStartupCache,
} from "./startup-cache";

const loadChat = () => import("./chat");
const MobileChat = lazy(() =>
  loadChat().then((module) => ({ default: module.MobileChat })),
);

const MobileAlbum = lazy(() =>
  import("./panels").then((module) => ({ default: module.MobileAlbum })),
);
const MobileExpenses = lazy(() =>
  import("./panels").then((module) => ({ default: module.MobileExpenses })),
);
const MobileLocation = lazy(() =>
  import("./panels").then((module) => ({ default: module.MobileLocation })),
);
const MobileCalls = lazy(() =>
  import("./calls").then((module) => ({ default: module.MobileCalls })),
);
const MobileEvents = lazy(() =>
  import("./calls").then((module) => ({ default: module.MobileEvents })),
);
const MobileRsvpRow = lazy(() =>
  import("./calls").then((module) => ({ default: module.MobileRsvpRow })),
);
import {
  sheetEnter,
  useConversationSlide,
  useSectionTransition,
} from "./motion";
import { Avatar, ChannelBrowser, IconButton } from "./navigation";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
/**
 * Resolve the API base URL, deriving the Metro host IP for physical devices on the same Wi-Fi.
 * @returns {string}
 */
function resolveApiBase() {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const rawScriptUrl =
    NativeModules?.SourceCode?.getConstants?.()?.scriptURL ||
    NativeModules?.SourceCode?.scriptURL ||
    "";
  const scriptUrl = /^https?:\/\//i.test(rawScriptUrl) ? rawScriptUrl : "";
  const hostUri =
    Constants.expoConfig?.hostUri ||
    Constants.expoGoConfig?.debuggerHost ||
    Constants.manifest2?.extra?.expoGo?.debuggerHost ||
    Constants.manifest2?.extra?.expoClient?.hostUri ||
    scriptUrl;
  const authority = hostUri.replace(/^[a-z]+:\/\//i, "").split("/")[0];
  const host = authority.startsWith("[")
    ? authority.replace(/:\d+$/, "")
    : authority.split(":")[0];
  if (host && !host.endsWith(".exp.direct")) {
    return `http://${host}:4000`;
  }
  return "http://127.0.0.1:4000";
}
const base = resolveApiBase();
void preloadSession();
const api = createClient(base, sessionStore);
const STARTUP_WARMUP_MS = 400;
const panelForTab = {
  Overview: "events",
  Events: "events",
  Map: "locations",
  Album: "photos",
  Expenses: "expenses",
};
const panelForEvent = {
  location_updated: "locations",
  photo_added: "photos",
  expense_updated: "expenses",
  event_updated: "events",
  event_reminder: "events",
};

function SectionLoading({ label }) {
  return (
    <View style={style.loadingWrap} accessibilityRole="progressbar">
      <ActivityIndicator color={colors.accent} />
      <Text style={style.subtitle}>Loading {label}…</Text>
    </View>
  );
}

const style = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.conversation },
  workspace: { flex: 1, overflow: "hidden" },
  navigationLayer: { ...StyleSheet.absoluteFillObject },
  callWorkspace: { flex: 1 },
  callWorkspaceWide: { flexDirection: "row" },
  callPane: { flex: 1, minWidth: 0, minHeight: 0 },
  callSplitStrip: { height: 196, flex: 0 },
  hiddenPane: { display: "none" },
  page: {
    flexGrow: 1,
    backgroundColor: colors.conversation,
    padding: 16,
    gap: 14,
  },
  authPage: {
    flexGrow: 1,
    justifyContent: "center",
    backgroundColor: colors.conversation,
    padding: 20,
  },
  authCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 20,
    gap: 14,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 4,
  },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.accent,
  },
  brandText: { color: colors.text, fontSize: 18, fontWeight: "700" },
  title: { fontSize: 22, fontWeight: "700", color: colors.text },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: colors.conversation,
    borderBottomWidth: 1,
    borderColor: colors.divider,
  },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  headerName: { flex: 1, minWidth: 0 },
  groupName: { color: colors.text, fontSize: 16, fontWeight: "700" },
  channelName: { color: colors.text, fontSize: 20, fontWeight: "700" },
  subtitle: { color: colors.mutedText, fontSize: 12 },
  groupCard: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  groupRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: 1,
    borderColor: colors.divider,
  },
  memberIdentity: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
  },
  liveBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#1d3328",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.live,
  },
  join: {
    minHeight: 34,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: colors.live,
  },
  joinText: { color: colors.rail, fontWeight: "700", fontSize: 13 },
  modalShade: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.60)",
  },
  memberSheet: {
    maxHeight: "85%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: colors.surface,
  },
  memberList: { padding: 14, gap: 12 },
  banner: {
    padding: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderColor: colors.divider,
    gap: 8,
  },
  error: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: colors.dangerText,
  },
  fieldWrap: { gap: 6 },
  fieldLabel: { color: colors.body, fontSize: 14, fontWeight: "600" },
  text: { color: colors.text, fontSize: 16 },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.input,
    color: colors.text,
    fontSize: 15,
  },
  button: {
    minHeight: 48,
    padding: 12,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButton: {
    minHeight: 46,
    padding: 12,
    borderRadius: 10,
    backgroundColor: colors.input,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 12,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 10,
  },
  row: {
    borderBottomWidth: 1,
    borderColor: colors.divider,
    paddingVertical: 10,
    gap: 6,
  },
  memberActionPill: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    backgroundColor: colors.accent,
    justifyContent: "center",
    alignItems: "center",
  },
  memberActionText: {
    color: colors.accentInk,
    fontSize: 13,
    fontWeight: "600",
  },
  settingsHero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.dock,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  swatchRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    paddingVertical: 4,
  },
  swatch: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  swatchSelected: {
    borderColor: colors.text,
  },
  dangerButton: {
    minHeight: 46,
    padding: 12,
    borderRadius: 10,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  successText: {
    color: colors.live,
    fontSize: 13,
    fontWeight: "600",
  },
  loadingWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingVertical: 48,
  },
});
export default function Mobile({ invite }) {
  const { width } = useWindowDimensions();
  const [user, setUser] = useState(null),
    [groups, setGroups] = useState([]),
    [group, setGroup] = useState(null),
    [preview, setPreview] = useState("");
  const [addressed, setAddressed] = useState(false),
    [code, setCode] = useState("");
  const [register, setRegister] = useState(false),
    [fields, setFields] = useState({}),
    [name, setName] = useState(""),
    [contact, setContact] = useState("");
  const [pendingEmail, setPendingEmail] = useState(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false),
    [warmingStartup, setWarmingStartup] = useState(false),
    [created, setCreated] = useState(""),
    [tab, setTab] = useState("Chat"),
    [panels, setPanels] = useState({}),
    [panelErrors, setPanelErrors] = useState({}),
    [pendingGroup, setPendingGroup] = useState(null),
    [messages, setMessages] = useState(null),
    [activeCall, setActiveCall] = useState(null),
    [ringing, setRinging] = useState(null);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const { locations, photos, expenses, events, calls } = panels;
  const [membersOpen, setMembersOpen] = useState(false);
  const [profileMemberId, setProfileMemberId] = useState(null);
  const [friendsData, setFriendsData] = useState({
    friends: [],
    incoming: [],
    outgoing: [],
  });
  const [dms, setDms] = useState([]);
  const [activeDm, setActiveDm] = useState(null);
  const [directCall, setDirectCall] = useState(null);
  const [directCallSplit, setDirectCallSplit] = useState(false);
  const directCallRequest = useRef(0);
  const accountId = useRef(null);
  accountId.current = user?.id ?? null;
  const [menuScope, setMenuScope] = useState("dms");
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editStatusText, setEditStatusText] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editAvatarColor, setEditAvatarColor] = useState("");
  const [settingsNotice, setSettingsNotice] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [verifyCode, setVerifyCode] = useState("");
  const activeGroupIdRef = useRef(null);
  const activeDmIdRef = useRef(null);
  const [chatCache] = useState(createConversationCache);
  const panelRequests = useRef(new Map());
  const cacheSession = useRef(0);
  const openRequest = useRef(0);
  const wsRef = useRef(null);
  const signalRef = useRef(null);
  const lastBootstrapAtRef = useRef(0);
  const prefetchTimerRef = useRef(null);
  const visiblePanel = panelForTab[tab];
  const visiblePanelRef = useRef(visiblePanel);
  visiblePanelRef.current = visiblePanel;
  const profileMember = group?.members.find(
    (member) => member.id === profileMemberId,
  );
  const memberSheetOpen = Boolean(group && (membersOpen || profileMember));
  useEffect(() => setProfileMemberId(null), [group?.id]);

  const openMemberProfile = useCallback((id) => {
    Keyboard.dismiss();
    setProfileMemberId(id);
  }, []);

  function closeMemberSheet() {
    if (profileMember) setProfileMemberId(null);
    else setMembersOpen(false);
  }

  const openNavigation = useCallback(() => {
    Keyboard.dismiss();
    setMenuScope(activeGroupIdRef.current ? "group" : "dms");
    setNavigationOpen(true);
  }, []);
  const openHome = useCallback(() => {
    setMenuScope("dms");
    if (!group && !pendingGroup && !activeDm) {
      setNavigationOpen(false);
    } else {
      setNavigationOpen(true);
    }
  }, [group, pendingGroup, activeDm]);
  useFocusEffect(
    useCallback(() => {
      if ((!group && !pendingGroup && !activeDm) || invite || Platform.OS !== "android") return;

      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          if (navigationOpen) {
            if (activeCall) {
              setNavigationOpen(false);
              setTab("Calls");
            } else if (directCall?.status === "active" && activeDm?.id === directCall.tid) {
              setNavigationOpen(false);
            } else if (!busy) {
              ++openRequest.current;
              activeGroupIdRef.current = null;
              activeDmIdRef.current = null;
              setGroup(null);
              setPendingGroup(null);
              setActiveDm(null);
              setMenuScope("dms");
              setNavigationOpen(false);
            }
          } else if (activeCall && tab === "Calls") {
            setTab("Chat");
          } else {
            openNavigation();
          }
          return true;
        },
      );
      return () => subscription.remove();
    }, [
      group,
      pendingGroup,
      activeDm,
      invite,
      navigationOpen,
      activeCall,
      directCall,
      busy,
      tab,
      openNavigation,
    ]),
  );
  const run = useCallback(async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, []);
  async function loadSocial() {
    const [f, d] = await Promise.all([
      api.request("/friends"),
      api.request("/dms"),
    ]);
    setFriendsData(f);
    setDms(d.threads ?? []);
  }
  async function prefetchGroup(id, timeoutMs) {
    if (activeGroupIdRef.current === id) return;
    const session = cacheSession.current;
    const key = "group:" + id;
    const entry = chatCache.get(key);
    if (entry?.messagesAt && Date.now() - entry.messagesAt < 30_000) return;
    try {
      const [groupData, page] = await Promise.all([
        entry?.group
          ? Promise.resolve(entry.group)
          : api.request("/groups/" + id, "GET", undefined, { timeoutMs }),
        api.request(
          "/groups/" + id + "/messages?limit=" + MESSAGE_PAGE_SIZE,
          "GET",
          undefined,
          { timeoutMs },
        ),
      ]);
      if (session !== cacheSession.current || activeGroupIdRef.current === id) return;
      const current = chatCache.get(key);
      if (current !== entry) return;
      chatCache.set(key, {
        ...current,
        group: groupData,
        messages: mergeLatest(
          current?.messages ?? [],
          page.messages ?? [],
          page.hasMore ?? false,
        ),
        hasMore: page.hasMore ?? false,
        messagesAt: Date.now(),
      });
    } catch {}
  }
  async function prefetchDm(id, timeoutMs) {
    if (activeDmIdRef.current === id) return;
    const session = cacheSession.current;
    const key = "dm:" + id;
    const entry = chatCache.get(key);
    if (entry?.messagesAt && Date.now() - entry.messagesAt < 30_000) return;
    try {
      const dm = await api.request(
        "/dms/" + id + "?limit=" + MESSAGE_PAGE_SIZE,
        "GET",
        undefined,
        { timeoutMs },
      );
      if (session !== cacheSession.current || activeDmIdRef.current === id) return;
      const current = chatCache.get(key);
      if (current !== entry) return;
      chatCache.set(key, {
        ...current,
        dm,
        messages: mergeLatest(
          current?.messages ?? [],
          dm.messages ?? [],
          dm.hasMore ?? false,
        ),
        hasMore: dm.hasMore ?? false,
        messagesAt: Date.now(),
      });
    } catch {}
  }
  function prefetchChats(groupList, threads) {
    const session = cacheSession.current;
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    InteractionManager.runAfterInteractions(() => {
      if (session !== cacheSession.current) return;
      prefetchTimerRef.current = setTimeout(() => {
        const tasks = [
          ...groupList.slice(0, 1).map((item) => () => prefetchGroup(item.id)),
          ...threads.slice(0, 2).map((item) => () => prefetchDm(item.id)),
        ];
        if (tasks.length) void loadChat().catch(() => {});
        void tasks.reduce(
          (chain, task) =>
            chain.then(() => {
              if (session === cacheSession.current) return task();
            }),
          Promise.resolve(),
        );
      }, 600);
    });
  }

  async function warmFirstConversation(group, thread) {
    if (!group && !thread) return;
    setWarmingStartup(true);
    let timer;
    try {
      await Promise.race([
        Promise.allSettled([
          loadChat(),
          group
            ? prefetchGroup(group.id, STARTUP_WARMUP_MS)
            : prefetchDm(thread.id, STARTUP_WARMUP_MS),
        ]),
        new Promise((resolve) => {
          timer = setTimeout(resolve, STARTUP_WARMUP_MS);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function load({ timeoutMs = 10_000, warmStartup = false, isActive = () => true } = {}) {
    let payload;
    try {
      payload = await api.request("/bootstrap", "GET", undefined, {
        timeoutMs,
      });
    } catch (error) {
      if (error?.status !== 404) throw error;
      const [me, grp, f, d] = await Promise.all([
        api.request("/me", "GET", undefined, { timeoutMs }),
        api.request("/groups", "GET", undefined, { timeoutMs }),
        api.request("/friends", "GET", undefined, { timeoutMs }),
        api.request("/dms", "GET", undefined, { timeoutMs }),
      ]);
      payload = {
        user: me,
        groups: grp,
        friends: f,
        dms: d.threads ?? [],
      };
    }
    if (!isActive()) return;
    const nextUser = payload.user;
    const nextGroups = payload.groups ?? [];
    const nextFriends = payload.friends ?? {
      friends: [],
      incoming: [],
      outgoing: [],
    };
    const nextDms = payload.dms ?? [];
    if (warmStartup) {
      await warmFirstConversation(nextGroups[0], nextDms[0]);
      if (!isActive()) return;
    }
    lastBootstrapAtRef.current = Date.now();
    setUser(nextUser);
    setGroups(nextGroups);
    setFriendsData(nextFriends);
    setDms(nextDms);
    if ("directCall" in payload) setDirectCall(payload.directCall ?? null);
    writeStartupCache(base, {
      user: nextUser,
      groups: nextGroups,
      friendsData: nextFriends,
      dms: nextDms,
    });
    prefetchChats(nextGroups, nextDms);
  }
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    let timer;
    const task = InteractionManager.runAfterInteractions(() => {
      timer = setTimeout(async () => {
        try {
          const Notifications = await import("expo-notifications");
          if (!active) return;
          const { status } = await Notifications.requestPermissionsAsync();
          if (!active || status !== "granted") return;
          const push = await Notifications.getDevicePushTokenAsync();
          if (active && push?.data) {
            await api.request("/me/push-token", "POST", {
              platform: push.type === "ios" ? "apns" : "fcm",
              token: String(push.data),
            });
          }
        } catch {}
      }, 400);
    });
    return () => {
      active = false;
      task.cancel();
      clearTimeout(timer);
    };
  }, [user?.id]);
  const openDm = useCallback(
    async (tid) => {
      const request = ++openRequest.current;
      const key = "dm:" + tid;
      const cached = chatCache.get(key);
      chatCache.touch(key);
      activeGroupIdRef.current = null;
      activeDmIdRef.current = tid;
      setPendingGroup(null);
      setNavigationOpen(false);
      if (cached?.dm) {
        setGroup(null);
        setActiveDm({
          ...cached.dm,
          messages: cached.messages ?? cached.dm.messages,
          hasMore: cached.hasMore ?? false,
        });
      }
      let dm;
      try {
        dm = await api.request("/dms/" + tid + "?limit=" + MESSAGE_PAGE_SIZE);
      } catch (error) {
        if (request !== openRequest.current) return;
        if (!cached?.dm || [403, 404].includes(error.status)) {
          chatCache.delete(key);
          activeDmIdRef.current = null;
          setGroup(null);
          setActiveDm(null);
        }
        throw error;
      }
      if (request !== openRequest.current) return;
      const latest = chatCache.get(key) ?? cached;
      const merged = mergeLatest(
        latest?.messages ?? [],
        dm.messages ?? [],
        dm.hasMore ?? false,
      );
      const next = { ...dm, messages: merged, hasMore: dm.hasMore ?? false };
      chatCache.set(key, {
        ...latest,
        dm: next,
        messages: merged,
        hasMore: next.hasMore,
        messagesAt: Date.now(),
      });
      setGroup(null);
      setActiveDm(next);
    },
    [api, chatCache],
  );

  const applyGroupPage = useCallback(
    (gid, page) => {
      const key = "group:" + gid;
      const cached = chatCache.get(key);
      const merged = mergeLatest(
        cached?.messages ?? [],
        page.messages ?? [],
        page.hasMore ?? false,
      );
      const data = { messages: merged, hasMore: page.hasMore ?? false };
      setMessages((current) => ({
        ...data,
        messages: mergeLatest(current?.messages, page.messages, data.hasMore),
      }));
      chatCache.set(key, {
        ...cached,
        messages: merged,
        hasMore: data.hasMore,
        messagesAt: Date.now(),
      });
    },
    [chatCache],
  );

  const applyDm = useCallback(
    (tid, dm) => {
      const key = "dm:" + tid;
      const cached = chatCache.get(key);
      const merged = mergeLatest(
        cached?.messages ?? [],
        dm.messages ?? [],
        dm.hasMore ?? false,
      );
      const next = { ...dm, messages: merged, hasMore: dm.hasMore ?? false };
      setActiveDm((current) => ({
        ...next,
        messages: mergeLatest(
          current?.id === tid ? current.messages : cached?.messages,
          dm.messages,
          next.hasMore,
        ),
      }));
      chatCache.set(key, {
        ...cached,
        dm: next,
        messages: merged,
        hasMore: next.hasMore,
        messagesAt: Date.now(),
      });
    },
    [chatCache],
  );

  const reloadGroupChat = useCallback(async () => {
    const id = activeGroupIdRef.current;
    if (!id) return;
    const generation = openRequest.current;
    const next = await api.request(
      "/groups/" + id + "/messages?limit=" + MESSAGE_PAGE_SIZE,
    );
    if (generation === openRequest.current) applyGroupPage(id, next);
  }, [api, applyGroupPage]);

  const reloadDmChat = useCallback(async () => {
    const id = activeDmIdRef.current;
    if (!id) return;
    const generation = openRequest.current;
    const next = await api.request(
      "/dms/" + id + "/messages?limit=" + MESSAGE_PAGE_SIZE,
    );
    if (generation !== openRequest.current) return;
    const key = "dm:" + id;
    const cached = chatCache.get(key);
    const merged = mergeLatest(
      cached?.messages ?? [],
      next.messages ?? [],
      next.hasMore ?? false,
    );
    const hasMore = next.hasMore ?? false;
    chatCache.set(key, {
      ...cached,
      messages: merged,
      hasMore,
      messagesAt: Date.now(),
    });
    setActiveDm((current) =>
      current?.id === id
        ? { ...current, messages: mergeLatest(current.messages, next.messages, hasMore), hasMore }
        : current,
    );
  }, [api, chatCache]);

  const dmChatData = useMemo(
    () => ({ messages: activeDm?.messages, hasMore: activeDm?.hasMore }),
    [activeDm],
  );

  const openAlbumTab = useCallback(() => setTab("Album"), []);

  const refreshDirectCall = useCallback(async () => {
    const id = accountId.current;
    if (!id) return;
    const request = ++directCallRequest.current;
    const { call } = await api.request("/dms/calls/current");
    if (accountId.current === id && directCallRequest.current === request) setDirectCall(call);
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setDirectCall(null);
      return;
    }
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshDirectCall().catch(() => {});
    });
    return () => listener.remove();
  }, [user?.id, refreshDirectCall]);

  useEffect(() => {
    if (!directCall) return;
    const delay = Math.max(0, new Date(directCall.expiresAt).getTime() - Date.now());
    const timer = setTimeout(() => {
      void refreshDirectCall().catch(() => setDirectCall((current) => current === directCall ? null : current));
    }, delay + 100);
    return () => clearTimeout(timer);
  }, [directCall, refreshDirectCall]);

  function startDirectCall(kind) {
    if (busy || directCall || activeCall) return;
    Keyboard.dismiss();
    setDirectCallSplit(false);
    run(async () => {
      await api.request(`/dms/${activeDm.id}/call`, "POST", { kind });
      await refreshDirectCall();
    });
  }

  function changeDirectCall(action) {
    if (!directCall || busy || (action === "answer" && activeCall)) return;
    Keyboard.dismiss();
    run(async () => {
      if (action === "answer") {
        setDirectCallSplit(false);
        if (activeDm?.id !== directCall.tid) await openDm(directCall.tid);
        else setNavigationOpen(false);
      }
      try {
        await api.request(`/dms/${directCall.tid}/call/${directCall.id}/${action}`, "POST");
      } finally {
        await refreshDirectCall();
      }
    });
  }
  async function sendFriendRequest(payload) {
    let createdRequest = null;
    await run(async () => {
      createdRequest = await api.request("/friends/requests", "POST", payload);
      await loadSocial();
    });
    return createdRequest;
  }
  function acceptFriendRequest(id) {
    return run(async () => {
      await api.request("/friends/requests/" + id + "/accept", "POST");
      await loadSocial();
    });
  }
  function friendAction(uid, inProfile = false) {
    if (uid === user.id) return null;
    const friend = friendsData.friends.find((person) => person.id === uid);
    const incoming = friendsData.incoming.find(
      (request) => request.uid === uid,
    );
    if (friendsData.outgoing.some((request) => request.uid === uid)) {
      return (
        <Text accessibilityLiveRegion="polite" style={style.subtitle}>
          {inProfile ? "Friend request sent" : "Requested"}
        </Text>
      );
    }
    const acceptLabel = inProfile ? "Accept friend" : "Accept";
    const label = friend ? "Message" : incoming ? acceptLabel : "Add friend";
    const onPress = friend
      ? () =>
          run(async () => {
            const tid =
              friend.dmThreadId ||
              (await api.request("/dms", "POST", { uid })).id;
            await openDm(tid);
            setMembersOpen(false);
          })
      : incoming
        ? () => acceptFriendRequest(incoming.id)
        : () => sendFriendRequest({ uid });
    return (
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={inProfile ? style.button : style.memberActionPill}
        onPress={onPress}
      >
        <Text style={style.memberActionText}>{label}</Text>
      </Pressable>
    );
  }
  const refreshPanel = useCallback((id, panel, force = false) => {
    if (!id || activeGroupIdRef.current !== id) return Promise.resolve();
    const key = "group:" + id;
    const requestKey = `${id}:${panel}`;
    const generation = openRequest.current;
    const previous = panelRequests.current.get(requestKey);
    if (!force && previous?.generation === generation) return previous.promise;

    const request = { generation };
    const isCurrent = () =>
      generation === openRequest.current &&
      activeGroupIdRef.current === id &&
      panelRequests.current.get(requestKey) === request;
    request.promise = api.request(`/groups/${id}/${panel}`)
      .then((data) => {
        if (!isCurrent()) return;
        const cached = chatCache.get(key);
        const next = { ...cached?.panels, [panel]: data };
        chatCache.set(key, { ...cached, panels: next });
        setPanels(next);
        setPanelErrors((current) => ({ ...current, [panel]: null }));
        return data;
      })
      .catch((error) => {
        if (!isCurrent()) return;
        setPanelErrors((current) => ({ ...current, [panel]: error.message }));
        throw error;
      })
      .finally(() => {
        if (panelRequests.current.get(requestKey) === request) {
          panelRequests.current.delete(requestKey);
        }
      });
    panelRequests.current.set(requestKey, request);
    return request.promise;
  }, [chatCache]);

  const groupId = group?.id;
  useEffect(() => {
    if (groupId && visiblePanel) {
      void refreshPanel(groupId, visiblePanel).catch(() => {});
    }
  }, [groupId, visiblePanel, refreshPanel]);

  useEffect(() => {
    // The group header needs to know whether to offer Join or Start.
    if (groupId) void refreshPanel(groupId, "calls").catch(() => {});
  }, [groupId, refreshPanel]);

  const open = useCallback(
    async (summary) => {
      const id = summary.id;
      const request = ++openRequest.current;
      const key = "group:" + id;
      const cached = chatCache.get(key);
      chatCache.touch(key);
      const switching =
        activeGroupIdRef.current !== id || Boolean(activeDmIdRef.current);
      activeGroupIdRef.current = id;
      activeDmIdRef.current = null;
      setTab("Chat");
      setActiveCall(null);
      setRinging(null);
      setMenuScope("group");
      setNavigationOpen(false);
      setCreated("");
      setContact("");
      setActiveDm(null);
      if (switching) {
        setGroup(cached?.group ?? null);
        setPendingGroup(cached?.group ? null : summary);
        setMessages(cached?.messages ? {
          messages: cached.messages,
          hasMore: cached.hasMore,
        } : null);
        setPanels(cached?.panels ?? {});
        setPanelErrors({});
      }
      const details = api.request(`/groups/${id}`).then((data) => {
        if (request !== openRequest.current) return;
        chatCache.set(key, { ...chatCache.get(key), group: data });
        setGroup(data);
        setPendingGroup(null);
      }).catch((error) => {
        if (request !== openRequest.current) return;
        if (!cached?.group || [403, 404].includes(error.status)) {
          chatCache.delete(key);
          activeGroupIdRef.current = null;
          setGroup(null);
          setPendingGroup(null);
          setMenuScope("dms");
        }
        throw error;
      });
      const page = api.request(`/groups/${id}/messages?limit=${MESSAGE_PAGE_SIZE}`)
        .then((data) => {
          if (request === openRequest.current && activeGroupIdRef.current === id) {
            applyGroupPage(id, data);
          }
        });
      const [detailsResult, pageResult] = await Promise.allSettled([details, page]);
      if (request !== openRequest.current) return;
      if (detailsResult.status === "rejected") throw detailsResult.reason;
      if (pageResult.status === "rejected") throw pageResult.reason;
    },
    [applyGroupPage, chatCache],
  );
  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        const inviteTask = invite
          ? api
              .request("/invites/" + invite, "GET", undefined, {
                timeoutMs: 8000,
              })
              .then((invitation) => {
                if (!active) return;
                setPreview(invitation.name);
                setAddressed(invitation.addressed);
              })
              .catch((e) => {
                if (active) setError(e.message);
              })
          : Promise.resolve();

        const session = await preloadSession();
        if (!active) return;

        if (session) {
          const cached = readStartupCache(base);
          if (cached?.user?.emailVerified) {
            setUser(cached.user);
            setGroups(cached.groups ?? []);
            setFriendsData(
              cached.friendsData ?? {
                friends: [],
                incoming: [],
                outgoing: [],
              },
            );
            setDms(cached.dms ?? []);
            setReady(true);
          }
          await Promise.all([
            inviteTask,
            load({
              warmStartup: !cached?.user?.emailVerified && !invite,
              isActive: () => active,
            }).catch((e) => {
              if (!active) return;
              if (e?.status === 401 || e?.code === "EMAIL_VERIFICATION_REQUIRED") {
                ++cacheSession.current;
                ++openRequest.current;
                activeGroupIdRef.current = null;
                activeDmIdRef.current = null;
                clearStartupCache();
                chatCache.clear();
                setGroup(null);
                setActiveDm(null);
                setPendingGroup(null);
                setUser(null);
                setGroups([]);
                setDms([]);
                setFriendsData({ friends: [], incoming: [], outgoing: [] });
              }
              setError(e.message);
            }),
          ]);
        } else {
          await inviteTask;
        }
      } finally {
        if (active) {
          setWarmingStartup(false);
          setReady(true);
        }
      }
    }
    void boot();
    return () => {
      active = false;
      if (prefetchTimerRef.current) {
        clearTimeout(prefetchTimerRef.current);
        prefetchTimerRef.current = null;
      }
    };
  }, [invite]);
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const stop = watchRules(
      base.replace(/^http/, "ws") + "/events",
      async (event) => {
        const type = event?.type;
        if (type === "rtc:signal") {
          await signalRef.current?.(event)?.catch(() => {});
          return;
        }
        if (type === "dm_call" || type === "connected" || type === "friend_updated") {
          const freshBootstrap =
            type === "connected" &&
            Date.now() - lastBootstrapAtRef.current < 3000;
          if (!freshBootstrap) void refreshDirectCall().catch(() => {});
          if (type === "dm_call") return;
        }
        if (type === "profile_updated") {
          try {
            const [me, fr, d] = await Promise.all([
              api.request("/me"),
              api.request("/friends"),
              api.request("/dms"),
            ]);
            if (active) {
              setUser(me);
              setFriendsData(fr);
              setDms(d.threads ?? []);
            }
            const dmId = activeDmIdRef.current;
            if (dmId) {
              const dm = await api.request(
                "/dms/" + dmId + "?limit=" + MESSAGE_PAGE_SIZE,
              );
              if (active && activeDmIdRef.current === dmId)
                applyDm(dmId, dm);
            }
            const groupId = activeGroupIdRef.current;
            if (groupId) {
              const [g, msg] = await Promise.all([
                api.request("/groups/" + groupId),
                api.request(
                  "/groups/" +
                    groupId +
                    "/messages?limit=" +
                    MESSAGE_PAGE_SIZE,
                ),
              ]);
              if (active && activeGroupIdRef.current === groupId) {
                const key = "group:" + groupId;
                chatCache.set(key, { ...chatCache.get(key), group: g });
                setGroup(g);
                applyGroupPage(groupId, msg);
              }
            }
          } catch {}
          return;
        }
        if (type === "friend_updated") {
          try {
            const [f, d] = await Promise.all([
              api.request("/friends"),
              api.request("/dms"),
            ]);
            if (active) {
              setFriendsData(f);
              setDms(d.threads ?? []);
            }
          } catch {}
          return;
        }
        if (type === "dm_message") {
          try {
            const d = await api.request("/dms");
            if (active) setDms(d.threads ?? []);
            if (activeDmIdRef.current && event.tid === activeDmIdRef.current) {
              const tid = activeDmIdRef.current;
              const dm = await api.request(
                "/dms/" + tid + "?limit=" + MESSAGE_PAGE_SIZE,
              );
              if (active && activeDmIdRef.current === tid) applyDm(tid, dm);
            }
          } catch {}
          return;
        }
        const gid = activeGroupIdRef.current;
        if (!gid) return;
        if (event?.gid && event.gid !== gid) return;
        const generation = openRequest.current;
        const isCurrent = () =>
          active && generation === openRequest.current && activeGroupIdRef.current === gid;
        if (type === "call_ringing" && event.startedBy !== user?.id) {
          setRinging(event);
        }
        if (type === "call_ended") {
          setRinging((prev) => (prev?.callId === event.callId ? null : prev));
          setActiveCall((prev) =>
            prev?.call?.id === event.callId ? null : prev,
          );
        }
        try {
          if (type === "chat_message") {
            await reloadGroupChat();
            return;
          }
          const updatedPanel = panelForEvent[type];
          if (updatedPanel) {
            const cached = chatCache.get("group:" + gid);
            if (visiblePanelRef.current === updatedPanel || cached?.panels?.[updatedPanel]) {
              await refreshPanel(gid, updatedPanel, true);
            }
            return;
          }
          if (
            type === "call_ringing" ||
            type === "call_updated" ||
            type === "call_ended"
          ) {
            const cal = await refreshPanel(gid, "calls", true);
            if (isCurrent() && cal && (!cal.enabled || !cal.activeCalls?.length)) {
              setActiveCall(null);
              setRinging(null);
            }
            return;
          }
          await Promise.all([
            api.request("/groups/" + gid).then((g) => {
              if (!isCurrent()) return;
              const key = "group:" + gid;
              chatCache.set(key, { ...chatCache.get(key), group: g });
              setGroup(g);
              setPendingGroup(null);
            }),
            reloadGroupChat(),
            refreshPanel(gid, "calls", true).then((cal) => {
              if (isCurrent() && cal && (!cal.enabled || !cal.activeCalls?.length)) {
                setActiveCall(null);
                setRinging(null);
              }
            }),
            visiblePanelRef.current && refreshPanel(gid, visiblePanelRef.current, true),
          ]);
        } catch (e) {
          if (isCurrent()) setError(e.message);
        }
      },
      () => api.token(),
    );
    wsRef.current = stop;
    return () => {
      active = false;
      wsRef.current = null;
      stop();
    };
  }, [user?.id, applyDm, applyGroupPage, chatCache, refreshDirectCall, refreshPanel, reloadGroupChat]);
  function button(label, fn, secondary = false) {
    return (
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={secondary ? style.secondaryButton : style.button}
        onPress={() => run(fn)}
      >
        <Text
          style={{
            color: secondary ? colors.body : colors.accentInk,
            fontSize: 16,
            fontWeight: "600",
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  function input(label, value, set, props = {}) {
    return (
      <View style={style.fieldWrap}>
        <Text style={style.fieldLabel}>{label}</Text>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.mutedText}
          style={style.input}
          value={value || ""}
          onChangeText={set}
          {...props}
        />
      </View>
    );
  }
  function credential(key, label, props) {
    return input(
      label,
      fields[key],
      (v) => setFields({ ...fields, [key]: v }),
      props,
    );
  }
  async function decide(d) {
    await api.request("/invites/" + invite + "/" + d, "POST");
    router.replace("/");
  }
  function startCall(eventId) {
    if (directCall) return Alert.alert("End your direct call before starting a group call.");
    run(async () => {
      const joined = await api.request(
        "/groups/" + group.id + "/calls",
        "POST",
        eventId ? { eventId } : {},
      );
      setActiveCall(joined);
      setRinging(null);
      setTab("Calls");
      await refreshPanel(group.id, "calls", true);
    });
  }
  function joinCall(callId) {
    if (directCall) return Alert.alert("End your direct call before joining a group call.");
    run(async () => {
      const joined = await api.request(
        "/groups/" + group.id + "/calls/" + callId + "/join",
        "POST",
      );
      setActiveCall(joined);
      setRinging(null);
      setTab("Calls");
      await refreshPanel(group.id, "calls", true);
    });
  }
  function leaveCall(callId) {
    run(async () => {
      await api.request(
        "/groups/" + group.id + "/calls/" + callId + "/leave",
        "POST",
      );
      setActiveCall(null);
      await refreshPanel(group.id, "calls", true);
    });
  }
  function endCall(callId) {
    run(async () => {
      await api.request(
        "/groups/" + group.id + "/calls/" + callId + "/end",
        "POST",
      );
      setActiveCall(null);
      await refreshPanel(group.id, "calls", true);
    });
  }

  function openProfileSettings() {
    setEditName(user?.name || "");
    setEditStatusText(user?.statusText || "");
    setEditBio(user?.bio || "");
    setEditAvatarColor(user?.avatarColor || "");
    setSettingsNotice("");
    setCurrentPassword("");
    setNewPassword("");
    setVerifyCode("");
    setSettingsOpen(true);
  }

  async function pickProfileAvatar() {
    await run(async () => {
      const ImagePicker = await import("expo-image-picker");
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      const response = await fetch(asset.uri);
      const blob = await response.blob();
      const contentType = asset.mimeType || blob.type || "image/jpeg";
      await api.upload("/me/avatar", blob, contentType);
      const updated = await api.request("/me");
      setUser(updated);
      setSettingsNotice("Profile icon updated.");
    });
  }

  async function signOut() {
    await run(async () => {
      if (directCall) {
        await api.request(`/dms/${directCall.tid}/call/${directCall.id}/end`, "POST");
        setDirectCall(null);
      }
      if (activeCall) {
        await api.request(
          "/groups/" + group.id + "/calls/" + activeCall.call.id + "/leave",
          "POST",
        );
        setActiveCall(null);
      }
      await api.logout();
      clearStartupCache();
      ++cacheSession.current;
      ++openRequest.current;
      activeGroupIdRef.current = null;
      activeDmIdRef.current = null;
      chatCache.clear();
      setSettingsOpen(false);
      setNavigationOpen(false);
      setGroup(null);
      setActiveDm(null);
      setPendingGroup(null);
      setPanels({});
      setMessages(null);
      setUser(null);
      setGroups([]);
      setDms([]);
      setFriendsData({ friends: [], incoming: [], outgoing: [] });
    });
  }
  const callsEnabled = Boolean(
    calls?.enabled ?? group?.rules["feature.calls_enabled"],
  );
  const availableCall =
    calls?.activeCalls?.find((call) => call.id === activeCall?.call.id) ??
    calls?.activeCalls?.[0];
  const groupHeading = group ?? pendingGroup;
  const groupHeader = groupHeading && !(activeCall && tab === "Calls") && (
    <>
      <View style={style.header}>
        <IconButton
          name="arrow-left"
          label="Back to channels"
          expanded={navigationOpen}
          onPress={openNavigation}
        />
        <View style={style.headerName}>
          <View style={style.headerTitleRow}>
            {tab === "Chat" && (
              <Feather
                name="hash"
                size={20}
                color={colors.body}
                accessible={false}
              />
            )}
            <Text
              accessibilityRole="header"
              style={style.channelName}
              numberOfLines={1}
            >
              {tab}
            </Text>
          </View>
          <Text style={style.subtitle} numberOfLines={1}>
            {groupHeading.name}
            {groupHeading.locked ? " · Locked" : groupHeading.draft ? " · Forming group" : ""}
          </Text>
        </View>
        {group && callsEnabled && !group.locked && !activeCall && (
          <IconButton
            name="phone"
            label={availableCall ? "Join call" : "Start group call"}
            disabled={busy}
            onPress={() =>
              availableCall ? joinCall(availableCall.id) : startCall()
            }
          />
        )}
        {group && (
          <IconButton
            name="users"
            label="Members"
            expanded={membersOpen}
            onPress={() => setMembersOpen(true)}
          />
        )}
      </View>
      {group && availableCall && tab !== "Calls" && !(activeCall && tab === "Chat") && (
        <View style={style.liveBanner}>
          <View style={style.liveDot} />
          <Text
            style={[
              style.subtitle,
              style.headerName,
              { color: colors.text, fontWeight: "600" },
            ]}
            numberOfLines={2}
          >
            {availableCall.eventTitle || "Group Call"} ·{" "}
            {
              availableCall.participants.filter((p) => p.status === "joined")
                .length
            }{" "}
            in voice
          </Text>
          {activeCall ? (
            <IconButton
              name="chevron-up"
              label="Open call"
              onPress={() => setTab("Calls")}
            />
          ) : (
            callsEnabled &&
            !group.locked && (
              <Pressable
                accessibilityRole="button"
                onPress={() => joinCall(availableCall.id)}
                disabled={busy}
                style={style.join}
              >
                <Text style={style.joinText}>Join</Text>
              </Pressable>
            )
          )}
        </View>
      )}
      {ringing && !activeCall && tab !== "Calls" && (
        <View style={style.banner}>
          <Text style={style.text}>
            Incoming call from {ringing.startedByName || group.name}
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {button("Decline", async () => {
              await api.request(
                "/groups/" + group.id + "/calls/" + ringing.callId + "/decline",
                "POST",
              );
              setRinging(null);
              await refreshPanel(group.id, "calls", true);
            })}
          </View>
        </View>
      )}
    </>
  );

  const callScreen = group && (
    <MobileCalls
      api={api}
      group={group}
      user={user}
      data={calls}
      activeCall={activeCall}
      onStart={startCall}
      onJoin={joinCall}
      onLeave={leaveCall}
      onEnd={endCall}
      split={tab === "Chat"}
      onSplitChange={(split) => setTab(split ? "Chat" : "Calls")}
      sendSignal={(payload) => wsRef.current?.send(payload)}
      registerSignalHandler={(fn) => {
        signalRef.current = fn;
      }}
      run={run}
      busy={busy}
    />
  );

  const chatScreen = group && (
    <MobileChat
      key={group.id}
      api={api}
      group={group}
      user={user}
      data={messages}
      album={photos}
      onLoadAlbum={() => refreshPanel(group.id, "photos")}
      base={base}
      onOpenProfile={openMemberProfile}
      onOpenAlbum={openAlbumTab}
      reload={reloadGroupChat}
      run={run}
      busy={busy}
    />
  );

  function panelContent(panel, label, content) {
    if (panels[panel]) {
      return <Suspense fallback={<SectionLoading label={label} />}>{content}</Suspense>;
    }
    if (panelErrors[panel]) {
      return (
        <View style={style.card}>
          <Text style={style.text}>{panelErrors[panel]}</Text>
          {button("Retry " + label, () => refreshPanel(group.id, panel, true), true)}
        </View>
      );
    }
    return <SectionLoading label={label} />;
  }

  const signedInWorkspace = Boolean(ready && user && !invite);
  const hasConversation = signedInWorkspace && Boolean(groupHeading || activeDm);
  const showMainMenu =
    signedInWorkspace && (navigationOpen || !hasConversation);
  const { left, right, bottom } = useSafeAreaInsets();
  const { height: keyboardHeight } = useReanimatedKeyboardAnimation();
  const keyboardPadding = useAnimatedStyle(() => ({
    paddingBottom: signedInWorkspace
      ? Math.max(0, -keyboardHeight.get() - bottom)
      : 0,
  }));
  const { slide, gesture } = useConversationSlide({
    active: hasConversation,
    menuOpen: showMainMenu,
    width: Math.max(1, width - left - right),
    openMenu: openNavigation,
  });
  const conversationSection = groupHeading
    ? `group:${groupHeading.id}:${tab}`
    : activeDm && `dm:${activeDm.id}`;
  const workspaceMotion = useSectionTransition(
    showMainMenu ? null : conversationSection,
  );
  const directStage = directCall?.status === "active" && directCall.tid === activeDm?.id && !group;
  const dmHeader = activeDm && !group && (
    <View style={style.header}>
      <IconButton
        name="arrow-left"
        label="Back to messages"
        expanded={navigationOpen}
        onPress={() => {
          Keyboard.dismiss();
          setMenuScope("dms");
          setNavigationOpen(true);
        }}
      />
      <Avatar
        name={activeDm.peer.name}
        size={32}
        avatarUrl={activeDm.peer.avatarUrl}
        avatarColor={activeDm.peer.avatarColor}
        base={base}
        online
      />
      <View style={style.headerName}>
        <Text
          accessibilityRole="header"
          style={style.groupName}
          numberOfLines={1}
        >
          {activeDm.peer.name}
        </Text>
        <Text style={style.subtitle} numberOfLines={1}>
          Private chat
        </Text>
      </View>
      {!directCall && (
        <>
          <IconButton name="phone" label="Start voice call" disabled={busy || Boolean(activeCall)} onPress={() => startDirectCall("voice")} />
          <IconButton name="video" label="Start video call" disabled={busy || Boolean(activeCall)} onPress={() => startDirectCall("video")} />
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView
      edges={
        user && !invite
          ? ["top", "bottom", "left", "right"]
          : ["bottom", "left", "right"]
      }
      style={style.shell}
    >
      <Stack.Screen
        options={{ headerShown: Boolean((ready && !user) || invite) }}
      />
      <KeyboardAvoidingView
        style={style.shell}
        enabled={!signedInWorkspace}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <Animated.View style={[style.shell, keyboardPadding]}>
          {Boolean(error) && !memberSheetOpen && (
            <Text accessibilityRole="alert" style={style.error}>
              {error}
            </Text>
          )}
          {directCall && !directStage && !invite && (
            <View style={style.banner}>
              <Text accessibilityLiveRegion="polite" style={style.text}>
                {directCall.status === "active"
                  ? `${directCall.kind === "video" ? "Video" : "Voice"} call with ${directCall.peer.name}`
                  : directCall.startedBy === user.id
                    ? `Calling ${directCall.peer.name}…`
                    : `${directCall.kind === "video" ? "Video" : "Voice"} call from ${directCall.peer.name}`}
              </Text>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                {directCall.status === "active" ? button("Open call", () => openDm(directCall.tid)) : directCall.startedBy !== user.id && !activeCall && (
                  <Pressable accessibilityRole="button" disabled={busy} style={style.button} onPress={() => changeDirectCall("answer")}>
                    <Text style={style.joinText}>Answer</Text>
                  </Pressable>
                )}
                <Pressable accessibilityRole="button" disabled={busy} style={style.secondaryButton} onPress={() => changeDirectCall("end")}>
                  <Text style={style.text}>
                    {directCall.status === "active" ? "Hang up" : directCall.startedBy === user.id ? "Cancel" : "Decline"}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
          <View style={style.workspace}>
            <GestureDetector gesture={gesture}>
              <Animated.View
                style={[
                  style.shell,
                  slide,
                  { zIndex: hasConversation ? 1 : 0 },
                ]}
                pointerEvents={showMainMenu ? "none" : "auto"}
                accessibilityElementsHidden={showMainMenu}
                importantForAccessibility={
                  showMainMenu ? "no-hide-descendants" : "auto"
                }
              >
                {group && memberSheetOpen && (
                  <Modal
                    visible
                    transparent
                    onRequestClose={closeMemberSheet}
                  >
                    <SafeAreaView style={style.modalShade}>
                      <Animated.View
                        entering={sheetEnter}
                        style={style.memberSheet}
                        accessibilityViewIsModal
                      >
                        <View style={style.header}>
                          <Text style={[style.groupName, style.headerName]}>
                            {profileMember ? "Member profile" : "Group members"}
                          </Text>
                          <IconButton
                            name={
                              profileMember && membersOpen ? "arrow-left" : "x"
                            }
                            label={
                              profileMember
                                ? membersOpen
                                  ? "Back to group members"
                                  : "Close member profile"
                                : "Close members"
                            }
                            onPress={closeMemberSheet}
                          />
                        </View>
                        {Boolean(error) && (
                          <Text accessibilityRole="alert" style={style.error}>
                            {error}
                          </Text>
                        )}
                        {profileMember ? (
                          <ScrollView
                            key="profile"
                            contentContainerStyle={style.memberList}
                          >
                            <View style={style.settingsHero}>
                              <Avatar
                                name={profileMember.name}
                                size={64}
                                avatarUrl={profileMember.avatarUrl}
                                avatarColor={profileMember.avatarColor}
                                base={base}
                              />
                              <View style={style.headerName}>
                                <Text
                                  accessibilityRole="header"
                                  style={style.groupName}
                                >
                                  {profileMember.name}
                                </Text>
                                {Boolean(profileMember.statusText) && (
                                  <Text style={style.text}>
                                    {profileMember.statusText}
                                  </Text>
                                )}
                                <Text style={style.subtitle}>
                                  {profileMember.id === group.owner
                                    ? "Owner"
                                    : "Member"}
                                  {" · "}
                                  {group.name}
                                </Text>
                              </View>
                            </View>
                            <View style={style.card}>
                              <Text
                                accessibilityRole="header"
                                style={style.fieldLabel}
                              >
                                About me
                              </Text>
                              <Text style={style.text}>
                                {profileMember.bio || "No bio yet."}
                              </Text>
                            </View>
                            {friendAction(profileMember.id, true)}
                          </ScrollView>
                        ) : (
                          <ScrollView
                            key="members"
                            contentContainerStyle={style.memberList}
                          >
                            {["Owner", "Members"].map((role) => (
                              <View key={role}>
                                <Text style={style.subtitle}>{role}</Text>
                                {group.members
                                  .filter(
                                    (member) =>
                                      (member.id === group.owner) ===
                                      (role === "Owner"),
                                  )
                                  .map((member) => (
                                    <View
                                      key={member.id}
                                      style={style.groupRow}
                                    >
                                      <Pressable
                                        style={style.memberIdentity}
                                        accessibilityRole="button"
                                        accessibilityLabel={`View ${member.name}'s profile`}
                                        onPress={() =>
                                          openMemberProfile(member.id)
                                        }
                                        android_ripple={{
                                          color: colors.divider,
                                        }}
                                      >
                                        <Avatar
                                          name={member.name}
                                          size={34}
                                          avatarUrl={member.avatarUrl}
                                          avatarColor={member.avatarColor}
                                          base={base}
                                          online={member.id === user.id}
                                        />
                                        <Text
                                          style={[style.text, style.headerName]}
                                          numberOfLines={1}
                                        >
                                          {member.name}
                                          {member.id === user.id
                                            ? " (you)"
                                            : ""}
                                        </Text>
                                      </Pressable>
                                      {friendAction(member.id)}
                                    </View>
                                  ))}
                              </View>
                            ))}
                            <Pressable
                              accessibilityRole="button"
                              style={style.button}
                              onPress={() => {
                                setMembersOpen(false);
                                setTab("Overview");
                              }}
                            >
                              <Text style={{ color: colors.accentInk }}>
                                Open group overview
                              </Text>
                            </Pressable>
                          </ScrollView>
                        )}
                      </Animated.View>
                    </SafeAreaView>
                  </Modal>
                )}
                 <View style={style.shell}>
                   {groupHeader}
                   {dmHeader}
                   {pendingGroup && (
                     <Animated.View style={[style.shell, workspaceMotion]}>
                       <SectionLoading label="chat" />
                     </Animated.View>
                   )}
                   {activeDm && !group && (
                     <Animated.View style={[style.callWorkspace, workspaceMotion]}>
                      {directStage && (
                        <View style={[style.callPane, directCallSplit && style.callSplitStrip]}>
                          <Suspense fallback={<SectionLoading label="call" />}>
                             <MobileCalls dm={activeDm} user={user} activeCall={{ call: directCall }}
                               onLeave={() => changeDirectCall("end")}
                               split={directCallSplit} onSplitChange={(split) => {
                                 if (!split) Keyboard.dismiss();
                                 setDirectCallSplit(split);
                               }}
                               sendSignal={(payload) => wsRef.current?.send(payload)}
                               registerSignalHandler={(fn) => { signalRef.current = fn; }}
                               busy={busy}
                             />
                          </Suspense>
                        </View>
                      )}
                      <View style={[style.callPane, directStage && !directCallSplit && style.hiddenPane]}>
                         <Suspense fallback={<SectionLoading label="messages" />}>
                          <MobileChat
                            key={activeDm.id}
                            api={api}
                            dm={activeDm}
                            user={user}
                            data={dmChatData}
                            base={base}
                            reload={reloadDmChat}
                            run={run}
                            busy={busy}
                          />
                        </Suspense>
                       </View>
                     </Animated.View>
                  )}
                  {group && (
                     <Animated.View
                       style={[
                         style.callWorkspace,
                         workspaceMotion,
                        width >= 760 && style.callWorkspaceWide,
                        tab !== "Chat" &&
                          !(activeCall && tab === "Calls") &&
                          style.hiddenPane,
                      ]}
                    >
                      {activeCall && (
                        <View
                          style={[
                            style.callPane,
                            tab === "Chat" &&
                              width < 760 &&
                              style.callSplitStrip,
                          ]}
                        >
                           <Suspense fallback={<SectionLoading label="call" />}>
                             {callScreen}
                           </Suspense>
                        </View>
                      )}
                      <View
                        style={[
                          style.callPane,
                          tab !== "Chat" && style.hiddenPane,
                        ]}
                      >
                         {messages ? (
                           <Suspense fallback={<SectionLoading label="messages" />}>
                             {chatScreen}
                           </Suspense>
                         ) : error ? (
                           button("Retry messages", reloadGroupChat, true)
                         ) : (
                           <SectionLoading label="messages" />
                         )}
                       </View>
                     </Animated.View>
                  )}
                   {!pendingGroup && (!activeDm || group) &&
                    (!group ||
                      (tab !== "Chat" && !(activeCall && tab === "Calls"))) && (
                       <Animated.ScrollView
                         key={group ? `${group.id}:${tab}` : "home"}
                         style={workspaceMotion}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={
                          !user ? style.authPage : style.page
                        }
                      >
                        {!ready ? (
                          <View style={style.loadingWrap}>
                            <LoadingMark size={136} color={colors.text} />
                            <Text style={style.subtitle}>
                              {warmingStartup ? "Getting your chats ready…" : "Opening CircleUp…"}
                            </Text>
                          </View>
                        ) : !user ? (
                          <View style={style.authCard}>
                            <View style={style.brandRow}>
                              <Image
                                source={require("./assets/icon.png")}
                                style={style.brandMark}
                                accessibilityElementsHidden
                              />
                              <Text style={style.brandText}>CircleUp</Text>
                            </View>
                            {pendingEmail ? (
                              <MobileEmailVerification api={api} pending={pendingEmail}
                                setPending={(value) => { setRegister(false); setPendingEmail(value); }}
                                busy={busy} run={run} done={async () => { setPendingEmail(null); await load(); }} />
                            ) : <>
                            <Text style={style.title}>
                              {preview
                                ? "Join " + preview
                                : register
                                  ? "Create your account"
                                  : "Welcome back"}
                            </Text>
                            {register && credential("name", "Your name")}
                            {credential("contact", "Email", {
                              autoCapitalize: "none",
                              autoCorrect: false,
                              keyboardType: "email-address",
                              textContentType: "emailAddress",
                            })}
                            {credential("password", "Password", {
                              secureTextEntry: true,
                            })}
                            {register &&
                              credential("dob", "Date of birth (YYYY-MM-DD)")}
                            {button(
                              register ? "Create account" : "Sign in",
                              async () => {
                                const result = await api.authenticate(
                                  register ? "register" : "login",
                                  fields,
                                );
                                setFields({});
                                if (result.verificationRequired) setPendingEmail(result);
                                else await load();
                              },
                            )}
                            {button(
                              register
                                ? "Use existing account"
                                : "Create an account",
                              () => setRegister(!register),
                              true,
                            )}
                            </>}
                          </View>
                        ) : invite ? (
                          <>
                            <Text style={style.title}>
                              {preview
                                ? "Join " + preview
                                : "Invitation closed"}
                            </Text>
                            {addressed && !user.verified && (
                              <>
                                {button("Send verification code", () =>
                                  api.request("/me/verification", "POST"),
                                )}
                                {input(
                                  "Eight-digit verification code",
                                  code,
                                  setCode,
                                  {
                                    keyboardType: "numeric",
                                  },
                                )}
                                {button("Verify email", async () => {
                                  await api.request(
                                    "/me/verification/confirm",
                                    "POST",
                                    {
                                      code,
                                    },
                                  );
                                  await load();
                                })}
                              </>
                            )}
                            {Boolean(preview) && (
                              <>
                                {button("Join group", () => decide("accept"))}
                                {button("Decline", () => decide("decline"))}
                              </>
                            )}
                            {button("Your groups", () => router.replace("/"))}
                          </>
                        ) : group ? (
                          <>
                            {tab === "Overview" && events?.nextEvent && (
                              <View style={style.card}>
                                <Text style={style.title}>
                                  {events.nextEvent.title}
                                </Text>
                                <Text style={style.subtitle}>
                                  {new Date(
                                    events.nextEvent.startsAt,
                                  ).toLocaleTimeString([], {
                                    hour: "numeric",
                                    minute: "2-digit",
                                  })}{" "}
                                  · {events.nextEvent.locationText}
                                </Text>
                                <Suspense fallback={<SectionLoading label="RSVP" />}>
                                <MobileRsvpRow
                                  api={api}
                                  gid={group.id}
                                  event={events.nextEvent}
                                  reload={() => refreshPanel(group.id, "events", true)}
                                  run={run}
                                  busy={busy}
                                />
                                </Suspense>
                              </View>
                            )}
                            {tab === "Overview" &&
                              group.members.map((m) => (
                                <View key={m.id} style={style.row}>
                                  <Text style={style.text}>
                                    {m.name}
                                    {m.id === group.owner ? " · Owner" : ""}
                                  </Text>
                                  {user.id === group.owner &&
                                    m.id !== user.id &&
                                    !group.locked &&
                                    button("Remove " + m.name, () =>
                                      Alert.alert(
                                        "Remove " + m.name + "?",
                                        undefined,
                                        [
                                          { text: "Cancel" },
                                          {
                                            text: "Remove",
                                            style: "destructive",
                                            onPress: () =>
                                              run(async () => {
                                                await api.request(
                                                  "/groups/" +
                                                    group.id +
                                                    "/members/" +
                                                    m.id,
                                                  "DELETE",
                                                );
                                                 await open(group);
                                              }),
                                          },
                                        ],
                                      ),
                                    )}
                                </View>
                              ))}
                            {tab === "Overview" &&
                              user.id === group.owner &&
                              !group.locked && (
                                <>
                                  {input(
                                    "Invite by email (optional)",
                                    contact,
                                    setContact,
                                    {
                                      autoCapitalize: "none",
                                      keyboardType: "email-address",
                                    },
                                  )}
                                  {button("Create invite link", async () => {
                                    const result = await api.request(
                                      "/groups/" + group.id + "/invites",
                                      "POST",
                                      { contact },
                                    );
                                    setCreated(
                                      "circleup://join/" + result.token,
                                    );
                                  })}
                                  {Boolean(created) && (
                                    <>
                                      <Text selectable>{created}</Text>
                                      {button("Share invitation", () =>
                                        Share.share({ message: created }),
                                      )}
                                    </>
                                  )}
                                </>
                              )}
                             {tab === "Events" &&
                               panelContent("events", "events", (
                                 <MobileEvents
                                   api={api}
                                   group={group}
                                   user={user}
                                   data={events}
                                   callsEnabled={callsEnabled}
                                   reload={() => refreshPanel(group.id, "events", true)}
                                   onStartCall={startCall}
                                   run={run}
                                   busy={busy}
                                 />
                               ))}
                             {tab === "Map" &&
                               panelContent("locations", "map", (
                                 <MobileLocation
                                   api={api}
                                   group={group}
                                   user={user}
                                   data={locations}
                                   reload={() => refreshPanel(group.id, "locations", true)}
                                   run={run}
                                   busy={busy}
                                 />
                               ))}
                             {tab === "Album" &&
                               panelContent("photos", "album", (
                                 <MobileAlbum
                                   api={api}
                                   base={base}
                                   group={group}
                                   user={user}
                                   data={photos}
                                   reload={() => refreshPanel(group.id, "photos", true)}
                                   run={run}
                                   busy={busy}
                                 />
                               ))}
                             {tab === "Expenses" &&
                               panelContent("expenses", "expenses", (
                                 <MobileExpenses
                                   api={api}
                                   group={group}
                                   user={user}
                                   data={expenses}
                                   reload={() => refreshPanel(group.id, "expenses", true)}
                                   run={run}
                                   busy={busy}
                                 />
                               ))}
                             {tab === "Calls" && panelContent("calls", "calls", callScreen)}
                          </>
                        ) : null}
                       </Animated.ScrollView>
                    )}
                 </View>
              </Animated.View>
            </GestureDetector>
            {signedInWorkspace && (
              <View
                style={style.navigationLayer}
                pointerEvents={showMainMenu ? "auto" : "none"}
                accessibilityElementsHidden={!showMainMenu}
                importantForAccessibility={
                  showMainMenu ? "auto" : "no-hide-descendants"
                }
              >
                <ChannelBrowser
                  menuScope={menuScope}
                  group={group}
                  groups={groups}
                  user={user}
                  base={base}
                  section={tab}
                  activeCall={activeCall}
                  availableCall={availableCall}
                  enabled={Boolean(callsEnabled && group && !group.locked)}
                  busy={busy}
                  dms={dms}
                  friendsData={friendsData}
                  activeDmId={activeDm?.id}
                   hasActiveConversation={hasConversation}
                  onClose={() => setNavigationOpen(false)}
                  onGroup={(id) => {
                    if (directStage) return Alert.alert("Hang up before switching conversations.");
                    if (group?.id === id) {
                      setMenuScope("group");
                    } else {
                       const summary = groups.find((item) => item.id === id);
                         if (summary) {
                           setError("");
                           void open(summary).catch((error) => setError(error.message));
                         }
                    }
                  }}
                  onSection={(section) => {
                    Keyboard.dismiss();
                    setNavigationOpen(false);
                    if (
                      section === "Calls" &&
                      !activeCall &&
                      callsEnabled &&
                      !group.locked
                    ) {
                      if (busy) return;
                      if (availableCall) joinCall(availableCall.id);
                      else startCall();
                      return;
                    }
                    setTab(section);
                  }}
                  onHome={openHome}
                  onCreateGroup={() => setCreateGroupOpen(true)}
                  onOpenDm={(tid) => {
                    if (directStage && tid !== directCall.tid) return Alert.alert("Hang up before switching conversations.");
                    if (tid === activeDm?.id) setNavigationOpen(false);
                    else run(() => openDm(tid));
                  }}
                  onSendFriendRequest={sendFriendRequest}
                  onAcceptFriend={acceptFriendRequest}
                  onDeclineFriend={(id) =>
                    run(async () => {
                      await api.request(
                        "/friends/requests/" + id + "/decline",
                        "POST",
                      );
                      await loadSocial();
                    })
                  }
                  onCancelFriend={(id) =>
                    run(async () => {
                      await api.request("/friends/requests/" + id, "DELETE");
                      await loadSocial();
                    })
                  }
                  onJoin={(id) => {
                    setNavigationOpen(false);
                    joinCall(id);
                  }}
                  onDisconnect={leaveCall}
                  onSettings={openProfileSettings}
                />
              </View>
            )}
            {createGroupOpen && (
              <Modal
                visible
                transparent
                onRequestClose={() => setCreateGroupOpen(false)}
              >
              <SafeAreaView style={style.modalShade}>
                <Animated.View
                  entering={sheetEnter}
                  style={style.memberSheet}
                  accessibilityViewIsModal
                >
                  <View style={style.header}>
                    <Text style={[style.groupName, style.headerName]}>
                      Create a circle
                    </Text>
                    <IconButton
                      name="x"
                      label="Close create circle"
                      onPress={() => setCreateGroupOpen(false)}
                    />
                 </View>
                  <View style={style.memberList}>
                    {input("New circle name", name, setName, {
                      placeholder: "Sunday walkers",
                    })}
                    {button("Create circle", async () => {
                      const g = await api.request("/groups", "POST", { name });
                      setName("");
                      setCreateGroupOpen(false);
                      setNavigationOpen(false);
                      await load();
                       await open(g);
                    })}
                  </View>
                </Animated.View>
              </SafeAreaView>
              </Modal>
            )}
            {user && settingsOpen && (
              <Modal
                visible
                transparent
                onRequestClose={() => setSettingsOpen(false)}
              >
                <SafeAreaView style={style.modalShade}>
                  <Animated.View
                    entering={sheetEnter}
                    style={style.memberSheet}
                    accessibilityViewIsModal
                  >
                    <View style={style.header}>
                      <Text style={[style.groupName, style.headerName]}>
                        Profile & Settings
                      </Text>
                      <IconButton
                        name="x"
                        label="Close profile settings"
                        onPress={() => setSettingsOpen(false)}
                      />
                    </View>
                    <ScrollView
                      contentContainerStyle={style.memberList}
                      keyboardShouldPersistTaps="handled"
                    >
                      <View style={style.settingsHero}>
                        <Avatar
                          name={editName || user.name}
                          size={64}
                          avatarUrl={user.avatarUrl}
                          avatarColor={editAvatarColor || user.avatarColor}
                          base={base}
                          online
                        />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={style.groupName} numberOfLines={1}>
                            {editName || user.name}
                          </Text>
                          <Text style={style.subtitle} numberOfLines={1}>
                            {editStatusText || "Online"}
                          </Text>
                          <Text style={style.subtitle} numberOfLines={1}>
                            {user.contact}
                            {user.verified ? " · Verified" : " · Unverified"}
                          </Text>
                        </View>
                      </View>

                      {Boolean(settingsNotice) && (
                        <Text style={style.successText}>{settingsNotice}</Text>
                      )}

                      <View style={style.card}>
                        <Text style={style.fieldLabel}>Profile icon</Text>
                        <View
                          style={{
                            flexDirection: "row",
                            gap: 8,
                            flexWrap: "wrap",
                          }}
                        >
                          <Pressable
                            accessibilityRole="button"
                            disabled={busy}
                            style={[style.button, { flex: 1 }]}
                            onPress={pickProfileAvatar}
                          >
                            <Text
                              style={{
                                color: colors.accentInk,
                                fontWeight: "600",
                              }}
                            >
                              Set profile icon
                            </Text>
                          </Pressable>
                          {Boolean(user.avatarUrl) && (
                            <Pressable
                              accessibilityRole="button"
                              disabled={busy}
                              style={style.secondaryButton}
                              onPress={() =>
                                run(async () => {
                                  const updated = await api.request(
                                    "/me/avatar",
                                    "DELETE",
                                  );
                                  setUser(updated);
                                  setSettingsNotice("Profile icon removed.");
                                })
                              }
                            >
                              <Text
                                style={{
                                  color: colors.body,
                                  fontWeight: "600",
                                }}
                              >
                                Remove
                              </Text>
                            </Pressable>
                          )}
                        </View>
                        <Text style={style.subtitle}>Icon color</Text>
                        <View style={style.swatchRow}>
                          {[
                            "",
                            "#5865F2",
                            "#23A55A",
                            "#F0B232",
                            "#EB459E",
                            "#ED4245",
                            "#00A8FC",
                            "#9B59B6",
                          ].map((hex) => {
                            const selected =
                              (editAvatarColor || "").toLowerCase() ===
                              hex.toLowerCase();
                            return (
                              <Pressable
                                key={hex || "default"}
                                accessibilityRole="button"
                                accessibilityLabel={hex || "Default color"}
                                onPress={() => setEditAvatarColor(hex)}
                                style={[
                                  style.swatch,
                                  { backgroundColor: hex || colors.selected },
                                  selected && style.swatchSelected,
                                ]}
                              >
                                {selected && (
                                  <Feather
                                    name="check"
                                    size={14}
                                    color={colors.text}
                                  />
                                )}
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>

                      <View style={style.card}>
                        <Text style={style.fieldLabel}>Edit profile</Text>
                        {input("Display name", editName, setEditName, {
                          maxLength: 80,
                        })}
                        {input(
                          "Custom status",
                          editStatusText,
                          setEditStatusText,
                          {
                            placeholder: "Online, out for a walk…",
                            maxLength: 80,
                          },
                        )}
                        {input("Bio", editBio, setEditBio, {
                          placeholder: "Tell your circles about yourself",
                          multiline: true,
                          maxLength: 240,
                        })}
                        {button("Save profile", async () => {
                          const updated = await api.request("/me", "PATCH", {
                            name: editName,
                            statusText: editStatusText,
                            bio: editBio,
                            avatarColor: editAvatarColor,
                          });
                          setUser(updated);
                          setSettingsNotice("Profile saved.");
                        })}
                      </View>

                      {!user.verified && (
                        <View style={style.card}>
                          <Text style={style.fieldLabel}>Verify email</Text>
                          {button(
                            "Send verification code",
                            async () => {
                              await api.request("/me/verification", "POST");
                              setSettingsNotice("Verification code sent.");
                            },
                            true,
                          )}
                          {input(
                            "Eight-digit code",
                            verifyCode,
                            setVerifyCode,
                            {
                              keyboardType: "numeric",
                            },
                          )}
                          {button("Confirm verification", async () => {
                            await api.request(
                              "/me/verification/confirm",
                              "POST",
                              {
                                code: verifyCode,
                              },
                            );
                            setVerifyCode("");
                            const updated = await api.request("/me");
                            setUser(updated);
                            setSettingsNotice("Email verified.");
                          })}
                        </View>
                      )}

                      <View style={style.card}>
                        <Text style={style.fieldLabel}>Change password</Text>
                        {input(
                          "Current password",
                          currentPassword,
                          setCurrentPassword,
                          {
                            secureTextEntry: true,
                          },
                        )}
                        {input(
                          "New password (12+ chars)",
                          newPassword,
                          setNewPassword,
                          {
                            secureTextEntry: true,
                          },
                        )}
                        {button(
                          "Update password",
                          async () => {
                            await api.request("/me/password", "POST", {
                              currentPassword,
                              newPassword,
                            });
                            setCurrentPassword("");
                            setNewPassword("");
                            setSettingsNotice("Password updated.");
                          },
                          true,
                        )}
                      </View>

                      <Pressable
                        accessibilityRole="button"
                        disabled={busy}
                        style={style.dangerButton}
                        onPress={signOut}
                      >
                        <Text
                          style={{
                            color: colors.accentInk,
                            fontSize: 16,
                            fontWeight: "700",
                          }}
                        >
                          Sign out
                        </Text>
                      </Pressable>
                    </ScrollView>
                  </Animated.View>
                </SafeAreaView>
              </Modal>
            )}
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
