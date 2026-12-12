import { colors } from "./colors";
import { lazy, useEffect, useMemo, useRef, useState } from "react";
import Feather from "@expo/vector-icons/Feather";
import { Avatar, IconButton } from "./navigation";
import {
  Alert,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

const s = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 12,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 10,
  },
  row: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  between: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  dateCol: { width: 44, alignItems: "center" },
  month: { fontSize: 12, fontWeight: "700", color: colors.link },
  day: { fontSize: 26, fontWeight: "700", color: colors.text },
  title: { fontSize: 22, fontWeight: "700", color: colors.text },
  text: { color: colors.text, fontSize: 16 },
  muted: { color: colors.mutedText, fontSize: 14 },
  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.input,
    color: colors.text,
    fontSize: 15,
  },
  btn: {
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  btnOutline: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.input,
    alignItems: "center",
    justifyContent: "center",
  },
  stage: {
    flex: 1,
    minHeight: 0,
    backgroundColor: colors.rail,
  },
  callTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  callHeading: { flex: 1, minWidth: 0 },
  callTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  callTime: { flexDirection: "row", alignItems: "center", gap: 6 },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.live,
  },
  timer: {
    color: colors.mutedText,
    fontSize: 13,
    fontVariant: ["tabular-nums"],
  },
  tileGrid: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: 10,
    paddingBottom: 10,
    gap: 8,
  },
  tileRow: { flex: 1, minHeight: 0, flexDirection: "row", gap: 8 },
  tileSlot: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
  },
  tile: {
    flex: 1,
    width: "100%",
    overflow: "hidden",
    borderWidth: 2,
    borderColor: colors.divider,
    borderRadius: 16,
    backgroundColor: colors.surface,
    justifyContent: "center",
    alignItems: "center",
    padding: 8,
    gap: 6,
  },
  tileActive: {
    borderColor: colors.live,
  },
  tileNamePill: {
    position: "absolute",
    left: 8,
    bottom: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    maxWidth: "85%",
  },
  tileNameText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "600",
  },
  bottomSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
    paddingBottom: 16,
    paddingHorizontal: 16,
    gap: 12,
    alignItems: "center",
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.inputBorder,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
  },
  splitControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingBottom: 8,
  },
  roundBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.input,
    justifyContent: "center",
    alignItems: "center",
  },
  roundBtnActive: {
    backgroundColor: colors.text,
  },
  hangUp: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.danger,
  },
  openChatPill: {
    paddingHorizontal: 18,
    minHeight: 36,
    borderRadius: 18,
    backgroundColor: colors.input,
    justifyContent: "center",
    alignItems: "center",
  },
  openChatText: {
    color: colors.body,
    fontSize: 13,
    fontWeight: "600",
  },
});

function dateParts(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return { month: "TBD", day: "--", time: "" };
  return {
    month: d.toLocaleDateString([], { month: "short" }).toUpperCase(),
    day: String(d.getDate()),
    time: d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
  };
}

export function MobileRsvpRow({ api, gid, event, reload, run, busy }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        flexWrap: "wrap",
      }}
    >
      <Text style={s.muted}>Going?</Text>
      {[
        ["yes", "Yes"],
        ["maybe", "Maybe"],
        ["no", "No"],
      ].map(([value, label]) => {
        const active = event.myRsvp === value;
        return (
          <Pressable
            key={value}
            disabled={busy}
            style={active ? s.btn : s.btnOutline}
            onPress={() =>
              run(async () => {
                await api.request(
                  "/groups/" + gid + "/events/" + event.id + "/rsvp",
                  "POST",
                  { status: value },
                );
                await reload();
              })
            }
          >
            <Text
              style={{ color: active ? "white" : colors.link, fontSize: 15 }}
            >
              {active ? "✓ " + label : label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function MobileEvents({
  api,
  group,
  user,
  data,
  callsEnabled,
  reload,
  onStartCall,
  run,
  busy,
}) {
  const [editing, setEditing] = useState(null);
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState(() =>
    new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 16),
  );
  const [locationText, setLocationText] = useState("");
  const [reminderMinutes, setReminderMinutes] = useState("30");

  const events = data?.events || [];

  function saveEvent() {
    run(async () => {
      const parsed = new Date(startsAt);
      const payload = {
        title,
        startsAt: parsed.toISOString(),
        locationText,
        reminderMinutes: Number(reminderMinutes || 0),
      };
      if (editing) {
        await api.request(
          "/groups/" + group.id + "/events/" + editing.id,
          "PUT",
          payload,
        );
      } else {
        await api.request("/groups/" + group.id + "/events", "POST", payload);
      }
      setEditing(null);
      setTitle("");
      setLocationText("");
      await reload();
    });
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={s.title}>Events</Text>
      {events.map((ev) => {
        const parts = dateParts(ev.startsAt);
        const canManage = ev.creatorId === user.id || group.owner === user.id;
        return (
          <View key={ev.id} style={s.card}>
            <View style={s.row}>
              <View style={s.dateCol}>
                <Text style={s.month}>{parts.month}</Text>
                <Text style={s.day}>{parts.day}</Text>
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={s.title}>{ev.title}</Text>
                <Text style={s.muted}>
                  {parts.time} · {ev.locationText}
                </Text>
                <MobileRsvpRow
                  api={api}
                  gid={group.id}
                  event={ev}
                  reload={reload}
                  run={run}
                  busy={busy}
                />
                <Text style={s.muted}>
                  Yes {ev.counts.yes} · Maybe {ev.counts.maybe} · No{" "}
                  {ev.counts.no}
                </Text>
                <View
                  style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}
                >
                  {callsEnabled && !group.locked && (
                    <Pressable
                      disabled={busy}
                      style={s.btnOutline}
                      onPress={() => onStartCall(ev.id)}
                    >
                      <Text style={{ color: colors.link }}>Call group</Text>
                    </Pressable>
                  )}
                  {canManage && !group.locked && (
                    <>
                      <Pressable
                        disabled={busy}
                        style={s.btnOutline}
                        onPress={() => {
                          setEditing(ev);
                          setTitle(ev.title);
                          setStartsAt(ev.startsAt.slice(0, 16));
                          setLocationText(ev.locationText);
                          setReminderMinutes(String(ev.reminderMinutes));
                        }}
                      >
                        <Text style={{ color: colors.link }}>Edit</Text>
                      </Pressable>
                      <Pressable
                        disabled={busy}
                        style={s.btnDanger}
                        onPress={() =>
                          Alert.alert("Cancel " + ev.title + "?", undefined, [
                            { text: "Keep" },
                            {
                              text: "Cancel event",
                              style: "destructive",
                              onPress: () =>
                                run(async () => {
                                  await api.request(
                                    "/groups/" + group.id + "/events/" + ev.id,
                                    "DELETE",
                                  );
                                  await reload();
                                }),
                            },
                          ])
                        }
                      >
                        <Text style={{ color: colors.danger }}>Cancel</Text>
                      </Pressable>
                    </>
                  )}
                </View>
              </View>
            </View>
          </View>
        );
      })}
      {!events.length && (
        <Text style={s.muted}>Plan your next meetup below.</Text>
      )}

      {!group.locked && (
        <View style={s.card}>
          <Text style={s.text}>{editing ? "Edit event" : "Create event"}</Text>
          <TextInput
            placeholderTextColor={colors.mutedText}
            accessibilityLabel="Event title"
            style={s.input}
            placeholder="Lakeside loop"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            placeholderTextColor={colors.mutedText}
            accessibilityLabel="Date and time (ISO)"
            style={s.input}
            placeholder="YYYY-MM-DDTHH:MM"
            value={startsAt}
            onChangeText={setStartsAt}
          />
          <TextInput
            placeholderTextColor={colors.mutedText}
            accessibilityLabel="Meeting place"
            style={s.input}
            placeholder="East gate"
            value={locationText}
            onChangeText={setLocationText}
          />
          <TextInput
            placeholderTextColor={colors.mutedText}
            accessibilityLabel="Reminder minutes before"
            style={s.input}
            keyboardType="numeric"
            value={reminderMinutes}
            onChangeText={setReminderMinutes}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={s.btn}
            onPress={saveEvent}
          >
            <Text style={{ color: "white", fontSize: 16 }}>
              {editing ? "Save changes" : "Create event"}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

// Events and RSVP use this module without initializing the native call stack.
export const MobileCalls = lazy(async () => {
  const rtc = await import("react-native-webrtc");
  return { default: (props) => <CallScreen {...props} rtc={rtc} /> };
});

function CallScreen({
  rtc,
  group,
  dm,
  user,
  data,
  activeCall,
  onStart,
  onJoin,
  onLeave,
  onEnd,
  split,
  onSplitChange,
  sendSignal,
  registerSignalHandler,
  busy,
}) {
  const { mediaDevices, RTCPeerConnection, RTCIceCandidate, RTCSessionDescription, RTCView } = rtc;
  const [now, setNow] = useState(Date.now);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [mediaStatus, setMediaStatus] = useState("");
  const [videos, setVideos] = useState({});
  const [peerCameras, setPeerCameras] = useState({});
  const mutedRef = useRef(muted);
  const cameraOnRef = useRef(cameraOn);
  const mediaReadyRef = useRef(false);
  const localStreamRef = useRef(null);
  const peersRef = useRef(new Map());
  const pendingNegotiationRef = useRef(new Set());
  mutedRef.current = muted;
  cameraOnRef.current = cameraOn;

  const enabled = dm || (data
    ? data.enabled
    : Boolean(group.rules["feature.calls_enabled"]));
  const scopeId = dm?.id ?? group?.id;
  const callTitle = dm?.peer.name ?? group?.name;
  const scope = dm ? { tid: scopeId } : { gid: scopeId };
  const activeCalls = data?.activeCalls || [];
  const session = activeCall?.call
    ? activeCalls.find((c) => c.id === activeCall.call.id) || activeCall.call
    : null;
  const activeCallId = session?.status === "active" ? session.id : null;
  const joinedParticipants = useMemo(
    () =>
      session?.status === "active"
        ? session.participants.filter((p) => p.status === "joined")
        : [],
    [session],
  );

  useEffect(() => {
    if (!session?.id) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [session?.id]);

  useEffect(() => {
    if (!activeCallId) return;
    let cancelled = false;
    mediaReadyRef.current = false;
    pendingNegotiationRef.current.clear();
    const pendingCandidates = new Map();

    let resolveMedia;
    const mediaReady = new Promise((resolve) => { resolveMedia = resolve; });
    setVideos({});
    setPeerCameras({});

    const closeAllPeers = () => {
      for (const pc of peersRef.current.values()) pc.close();
      peersRef.current.clear();
      pendingCandidates.clear();
      pendingNegotiationRef.current.clear();
    };

    const syncTracks = (pc) => {
      const stream = localStreamRef.current;
      if (!stream) return false;
      const sentIds = new Set(
        pc
          .getSenders()
          .map((sender) => sender.track?.id)
          .filter(Boolean),
      );
      let added = false;
      for (const track of stream.getTracks()) {
        if (!sentIds.has(track.id)) {
          pc.addTrack(track, stream);
          added = true;
        }
      }
      return added;
    };

    const sendOffer = async (peerUid) => {
      const pc = ensurePeer(peerUid);
      if (cancelled || pc.connectionState === "closed") return;
      if (pc.signalingState !== "stable") {
        pendingNegotiationRef.current.add(peerUid);
        return;
      }
      pendingNegotiationRef.current.delete(peerUid);
      syncTracks(pc);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendSignal?.({
        type: "rtc:signal",
        ...scope,
        callId: activeCallId,
        to: peerUid,
        signal: { sdp: pc.localDescription },
      });
    };

    const ensurePeer = (peerUid) => {
      let pc = peersRef.current.get(peerUid);
      if (pc) {
        syncTracks(pc);
        return pc;
      }
      pc = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      });
      peersRef.current.set(peerUid, pc);
      syncTracks(pc);
      pc.ontrack = (event) => {
        const stream = event.streams[0];
        if (!cancelled && stream && event.track.kind === "video") {
          setVideos((current) => ({ ...current, [peerUid]: stream.toURL() }));
        }
      };

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendSignal?.({
            type: "rtc:signal",
            ...scope,
            callId: activeCallId,
            to: peerUid,
            signal: { candidate: e.candidate },
          });
        }
      };

      pc.onsignalingstatechange = () => {
        if (
          !cancelled &&
          pc.signalingState === "stable" &&
          pendingNegotiationRef.current.has(peerUid)
        ) {
          sendOffer(peerUid).catch(() => {});
        }
      };

      return pc;
    };

    const flushCandidates = async (peerUid, pc) => {
      const queued = pendingCandidates.get(peerUid);
      if (!queued?.length || !pc.remoteDescription) return;
      pendingCandidates.delete(peerUid);
      for (const candidate of queued) {
        await pc
          .addIceCandidate(new RTCIceCandidate(candidate))
          .catch(() => {});
      }
    };

      registerSignalHandler?.(async (msg) => {
        if (cancelled || msg.callId !== activeCallId || msg.from === user.id || (dm && msg.tid !== scopeId))
          return;
        const peerUid = msg.from;
        const signal = msg.signal || {};
        if (typeof signal.camera === "boolean") {
          setPeerCameras((current) => ({ ...current, [peerUid]: signal.camera }));
        }
        await mediaReady;
        if (cancelled) return;
        const pc = ensurePeer(peerUid);
        if (signal.ready) {
          sendSignal?.({ type: "rtc:signal", ...scope, callId: activeCallId, to: peerUid, signal: { camera: cameraOnRef.current } });
          if (user.id < peerUid) await sendOffer(peerUid);
          return;
        }
        if (signal.sdp) {
          const desc = new RTCSessionDescription(signal.sdp);
          if (desc.type === "offer") {
            const polite = user.id > peerUid;
            if (pc.signalingState !== "stable") {
              if (!polite && pc.signalingState === "have-local-offer") return;
              await pc.setLocalDescription({ type: "rollback" });
            }
            await pc.setRemoteDescription(desc);
            await flushCandidates(peerUid, pc);
            syncTracks(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal?.({
              type: "rtc:signal",
              ...scope,
              callId: activeCallId,
              to: peerUid,
              signal: { sdp: pc.localDescription },
            });
          } else if (desc.type === "answer" && pc.signalingState === "have-local-offer") {
            await pc.setRemoteDescription(desc);
            await flushCandidates(peerUid, pc);
          }
        } else if (signal.candidate) {
          if (!pc.remoteDescription) {
            const queue = pendingCandidates.get(peerUid) || [];
            queue.push(signal.candidate);
            pendingCandidates.set(peerUid, queue);
          } else {
            await pc
              .addIceCandidate(new RTCIceCandidate(signal.candidate))
              .catch(() => {});
          }
        }
      });

    async function startMobileMedia() {
      let video = Boolean(dm && session.kind === "video");
      if (Platform.OS === "android") {
        try {
          await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          );
          if (video) video = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA) === PermissionsAndroid.RESULTS.GRANTED;
        } catch {}
      }
      try {
        const stream = await mediaDevices.getUserMedia({
          audio: true,
          video,
        });
        if (cancelled) {
          stream?.getTracks().forEach((t) => t.stop());
          return;
        }
        for (const t of stream.getAudioTracks()) t.enabled = !mutedRef.current;
        localStreamRef.current = stream;
        cameraOnRef.current = stream.getVideoTracks().length > 0;
        setCameraOn(cameraOnRef.current);
        if (cameraOnRef.current) setVideos((current) => ({ ...current, [user.id]: stream.toURL() }));
        setMediaStatus("");
      } catch {
        if (!cancelled) {
          setMediaStatus("Microphone permission needed to speak.");
        }
      }
      resolveMedia();
      if (cancelled) return;
      mediaReadyRef.current = true;
      for (const p of joinedParticipants) {
        if (p.uid !== user.id) {
          ensurePeer(p.uid);
          if (user.id < p.uid) sendOffer(p.uid).catch(() => {});
        }
      }
      sendSignal?.({
        type: "rtc:signal",
        ...scope,
        callId: activeCallId,
        signal: { ready: true, camera: cameraOnRef.current },
      });
    }

    startMobileMedia();

    return () => {
      cancelled = true;
      resolveMedia();
      mediaReadyRef.current = false;
      registerSignalHandler?.(null);
      closeAllPeers();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setCameraOn(false);
    };
  }, [activeCallId, scopeId, user.id]);

  useEffect(() => {
    if (!activeCallId) return;
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
  }, [activeCallId, muted]);

  async function toggleCamera() {
    const next = !cameraOn;
    const stream = localStreamRef.current;
    if (!stream) return;
    const updateCamera = (enabled) => {
      cameraOnRef.current = enabled;
      setCameraOn(enabled);
      sendSignal?.({ type: "rtc:signal", ...scope, callId: activeCallId, signal: { camera: enabled } });
    };
    if (Platform.OS === "android" && next) {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.CAMERA,
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          setMediaStatus("Camera permission denied.");
          return;
        }
      } catch {}
    }
    if (localStreamRef.current) {
      const existing = localStreamRef.current.getVideoTracks();
      if (existing.length > 0) {
        for (const t of existing) t.enabled = next;
        updateCamera(next);
        return;
      }
    }
    if (!next) {
      setCameraOn(false);
      return;
    }
    try {
      const cam = await mediaDevices.getUserMedia({
        video: true,
      });
      const vTrack = cam.getVideoTracks()[0];
      if (!vTrack || localStreamRef.current !== stream) {
        cam.getTracks().forEach((track) => track.stop());
        return;
      }
      if (vTrack) {
        stream.addTrack(vTrack);
        setVideos((current) => ({ ...current, [user.id]: stream.toURL() }));
        for (const [peerUid, pc] of peersRef.current.entries()) {
          pc.addTrack(vTrack, localStreamRef.current);
          if (pc.signalingState === "stable") {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendSignal?.({
              type: "rtc:signal",
              ...scope,
              callId: activeCallId,
              to: peerUid,
              signal: { sdp: pc.localDescription },
            });
          }
        }
      }
      updateCamera(true);
      setMediaStatus("");
    } catch {
      setMediaStatus("Unable to access camera.");
    }
  }

  if (session?.status === "active") {
    const elapsed = Math.max(
      0,
      Math.floor((now - new Date(session.createdAt).getTime()) / 1000),
    );
    const timer =
      Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0");
    const participants = session.participants.filter(
      (p) => p.status === "joined",
    );
    const columns = split
      ? Math.max(1, participants.length)
      : participants.length <= 4
        ? Math.min(2, participants.length || 1)
        : Math.ceil(participants.length / 2);
    const participantRows = Array.from(
      { length: Math.ceil(participants.length / columns) },
      (_, index) => participants.slice(index * columns, (index + 1) * columns),
    );
    const controlButtons = (
      <View style={s.controlsRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={muted ? "Unmute" : "Mute"}
          accessibilityState={{ selected: muted }}
          style={[s.roundBtn, muted && s.roundBtnActive]}
          onPress={() => setMuted(!muted)}
        >
          <Feather
            name={muted ? "mic-off" : "mic"}
            size={20}
            color={muted ? colors.rail : colors.text}
            accessible={false}
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={cameraOn ? "Turn camera off" : "Turn camera on"}
          accessibilityState={{ selected: cameraOn }}
          style={[s.roundBtn, cameraOn && s.roundBtnActive]}
          onPress={toggleCamera}
        >
          <Feather
            name={cameraOn ? "video" : "video-off"}
            size={20}
            color={cameraOn ? colors.rail : colors.text}
            accessible={false}
          />
        </Pressable>
        {!dm && <Pressable
          accessibilityRole="button"
          accessibilityLabel={speaker ? "Speaker on" : "Speaker off"}
          accessibilityState={{ selected: speaker }}
          style={[s.roundBtn, speaker && s.roundBtnActive]}
          onPress={() => setSpeaker(!speaker)}
        >
          <Feather
            name={speaker ? "volume-2" : "volume-1"}
            size={20}
            color={speaker ? colors.rail : colors.text}
            accessible={false}
          />
        </Pressable>}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hang up"
          disabled={busy}
          style={s.hangUp}
          onPress={() => onLeave(session.id)}
        >
          <Feather
            name="phone-off"
            size={20}
            color={colors.accentInk}
            accessible={false}
          />
        </Pressable>
        {!dm && (session.startedBy === user.id || group.owner === user.id) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="End call for everyone"
            disabled={busy}
            style={s.roundBtn}
            onPress={() => onEnd(session.id)}
          >
            <Feather
              name="phone-missed"
              size={19}
              color={colors.dangerText}
              accessible={false}
            />
          </Pressable>
        )}
      </View>
    );
    return (
      <View style={s.stage}>
        <View style={s.callTop}>
          <IconButton
            name={split ? "maximize-2" : "chevron-down"}
            label={split ? "Full call" : "Call with chat"}
            onPress={() => onSplitChange(!split)}
          />
          <View style={s.callHeading}>
            <Text style={s.callTitle} numberOfLines={1}>
              {session.eventTitle || callTitle}
            </Text>
            <View style={s.callTime}>
              <View style={s.liveDot} />
              <Text style={s.timer}>{timer}</Text>
            </View>
          </View>
        </View>
        {Boolean(mediaStatus) && (
          <Text
            style={[
              s.muted,
              { paddingHorizontal: 14, paddingBottom: 6, fontSize: 12 },
            ]}
          >
            {mediaStatus}
          </Text>
        )}
        <View style={s.tileGrid}>
          {participantRows.map((row) => (
            <View key={row[0].uid} style={s.tileRow}>
              {row.map((p) => {
                const isSelf = p.uid === user.id;
                return (
                  <View key={p.uid} style={s.tileSlot}>
                    <View style={[s.tile, !muted && isSelf && s.tileActive]}>
                      {videos[p.uid] && (isSelf ? cameraOn : peerCameras[p.uid] !== false) ? (
                        <RTCView streamURL={videos[p.uid]} mirror={isSelf} objectFit="cover" style={StyleSheet.absoluteFill} />
                      ) : <Avatar name={p.name} size={split ? 34 : 56} />}
                      <View style={s.tileNamePill}>
                        <Text style={s.tileNameText} numberOfLines={1}>
                          {p.name}
                          {isSelf ? " (you)" : ""}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
        {split ? (
          <View style={s.splitControls}>{controlButtons}</View>
        ) : (
          <View style={s.bottomSheet}>
            <View style={s.sheetHandle} />
            {controlButtons}
            <Pressable
              accessibilityRole="button"
              style={s.openChatPill}
              onPress={() => onSplitChange(true)}
            >
              <Text style={s.openChatText}>Open Chat</Text>
            </Pressable>
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={s.title}>Calls</Text>
      {!enabled && (
        <Text style={s.muted}>Group calls are disabled by policy.</Text>
      )}
      {enabled && !group.locked && !session && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={s.btn}
          onPress={() => onStart(null)}
        >
          <Text style={{ color: "white", fontSize: 16 }}>Start group call</Text>
        </Pressable>
      )}

      {!session &&
        activeCalls.map((c) => (
          <View key={c.id} style={[s.card, s.between]}>
            <View>
              <Text style={s.text}>{c.eventTitle || group.name}</Text>
              <Text style={s.muted}>Started by {c.startedByName}</Text>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                style={s.btn}
                disabled={busy || !enabled}
                onPress={() => onJoin(c.id)}
              >
                <Text style={{ color: "white" }}>Answer</Text>
              </Pressable>
              <Pressable
                style={s.btnOutline}
                disabled={busy}
                onPress={() =>
                  run(() =>
                    api.request(
                      "/groups/" + group.id + "/calls/" + c.id + "/decline",
                      "POST",
                    ),
                  )
                }
              >
                <Text style={{ color: colors.link }}>Decline</Text>
              </Pressable>
            </View>
          </View>
        ))}
    </View>
  );
}
