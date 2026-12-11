"use client";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Room, RoomEvent, Track } from "livekit-client";
import { api } from "../../../packages/shared/browser";
import { Icon } from "./icons";
import { CallButton } from "./call-button";

function monthParts(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return { month: "TBD", day: "--", time: "" };
  return {
    month: d.toLocaleDateString([], { month: "short" }).toUpperCase(),
    day: String(d.getDate()),
    time: d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
  };
}

function toLocalInputValue(iso) {
  const d = iso ? new Date(iso) : new Date(Date.now() + 2 * 3600_000);
  if (Number.isNaN(d.valueOf())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function RsvpBar({ event, onRsvp, busy }) {
  return (
    <div
      className="actions"
      role="group"
      aria-label={"RSVP for " + event.title}
    >
      <span>Going?</span>
      {[
        ["yes", "Yes"],
        ["maybe", "Maybe"],
        ["no", "No"],
      ].map(([value, label]) => {
        const active = event.myRsvp === value;
        return (
          <button
            key={value}
            type="button"
            className={active ? "primary" : ""}
            aria-pressed={active}
            disabled={busy}
            onClick={() => onRsvp(event.id, value)}
          >
            {active ? "✓ " + label : label}
          </button>
        );
      })}
    </div>
  );
}

export function EventsPanel({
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
  const [startsInput, setStartsInput] = useState(() => toLocalInputValue());
  const [locationText, setLocationText] = useState("");
  const [reminderMinutes, setReminderMinutes] = useState(30);

  const events = data?.events || [];

  function beginEdit(ev) {
    setEditing(ev);
    setTitle(ev.title);
    setStartsInput(toLocalInputValue(ev.startsAt));
    setLocationText(ev.locationText);
    setReminderMinutes(ev.reminderMinutes);
  }

  function resetForm() {
    setEditing(null);
    setTitle("");
    setStartsInput(toLocalInputValue());
    setLocationText("");
    setReminderMinutes(30);
  }

  function rsvp(eventId, status) {
    run(async () => {
      await api.request(
        "/groups/" + group.id + "/events/" + eventId + "/rsvp",
        "POST",
        { status },
      );
      await reload();
    });
  }

  return (
    <section aria-label="Group events">
      <h2>Events</h2>
      {events.length ? (
        events.map((ev) => {
          const parts = monthParts(ev.startsAt);
          const canManage = ev.creatorId === user.id || group.owner === user.id;
          return (
            <article className="eventCard" key={ev.id}>
              <div className="eventRow">
                <div className="dateCol" aria-hidden="true">
                  <span className="dateMonth">{parts.month}</span>
                  <strong className="dateDay tabular">{parts.day}</strong>
                </div>
                <div className="eventMain">
                  <h3 className="eventTitle">{ev.title}</h3>
                  <p className="tabular">
                    {parts.time} · {ev.locationText}
                  </p>
                  <RsvpBar event={ev} onRsvp={rsvp} busy={busy} />
                  <small>
                    Yes {ev.counts.yes} · Maybe {ev.counts.maybe} · No{" "}
                    {ev.counts.no}
                    {ev.attendees.length > 0 &&
                      " — " +
                        ev.attendees
                          .filter((a) => a.status === "yes")
                          .map((a) => a.name)
                          .join(", ")}
                  </small>
                  <div className="actions">
                    {callsEnabled && !group.locked && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onStartCall(ev.id)}
                      >
                        Call group
                      </button>
                    )}
                    {canManage && !group.locked && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => beginEdit(ev)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="danger"
                          disabled={busy}
                          onClick={() => {
                            if (confirm("Cancel " + ev.title + "?")) {
                              run(async () => {
                                await api.request(
                                  "/groups/" + group.id + "/events/" + ev.id,
                                  "DELETE",
                                );
                                if (editing?.id === ev.id) resetForm();
                                await reload();
                              });
                            }
                          }}
                        >
                          Cancel event
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </article>
          );
        })
      ) : (
        <p>Plan your next meetup below.</p>
      )}

      {!group.locked && (
        <div className="composerBox">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = new Date(startsInput);
              if (Number.isNaN(parsed.valueOf())) return;
              run(async () => {
                const payload = {
                  title,
                  startsAt: parsed.toISOString(),
                  locationText,
                  reminderMinutes: Number(reminderMinutes),
                };
                if (editing) {
                  await api.request(
                    "/groups/" + group.id + "/events/" + editing.id,
                    "PUT",
                    payload,
                  );
                } else {
                  await api.request(
                    "/groups/" + group.id + "/events",
                    "POST",
                    payload,
                  );
                }
                resetForm();
                await reload();
              });
            }}
          >
            <h3>{editing ? "Edit event" : "Create event"}</h3>
            <label>
              Event title
              <input
                required
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Lakeside loop"
              />
            </label>
            <div className="inlineGrid">
              <label>
                Date and time
                <input
                  required
                  type="datetime-local"
                  value={startsInput}
                  onChange={(e) => setStartsInput(e.target.value)}
                />
              </label>
              <label>
                Reminder
                <select
                  value={reminderMinutes}
                  onChange={(e) => setReminderMinutes(Number(e.target.value))}
                >
                  <option value={0}>No reminder</option>
                  <option value={15}>15 minutes before</option>
                  <option value={30}>30 minutes before</option>
                  <option value={60}>1 hour before</option>
                </select>
              </label>
            </div>
            <label>
              Meeting place
              <input
                required
                maxLength={200}
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="East gate"
              />
            </label>
            <div className="actions">
              <button className="primary" disabled={busy}>
                {editing ? "Save changes" : "Create event"}
              </button>
              {editing && (
                <button type="button" onClick={resetForm}>
                  Cancel editing
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

function tileInitials(name) {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

function ParticipantMedia({
  stream,
  isSelf,
  name,
  speaking,
  muted,
  deafened,
  cameraOn,
  remoteVideoActive,
  isScreenShare,
  onAudioBlocked,
}) {
  const videoRef = useRef(null);
  const audioRef = useRef(null);

  const cameraTrack = stream
    ?.getVideoTracks()
    .find((track) => track.readyState === "live" && track.enabled);
  const hasLiveVideo = Boolean(
    cameraTrack && (isSelf ? cameraOn : remoteVideoActive),
  );
  const facingMode = cameraTrack?.getSettings().facingMode;
  const mirrored = !isScreenShare && (!facingMode || facingMode === "user");

  useEffect(() => {
    const el = videoRef.current;
    if (el && stream && hasLiveVideo) {
      if (el.srcObject !== stream) el.srcObject = stream;
      el.play().catch(() => {});
    } else if (el) {
      el.srcObject = null;
    }
  }, [stream, hasLiveVideo]);

  useEffect(() => {
    const el = audioRef.current;
    if (isSelf || !el || !stream) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    el.muted = Boolean(deafened);
    if (!deafened && stream.getAudioTracks().length > 0) {
      el.play().catch(() => {
        onAudioBlocked?.();
      });
    }
  }, [stream, isSelf, deafened, onAudioBlocked]);

  return (
    <div
      className={"callTile " + (speaking ? "speaking" : "")}
      aria-label={name + (speaking ? ", speaking" : "")}
    >
      {hasLiveVideo ? (
        <video
          ref={videoRef}
          className={"callVideo" + (mirrored ? " mirrored" : "")}
          autoPlay
          playsInline
          muted
        />
      ) : (
        <span className="avatar" aria-hidden="true">
          {tileInitials(name)}
        </span>
      )}
      {!isSelf && stream && (
        <audio ref={audioRef} autoPlay playsInline muted={deafened} />
      )}
      <div className="callTileLabel">
        {isSelf && muted && <Icon name="micOff" size={15} />}
        <strong title={name}>
          {name}
          {isSelf ? " (you)" : ""}
        </strong>
      </div>
    </div>
  );
}

export function CallsPanel({
  group,
  user,
  data,
  activeCall,
  embedded,
  split,
  onSplitChange,
  muted,
  cameraOn,
  setCameraOn,
  sharing,
  setSharing,
  mediaControls,
  onMuteChange,
  deafened,
  onJoin,
  onStart,
  onLeave,
  onEnd,
  sendSignal,
  registerSignalHandler,
  run,
  busy,
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  const stageRef = useRef(null);
  const mutedRef = useRef(muted);
  const cameraOnRef = useRef(cameraOn);
  cameraOnRef.current = cameraOn;
  const mediaReadyRef = useRef(false);
  const pendingNegotiationRef = useRef(new Set());
  const [speakingIds, setSpeakingIds] = useState([]);
  const [roomStatus, setRoomStatus] = useState("");
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [remoteScreenShares, setRemoteScreenShares] = useState({});
  const [remoteCameraOff, setRemoteCameraOff] = useState({});
  const roomRef = useRef(null);
  const localStreamRef = useRef(null);
  const peersRef = useRef(new Map());

  const handleAudioBlocked = useCallback(() => setAudioBlocked(true), []);

  function enableAudioPlayback() {
    setAudioBlocked(false);
    const elements = stageRef.current?.querySelectorAll("audio") || [];
    for (const el of elements) {
      el.muted = Boolean(deafened);
      el.play().catch(() => setAudioBlocked(true));
    }
  }

  const enabled = data
    ? data.enabled
    : Boolean(group.rules["feature.calls_enabled"]);
  const activeCalls = data?.activeCalls || [];

  const session = useMemo(() => {
    if (!activeCall?.call) return null;
    return (
      activeCalls.find((c) => c.id === activeCall.call.id) || activeCall.call
    );
  }, [activeCall, activeCalls]);

  const activeCallId = session?.status === "active" ? session.id : null;
  const joinedParticipants = useMemo(
    () =>
      session?.status === "active"
        ? session.participants.filter((p) => p.status === "joined")
        : [],
    [session],
  );
  const count = Math.max(1, joinedParticipants.length);
  const columns = count <= 2 ? count : Math.ceil(Math.sqrt(count));
  const narrowColumns = count > 4 ? Math.ceil(count / 2) : Math.min(2, count);
  const gridStyle = {
    "--call-columns": columns,
    "--call-rows": Math.ceil(count / columns),
    "--call-narrow-columns": narrowColumns,
    "--call-narrow-rows": Math.ceil(count / narrowColumns),
  };

  useEffect(() => {
    setFullscreenAvailable(Boolean(document.fullscreenEnabled));
    function syncFullscreen() {
      setFullscreen(
        document.fullscreenElement === stageRef.current &&
          Boolean(stageRef.current),
      );
    }
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () =>
      document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  async function toggleFullscreen() {
    try {
      if (fullscreen) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
    } catch {
      setRoomStatus("Fullscreen is unavailable.");
    }
  }

  // Mode B: LiveKit SFU when LIVEKIT_URL is configured
  useEffect(() => {
    if (!activeCallId || !activeCall?.token || !activeCall?.livekitUrl) return;
    let cancelled = false;
    const room = new Room();
    roomRef.current = room;

    const rebuildLocal = () => {
      if (cancelled) return;
      const tracks = [...room.localParticipant.trackPublications.values()]
        .filter(
          (publication) =>
            publication.source !== Track.Source.ScreenShare &&
            publication.source !== Track.Source.ScreenShareAudio &&
            publication.track,
        )
        .map((publication) => publication.track.mediaStreamTrack);
      const stream = tracks.length ? new MediaStream(tracks) : null;
      localStreamRef.current = stream;
      setLocalStream(stream);
    };

    const rebuildRemote = () => {
      if (cancelled) return;
      const map = {};
      const shares = {};
      for (const participant of room.remoteParticipants.values()) {
        const screenPub = participant.getTrackPublication(
          Track.Source.ScreenShare,
        );
        const video =
          screenPub?.track ??
          participant.getTrackPublication(Track.Source.Camera)?.track;
        const tracks = video ? [video.mediaStreamTrack] : [];
        for (const pub of participant.trackPublications.values()) {
          if (pub.kind === Track.Kind.Audio && pub.track?.mediaStreamTrack) {
            tracks.push(pub.track.mediaStreamTrack);
          }
        }
        if (tracks.length) {
          map[participant.identity] = new MediaStream(tracks);
        }
        if (screenPub?.track) {
          shares[participant.identity] = true;
        }
      }
      setRemoteStreams(map);
      setRemoteScreenShares(shares);
    };

    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      if (!cancelled) setSpeakingIds(speakers.map((s) => s.identity));
    });
    room.on(RoomEvent.TrackSubscribed, rebuildRemote);
    room.on(RoomEvent.TrackUnsubscribed, rebuildRemote);
    room.on(RoomEvent.ParticipantDisconnected, rebuildRemote);
    room.on(RoomEvent.LocalTrackPublished, rebuildLocal);
    room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
      if (!cancelled && publication.source === Track.Source.ScreenShare)
        setSharing(false);
      rebuildLocal();
    });

    room
      .connect(activeCall.livekitUrl, activeCall.token)
      .then(async () => {
        if (cancelled) return;
        setRoomStatus("");
        try {
          await room.localParticipant.setMicrophoneEnabled(!mutedRef.current);
          await room.localParticipant.setCameraEnabled(
            activeCall.video ?? false,
          );
          if (!cancelled) setCameraOn(activeCall.video ?? false);
          rebuildLocal();
        } catch {
          if (!cancelled) setRoomStatus("Microphone/camera permission needed.");
        }
      })
      .catch((err) => {
        if (!cancelled)
          setRoomStatus(err?.message || "Media transport standby.");
      });

    return () => {
      cancelled = true;
      room.disconnect();
      roomRef.current = null;
      setSharing(false);
      setAudioBlocked(false);
      localStreamRef.current = null;
      setLocalStream(null);
      setRemoteStreams({});
      setRemoteScreenShares({});
    };
  }, [activeCallId, activeCall?.token, activeCall?.livekitUrl]);

  // Mode A: Peer-to-peer WebRTC over /api/events WebSocket when LIVEKIT_URL is not configured
  useEffect(() => {
    if (!activeCallId || activeCall?.livekitUrl) return;
    let cancelled = false;
    mediaReadyRef.current = false;
    pendingNegotiationRef.current.clear();
    const pendingCandidates = new Map();

    const closeAllPeers = () => {
      for (const pc of peersRef.current.values()) pc.close();
      peersRef.current.clear();
      pendingCandidates.clear();
      pendingNegotiationRef.current.clear();
      setRemoteStreams({});
      setRemoteScreenShares({});
      setRemoteCameraOff({});
    };

    const syncTracks = (pc) => {
      const stream = localStreamRef.current;
      if (!stream) return false;
      const sentIds = new Set(
        pc
          .getSenders()
          .map((s) => s.track?.id)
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

    const publishRemoteStream = (peerUid, pc) => {
      if (cancelled) return;
      const tracks = pc
        .getReceivers()
        .map((r) => r.track)
        .filter((t) => t && t.readyState === "live");
      setRemoteStreams((prev) => {
        if (!tracks.length) {
          const next = { ...prev };
          delete next[peerUid];
          return next;
        }
        return { ...prev, [peerUid]: new MediaStream(tracks) };
      });
    };

    const flushCandidates = async (peerUid, pc) => {
      const queued = pendingCandidates.get(peerUid);
      if (!queued?.length || !pc.remoteDescription) return;
      pendingCandidates.delete(peerUid);
      for (const candidate of queued) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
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
        gid: group.id,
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

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendSignal?.({
            type: "rtc:signal",
            gid: group.id,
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

      pc.ontrack = (e) => {
        if (cancelled) return;
        publishRemoteStream(peerUid, pc);
        e.track.onunmute = () => publishRemoteStream(peerUid, pc);
        e.track.onended = () => publishRemoteStream(peerUid, pc);
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === "failed" ||
          pc.connectionState === "closed"
        ) {
          setRemoteStreams((prev) => {
            const next = { ...prev };
            delete next[peerUid];
            return next;
          });
        }
      };

      return pc;
    };

    registerSignalHandler?.(async (msg) => {
      if (cancelled || msg.callId !== activeCallId || msg.from === user.id)
        return;
      const peerUid = msg.from;
      const signal = msg.signal || {};
      const pc = ensurePeer(peerUid);

      if (typeof signal.camera === "boolean") {
        setRemoteCameraOff((prev) => ({
          ...prev,
          [peerUid]: !signal.camera,
        }));
      }

      if (signal.ready) {
        sendSignal?.({
          type: "rtc:signal",
          gid: group.id,
          callId: activeCallId,
          to: peerUid,
          signal: { camera: cameraOnRef.current },
        });
        if (user.id < peerUid) await sendOffer(peerUid);
        return;
      }
      if (signal.sdp) {
        const desc = new RTCSessionDescription(signal.sdp);
        if (desc.type === "offer") {
          const polite = user.id > peerUid;
          if (pc.signalingState !== "stable") {
            if (!polite && pc.signalingState === "have-local-offer") {
              return;
            }
            await pc.setLocalDescription({ type: "rollback" });
          }
          await pc.setRemoteDescription(desc);
          await flushCandidates(peerUid, pc);
          syncTracks(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendSignal?.({
            type: "rtc:signal",
            gid: group.id,
            callId: activeCallId,
            to: peerUid,
            signal: { sdp: pc.localDescription },
          });
        } else if (desc.type === "answer") {
          if (pc.signalingState === "have-local-offer") {
            await pc.setRemoteDescription(desc);
            await flushCandidates(peerUid, pc);
          }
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

    async function startMedia() {
      let stream = null;
      if (
        typeof navigator !== "undefined" &&
        navigator.mediaDevices?.getUserMedia
      ) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: activeCall.video ?? false,
          });
          if (!cancelled) setCameraOn(activeCall.video ?? false);
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: false,
            });
            if (!cancelled) {
              setCameraOn(false);
              setRoomStatus("Camera unavailable — using audio only.");
            }
          } catch {
            if (!cancelled) {
              setCameraOn(false);
              setRoomStatus(
                "No microphone or camera detected (listening mode).",
              );
            }
          }
        }
      } else if (!cancelled) {
        setCameraOn(false);
        setRoomStatus(
          "Microphone blocked (open over HTTPS or localhost for audio).",
        );
      }
      if (cancelled) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      if (stream) {
        for (const t of stream.getAudioTracks()) t.enabled = !mutedRef.current;
        localStreamRef.current = stream;
        setLocalStream(stream);
        for (const [peerUid, pc] of peersRef.current.entries()) {
          if (syncTracks(pc) && pc.remoteDescription) {
            sendOffer(peerUid).catch(() => {});
          }
        }
      }
      mediaReadyRef.current = true;
      for (const p of joinedParticipants) {
        if (p.uid !== user.id) {
          ensurePeer(p.uid);
          if (user.id < p.uid) {
            sendOffer(p.uid).catch(() => {});
          }
        }
      }
      sendSignal?.({
        type: "rtc:signal",
        gid: group.id,
        callId: activeCallId,
        signal: { ready: true, camera: Boolean(activeCall.video) },
      });
    }

    startMedia();

    return () => {
      cancelled = true;
      mediaReadyRef.current = false;
      registerSignalHandler?.(null);
      closeAllPeers();
      setAudioBlocked(false);
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    };
  }, [activeCallId, activeCall?.livekitUrl, group.id, user.id]);

  // Connect to newly joined participants in P2P mode
  useEffect(() => {
    if (!activeCallId || activeCall?.livekitUrl || !mediaReadyRef.current)
      return;
    for (const p of joinedParticipants) {
      if (p.uid !== user.id && !peersRef.current.has(p.uid)) {
        sendSignal?.({
          type: "rtc:signal",
          gid: group.id,
          callId: activeCallId,
          to: p.uid,
          signal: { ready: true, camera: cameraOnRef.current },
        });
      }
    }
  }, [
    activeCallId,
    activeCall?.livekitUrl,
    joinedParticipants,
    group.id,
    user.id,
  ]);

  async function renegotiateAllPeers() {
    for (const [peerUid, pc] of peersRef.current.entries()) {
      const stream = localStreamRef.current;
      if (stream) {
        const sentIds = new Set(
          pc
            .getSenders()
            .map((s) => s.track?.id)
            .filter(Boolean),
        );
        for (const track of stream.getTracks()) {
          if (!sentIds.has(track.id)) pc.addTrack(track, stream);
        }
      }
      if (pc.signalingState !== "stable") {
        pendingNegotiationRef.current.add(peerUid);
        continue;
      }
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignal?.({
          type: "rtc:signal",
          gid: group.id,
          callId: activeCallId,
          to: peerUid,
          signal: { sdp: pc.localDescription },
        });
      } catch {}
    }
  }

  useEffect(() => {
    mutedRef.current = muted;
    if (!activeCallId) return;
    if (roomRef.current?.state === "connected") {
      roomRef.current.localParticipant
        .setMicrophoneEnabled(!muted)
        .catch(() => {});
      return;
    }
    const existingAudio = localStreamRef.current
      ?.getAudioTracks()
      .filter((t) => t.readyState === "live");
    if (existingAudio?.length) {
      for (const track of existingAudio) {
        track.enabled = !muted;
      }
      return;
    }
    if (
      !muted &&
      mediaReadyRef.current &&
      typeof navigator !== "undefined" &&
      navigator.mediaDevices?.getUserMedia
    ) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then(async (mic) => {
          const aTrack = mic.getAudioTracks()[0];
          if (!aTrack) return;
          aTrack.enabled = !mutedRef.current;
          const base = localStreamRef.current || new MediaStream();
          base.addTrack(aTrack);
          localStreamRef.current = base;
          setLocalStream(new MediaStream(base.getTracks()));
          setRoomStatus("");
          await renegotiateAllPeers();
        })
        .catch(() => {
          setRoomStatus("Microphone permission needed to speak.");
        });
    }
  }, [activeCallId, muted]);

  async function toggleShare() {
    try {
      await roomRef.current.localParticipant.setScreenShareEnabled(!sharing);
      setSharing(!sharing);
    } catch {
      setRoomStatus("Unable to share your screen.");
    }
  }

  async function toggleCamera() {
    const next = !cameraOn;
    if (roomRef.current?.localParticipant) {
      try {
        await roomRef.current.localParticipant.setCameraEnabled(next);
        setCameraOn(next);
        setRoomStatus("");
        const tracks = [...roomRef.current.localParticipant.trackPublications.values()]
          .filter(
            (publication) =>
              publication.source !== Track.Source.ScreenShare &&
              publication.source !== Track.Source.ScreenShareAudio &&
              publication.track,
          )
          .map((publication) => publication.track.mediaStreamTrack);
        const stream = tracks.length ? new MediaStream(tracks) : null;
        localStreamRef.current = stream;
        setLocalStream(stream);
      } catch {
        setRoomStatus("Unable to access camera.");
      }
      return;
    }
    if (localStreamRef.current) {
      const existing = localStreamRef.current
        .getVideoTracks()
        .filter((t) => t.readyState === "live");
      if (existing.length > 0) {
        for (const track of existing) track.enabled = next;
        setCameraOn(next);
        sendSignal?.({
          type: "rtc:signal",
          gid: group.id,
          callId: activeCallId,
          signal: { camera: next },
        });
        return;
      }
    }
    if (!next) {
      setCameraOn(false);
      sendSignal?.({
        type: "rtc:signal",
        gid: group.id,
        callId: activeCallId,
        signal: { camera: false },
      });
      return;
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setRoomStatus(
        "Camera blocked (open over HTTPS or localhost for video).",
      );
      return;
    }
    try {
      let cam;
      try {
        cam = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user" },
        });
      } catch {
        cam = await navigator.mediaDevices.getUserMedia({ video: true });
      }
      const vTrack = cam.getVideoTracks()[0];
      if (vTrack) {
        const base = localStreamRef.current || new MediaStream();
        base.addTrack(vTrack);
        localStreamRef.current = base;
        setLocalStream(new MediaStream(base.getTracks()));
        setCameraOn(true);
        setRoomStatus("");
        sendSignal?.({
          type: "rtc:signal",
          gid: group.id,
          callId: activeCallId,
          signal: { camera: true },
        });
        await renegotiateAllPeers();
      }
    } catch {
      setRoomStatus("Unable to access camera.");
    }
  }

  useImperativeHandle(mediaControls, () => ({ toggleCamera, toggleShare }));

  return (
    <section
      aria-label="Group calls"
      className={activeCallId ? "activeCallsPanel" : undefined}
    >
      {!embedded && !activeCallId && (
        <div className="row">
          <div>
            <h2>Calls</h2>
            <small className="tabular">
              Up to{" "}
              {data?.maxParticipants ?? group.rules["call.max_participants"]}{" "}
              participants · Max{" "}
              {Math.round(
                (data?.maxDurationSec ?? group.rules["call.max_duration_sec"]) /
                  60,
              )}{" "}
              min
            </small>
          </div>
          {enabled && !group.locked && !session && (
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => onStart(null)}
            >
              Start group call
            </button>
          )}
        </div>
      )}

      {!enabled && (
        <p role="status">
          Group calls are disabled by policy for {group.name}.
        </p>
      )}

      {session && session.status === "active" && (
        <section className="callStage" aria-label="Active call" ref={stageRef}>
          <header className="callStageHeading">
            <div className="callStageTitle">
              <strong>{session.eventTitle || group.name} · In call</strong>
              <small className="tabular">
                Ends{" "}
                {new Date(session.expiresAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </small>
            </div>
            <div
              className="callViewControls"
              role="group"
              aria-label="Call layout"
            >
              {fullscreen ? (
                <button
                  type="button"
                  className="iconButton"
                  aria-label="Exit fullscreen"
                  title="Exit fullscreen"
                  onClick={toggleFullscreen}
                >
                  <Icon name="minimize" size={19} />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="iconButton"
                    aria-label="Call with chat"
                    title="Call with chat"
                    aria-pressed={split}
                    onClick={() => onSplitChange(true)}
                  >
                    <Icon name="split" size={19} />
                  </button>
                  <button
                    type="button"
                    className="iconButton"
                    aria-label="Full call"
                    title="Full call"
                    aria-pressed={!split}
                    onClick={() => onSplitChange(false)}
                  >
                    <Icon name="callFrame" size={19} />
                  </button>
                  {fullscreenAvailable && (
                    <button
                      type="button"
                      className="iconButton"
                      aria-label="Enter fullscreen"
                      title="Enter fullscreen"
                      onClick={toggleFullscreen}
                    >
                      <Icon name="maximize" size={19} />
                    </button>
                  )}
                </>
              )}
            </div>
          </header>
          {roomStatus && (
            <small className="callRoomStatus" role="status">
              {roomStatus}
            </small>
          )}
          {audioBlocked && (
            <div className="callRoomStatus" role="status">
              <button
                type="button"
                className="primary"
                onClick={enableAudioPlayback}
              >
                Tap to enable audio
              </button>
            </div>
          )}
          <div className={"callMediaArea" + (count === 2 ? " twoTiles" : "")}>
            <div className="tileGrid" style={gridStyle}>
              {joinedParticipants.map((p) => {
                const isSelf = p.uid === user.id;
                const stream = isSelf ? localStream : remoteStreams[p.uid];
                const speaking = speakingIds.includes(p.uid);
                return (
                  <div className="callTileSlot" key={p.uid}>
                    <ParticipantMedia
                      stream={stream}
                      isSelf={isSelf}
                      name={p.name}
                      speaking={speaking}
                      muted={muted}
                      deafened={deafened}
                      cameraOn={cameraOn}
                      isScreenShare={
                        isSelf ? sharing : Boolean(remoteScreenShares[p.uid])
                      }
                      onAudioBlocked={handleAudioBlocked}
                      remoteVideoActive={Boolean(
                        !remoteCameraOff[p.uid] &&
                          stream
                            ?.getVideoTracks()
                            .some((t) => t.readyState === "live"),
                      )}
                    />
                  </div>
                );
              })}
            </div>
          </div>
          <div className="callControls" role="group" aria-label="Call controls">
            <div className="callControlGroup">
              <CallButton
                name={muted ? "micOff" : "mic"}
                label={muted ? "Unmute" : "Mute"}
                pressed={muted}
                tone="state"
                disabled={deafened}
                onClick={() => onMuteChange(!muted)}
              />
              <CallButton
                name={cameraOn ? "Calls" : "cameraOff"}
                label={cameraOn ? "Turn camera off" : "Turn camera on"}
                pressed={cameraOn}
                onClick={toggleCamera}
              />
              {activeCall?.livekitUrl && (
                <CallButton
                  name="shareScreen"
                  label={sharing ? "Stop sharing" : "Share screen"}
                  pressed={sharing}
                  onClick={toggleShare}
                />
              )}
            </div>
            <CallButton
              name="hangup"
              label="Leave"
              tone="disconnect"
              disabled={busy}
              onClick={() => onLeave(session.id)}
            />
            {(session.startedBy === user.id || group.owner === user.id) && (
              <CallButton
                name="endCall"
                label="End call for everyone"
                tone="state"
                disabled={busy}
                onClick={() => onEnd(session.id)}
              />
            )}
          </div>
        </section>
      )}

      {activeCalls.length > 0 && !session && (
        <>
          <h3>Active calls</h3>
          {activeCalls.map((c) => {
            const joinedCount = c.participants.filter(
              (p) => p.status === "joined",
            ).length;
            return (
              <div className="row" key={c.id}>
                <div>
                  <strong>{c.eventTitle || group.name}</strong>
                  <div>
                    <small>
                      Started by {c.startedByName} · {joinedCount}/
                      {c.maxParticipants} in call
                    </small>
                  </div>
                </div>
                <div className="actions">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !enabled}
                    onClick={() => onJoin(c.id)}
                  >
                    Answer
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api.request(
                          "/groups/" + group.id + "/calls/" + c.id + "/decline",
                          "POST",
                        );
                      })
                    }
                  >
                    Decline
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
