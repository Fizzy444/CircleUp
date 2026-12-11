"use client";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "../../../packages/shared/browser";
import { Icon } from "./icons";
import {
  formatBytes,
  initials,
  maxMessagePhotos,
  messageReactions,
} from "@circleup/shared/chat";

const emptyMessages = [];
const reactionLabels = new Map(
  messageReactions.map(({ emoji, label }) => [emoji, label]),
);

function formatTime(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.valueOf())
    ? ""
    : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatDay(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.valueOf())
    ? ""
    : d.toLocaleDateString([], {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}

export function ChatPanel({
  group,
  dm,
  user,
  data,
  album,
  onOpenAlbum,
  onOpenProfile,
  reload,
  run,
  busy,
}) {
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [menu, setMenu] = useState(null);
  const [menuPosition, setMenuPosition] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [photoIds, setPhotoIds] = useState([]);
  const photoDialog = useRef(null);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const menuRef = useRef(null);
  const followLatest = useRef(true);
  const messages = data?.messages ?? emptyMessages;
  const memberIds = useMemo(
    () => new Set(group?.members.map((member) => member.id)),
    [group?.members],
  );
  const isDm = Boolean(dm);
  const locked = Boolean(group?.locked);
  const latestMessageId = messages.at(-1)?.id;
  const basePath = isDm ? "/dms/" + dm.id : "/groups/" + group.id;

  useLayoutEffect(() => {
    const list = scrollRef.current;
    if (followLatest.current) list.scrollTop = list.scrollHeight;
  }, [messages.length, latestMessageId]);

  useLayoutEffect(() => {
    if (!menu) {
      setMenuPosition(null);
      return;
    }
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(
      pad,
      Math.min(menu.x, window.innerWidth - rect.width - pad),
    );
    const top = Math.max(
      pad,
      Math.min(menu.y, window.innerHeight - rect.height - pad),
    );
    setMenuPosition({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event) => {
      if (menuRef.current?.contains(event.target)) return;
      if (event.target?.closest?.('[data-message-more="true"]')) return;
      setMenu(null);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMenu(null);
    };
    const onResize = () => setMenu(null);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [menu]);

  useEffect(() => {
    if (!copiedId) return;
    const timer = setTimeout(() => setCopiedId(null), 1500);
    return () => clearTimeout(timer);
  }, [copiedId]);

  const canSend = editing
    ? Boolean(editing.photos?.length || draft.trim())
    : Boolean(draft.trim() || photoIds.length);

  function send(e) {
    e.preventDefault();
    const text = draft.trim();
    if (busy || !canSend) return;
    if (editing) {
      const target = editing;
      run(async () => {
        await api.request(basePath + "/messages/" + target.id, "PATCH", {
          body: text,
        });
        setEditing(null);
        setDraft("");
        await reload();
      });
      return;
    }
    run(async () => {
      await api.request(basePath + "/messages", "POST", {
        body: text,
        ...(replyTo ? { replyTo: replyTo.id } : {}),
        ...(!isDm && photoIds.length ? { photoIds } : {}),
      });
      setDraft((current) => (current === draft ? "" : current));
      setReplyTo(null);
      setPhotoIds([]);
      followLatest.current = true;
      const list = scrollRef.current;
      if (list) list.scrollTop = list.scrollHeight;
      await reload();
    });
  }

  const replyToMessage = useCallback((message) => {
    setEditing(null);
    setReplyTo(message);
    setMenu(null);
    inputRef.current?.focus();
  }, []);

  const editMessage = useCallback((message) => {
    setReplyTo(null);
    setEditing(message);
    setDraft(message.body || "");
    setMenu(null);
    inputRef.current?.focus();
  }, []);

  const cancelEdit = useCallback(() => {
    setEditing(null);
    setDraft("");
    inputRef.current?.focus();
  }, []);

  const copyMessage = useCallback(async (message) => {
    if (!message?.body) return;
    setMenu(null);
    try {
      await navigator.clipboard?.writeText(message.body);
      setCopiedId(message.id);
    } catch {}
  }, []);

  const reactToMessage = useCallback(
    (message, emoji) => {
      if (locked || busy) return;
      const selected = !message.reactions?.some(
        (reaction) => reaction.emoji === emoji && reaction.mine,
      );
      setMenu(null);
      run(async () => {
        await api.request(
          basePath + "/messages/" + message.id + "/reaction",
          "PUT",
          { emoji, selected },
        );
        await reload();
      });
    },
    [basePath, busy, locked, reload, run],
  );

  const deleteMessage = useCallback(
    (id) => {
      setMenu(null);
      return run(async () => {
        await api.request(basePath + "/messages/" + id, "DELETE");
        setEditing((current) => {
          if (current?.id === id) {
            setDraft("");
            return null;
          }
          return current;
        });
        setReplyTo((current) => (current?.id === id ? null : current));
        await reload();
      });
    },
    [basePath, reload, run],
  );

  const openMenuAt = useCallback((message, x, y, toggle = false) => {
    setMenu((current) =>
      toggle && current?.message.id === message.id ? null : { message, x, y },
    );
  }, []);

  const activeMenuMessage = menu
    ? messages.find((item) => item.id === menu.message.id) || menu.message
    : null;
  const activeMenuCanDelete =
    activeMenuMessage &&
    !locked &&
    (activeMenuMessage.uid === user.id || group?.owner === user.id);
  const activeMenuCanEdit =
    activeMenuMessage && !locked && activeMenuMessage.uid === user.id;

  return (
    <section
      className="chatPanel"
      aria-label={isDm ? "Private chat" : "Group chat"}
    >
      <div
        className="chatMessages"
        ref={scrollRef}
        role="log"
        aria-label="Messages"
        onScroll={(event) => {
          const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
          followLatest.current = scrollHeight - scrollTop - clientHeight < 80;
          if (menu) setMenu(null);
        }}
      >
        {messages.length === 0 && (
          <div className="workspaceEmpty">
            <span className="emptyIcon">
              <Icon name="Chat" size={28} />
            </span>
            <h2>
              {isDm ? "Private chat with " + dm.peer.name : "No messages yet"}
            </h2>
            {!locked && <p>Send the first message.</p>}
          </div>
        )}
        <MessageRows
          messages={messages}
          locked={locked}
          ownerId={group?.owner}
          userId={user.id}
          busy={busy}
          activeMenuId={menu?.message.id ?? null}
          onReply={replyToMessage}
          onDelete={deleteMessage}
          onReact={reactToMessage}
          onOpenMenu={openMenuAt}
          onOpenProfile={onOpenProfile}
          memberIds={memberIds}
        />
      </div>

      {activeMenuMessage && (!locked || Boolean(activeMenuMessage.body)) && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Message options"
          className="messageContextMenu"
          style={
            menuPosition
              ? { left: menuPosition.left, top: menuPosition.top }
              : { left: menu.x, top: menu.y, visibility: "hidden" }
          }
        >
          {!locked && (
            <div
              className="menuReactions"
              role="group"
              aria-label="Reactions"
            >
              {messageReactions.map(({ emoji, label }) => {
                const selected = activeMenuMessage.reactions?.some(
                  (reaction) => reaction.emoji === emoji && reaction.mine,
                );
                return (
                  <button
                    key={emoji}
                    type="button"
                    className={"menuReactionBtn" + (selected ? " selected" : "")}
                    aria-label={label}
                    aria-pressed={Boolean(selected)}
                    disabled={busy}
                    onClick={() => reactToMessage(activeMenuMessage, emoji)}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>
          )}
          {!locked && (
            <button
              type="button"
              role="menuitem"
              className="menuActionBtn"
              onClick={() => replyToMessage(activeMenuMessage)}
            >
              <Icon name="reply" size={16} />
              <span>Reply</span>
            </button>
          )}
          {activeMenuCanEdit && (
            <button
              type="button"
              role="menuitem"
              className="menuActionBtn"
              onClick={() => editMessage(activeMenuMessage)}
            >
              <Icon name="edit" size={16} />
              <span>Edit message</span>
            </button>
          )}
          {Boolean(activeMenuMessage.body) && (
            <button
              type="button"
              role="menuitem"
              className="menuActionBtn"
              onClick={() => copyMessage(activeMenuMessage)}
            >
              <Icon name="copy" size={16} />
              <span>
                {copiedId === activeMenuMessage.id ? "Copied" : "Copy text"}
              </span>
            </button>
          )}
          {activeMenuCanDelete && (
            <button
              type="button"
              role="menuitem"
              className="menuActionBtn danger"
              disabled={busy}
              onClick={() => deleteMessage(activeMenuMessage.id)}
            >
              <Icon name="delete" size={16} />
              <span>Delete message</span>
            </button>
          )}
        </div>
      )}

      {locked ? (
        <p className="lockedChat">This group is locked.</p>
      ) : (
        <div className="chatComposerWrap">
          {!editing && photoIds.length > 0 && (
            <div className="replyBanner">
              <span>
                {photoIds.length} {photoIds.length === 1 ? "photo" : "photos"}{" "}
                selected
              </span>
              <button
                type="button"
                className="iconButton"
                aria-label="Clear selected photos"
                onClick={() => setPhotoIds([])}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          )}
          {editing ? (
            <div className="replyBanner">
              <span>
                <strong>Editing message</strong>
                <span>{editing.body || "Photo message"}</span>
              </span>
              <button
                type="button"
                className="iconButton"
                aria-label="Cancel edit"
                title="Cancel edit"
                onClick={cancelEdit}
              >
                <Icon name="close" size={17} />
              </button>
            </div>
          ) : (
            replyTo && (
              <div className="replyBanner">
                <span>
                  <strong>Replying to {replyTo.senderName}</strong>
                  <span>{replyTo.body}</span>
                </span>
                <button
                  type="button"
                  className="iconButton"
                  aria-label="Cancel reply"
                  title="Cancel reply"
                  onClick={() => {
                    setReplyTo(null);
                    inputRef.current.focus();
                  }}
                >
                  <Icon name="close" size={17} />
                </button>
              </div>
            )
          )}
          <form className="chatComposer" onSubmit={send}>
            {!isDm && !editing && (
              <button
                type="button"
                className="iconButton"
                aria-label="Attach album photos"
                title="Attach album photos"
                disabled={!album?.enabled}
                onClick={() => photoDialog.current.showModal()}
              >
                <Icon name="plus" />
              </button>
            )}
            <input
              ref={inputRef}
              aria-label="Message"
              placeholder={
                isDm ? "Message @" + dm.peer.name : "Write a message"
              }
              maxLength={2000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              className="primary sendMessage"
              aria-label={editing ? "Save edit" : "Send"}
              title={editing ? "Save edit" : "Send"}
              disabled={busy || !canSend}
            >
              <Icon name={editing ? "check" : "send"} />
            </button>
          </form>
          <dialog ref={photoDialog} aria-labelledby="attach-title">
            <div className="dialogHeading">
              <h2 id="attach-title">Attach album photos</h2>
              <button
                type="button"
                className="iconButton"
                aria-label="Close photo picker"
                onClick={() => photoDialog.current.close()}
              >
                <Icon name="close" />
              </button>
            </div>
            {album?.photos.length ? (
              <div className="attachmentChoices">
                {album.photos.map((photo) => (
                  <label key={photo.id} className="attachmentChoice">
                    <input
                      type="checkbox"
                      checked={photoIds.includes(photo.id)}
                      disabled={
                        !photoIds.includes(photo.id) &&
                        photoIds.length >= maxMessagePhotos
                      }
                      onChange={(event) =>
                        setPhotoIds(
                          event.target.checked
                            ? [...photoIds, photo.id]
                            : photoIds.filter((id) => id !== photo.id),
                        )
                      }
                    />
                    <img src={"/api" + photo.thumbUrl} alt="" loading="lazy" />
                    <span>{photo.filename}</span>
                  </label>
                ))}
              </div>
            ) : (
              <p>No photos in this album yet.</p>
            )}
            <div className="actions">
              <button
                type="button"
                onClick={() => {
                  photoDialog.current.close();
                  onOpenAlbum();
                }}
              >
                Open album
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => photoDialog.current.close()}
              >
                Done
              </button>
            </div>
          </dialog>
        </div>
      )}
    </section>
  );
}

const MessageRows = memo(function MessageRows({
  messages,
  locked,
  ownerId,
  userId,
  busy,
  activeMenuId,
  onReply,
  onDelete,
  onReact,
  onOpenMenu,
  onOpenProfile,
  memberIds,
}) {
  return messages.map((m, idx) => {
    const prev = messages[idx - 1];
    const day = formatDay(m.createdAt);
    const prevDay = prev && formatDay(prev.createdAt);
    const showDay = idx === 0 || day !== prevDay;
    const sameBurst =
      !showDay &&
      prev?.uid === m.uid &&
      !m.replyTo &&
      new Date(m.createdAt).getTime() -
        new Date(prev.createdAt).getTime() <
        5 * 60_000;
    const canDelete =
      !locked && (m.uid === userId || ownerId === userId);
    const menuOpen = activeMenuId === m.id;
    const canOpenContext = !locked || Boolean(m.body);
    const openProfile =
      onOpenProfile && memberIds.has(m.uid)
        ? () => onOpenProfile(m.uid)
        : undefined;

    return (
      <div key={m.id}>
        {showDay && <div className="dayDivider">{day}</div>}
        <div
          className={
            "chatMsg" +
            (sameBurst ? " burst" : "") +
            (menuOpen ? " menuOpen" : "")
          }
          onContextMenu={(event) => {
            if (!canOpenContext) return;
            if (event.target?.closest?.("input, textarea, a")) return;
            event.preventDefault();
            onOpenMenu(m, event.clientX, event.clientY, false);
          }}
        >
          {sameBurst ? (
            <time
              className="messageTime gutterTime"
              dateTime={m.createdAt}
            >
              {formatTime(m.createdAt)}
            </time>
          ) : (
            <span
              className="avatar messageAvatar"
              aria-hidden="true"
              style={
                !m.senderAvatarUrl && m.senderAvatarColor
                  ? { backgroundColor: m.senderAvatarColor }
                  : undefined
              }
            >
              {m.senderAvatarUrl ? (
                <img src={"/api" + m.senderAvatarUrl} alt="" />
              ) : (
                initials(m.senderName)
              )}
            </span>
          )}
          <div className="chatMsgBody">
            {m.replyTo && (
              <div className="replyRef">
                <strong>{m.replySenderName || "Member"}</strong>
                <span>
                  {m.replyBody == null
                    ? "Original message deleted"
                    : m.replyBody.slice(0, 80) || "Photo message"}
                </span>
              </div>
            )}
            {!sameBurst && (
              <div className="messageHeading">
                {openProfile ? (
                  <button
                    type="button"
                    className="senderName profileTrigger"
                    aria-haspopup="dialog"
                    aria-label={`View ${m.senderName}'s profile`}
                    onClick={openProfile}
                  >
                    {m.senderName}
                  </button>
                ) : (
                  <strong className="senderName">{m.senderName}</strong>
                )}
                <time className="messageTime" dateTime={m.createdAt}>
                  {formatTime(m.createdAt)}
                </time>
              </div>
            )}
            {m.body && <div className="chatMsgText">{m.body}</div>}
            {m.editedAt && <span className="messageEdited">(edited)</span>}
            {m.photos && <PhotoGrid photos={m.photos} />}
            {Boolean(m.reactions?.length) && (
              <div className="messageReactions" role="group" aria-label="Reactions">
                {m.reactions.map(({ emoji, mine, count }) => (
                  <button
                    key={emoji}
                    type="button"
                    className={"reactionPill" + (mine ? " selected" : "")}
                    aria-label={`${reactionLabels.get(emoji) || emoji}, ${count} ${count === 1 ? "reaction" : "reactions"}`}
                    aria-pressed={Boolean(mine)}
                    disabled={locked || busy}
                    onClick={() => onReact(m, emoji)}
                  >
                    <span>{emoji}</span>
                    <span>{count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {!locked && (
            <div className="chatMsgActions">
              <button
                type="button"
                className="iconButton"
                aria-label="Reply"
                title="Reply"
                onClick={() => onReply(m)}
              >
                <Icon name="reply" size={17} />
              </button>
              <button
                type="button"
                className="iconButton"
                data-message-more="true"
                aria-label="More options"
                title="More options"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={(event) => {
                  event.stopPropagation();
                  const rect = event.currentTarget.getBoundingClientRect();
                  onOpenMenu(m, rect.left, rect.bottom + 6, true);
                }}
              >
                <Icon name="more" size={17} />
              </button>
              {canDelete && (
                <button
                  type="button"
                  className="iconButton deleteMessage"
                  aria-label="Delete"
                  title="Delete"
                  disabled={busy}
                  onClick={() => onDelete(m.id)}
                >
                  <Icon name="delete" size={17} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  });
});

function PhotoGrid({ photos }) {
  if (!photos.length) return <small>Photos unavailable</small>;
  return (
    <div className="messagePhotos">
      {photos.map((photo) => (
        <figure key={photo.id}>
          <img
            src={"/api" + photo.thumbUrl}
            alt={photo.filename}
            loading="lazy"
          />
          <figcaption>
            <span>
              <strong>{photo.filename}</strong>
              <small>{formatBytes(photo.sizeBytes)}</small>
            </span>
            <a
              className="iconButton"
              href={"/api" + photo.downloadUrl}
              download={photo.filename}
              aria-label={"Download " + photo.filename}
              title={"Download " + photo.filename}
            >
              <Icon name="download" size={17} />
            </a>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
