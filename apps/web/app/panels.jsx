"use client";
import { formatBytes } from "@circleup/shared/chat";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { api } from "../../../packages/shared/browser";
import { Icon } from "./icons";
import {
  allocateExpense,
  formatCents,
  parseMoneyToCents,
} from "@circleup/shared/expenses";

const MapView = dynamic(() => import("./map-view"), {
  ssr: false,
  loading: () => <div className="mapEmpty">Loading map…</div>,
});

function formatTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.valueOf())
    ? iso
    : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function dayHeading(iso) {
  if (!iso) return "Recent";
  const d = new Date(iso);
  return Number.isNaN(d.valueOf())
    ? iso.slice(0, 10)
    : d.toLocaleDateString([], {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}

function defaultCoordsForLocale() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (tz.includes("Kolkata") || tz.includes("Calcutta")) {
      return { lat: "20.5937", lng: "78.9629" };
    }
    if (tz.startsWith("Europe/London")) {
      return { lat: "51.5074", lng: "-0.1278" };
    }
    if (tz.startsWith("Asia/Tokyo")) {
      return { lat: "35.6762", lng: "139.6503" };
    }
    if (tz.startsWith("Asia/")) {
      return { lat: "22.5726", lng: "88.3639" };
    }
  } catch {}
  return { lat: "20.5937", lng: "78.9629" };
}

function getCurrentBrowserPosition() {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      resolve,
      () => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 8000,
          maximumAge: 120000,
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 4500,
        maximumAge: 30000,
      },
    );
  });
}

export function LocationPanel({ group, user, data, reload, run, busy }) {
  const initial = useMemo(() => defaultCoordsForLocale(), []);
  const [durationSec, setDurationSec] = useState(3600);
  const [latText, setLatText] = useState(initial.lat);
  const [lngText, setLngText] = useState(initial.lng);
  const [geoNote, setGeoNote] = useState("");
  const [useManual, setUseManual] = useState(false);
  const [focusTarget, setFocusTarget] = useState(null);
  const [fitNonce, setFitNonce] = useState(0);

  const shares = data?.shares || [];
  const enabled = data
    ? data.enabled
    : Boolean(group.rules["feature.location_enabled"]);
  const myShares = shares.filter((s) => s.uid === user.id);
  const myLive = myShares.find((s) => s.kind === "live");
  const myActive = myShares[0];

  // Center map on the user's real device position as soon as the Map tab opens
  useEffect(() => {
    if (
      useManual ||
      typeof navigator === "undefined" ||
      !navigator.geolocation
    ) {
      return;
    }
    let cancelled = false;
    getCurrentBrowserPosition()
      .then((pos) => {
        if (cancelled) return;
        setLatText(String(Number(pos.coords.latitude.toFixed(6))));
        setLngText(String(Number(pos.coords.longitude.toFixed(6))));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [group.id, useManual]);

  useEffect(() => {
    if (
      !enabled ||
      !myLive ||
      useManual ||
      typeof navigator === "undefined" ||
      !navigator.geolocation
    ) {
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLatText(String(lat));
        setLngText(String(lng));
        api
          .request("/groups/" + group.id + "/location", "POST", {
            shareId: myLive.id,
            kind: "live",
            lat,
            lng,
          })
          .catch(() => {});
      },
      () => {},
      { enableHighAccuracy: false, maximumAge: 15000, timeout: 10000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [enabled, myLive?.id, group.id, useManual]);

  async function resolveCoords() {
    const manualLat = Number(latText);
    const manualLng = Number(lngText);
    if (
      !useManual &&
      typeof navigator !== "undefined" &&
      navigator.geolocation
    ) {
      setGeoNote("Getting device location…");
      try {
        const pos = await getCurrentBrowserPosition();
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLatText(String(lat));
        setLngText(String(lng));
        setGeoNote("Using your live device coordinates.");
        return { lat, lng };
      } catch {
        setGeoNote("Device GPS unavailable — using entered coordinates.");
      }
    }
    return { lat: manualLat, lng: manualLng };
  }

  function sendShare(kind) {
    run(async () => {
      const coords = await resolveCoords();
      await api.request("/groups/" + group.id + "/location", "POST", {
        kind,
        lat: coords.lat,
        lng: coords.lng,
        ...(kind === "live" ? { durationSec: Number(durationSec) } : {}),
        ...(kind === "live" && myLive ? { shareId: myLive.id } : {}),
      });
      await reload();
    });
  }

  if (!enabled) {
    return (
      <section aria-label="Group map">
        <h2>Map</h2>
        <p role="status">
          Location sharing is disabled by policy for {group.name}. Any active
          markers have been cleared.
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Group map">
      <h2>Map</h2>
      <div className="mapFrame" role="region" aria-label="Shared locations map">
        <MapView
          shares={shares}
          centerLat={Number(latText)}
          centerLng={Number(lngText)}
          focusTarget={focusTarget}
          fitNonce={fitNonce}
        />
      </div>

      <div className="shareStrip" role="status">
        <div>
          <strong>Audience:</strong> Members of {group.name}
          {myActive && (
            <>
              {" · "}
              <strong>Ends:</strong> {formatTime(myActive.expiresAt)} (
              {myActive.kind === "live" ? "Live share" : "One-time pin"})
            </>
          )}
        </div>
        <div className="actions">
          {shares.length > 0 && (
            <button type="button" onClick={() => setFitNonce((n) => n + 1)}>
              Show all ({shares.length})
            </button>
          )}
          {myShares.length > 0 && (
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api.request(
                    "/groups/" + group.id + "/location/stop",
                    "POST",
                    {},
                  );
                  await reload();
                })
              }
            >
              Stop sharing
            </button>
          )}
        </div>
      </div>

      {!group.locked && (
        <div className="composerBox">
          <div className="inlineGrid">
            <label>
              Duration
              <select
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
              >
                <option value={900}>15 minutes</option>
                <option value={3600}>1 hour</option>
                <option value={28800}>8 hours</option>
              </select>
            </label>
            <label>
              Latitude
              <input
                type="number"
                step="any"
                value={latText}
                onChange={(e) => {
                  setLatText(e.target.value);
                  setUseManual(true);
                }}
              />
            </label>
            <label>
              Longitude
              <input
                type="number"
                step="any"
                value={lngText}
                onChange={(e) => {
                  setLngText(e.target.value);
                  setUseManual(true);
                }}
              />
            </label>
          </div>
          <label className="checkLabel">
            <input
              type="checkbox"
              checked={useManual}
              onChange={(e) => setUseManual(e.target.checked)}
            />
            Use entered coordinates instead of device GPS
          </label>
          {geoNote && <small>{geoNote}</small>}
          <div className="actions">
            <button
              className="primary"
              disabled={busy}
              onClick={() => sendShare("live")}
            >
              {myLive ? "Update live location" : "Share live location"}
            </button>
            <button disabled={busy} onClick={() => sendShare("pin")}>
              Share one-time pin
            </button>
          </div>
          <small>
            One-time pins stay visible for 24 hours without tracking movement.
          </small>
        </div>
      )}

      <h3>Shared right now</h3>
      {shares.length ? (
        shares.map((s) => (
          <div className="row" key={s.id}>
            <div>
              <strong>
                {s.name}
                {s.uid === user.id ? " (you)" : ""}
              </strong>
              <div>
                <small>
                  {s.kind === "live" ? "Live sharing" : "One-time pin"} ·{" "}
                  {s.lat.toFixed(4)}, {s.lng.toFixed(4)}
                </small>
              </div>
            </div>
            <div className="actions">
              <small className="tabular">
                Updated {formatTime(s.updatedAt)} · Ends{" "}
                {formatTime(s.expiresAt)}
              </small>
              <button
                type="button"
                onClick={() =>
                  setFocusTarget({
                    id: s.id,
                    lat: s.lat,
                    lng: s.lng,
                    at: Date.now(),
                  })
                }
              >
                Zoom in
              </button>
            </div>
          </div>
        ))
      ) : (
        <p>No active pins or live shares.</p>
      )}
    </section>
  );
}

export function AlbumPanel({ group, user, data, reload, run, busy }) {
  const [selected, setSelected] = useState(null);
  const [failedFiles, setFailedFiles] = useState([]);
  const [uploadState, setUploadState] = useState("");
  const fileInput = useRef(null);
  const viewerDialog = useRef(null);

  const enabled = data
    ? data.enabled
    : Boolean(group.rules["feature.images_enabled"]);
  const photos = data?.photos || [];
  const used = data?.storageUsedBytes ?? group.storage_used_bytes ?? "0";
  const maxTotal =
    data?.maxGroupStorageBytes ??
    String(group.rules["media.max_group_storage_bytes"]);
  const maxOne =
    data?.maxImageBytes ?? String(group.rules["media.max_image_bytes"]);

  const groupedByDay = useMemo(() => {
    const groups = new Map();
    for (const photo of photos) {
      const key = (photo.createdAt || "").slice(0, 10) || "recent";
      const list = groups.get(key) || [];
      list.push(photo);
      groups.set(key, list);
    }
    return [...groups.entries()];
  }, [photos]);

  async function uploadSingleFile(file, prefix = "") {
    setUploadState(prefix + "Reserving quota…");
    const presigned = await api.request(
      "/groups/" + group.id + "/photos/presign",
      "POST",
      {
        filename: file.name || "photo.jpg",
        contentType: file.type || "application/octet-stream",
        sizeBytes: file.size,
      },
    );
    setUploadState(prefix + "Uploading photo…");
    await api.upload(
      presigned.uploadUrl,
      file,
      file.type || "application/octet-stream",
    );
    setUploadState(prefix + "Generating thumbnail…");
    await api.request("/groups/" + group.id + "/photos/confirm", "POST", {
      reservationId: presigned.reservationId,
    });
  }

  function uploadFiles(files) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return;
    setFailedFiles([]);
    run(async () => {
      const failures = [];
      let firstError = null;
      try {
        for (let i = 0; i < list.length; i++) {
          const prefix =
            list.length > 1 ? `(${i + 1}/${list.length}) ` : "";
          try {
            await uploadSingleFile(list[i], prefix);
          } catch (err) {
            failures.push(list[i]);
            if (!firstError) firstError = err;
          }
        }
        await reload();
        if (failures.length) {
          setFailedFiles(failures);
          throw firstError;
        }
      } finally {
        setUploadState("");
      }
    });
  }

  return (
    <section aria-label="Group album">
      <div className="row">
        <div>
          <h2>Album</h2>
          <small className="tabular">
            Storage: {formatBytes(used)} of {formatBytes(maxTotal)} used · Max{" "}
            {formatBytes(maxOne)} per photo
          </small>
        </div>
        {enabled && !group.locked && (
          <>
            <button
              type="button"
              className="primary albumBrowse"
              disabled={busy}
              onClick={() => fileInput.current.click()}
            >
              <Icon name="Album" size={18} /> Browse photos
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              accept="image/jpeg,image/png,image/webp,image/gif"
              disabled={busy}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files || []);
                event.currentTarget.value = "";
                uploadFiles(files);
              }}
            />
          </>
        )}
      </div>

      {!enabled && (
        <p role="status">
          Photo uploads are disabled by policy for {group.name}.
        </p>
      )}
      {uploadState && <p role="status">{uploadState}</p>}
      {failedFiles.length > 0 && (
        <div className="row" role="alert">
          <span>
            Upload failed for {failedFiles.map((f) => f.name).join(", ")}.
          </span>
          <button disabled={busy} onClick={() => uploadFiles(failedFiles)}>
            Retry
          </button>
        </div>
      )}

      {groupedByDay.length ? (
        groupedByDay.map(([day, items]) => (
          <div key={day}>
            <div className="dayDivider">{dayHeading(items[0]?.createdAt)}</div>
            <div className="albumGrid">
              {items.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="albumTile"
                  style={{
                    aspectRatio: `${p.width || 1} / ${p.height || 1}`,
                  }}
                  onClick={() => {
                    setSelected(p);
                    viewerDialog.current?.showModal();
                  }}
                >
                  <img
                    src={"/api" + p.thumbUrl}
                    alt={p.filename}
                    width={p.width || 480}
                    height={p.height || 480}
                  />
                </button>
              ))}
            </div>
          </div>
        ))
      ) : (
        <p>No photos shared yet.</p>
      )}

      <dialog
        ref={viewerDialog}
        className="photoDialog"
        aria-label="Photo preview"
      >
        {selected && (
          <>
            <div className="row">
              <strong>{selected.filename}</strong>
              <button
                type="button"
                onClick={() => {
                  viewerDialog.current?.close();
                  setSelected(null);
                }}
              >
                Close
              </button>
            </div>
            <img
              className="photoFull"
              src={"/api" + selected.downloadUrl}
              alt={selected.filename}
            />
            <div className="row">
              <small>
                Shared by {selected.uploaderName} ·{" "}
                {formatBytes(selected.sizeBytes)}
              </small>
              <div className="actions">
                <a
                  className="primaryLink"
                  href={"/api" + selected.downloadUrl}
                  download={selected.filename}
                >
                  Download original
                </a>
                {(selected.uploaderId === user.id || group.owner === user.id) &&
                  !group.locked && (
                    <button
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() => {
                        if (confirm("Delete " + selected.filename + "?")) {
                          run(async () => {
                            await api.request(
                              "/groups/" + group.id + "/photos/" + selected.id,
                              "DELETE",
                            );
                            viewerDialog.current?.close();
                            setSelected(null);
                            await reload();
                          });
                        }
                      }}
                    >
                      Delete photo
                    </button>
                  )}
              </div>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}

function makeIdempotencyKey() {
  if (typeof crypto !== "undefined") {
    if (typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    if (typeof crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0"));
      return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
    }
  }
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
}

export function ExpensesPanel({ group, user, data, reload, run, busy }) {
  const [title, setTitle] = useState("");
  const [amountText, setAmountText] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [payerId, setPayerId] = useState(user.id);
  const [splitType, setSplitType] = useState("equal");
  const [selectedIds, setSelectedIds] = useState(() =>
    group.members.map((m) => m.id),
  );
  const [exactInputs, setExactInputs] = useState({});
  const [percentInputs, setPercentInputs] = useState({});
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);
  const [settleTarget, setSettleTarget] = useState(null);
  const [settleKey, setSettleKey] = useState("");
  const settleDialog = useRef(null);

  const enabled = data
    ? data.enabled
    : Boolean(group.rules["feature.expenses_enabled"]);
  const memberNames = useMemo(
    () => new Map(group.members.map((m) => [m.id, m.name])),
    [group.members],
  );
  const transfers = data?.transfers || [];
  const expenses = data?.expenses || [];
  const settlements = data?.settlements || [];

  const summaryLine = useMemo(() => {
    const mine = transfers.filter(
      (t) => t.fromUserId === user.id || t.toUserId === user.id,
    );
    if (!mine.length) return "All settled up";
    const first = mine[0];
    const formatted = formatCents(first.amountCents, first.currency);
    return first.fromUserId === user.id
      ? `You owe ${memberNames.get(first.toUserId) || "member"} ${formatted}`
      : `${memberNames.get(first.fromUserId) || "Member"} owes you ${formatted}`;
  }, [transfers, user.id, memberNames]);

  const preview = useMemo(() => {
    if (!amountText.trim()) return { splits: [], error: "" };
    try {
      const totalCents = parseMoneyToCents(amountText);
      const participants = selectedIds.map((uid) => {
        if (splitType === "exact") {
          const val = (exactInputs[uid] || "0").trim();
          const cents =
            val === "0" || val === "0.00" || val === ""
              ? 0n
              : parseMoneyToCents(val);
          return { uid, amountCents: String(cents) };
        }
        if (splitType === "percent") {
          const pct = Number(percentInputs[uid] || 0);
          return { uid, bps: Math.round(pct * 100) };
        }
        return { uid };
      });
      const splits = allocateExpense({ totalCents, splitType, participants });
      return { totalCents, participants, splits, error: "" };
    } catch (error) {
      return { splits: [], error: error.message };
    }
  }, [amountText, splitType, selectedIds, exactInputs, percentInputs]);

  function toggleMember(uid) {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  }

  return (
    <section aria-label="Group expenses">
      <h2>Expenses</h2>
      <p className="summaryBanner tabular">
        <strong>{summaryLine}</strong>
      </p>

      <h3>Who owes whom</h3>
      {transfers.length ? (
        transfers.map((t, i) => (
          <div className="row" key={t.currency + t.fromUserId + t.toUserId + i}>
            <span>
              <strong>{memberNames.get(t.fromUserId) || "Member"}</strong> owes{" "}
              <strong>{memberNames.get(t.toUserId) || "Member"}</strong>
            </span>
            <div className="actions">
              <strong className="tabular">
                {formatCents(t.amountCents, t.currency)}
              </strong>
              {enabled && !group.locked && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSettleTarget(t);
                    setSettleKey(makeIdempotencyKey());
                    settleDialog.current?.showModal();
                  }}
                >
                  Settle up
                </button>
              )}
            </div>
          </div>
        ))
      ) : (
        <p>No outstanding balances.</p>
      )}

      {!enabled && (
        <p role="status">
          Adding expenses and settlements is disabled by policy for {group.name}
          .
        </p>
      )}

      {enabled && !group.locked && (
        <div className="composerBox">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (preview.error || !preview.totalCents) return;
              run(async () => {
                await api.request("/groups/" + group.id + "/expenses", "POST", {
                  title,
                  currency,
                  totalCents: String(preview.totalCents),
                  splitType,
                  payerId,
                  idempotencyKey,
                  participants: preview.participants,
                });
                setTitle("");
                setAmountText("");
                setExactInputs({});
                setPercentInputs({});
                setIdempotencyKey(makeIdempotencyKey());
                await reload();
              });
            }}
          >
            <h3>Add expense</h3>
            <label>
              Description
              <input
                required
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Dinner, tickets, groceries"
              />
            </label>
            <div className="inlineGrid">
              <label>
                Amount
                <input
                  required
                  inputMode="decimal"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  placeholder="100.00"
                />
              </label>
              <label>
                Currency
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="INR">INR (₹)</option>
                </select>
              </label>
              <label>
                Paid by
                <select
                  value={payerId}
                  onChange={(e) => setPayerId(e.target.value)}
                >
                  {group.members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.id === user.id ? " (you)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Split method
              <select
                value={splitType}
                onChange={(e) => setSplitType(e.target.value)}
              >
                <option value="equal">Equal split</option>
                <option value="exact">Exact amounts</option>
                <option value="percent">Percentages</option>
              </select>
            </label>
            <fieldset className="splitBox">
              <legend>Participants</legend>
              {group.members.map((m) => {
                const checked = selectedIds.includes(m.id);
                return (
                  <div className="row" key={m.id}>
                    <label className="checkLabel">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMember(m.id)}
                      />
                      {m.name}
                    </label>
                    {checked && splitType === "exact" && (
                      <input
                        className="shortInput tabular"
                        aria-label={"Exact share for " + m.name}
                        inputMode="decimal"
                        placeholder="0.00"
                        value={exactInputs[m.id] || ""}
                        onChange={(e) =>
                          setExactInputs({
                            ...exactInputs,
                            [m.id]: e.target.value,
                          })
                        }
                      />
                    )}
                    {checked && splitType === "percent" && (
                      <input
                        className="shortInput tabular"
                        aria-label={"Percent share for " + m.name}
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        placeholder="50"
                        value={percentInputs[m.id] || ""}
                        onChange={(e) =>
                          setPercentInputs({
                            ...percentInputs,
                            [m.id]: e.target.value,
                          })
                        }
                      />
                    )}
                  </div>
                );
              })}
            </fieldset>

            {preview.error && <p role="alert">{preview.error}</p>}
            {preview.splits.length > 0 && (
              <div className="cardBlock" aria-label="Per-person split preview">
                <strong>Per-person split</strong>
                {preview.splits.map((s) => (
                  <div className="row" key={s.uid}>
                    <span>{memberNames.get(s.uid) || "Member"}</span>
                    <span className="tabular">
                      {formatCents(s.amountCents, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <button
              className="primary"
              disabled={
                busy || Boolean(preview.error) || !preview.splits.length
              }
            >
              Save expense
            </button>
          </form>
        </div>
      )}

      <h3>Ledger</h3>
      {expenses.length ? (
        expenses.map((ex) => (
          <div className="row" key={ex.id}>
            <div>
              <strong>{ex.title}</strong>
              <div>
                <small>
                  Paid by {ex.payerName} · {dayHeading(ex.createdAt)} ·{" "}
                  {ex.splitType}
                </small>
              </div>
            </div>
            <strong className="tabular">
              {formatCents(ex.totalCents, ex.currency)}
            </strong>
          </div>
        ))
      ) : (
        <p>No expenses recorded yet.</p>
      )}

      {settlements.length > 0 && (
        <>
          <h3>Recorded settlements</h3>
          {settlements.map((s) => (
            <div className="row" key={s.id}>
              <span>
                {s.fromName} paid {s.toName} · {dayHeading(s.settledAt)}
              </span>
              <strong className="tabular">
                {formatCents(s.amountCents, s.currency)}
              </strong>
            </div>
          ))}
        </>
      )}

      <dialog ref={settleDialog} aria-labelledby="settle-title">
        {settleTarget && (
          <>
            <h2 id="settle-title">Confirm settlement</h2>
            <p>
              Record payment from{" "}
              <strong>
                {memberNames.get(settleTarget.fromUserId) || "Member"}
              </strong>{" "}
              to{" "}
              <strong>
                {memberNames.get(settleTarget.toUserId) || "Member"}
              </strong>{" "}
              for{" "}
              <strong className="tabular">
                {formatCents(settleTarget.amountCents, settleTarget.currency)}
              </strong>
              ?
            </p>
            <div className="actions">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.request(
                      "/groups/" + group.id + "/settlements",
                      "POST",
                      {
                        fromUserId: settleTarget.fromUserId,
                        toUserId: settleTarget.toUserId,
                        currency: settleTarget.currency,
                        amountCents: settleTarget.amountCents,
                        idempotencyKey: settleKey,
                      },
                    );
                    settleDialog.current?.close();
                    setSettleTarget(null);
                    await reload();
                  })
                }
              >
                Record payment
              </button>
              <button
                type="button"
                onClick={() => {
                  settleDialog.current?.close();
                  setSettleTarget(null);
                }}
              >
                Cancel
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
