"use client";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { api, Auth, Brand, LoadingMark, useAction } from "../../../packages/shared/browser";
import { watchRules } from "@circleup/shared/client";
import { formatCents } from "@circleup/shared/expenses";
import { AlbumPanel, ExpensesPanel, LocationPanel } from "./panels";
import { CallsPanel, EventsPanel, RsvpBar } from "./calls";
import { ChatPanel } from "./chat";
import { Icon } from "./icons";
import { CallButton } from "./call-button";

function useSectionTransition(section) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    if (!window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
      return;
    }

    const animation = ref.current?.animate?.(
      [{ opacity: 0.72, translate: "0 6px" }, { opacity: 1, translate: "none" }],
      { duration: 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
    return () => animation?.cancel();
  }, [section]);

  return ref;
}

function initials(name) {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

function AvatarBadge({ name, avatarUrl, avatarColor, online, className = "" }) {
  return (
    <span
      className={"avatar " + className}
      aria-hidden="true"
      style={!avatarUrl && avatarColor ? { backgroundColor: avatarColor } : undefined}
    >
      {avatarUrl ? <img src={"/api" + avatarUrl} alt="" /> : initials(name)}
      {online && <i className="onlineDot" />}
    </span>
  );
}

function MemberList({
  group,
  user,
  owner,
  activeVoiceUsers,
  onOpenProfile,
  friendAction,
  action,
  run,
}) {
  const ownerMember = group.members.find((m) => m.id === group.owner);
  const regularMembers = group.members.filter((m) => m.id !== group.owner);

  const renderMember = (m, isOwner) => {
    const isSelf = m.id === user.id;
    return (
      <div className="memberRow" key={m.id}>
        <button
          type="button"
          className="memberIdentity"
          aria-haspopup="dialog"
          aria-label={`View ${m.name}'s profile`}
          onClick={() => onOpenProfile(m.id)}
        >
          <AvatarBadge
            name={m.name}
            avatarUrl={m.avatarUrl}
            avatarColor={m.avatarColor}
            online={isSelf || activeVoiceUsers.some((p) => p.uid === m.id)}
          />
          <strong>
            {m.name}
            {isSelf ? " (you)" : ""}
          </strong>
        </button>
        {!isSelf && <div className="actions">{friendAction(m.id)}</div>}
        {!isOwner && owner && !group.locked && (
          <div className="actions">
            <button
              type="button"
              className="ghostBtn"
              onClick={() => {
                if (confirm("Transfer ownership to " + m.name + "?"))
                  run(() =>
                    action("/groups/" + group.id + "/transfer", "POST", {
                      uid: m.id,
                    }),
                  );
              }}
            >
              Make owner
            </button>
            <button
              type="button"
              className="ghostBtn danger"
              onClick={() => {
                if (confirm("Remove " + m.name + "?"))
                  run(() =>
                    action("/groups/" + group.id + "/members/" + m.id, "DELETE"),
                  );
              }}
            >
              Remove
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {ownerMember && (
        <>
          <div className="railSection">Owner</div>
          {renderMember(ownerMember, true)}
        </>
      )}
      <div className="railSection">Members</div>
      {regularMembers.map((m) => renderMember(m, false))}
    </>
  );
}

function MemberProfile({ member, group, error, friendAction, onClose }) {
  const dialogRef = useRef(null);
  useLayoutEffect(() => {
    dialogRef.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="memberProfile"
      aria-labelledby="member-profile-title"
      onClose={onClose}
    >
      <div className="dialogHeading">
        <h2 id="member-profile-title">Member profile</h2>
        <button
          type="button"
          className="iconButton"
          aria-label="Close member profile"
          onClick={() => dialogRef.current.close()}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="memberProfileIdentity">
        <AvatarBadge
          name={member.name}
          avatarUrl={member.avatarUrl}
          avatarColor={member.avatarColor}
        />
        <div>
          <h3>{member.name}</h3>
          {member.statusText && <p>{member.statusText}</p>}
          <small>
            {member.id === group.owner ? "Owner" : "Member"} · {group.name}
          </small>
        </div>
      </div>
      <h3>About me</h3>
      <p className="memberBio">{member.bio || "No bio yet."}</p>
      <div className="actions">{friendAction(member.id, true)}</div>
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}

export default function Member({ invite = "" }) {
  const [user, setUser] = useState(null),
    [groups, setGroups] = useState([]),
    [group, setGroup] = useState(null),
    [tab, setTab] = useState("Chat"),
    [locations, setLocations] = useState(null),
    [photos, setPhotos] = useState(null),
    [expenses, setExpenses] = useState(null),
    [events, setEvents] = useState(null),
    [calls, setCalls] = useState(null),
    [messages, setMessages] = useState(null),
    [activeCall, setActiveCall] = useState(null),
    [ringing, setRinging] = useState(null),
    [showMembers, setShowMembers] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [friendsData, setFriendsData] = useState({
    friends: [],
    incoming: [],
    outgoing: [],
  });
  const [dms, setDms] = useState([]);
  const [activeDm, setActiveDm] = useState(null);
  const [profileMemberId, setProfileMemberId] = useState(null);
  const [dmSearch, setDmSearch] = useState("");
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [friendContact, setFriendContact] = useState("");
  const [friendStatus, setFriendStatus] = useState("");
  const [editName, setEditName] = useState("");
  const [editStatusText, setEditStatusText] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editAvatarColor, setEditAvatarColor] = useState("");
  const [profileNotice, setProfileNotice] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [verifyCode, setVerifyCode] = useState("");
  const avatarFileInput = useRef(null);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [preview, setPreview] = useState(null),
    [link, setLink] = useState(""),
    [ready, setReady] = useState(false);
  const { run, busy, error } = useAction(),
    dialog = useRef(null),
    createDialog = useRef(null),
    profileDialog = useRef(null),
    mediaControls = useRef(null),
    wsRef = useRef(null),
    signalRef = useRef(null),
    activeGroupIdRef = useRef(null),
    activeDmIdRef = useRef(null);
  activeGroupIdRef.current = group?.id ?? null;
  activeDmIdRef.current = activeDm?.id ?? null;
  const [recipient, setRecipient] = useState(""),
    [code, setCode] = useState("");
  const channelListRef = useSectionTransition(group?.id);
  const workspaceRef = useSectionTransition(
    group ? `group:${group.id}:${tab}` : `dm:${activeDm?.id ?? ""}`,
  );
  const profileMember = group?.members.find(
    (member) => member.id === profileMemberId,
  );
  useEffect(() => setProfileMemberId(null), [group?.id]);

  async function list() {
    const [grp, fr, d] = await Promise.all([
      api.request("/groups"),
      api.request("/friends"),
      api.request("/dms"),
    ]);
    setGroups(grp);
    setFriendsData(fr);
    setDms(d.threads ?? []);
  }

  async function refreshSocial() {
    const [fr, d] = await Promise.all([
      api.request("/friends"),
      api.request("/dms"),
    ]);
    setFriendsData(fr);
    setDms(d.threads ?? []);
  }

  async function openDm(tid) {
    const dm = await api.request("/dms/" + tid);
    setActiveDm(dm);
    setGroup(null);
    setNavigationOpen(false);
  }

  async function openDmWithUser(uid, existingTid) {
    await run(async () => {
      const tid =
        existingTid ||
        (await api.request("/dms", "POST", { uid })).id;
      await openDm(tid);
      await refreshSocial();
    });
  }

  async function sendFriendRequest(payload) {
    setFriendStatus("");
    let res = null;
    await run(async () => {
      res = await api.request("/friends/requests", "POST", payload);
      await refreshSocial();
    });
    if (res) {
      setFriendStatus(
        res.status === "accepted"
          ? "Friend request accepted! Added to Direct Messages."
          : "Friend request sent to " + res.name + ".",
      );
    }
    return res;
  }

  function acceptFriendRequest(id) {
    return run(async () => {
      await api.request("/friends/requests/" + id + "/accept", "POST");
      await refreshSocial();
    });
  }

  function friendAction(uid, inProfile = false) {
    if (uid === user.id) return null;
    const friend = friendsData.friends.find((person) => person.id === uid);
    const incoming = friendsData.incoming.find((request) => request.uid === uid);
    if (friendsData.outgoing.some((request) => request.uid === uid)) {
      return (
        <small role={inProfile ? "status" : undefined}>
          {inProfile ? "Friend request sent" : "Request sent"}
        </small>
      );
    }
    const label = friend ? "Message" : incoming ? "Accept friend" : "Add friend";
    const onClick = friend
      ? () => openDmWithUser(uid, friend.dmThreadId)
      : incoming
        ? () => acceptFriendRequest(incoming.id)
        : () => sendFriendRequest({ uid });
    return (
      <button
        type="button"
        className={inProfile ? "primary" : "ghostBtn"}
        disabled={busy}
        onClick={onClick}
      >
        {label}
      </button>
    );
  }

  async function detail(id, resetTab = true) {
    const [g, loc, alb, exp, ev, cal, msg] = await Promise.all([
      api.request("/groups/" + id),
      api.request("/groups/" + id + "/locations"),
      api.request("/groups/" + id + "/photos"),
      api.request("/groups/" + id + "/expenses"),
      api.request("/groups/" + id + "/events"),
      api.request("/groups/" + id + "/calls"),
      api.request("/groups/" + id + "/messages"),
    ]);
    if (resetTab) {
      setTab("Chat");
      setShowMembers(false);
      setActiveCall(null);
      setRinging(null);
    }
    setActiveDm(null);
    setGroup(g);
    setLocations(loc);
    setPhotos(alb);
    setExpenses(exp);
    setEvents(ev);
    setCalls(cal);
    setMessages(msg);
  }

  async function load() {
    if (await api.signedIn()) {
      const me = await api.request("/me");
      setUser(me);
      await list();
    }
  }

  useEffect(() => {
    run(async () => {
      try {
        if (invite) setPreview(await api.request("/invites/" + invite));
        await load();
      } finally {
        setReady(true);
      }
    });
  }, [invite]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const refresh = async (event) => {
      if (event?.type === "rtc:signal") {
        signalRef.current?.(event);
        return;
      }
      const type = event?.type;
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
          if (activeDmIdRef.current) {
            const dm = await api.request("/dms/" + activeDmIdRef.current);
            if (active) setActiveDm(dm);
          }
          if (activeGroupIdRef.current) {
            const [g, msg] = await Promise.all([
              api.request("/groups/" + activeGroupIdRef.current),
              api.request("/groups/" + activeGroupIdRef.current + "/messages"),
            ]);
            if (active) {
              setGroup(g);
              setMessages(msg);
            }
          }
        } catch {}
        return;
      }
      if (type === "friend_updated") {
        try {
          const [fr, d] = await Promise.all([
            api.request("/friends"),
            api.request("/dms"),
          ]);
          if (active) {
            setFriendsData(fr);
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
            const dm = await api.request("/dms/" + activeDmIdRef.current);
            if (active) setActiveDm(dm);
          }
        } catch {}
        return;
      }
      const gid = activeGroupIdRef.current;
      if (!gid) return;
      if (event?.gid && event.gid !== gid) return;
      if (type === "call_ringing" && event.startedBy !== user.id) {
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
          const msg = await api.request("/groups/" + gid + "/messages");
          if (active) setMessages(msg);
          return;
        }
        if (type === "location_updated") {
          const loc = await api.request("/groups/" + gid + "/locations");
          if (active) setLocations(loc);
          return;
        }
        if (type === "photo_added") {
          const alb = await api.request("/groups/" + gid + "/photos");
          if (active) setPhotos(alb);
          return;
        }
        if (type === "expense_updated") {
          const exp = await api.request("/groups/" + gid + "/expenses");
          if (active) setExpenses(exp);
          return;
        }
        if (type === "event_updated" || type === "event_reminder") {
          const ev = await api.request("/groups/" + gid + "/events");
          if (active) setEvents(ev);
          return;
        }
        if (
          type === "call_ringing" ||
          type === "call_updated" ||
          type === "call_ended"
        ) {
          const cal = await api.request("/groups/" + gid + "/calls");
          if (active) {
            setCalls(cal);
            if (!cal.enabled || !cal.activeCalls?.length) {
              setActiveCall(null);
              setRinging(null);
            }
          }
          return;
        }
        const [data, loc, alb, exp, ev, cal, msg] = await Promise.all([
          api.request("/groups/" + gid),
          api.request("/groups/" + gid + "/locations"),
          api.request("/groups/" + gid + "/photos"),
          api.request("/groups/" + gid + "/expenses"),
          api.request("/groups/" + gid + "/events"),
          api.request("/groups/" + gid + "/calls"),
          api.request("/groups/" + gid + "/messages"),
        ]);
        if (active) {
          setGroup(data);
          setLocations(loc);
          setPhotos(alb);
          setExpenses(exp);
          setEvents(ev);
          setCalls(cal);
          setMessages(msg);
          if (!cal.enabled || !cal.activeCalls?.length) {
            setActiveCall(null);
            setRinging(null);
          }
        }
      } catch (e) {
        if (active && e.status === 404) {
          setGroup(null);
          run(list);
        }
      }
    };
    const stop = watchRules(
      location.origin.replace(/^http/, "ws") + "/api/events",
      refresh,
      () => api.token(),
    );
    wsRef.current = stop;
    return () => {
      active = false;
      wsRef.current = null;
      stop();
    };
  }, [user?.id]);

  async function action(path, method = "POST", body) {
    await api.request(path, method, body);
    await list();
    await detail(group.id, false);
  }

  async function startCall(eventId = null, video = false, section = "Calls") {
    run(async () => {
      const joined = await api.request(
        "/groups/" + group.id + "/calls",
        "POST",
        {
          ...(eventId ? { eventId } : {}),
        },
      );
      setActiveCall({ ...joined, video });
      setCameraOn(false);
      setSharing(false);
      setRinging(null);
      setTab(section);
      await detail(group.id, false);
    });
  }

  async function joinCall(callId, video = false, section = "Calls") {
    run(async () => {
      const joined = await api.request(
        "/groups/" + group.id + "/calls/" + callId + "/join",
        "POST",
      );
      setActiveCall({ ...joined, video });
      setCameraOn(false);
      setSharing(false);
      setRinging(null);
      setTab(section);
      await detail(group.id, false);
    });
  }

  async function leaveCall(callId) {
    run(async () => {
      await api.request(
        "/groups/" + group.id + "/calls/" + callId + "/leave",
        "POST",
      );
      setActiveCall(null);
      await detail(group.id, false);
    });
  }

  async function endCall(callId) {
    run(async () => {
      await api.request(
        "/groups/" + group.id + "/calls/" + callId + "/end",
        "POST",
      );
      setActiveCall(null);
      await detail(group.id, false);
    });
  }

  const owner = user && group?.owner === user.id;
  const firstTransfer = expenses?.transfers?.find(
    (t) => t.fromUserId === user?.id || t.toUserId === user?.id,
  );
  const expenseHint = !expenses
    ? ""
    : firstTransfer
      ? firstTransfer.fromUserId === user?.id
        ? "You owe " +
          (group?.members?.find((m) => m.id === firstTransfer.toUserId)?.name ||
            "member") +
          " " +
          formatCents(firstTransfer.amountCents, firstTransfer.currency)
        : (group?.members?.find((m) => m.id === firstTransfer.fromUserId)
            ?.name || "Member") +
          " owes you " +
          formatCents(firstTransfer.amountCents, firstTransfer.currency)
      : "All settled";

  const pendingRing =
    ringing ||
    (!activeCall &&
      calls?.enabled &&
      calls?.activeCalls?.find(
        (c) =>
          !c.participants.some(
            (p) =>
              p.uid === user?.id &&
              (p.status === "joined" || p.status === "declined"),
          ),
      ));
  const nextEvent = events?.nextEvent;
  const callsEnabled = Boolean(
    calls?.enabled ?? group?.rules["feature.calls_enabled"],
  );
  const availableCall =
    calls?.activeCalls?.find((call) => call.id === activeCall?.call.id) ??
    calls?.activeCalls?.[0];
  const activeVoiceUsers =
    availableCall?.participants.filter((p) => p.status === "joined") ?? [];

  function selectSection(section) {
    setTab(section);
    setShowMembers(false);
    setNavigationOpen(false);
  }

  function openCallChannel() {
    setShowMembers(false);
    setNavigationOpen(false);
    if (activeCall || !callsEnabled || group.locked) {
      setTab("Calls");
      return;
    }
    if (busy) return;
    if (availableCall) {
      joinCall(availableCall.id, false, "Calls");
    } else {
      startCall(null, false, "Calls");
    }
  }

  if (!ready) {
    return (
      <div className="authWrap">
        <section className="auth">
          <Brand />
          <LoadingMark size={120} />
          <p role="status">Loading group space…</p>
        </section>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        {error && <p role="alert">{error}</p>}
        {invite && preview && (
          <p style={{ padding: "8px 16px" }}>
            <a href={"circleup://join/" + encodeURIComponent(invite)}>
              Open invitation in CircleUp mobile
            </a>
          </p>
        )}
        <Auth joined={preview?.name} done={load} run={run} busy={busy} />
      </>
    );
  }

  if (invite) {
    return (
      <div className="authWrap">
        <section className="auth">
          <Brand />
          {error && <p role="alert">{error}</p>}
          {preview && (
            <p style={{ marginTop: 8 }}>
              <a href={"circleup://join/" + encodeURIComponent(invite)}>
                Open invitation in CircleUp mobile
              </a>
            </p>
          )}
          {preview?.addressed && !user.verified && (
            <div className="cardBlock">
              <h3>Verify your email</h3>
              <p>
                This invitation is addressed to a specific email address.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  run(() => api.request("/me/verification", "POST"))
                }
              >
                Send verification code
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  run(async () => {
                    await api.request("/me/verification/confirm", "POST", {
                      code,
                    });
                    await load();
                  });
                }}
              >
                <label>
                  Eight-digit code
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    inputMode="numeric"
                    pattern="[0-9]{8}"
                    required
                  />
                </label>
                <button className="primary">Verify email</button>
              </form>
            </div>
          )}
          <h1>{preview ? "Join " + preview.name : "Invitation closed"}</h1>
          {preview && (
            <div className="actions" style={{ margin: "16px 0" }}>
              {["accept", "decline"].map((d) => (
                <button
                  key={d}
                  className={d === "accept" ? "primary" : ""}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api.request("/invites/" + invite + "/" + d, "POST");
                      location.assign("/");
                    })
                  }
                >
                  {d === "accept" ? "Join group" : "Decline"}
                </button>
              ))}
            </div>
          )}
          <a href="/">Your groups</a>
        </section>
      </div>
    );
  }

  const hasConversation = Boolean(group || activeDm);
  const dmQuery = dmSearch.trim().toLowerCase();
  const filteredDms = dms.filter(
    (t) =>
      !dmQuery ||
      t.peer.name.toLowerCase().includes(dmQuery) ||
      (t.lastMessage?.body || "").toLowerCase().includes(dmQuery),
  );

  return (
    <div
      className={
        "messenger" +
        (group ? " hasCircle" : "") +
        (hasConversation ? " hasConversation" : "") +
        (navigationOpen ? " navigationOpen" : "")
      }
      onKeyDown={(event) => {
        if (event.key === "Escape") setNavigationOpen(false);
      }}
    >
      <button
        type="button"
        className="navigationShade"
        aria-label="Close navigation"
        onClick={() => setNavigationOpen(false)}
      />
      <aside className="serverNavigation" aria-label="CircleUp navigation">
        <nav className="circleRail" aria-label="Groups">
          <button
            type="button"
            className="circleTile circleHome"
            aria-label="Direct Messages"
            title="Direct Messages"
            aria-current={!group ? "page" : undefined}
            onClick={() => {
              if (activeCall) return;
              setGroup(null);
            }}
            disabled={Boolean(activeCall)}
          >
            <Icon name="Chat" size={21} />
            {friendsData.incoming.length > 0 && (
              <span className="railBadge" aria-label="Pending friend requests">
                {friendsData.incoming.length > 9
                  ? "9+"
                  : friendsData.incoming.length}
              </span>
            )}
          </button>
          <span className="circleRailDivider" aria-hidden="true" />
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              className="circleTile"
              aria-label={g.name}
              title={g.name}
              aria-current={group?.id === g.id ? "page" : undefined}
              disabled={busy || Boolean(activeCall && group?.id !== g.id)}
              onClick={() => {
                if (group?.id !== g.id) run(() => detail(g.id));
                setNavigationOpen(false);
              }}
            >
              {initials(g.name)}
            </button>
          ))}
          <button
            type="button"
            className="circleTile createCircle"
            aria-label="New group"
            title="New group"
            disabled={Boolean(activeCall)}
            onClick={() => createDialog.current.showModal()}
          >
            <Icon name="plus" />
          </button>
        </nav>
        <div className="channelSidebar" id="circle-navigation">
          <header className="channelHeading">
            <strong>{group?.name || "Messages"}</strong>
            {!group && (
              <button
                type="button"
                className="iconButton channelSettings"
                aria-label="Add Friend"
                title="Add Friend"
                aria-expanded={addFriendOpen}
                onClick={() => {
                  setAddFriendOpen(!addFriendOpen);
                  setFriendStatus("");
                }}
              >
                <Icon name="userPlus" size={17} />
              </button>
            )}
            {group && (
              <button
                type="button"
                className="iconButton channelSettings"
                aria-label="Open group settings"
                title="Open group settings"
                onClick={() => selectSection("Overview")}
              >
                <Icon name="settings" size={16} />
              </button>
            )}
            <button
              type="button"
              className="iconButton closeNavigation"
              aria-label="Close navigation drawer"
              onClick={() => setNavigationOpen(false)}
            >
              <Icon name="close" />
            </button>
          </header>
          <nav
            ref={channelListRef}
            className="channelList"
            aria-label={group ? "Group sections" : "Direct messages"}
          >
            {group ? (
              <>
                {["Chat", "Overview", "Events", "Map", "Album", "Expenses"].map(
                  (section) => (
                    <button
                      key={section}
                      type="button"
                      className="channelRow"
                      aria-current={tab === section ? "page" : undefined}
                      onClick={() => selectSection(section)}
                    >
                      <Icon
                        name={section === "Chat" ? "hash" : section}
                        size={17}
                      />
                      {section}
                    </button>
                  ),
                )}
                <div className="voiceChannel">
                  <button
                    type="button"
                    className="channelRow"
                    aria-label="Calls"
                    aria-current={tab === "Calls" ? "page" : undefined}
                    onClick={openCallChannel}
                  >
                    <Icon name="speaker" size={17} />
                    <span>{availableCall?.eventTitle || "Group Call"}</span>
                    {availableCall && (
                      <span
                        className="liveDot"
                        aria-label="Call in progress"
                        role="img"
                      />
                    )}
                  </button>
                  {availableCall &&
                    !activeCall &&
                    calls?.enabled &&
                    !group.locked && (
                      <button
                        type="button"
                        className="joinCall"
                        disabled={busy}
                        onClick={() => {
                          setNavigationOpen(false);
                          joinCall(availableCall.id);
                        }}
                      >
                        Join
                      </button>
                    )}
                </div>
                {activeVoiceUsers.length > 0 && (
                  <ul
                    className="voiceMembers"
                    aria-label="Connected participants"
                  >
                    {activeVoiceUsers.map((p) => (
                      <li key={p.uid}>
                        <span className="avatar" aria-hidden="true">
                          {initials(p.name)}
                        </span>
                        {p.name}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <div className="dmSearchWrap">
                  <Icon name="search" size={15} />
                  <input
                    aria-label="Search DMs and friends"
                    placeholder="Search"
                    value={dmSearch}
                    onChange={(e) => setDmSearch(e.target.value)}
                  />
                </div>
                {addFriendOpen && (
                  <form
                    className="addFriendBox"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const res = await sendFriendRequest({
                        contact: friendContact,
                      });
                      if (res) setFriendContact("");
                    }}
                  >
                    <strong>Send Friend Request</strong>
                    <input
                      type="email"
                      aria-label="Friend email"
                      placeholder="Email address"
                      value={friendContact}
                      onChange={(e) => setFriendContact(e.target.value)}
                      required
                    />
                    {friendStatus && (
                      <small className="friendNotice">{friendStatus}</small>
                    )}
                    <button
                      className="primary"
                      disabled={busy || !friendContact.trim()}
                    >
                      Send request
                    </button>
                  </form>
                )}
                {(friendsData.incoming.length > 0 ||
                  friendsData.outgoing.length > 0) && (
                  <div className="dmSection">
                    <div className="railSection">
                      Friend Requests (
                      {friendsData.incoming.length + friendsData.outgoing.length}
                      )
                    </div>
                    {friendsData.incoming.map((req) => (
                      <div key={req.id} className="dmRequestRow">
                        <span className="avatar" aria-hidden="true">
                          {initials(req.name)}
                        </span>
                        <div className="dmRowText">
                          <strong>{req.name}</strong>
                          <small>Incoming request</small>
                        </div>
                        <button
                          type="button"
                          className="iconButton dmAccept"
                          aria-label={"Accept " + req.name}
                          title="Accept"
                          disabled={busy}
                          onClick={() => acceptFriendRequest(req.id)}
                        >
                          <Icon name="check" size={16} />
                        </button>
                        <button
                          type="button"
                          className="iconButton"
                          aria-label={"Decline " + req.name}
                          title="Decline"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await api.request(
                                "/friends/requests/" + req.id + "/decline",
                                "POST",
                              );
                              await refreshSocial();
                            })
                          }
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </div>
                    ))}
                    {friendsData.outgoing.map((req) => (
                      <div key={req.id} className="dmRequestRow">
                        <span className="avatar" aria-hidden="true">
                          {initials(req.name)}
                        </span>
                        <div className="dmRowText">
                          <strong>{req.name}</strong>
                          <small>Pending · Sent</small>
                        </div>
                        <button
                          type="button"
                          className="iconButton"
                          aria-label={"Cancel request to " + req.name}
                          title="Cancel"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await api.request(
                                "/friends/requests/" + req.id,
                                "DELETE",
                              );
                              await refreshSocial();
                            })
                          }
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="railSection">Direct Messages</div>
                {filteredDms.map((thread) => (
                  <button
                    key={thread.id}
                    type="button"
                    className="channelRow dmRow"
                    aria-current={activeDm?.id === thread.id ? "page" : undefined}
                    onClick={() => run(() => openDm(thread.id))}
                  >
                    <AvatarBadge
                      name={thread.peer.name}
                      avatarUrl={thread.peer.avatarUrl}
                      avatarColor={thread.peer.avatarColor}
                      online
                    />
                    <span className="dmRowText">
                      <strong>{thread.peer.name}</strong>
                      <small>
                        {thread.lastMessage
                          ? (thread.lastMessage.uid === user.id ? "You: " : "") +
                            thread.lastMessage.body
                          : "Private chat"}
                      </small>
                    </span>
                  </button>
                ))}
                {!filteredDms.length && (
                  <p>
                    {dmQuery
                      ? "No matching private chats."
                      : "No DMs yet. Add a friend to start a private chat."}
                  </p>
                )}
              </>
            )}
            {!group && error && <p role="alert">{error}</p>}
          </nav>
        </div>
        {activeCall && (
          <section className="voiceDock" aria-label="Voice connection">
            <div className="voiceDockHeading">
              <button
                type="button"
                className="voiceConnection"
                onClick={() => selectSection("Calls")}
              >
                <span className="voiceSignal">
                  <Icon name="signal" size={18} />
                </span>
                <span>
                  <strong>Voice connected</strong>
                  <small>{activeCall.call.eventTitle || group.name}</small>
                </span>
              </button>
              <CallButton
                name="hangup"
                label="Disconnect"
                disabled={busy}
                onClick={() => leaveCall(activeCall.call.id)}
              />
            </div>
            <div
              className="voiceQuickActions"
              role="group"
              aria-label="Voice shortcuts"
            >
              <CallButton
                name={cameraOn ? "Calls" : "cameraOff"}
                label={cameraOn ? "Turn camera off" : "Turn camera on"}
                pressed={cameraOn}
                onClick={() => mediaControls.current?.toggleCamera()}
              />
              {activeCall.livekitUrl && (
                <CallButton
                  name="shareScreen"
                  label={sharing ? "Stop sharing" : "Share screen"}
                  pressed={sharing}
                  onClick={() => mediaControls.current?.toggleShare()}
                />
              )}
              <CallButton
                name="split"
                label={tab === "Chat" ? "Full call" : "Open call with chat"}
                pressed={tab === "Chat"}
                onClick={() => selectSection(tab === "Chat" ? "Calls" : "Chat")}
              />
            </div>
          </section>
        )}
        <div className="userDock" aria-label="Your profile">
          <div className="userMeta">
            <AvatarBadge
              name={user.name}
              avatarUrl={user.avatarUrl}
              avatarColor={user.avatarColor}
              online
            />
            <div className="userMetaText">
              <strong title={user.name}>{user.name}</strong>
              <small>
                {activeCall ? "In voice" : user.statusText || "Online"}
              </small>
            </div>
          </div>
          <div
            className="profileControls"
            role="group"
            aria-label="Profile controls"
          >
            <CallButton
              name={muted || deafened ? "micOff" : "mic"}
              label={muted || deafened ? "Unmute" : "Mute"}
              pressed={muted || deafened}
              tone="state"
              disabled={deafened}
              onClick={() => setMuted(!muted)}
            />
            <CallButton
              name={deafened ? "headphonesOff" : "headphones"}
              label={deafened ? "Undeafen" : "Deafen"}
              pressed={deafened}
              tone="state"
              onClick={() => setDeafened(!deafened)}
            />
            <CallButton
              name="accountSettings"
              label="Profile settings"
              onClick={() => {
                setEditName(user.name || "");
                setEditStatusText(user.statusText || "");
                setEditBio(user.bio || "");
                setEditAvatarColor(user.avatarColor || "");
                setProfileNotice("");
                setCurrentPassword("");
                setNewPassword("");
                setVerifyCode("");
                profileDialog.current.showModal();
              }}
            />
          </div>
        </div>
      </aside>
      <dialog
        ref={profileDialog}
        className="profileSettingsDialog"
        aria-labelledby="profile-settings-title"
      >
        <div className="dialogHeading">
          <h2 id="profile-settings-title">Profile settings</h2>
          <button
            type="button"
            className="iconButton"
            aria-label="Close profile settings"
            onClick={() => profileDialog.current.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="profileDetails">
          <AvatarBadge
            name={editName || user.name}
            avatarUrl={user.avatarUrl}
            avatarColor={editAvatarColor || user.avatarColor}
            className="profileLargeAvatar"
            online
          />
          <div>
            <strong>{editName || user.name}</strong>
            <p>{editStatusText || "Online"}</p>
            <small>
              {user.contact} · {user.verified ? "Verified" : "Unverified"}
            </small>
          </div>
        </div>
        {profileNotice && (
          <p className="friendNotice" role="status">
            {profileNotice}
          </p>
        )}
        {error && <p role="alert">{error}</p>}

        <div className="profileSection">
          <strong>Profile icon</strong>
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => avatarFileInput.current.click()}
            >
              Set profile icon
            </button>
            <input
              ref={avatarFileInput}
              type="file"
              hidden
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file) return;
                run(async () => {
                  setProfileNotice("");
                  await api.upload(
                    "/me/avatar",
                    file,
                    file.type || "application/octet-stream",
                  );
                  const updated = await api.request("/me");
                  setUser(updated);
                  setProfileNotice("Profile icon updated.");
                });
              }}
            />
            {user.avatarUrl && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    setProfileNotice("");
                    const updated = await api.request("/me/avatar", "DELETE");
                    setUser(updated);
                    setProfileNotice("Profile icon removed.");
                  })
                }
              >
                Remove icon
              </button>
            )}
          </div>
          <div className="colorSwatches" role="group" aria-label="Icon color">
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
                (editAvatarColor || "").toLowerCase() === hex.toLowerCase();
              return (
                <button
                  key={hex || "default"}
                  type="button"
                  className={"colorSwatch" + (selected ? " selected" : "")}
                  aria-label={hex || "Default icon color"}
                  aria-pressed={selected}
                  style={{ backgroundColor: hex || "var(--bg-selected)" }}
                  onClick={() => setEditAvatarColor(hex)}
                />
              );
            })}
          </div>
        </div>

        <form
          className="profileSection"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              setProfileNotice("");
              const updated = await api.request("/me", "PATCH", {
                name: editName,
                statusText: editStatusText,
                bio: editBio,
                avatarColor: editAvatarColor,
              });
              setUser(updated);
              setProfileNotice("Profile saved.");
            });
          }}
        >
          <label>
            Display name
            <input
              value={editName}
              maxLength={80}
              required
              onChange={(e) => setEditName(e.target.value)}
            />
          </label>
          <label>
            Custom status
            <input
              value={editStatusText}
              maxLength={80}
              placeholder="Out for a walk, available…"
              onChange={(e) => setEditStatusText(e.target.value)}
            />
          </label>
          <label>
            Bio
            <textarea
              rows={2}
              value={editBio}
              maxLength={240}
              placeholder="Tell your circles about yourself"
              onChange={(e) => setEditBio(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy}>
            Save profile
          </button>
        </form>

        {!user.verified && (
          <details className="profileSection">
            <summary>Verify email</summary>
            <div className="actions" style={{ marginTop: 8 }}>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.request("/me/verification", "POST");
                    setProfileNotice("Verification code sent.");
                  })
                }
              >
                Send verification code
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await api.request("/me/verification/confirm", "POST", {
                    code: verifyCode,
                  });
                  setVerifyCode("");
                  setUser(await api.request("/me"));
                  setProfileNotice("Email verified.");
                });
              }}
            >
              <label>
                Eight-digit code
                <input
                  value={verifyCode}
                  inputMode="numeric"
                  pattern="[0-9]{8}"
                  onChange={(e) => setVerifyCode(e.target.value)}
                  required
                />
              </label>
              <button disabled={busy}>Confirm verification</button>
            </form>
          </details>
        )}

        <details className="profileSection">
          <summary>Change password</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                setProfileNotice("");
                await api.request("/me/password", "POST", {
                  currentPassword,
                  newPassword,
                });
                setCurrentPassword("");
                setNewPassword("");
                setProfileNotice("Password updated.");
              });
            }}
          >
            <label>
              Current password
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </label>
            <label>
              New password (12+ chars)
              <input
                type="password"
                minLength={12}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </label>
            <button disabled={busy}>Update password</button>
          </form>
        </details>

        <button
          type="button"
          className="danger profileSignOut"
          disabled={busy}
          onClick={() =>
            run(async () => {
              if (activeCall) {
                await api.request(
                  "/groups/" +
                    group.id +
                    "/calls/" +
                    activeCall.call.id +
                    "/leave",
                  "POST",
                );
                setActiveCall(null);
              }
              await api.logout();
              location.assign("/");
            })
          }
        >
          <Icon name="logout" size={17} /> Sign out
        </button>
      </dialog>
      <dialog ref={createDialog} aria-labelledby="create-group-title">
        <div className="dialogHeading">
          <h2 id="create-group-title">New group</h2>
          <button
            type="button"
            className="iconButton"
            aria-label="Close"
            onClick={() => createDialog.current.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            run(async () => {
              const g = await api.request("/groups", "POST", {
                name: form.elements.groupName.value,
              });
              await list();
              await detail(g.id);
              form.reset();
              createDialog.current.close();
            });
          }}
        >
          <label>
            New group name
            <input name="groupName" required maxLength={100} />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            Create group
          </button>
        </form>
      </dialog>

      <section className="conversationStage" aria-label="Workspace">
        {group ? (
          <>
            <header className="conversationHeader">
              <button
                type="button"
                className="iconButton mobileBack"
                aria-label="Open navigation"
                aria-expanded={navigationOpen}
                aria-controls="circle-navigation"
                onClick={() => setNavigationOpen(!navigationOpen)}
              >
                <Icon name="menu" />
              </button>
              <Icon name={tab === "Chat" ? "hash" : tab} size={19} />
              <div className="conversationTitle">
                <h1>{tab}</h1>
                <small>
                  {group.name}
                  {group.locked
                    ? " · Locked"
                    : group.draft
                      ? " · Forming group"
                      : ""}
                </small>
              </div>
              {callsEnabled && !group.locked && !activeCall && (
                <>
                  <button
                    type="button"
                    className="iconButton"
                    aria-label="Phone call"
                    title="Phone call"
                    disabled={busy}
                    onClick={() =>
                      availableCall
                        ? joinCall(availableCall.id, false, "Chat")
                        : startCall(null, false, "Chat")
                    }
                  >
                    <Icon name="phone" size={18} />
                  </button>
                  <button
                    type="button"
                    className="iconButton"
                    aria-label="Video call"
                    title="Video call"
                    disabled={busy}
                    onClick={() =>
                      availableCall
                        ? joinCall(availableCall.id, true, "Chat")
                        : startCall(null, true, "Chat")
                    }
                  >
                    <Icon name="Calls" size={18} />
                  </button>
                </>
              )}
              {owner && !group.locked && (
                <button
                  type="button"
                  className="iconButton"
                  aria-label="Invite someone"
                  title="Invite someone"
                  onClick={() => {
                    setLink("");
                    dialog.current.showModal();
                  }}
                >
                  <Icon name="plus" size={18} />
                </button>
              )}
              <button
                type="button"
                className="iconButton"
                id="members-toggle"
                aria-label="Members"
                title="Members"
                aria-expanded={showMembers}
                aria-controls={showMembers ? "circle-members" : undefined}
                onClick={() => setShowMembers(!showMembers)}
              >
                <Icon name="members" size={18} />
              </button>
            </header>
            <div className={"stageBody" + (showMembers ? " withMembers" : "")}>
              <div
                ref={workspaceRef}
                className={
                  "feedPane" +
                  (tab === "Chat" ? " chatFeed" : "") +
                  (activeCall && tab === "Chat" ? " splitCallFeed" : "") +
                  (activeCall && tab === "Calls" ? " fullCallFeed" : "")
                }
              >
                {error && <p role="alert">{error}</p>}
                {pendingRing && (
                  <div
                    className="ringBanner"
                    role="alertdialog"
                    aria-label="Incoming group call"
                  >
                    <div>
                      <strong>
                        Incoming call: {pendingRing.eventTitle || group.name}
                      </strong>
                      <div>
                        <small>
                          {pendingRing.startedByName || "Member"} is calling
                        </small>
                      </div>
                    </div>
                    <div className="actions">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() =>
                          joinCall(pendingRing.callId || pendingRing.id)
                        }
                      >
                        Answer
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await api.request(
                              "/groups/" +
                                group.id +
                                "/calls/" +
                                (pendingRing.callId || pendingRing.id) +
                                "/decline",
                              "POST",
                            );
                            setRinging(null);
                            await detail(group.id, false);
                          })
                        }
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )}

                {tab === "Overview" && (
                  <>
                    <small style={{ display: "block", marginBottom: 10 }}>
                      {group.locked
                        ? "Group locked"
                        : group.draft
                          ? "Forming group"
                          : "Active group"}{" "}
                      · {group.members.length} members
                    </small>
                    {nextEvent ? (
                      <article className="pinnedNotice">
                        <div className="dateCol" aria-hidden="true">
                          <span className="dateMonth">
                            {new Date(nextEvent.startsAt)
                              .toLocaleDateString([], { month: "short" })
                              .toUpperCase()}
                          </span>
                          <strong className="dateDay tabular">
                            {new Date(nextEvent.startsAt).getDate()}
                          </strong>
                        </div>
                        <div className="eventMain">
                          <h2
                            className="eventTitle"
                            style={{
                              textTransform: "none",
                              color: "var(--ink)",
                            }}
                          >
                            {nextEvent.title}
                          </h2>
                          <small className="tabular">
                            {new Date(nextEvent.startsAt).toLocaleTimeString(
                              [],
                              { hour: "numeric", minute: "2-digit" },
                            )}{" "}
                            · {nextEvent.locationText}
                          </small>
                          <RsvpBar
                            event={nextEvent}
                            busy={busy}
                            onRsvp={(eid, status) =>
                              run(async () => {
                                await api.request(
                                  "/groups/" +
                                    group.id +
                                    "/events/" +
                                    eid +
                                    "/rsvp",
                                  "POST",
                                  { status },
                                );
                                await detail(group.id, false);
                              })
                            }
                          />
                        </div>
                      </article>
                    ) : (
                      <div className="pinnedNotice">
                        <div className="eventMain">
                          <strong>Plan your next meetup</strong>
                          {!group.locked && (
                            <div>
                              <button
                                type="button"
                                className="primary"
                                onClick={() => setTab("Events")}
                              >
                                Create event
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="overviewList">
                      <button
                        type="button"
                        className="overviewItem"
                        onClick={() => setTab("Chat")}
                      >
                        <strong># chat</strong>
                        <span>
                          {(messages?.messages?.length ??
                            group.messageCount ??
                            0) + " messages ›"}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="overviewItem"
                        onClick={() => setTab("Events")}
                      >
                        <strong># events</strong>
                        <span>
                          {(events?.events?.length ??
                            group.upcomingEventCount ??
                            0) + " upcoming ›"}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="overviewItem"
                        onClick={() => setTab("Map")}
                      >
                        <strong># map</strong>
                        <span>
                          {locations?.enabled === false
                            ? "Off"
                            : (locations?.shares?.length ??
                                group.sharingCount ??
                                0) + " sharing ›"}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="overviewItem"
                        onClick={() => setTab("Album")}
                      >
                        <strong># album</strong>
                        <span>
                          {(photos?.photos?.length ?? group.photoCount ?? 0) +
                            " photos ›"}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="overviewItem"
                        onClick={() => setTab("Expenses")}
                      >
                        <strong># expenses</strong>
                        <span className="tabular">
                          {expenseHint ? expenseHint + " ›" : "Open ›"}
                        </span>
                      </button>
                    </div>

                    <div className="actions" style={{ marginTop: 14 }}>
                      {!owner && (
                        <button
                          type="button"
                          className="danger"
                          onClick={() => {
                            if (confirm("Leave " + group.name + "?"))
                              run(async () => {
                                await api.request(
                                  "/groups/" + group.id + "/members/" + user.id,
                                  "DELETE",
                                );
                                setGroup(null);
                                await list();
                              });
                          }}
                        >
                          Leave group
                        </button>
                      )}
                    </div>

                    <details style={{ marginTop: 14 }}>
                      <summary>Report this group</summary>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = e.currentTarget;
                          run(async () => {
                            await api.request(
                              "/groups/" + group.id + "/reports",
                              "POST",
                              { reason: f.elements.reason.value },
                            );
                            f.reset();
                            alert("Report submitted.");
                          });
                        }}
                      >
                        <label>
                          Reason
                          <input required name="reason" maxLength={1000} />
                        </label>
                        <button>Send report</button>
                      </form>
                    </details>
                  </>
                )}

                <div
                  className="callChatWorkspace"
                  hidden={tab !== "Chat" && tab !== "Calls"}
                >
                  {(tab === "Calls" || activeCall) && (
                    <div className={activeCall ? "activeCallPane" : undefined}>
                      <CallsPanel
                        embedded={tab !== "Calls"}
                        split={tab === "Chat"}
                        onSplitChange={(split) =>
                          selectSection(split ? "Chat" : "Calls")
                        }
                        muted={muted || deafened}
                        cameraOn={cameraOn}
                        setCameraOn={setCameraOn}
                        sharing={sharing}
                        setSharing={setSharing}
                        mediaControls={mediaControls}
                        onMuteChange={setMuted}
                        deafened={deafened}
                        group={group}
                        user={user}
                        data={calls}
                        activeCall={activeCall}
                        onJoin={joinCall}
                        onStart={startCall}
                        onLeave={leaveCall}
                        onEnd={endCall}
                        sendSignal={(payload) => wsRef.current?.send(payload)}
                        registerSignalHandler={(fn) => {
                          signalRef.current = fn;
                        }}
                        run={run}
                        busy={busy}
                      />
                    </div>
                  )}
                  {(tab === "Chat" || (activeCall && tab === "Calls")) && (
                    <div
                      className="conversationChatPane"
                      hidden={tab !== "Chat"}
                    >
                      <ChatPanel
                        key={group.id}
                        group={group}
                        user={user}
                        data={messages}
                        album={photos}
                        onOpenProfile={setProfileMemberId}
                        onOpenAlbum={() => selectSection("Album")}
                        reload={async () => {
                          const next = await api.request(
                            "/groups/" + group.id + "/messages",
                          );
                          if (activeGroupIdRef.current === group.id)
                            setMessages(next);
                        }}
                        run={run}
                        busy={busy}
                      />
                    </div>
                  )}
                </div>
                {tab === "Events" && (
                  <EventsPanel
                    group={group}
                    user={user}
                    data={events}
                    callsEnabled={Boolean(
                      calls?.enabled ?? group.rules["feature.calls_enabled"],
                    )}
                    reload={() => detail(group.id, false)}
                    onStartCall={startCall}
                    run={run}
                    busy={busy}
                  />
                )}
                {tab === "Map" && (
                  <LocationPanel
                    group={group}
                    user={user}
                    data={locations}
                    reload={() => detail(group.id, false)}
                    run={run}
                    busy={busy}
                  />
                )}
                {tab === "Album" && (
                  <AlbumPanel
                    group={group}
                    user={user}
                    data={photos}
                    reload={() => detail(group.id, false)}
                    run={run}
                    busy={busy}
                  />
                )}
                {tab === "Expenses" && (
                  <ExpensesPanel
                    group={group}
                    user={user}
                    data={expenses}
                    reload={() => detail(group.id, false)}
                    run={run}
                    busy={busy}
                  />
                )}
              </div>

              {showMembers && (
                <aside
                  className="membersRail"
                  id="circle-members"
                  aria-label="Members"
                >
                  <div className="membersHeading">
                    <h2>Group members</h2>
                    <button
                      type="button"
                      className="iconButton"
                      aria-label="Close members"
                      onClick={() => {
                        setShowMembers(false);
                        document.getElementById("members-toggle").focus();
                      }}
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                  <MemberList
                    group={group}
                    user={user}
                    owner={owner}
                    activeVoiceUsers={activeVoiceUsers}
                    onOpenProfile={setProfileMemberId}
                    friendAction={friendAction}
                    action={action}
                    run={run}
                  />
                </aside>
              )}
            </div>

            {profileMember && (
              <MemberProfile
                member={profileMember}
                group={group}
                error={error}
                friendAction={friendAction}
                onClose={() => setProfileMemberId(null)}
              />
            )}
            <dialog ref={dialog} aria-labelledby="invite-title">
              <h2 id="invite-title" style={{ marginTop: 0 }}>
                Invite to {group.name}
              </h2>
              {link ? (
                <>
                  <label>
                    Invitation link
                    <input
                      readOnly
                      value={link}
                      onFocus={(e) => e.target.select()}
                    />
                  </label>
                  <div className="actions" style={{ marginTop: 10 }}>
                    {recipient && (
                      <a
                        href={
                          (recipient.includes("@") ? "mailto:" : "sms:") +
                          encodeURIComponent(recipient) +
                          "?body=" +
                          encodeURIComponent(
                            "Join " + group.name + " on CircleUp: " + link,
                          )
                        }
                      >
                        Send invitation
                      </a>
                    )}
                    <a href={"circleup://join/" + link.split("/").at(-1)}>
                      Open in CircleUp mobile
                    </a>
                  </div>
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const contact = e.currentTarget.elements.contact.value;
                    run(async () => {
                      const i = await api.request(
                        "/groups/" + group.id + "/invites",
                        "POST",
                        { contact },
                      );
                      setRecipient(contact.trim());
                      const inviteOrigin = (
                        process.env.NEXT_PUBLIC_APP_URL || location.origin
                      ).replace(/\/$/, "");
                      setLink(inviteOrigin + "/join/" + i.token);
                    });
                  }}
                >
                  <label>
                    Email (optional)
                    <input name="contact" type="email" />
                  </label>
                  <small>
                    Leave blank for a single-use link. Addressed invitations
                    require a verified email.
                  </small>
                  <button className="primary" disabled={busy}>
                    Create invite link
                  </button>
                </form>
              )}
              {error && <p role="alert">{error}</p>}
              <div style={{ marginTop: 12 }}>
                <button type="button" onClick={() => dialog.current.close()}>
                  Close
                </button>
              </div>
            </dialog>
          </>
        ) : activeDm ? (
          <>
            <header className="conversationHeader">
              <button
                type="button"
                className="iconButton mobileBack"
                aria-label="Open navigation"
                aria-expanded={navigationOpen}
                aria-controls="circle-navigation"
                onClick={() => setNavigationOpen(!navigationOpen)}
              >
                <Icon name="menu" />
              </button>
              <AvatarBadge
                name={activeDm.peer.name}
                avatarUrl={activeDm.peer.avatarUrl}
                avatarColor={activeDm.peer.avatarColor}
                online
              />
              <div className="conversationTitle">
                <h1>{activeDm.peer.name}</h1>
                <small>{activeDm.peer.statusText || "Private chat"}</small>
              </div>
            </header>
            <div className="stageBody">
              <div ref={workspaceRef} className="feedPane chatFeed">
                {error && <p role="alert">{error}</p>}
                <div className="callChatWorkspace">
                  <div className="conversationChatPane">
                    <ChatPanel
                      key={activeDm.id}
                      dm={activeDm}
                      user={user}
                      data={{ messages: activeDm.messages }}
                      reload={() => openDm(activeDm.id)}
                      run={run}
                      busy={busy}
                    />
                  </div>
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <div ref={workspaceRef} className="workspaceEmpty">
              <span className="emptyIcon">
                <Icon name="Chat" size={30} />
              </span>
              <h1>
                {dms.length
                  ? "Direct Messages & Friends"
                  : groups.length
                    ? "Your conversations"
                    : "Start your first group"}
              </h1>
              <p>
                {dms.length
                  ? "Select a private chat from the sidebar or add a friend."
                  : "Send a friend request by email or choose a group from the rail."}
              </p>
              <form
                className="inlineFriendForm"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const val = e.currentTarget.elements.contact.value;
                  const res = await sendFriendRequest({ contact: val });
                  if (res) e.currentTarget.reset();
                }}
              >
                <input
                  name="contact"
                  type="email"
                  aria-label="Send friend request by email"
                  placeholder="Friend's email"
                  required
                />
                <button className="primary" disabled={busy}>
                  Add Friend
                </button>
              </form>
              {friendStatus && (
                <small className="friendNotice">{friendStatus}</small>
              )}
              {error && <p role="alert">{error}</p>}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
