"use client";
import { useEffect, useState } from "react";
import { api, Auth, Brand, LoadingMark, useAction } from "../../../packages/shared/browser";
import { watchRules } from "@circleup/shared/client";

function RuleEditor({ data, save, busy }) {
  const assigned = data.administrator.scope;
  const [scope, setScope] = useState(assigned),
    [target, setTarget] = useState(data.administrator[assigned] || ""),
    [region, setRegion] = useState(data.administrator.region),
    [key, setRuleKey] = useState(Object.keys(data.defaults)[0]),
    [raw, setRaw] = useState("");
  const scoped = data.rules.find(
    (r) =>
      r.key === key &&
      r.scope === scope &&
      r.target === (scope === "global" ? "" : target),
  );
  const global = data.rules.find((r) => r.key === key && r.scope === "global");
  const regional =
    scope === "org" &&
    data.rules.find(
      (r) => r.key === key && r.scope === "region" && r.target === region,
    );
  const source = scoped || regional || global;
  const current = source?.value ?? data.defaults[key];
  const boolean = typeof current === "boolean";
  const body = { scope, target: scope === "global" ? "" : target, key };
  return (
    <>
      <h2>Rule editor</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const value = boolean ? raw === "true" : Number(raw);
          if (
            confirm(
              "Save " +
                key +
                " from " +
                current +
                " to " +
                value +
                " for " +
                scope +
                " " +
                body.target +
                "?",
            )
          )
            save("/admin/rules", "PUT", { ...body, value });
        }}
      >
        <label>
          Scope
          <select
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              setRaw("");
            }}
          >
            {(assigned === "global"
              ? ["global", "region", "org"]
              : [assigned]
            ).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {scope !== "global" && (
          <label>
            Scope identifier
            <input
              required
              readOnly={assigned !== "global"}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setRaw("");
              }}
            />
          </label>
        )}
        {scope === "org" && (
          <label>
            Region for preview
            <input
              readOnly={assigned !== "global"}
              value={region}
              onChange={(e) => setRegion(e.target.value)}
            />
          </label>
        )}
        <label>
          Rule
          <select
            value={key}
            onChange={(e) => {
              setRuleKey(e.target.value);
              setRaw("");
            }}
          >
            {Object.keys(data.defaults).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <small>
          Effective value {String(current)} ·{" "}
          {source
            ? [source.scope, source.target].filter(Boolean).join(" ") +
              " override"
            : "CircleUp default"}
        </small>
        <label>
          New value
          {boolean ? (
            <select
              required
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            >
              <option value="">Choose a value</option>
              <option>true</option>
              <option>false</option>
            </select>
          ) : (
            <input
              type="number"
              required
              step="1"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            />
          )}
        </label>
        <button className="primary" disabled={busy}>
          Save rule
        </button>
        {scoped && (
          <button
            type="button"
            onClick={() => {
              if (confirm("Remove this override?"))
                save("/admin/rules", "DELETE", body);
            }}
          >
            Remove override
          </button>
        )}
      </form>
      <Records
        headings={["Scope", "Rule", "Value"]}
        records={data.rules.map((r) => [
          r.scope + " " + r.target,
          r.key,
          String(r.value),
        ])}
      />
    </>
  );
}
function Records({ headings, records }) {
  return records.length ? (
    <table>
      <thead>
        <tr>
          {headings.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {records.map((r, i) => (
          <tr key={i}>
            {r.map((cell, j) => (
              <td key={j} data-label={headings[j]}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    <p>No records.</p>
  );
}
export default function Admin() {
  const [data, setData] = useState(null),
    [tab, setTab] = useState("Rules"),
    [ready, setReady] = useState(false);
  const { run, busy, error } = useAction();
  const load = async () => setData(await api.request("/admin/overview"));
  useEffect(() => {
    run(async () => {
      try {
        if (await api.signedIn()) await load();
      } finally {
        setReady(true);
      }
    });
  }, []);
  useEffect(() => {
    if (data)
      return watchRules(
        location.origin.replace(/^http/, "ws") + "/api/events",
        () => run(load),
      );
  }, [Boolean(data)]);
  function save(path, method = "POST", body) {
    run(async () => {
      await api.request(path, method, body);
      await load();
    });
  }
  function control(label, path, method, body) {
    return (
      <button
        disabled={busy}
        onClick={() => {
          if (confirm(label + "?")) save(path, method, body);
        }}
      >
        {label}
      </button>
    );
  }
  if (!ready) {
    return (
      <div className="authWrap">
        <section className="auth">
          <Brand />
          <LoadingMark size={120} />
          <p role="status">Loading…</p>
        </section>
      </div>
    );
  }
  if (!data) {
    return (
      <>
        {error && <p role="alert">{error}</p>}
        <Auth admin done={load} run={run} busy={busy} />
      </>
    );
  }
  return (
    <main>
      <header>
        <Brand />
        <span>Administration</span>
        <button
          onClick={() =>
            run(async () => {
              await api.logout();
              setData(null);
            })
          }
        >
          Sign out
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      <>
        <h1>Group administration</h1>
          <nav aria-label="Administration">
            {["Rules", "Users", "Groups", "Reports"].map((x) => (
              <button
                key={x}
                className={tab === x ? "primary" : ""}
                aria-pressed={tab === x}
                onClick={() => {
                  setTab(x);
                  run(load);
                }}
              >
                {x}
              </button>
            ))}
          </nav>
          {tab === "Rules" ? (
            <RuleEditor data={data} save={save} busy={busy} />
          ) : tab === "Users" ? (
            <Records
              headings={["Name", "Email", "Account"]}
              records={data.users.map((u) => [
                u.name,
                u.contact,
                u.suspended
                  ? "Suspended"
                  : control(
                      "Suspend " + u.name,
                      "/admin/users/" + u.id + "/suspend",
                    ),
              ])}
            />
          ) : tab === "Groups" ? (
            <Records
              headings={["Group", "Access", "Deletion"]}
              records={data.groups.map((g) => [
                g.name,
                control(
                  (g.locked ? "Unlock " : "Lock ") + g.name,
                  "/admin/groups/" + g.id + "/lock",
                  "POST",
                  { locked: !g.locked },
                ),
                control("Delete " + g.name, "/admin/groups/" + g.id, "DELETE"),
              ])}
            />
          ) : (
            <Records
              headings={["Group", "Reason", "Status"]}
              records={data.reports.map((r) => [
                data.groups.find((g) => g.id === r.gid)?.name ||
                  "Deleted group",
                r.reason,
                r.resolved_by
                  ? "Resolved"
                  : control(
                      "Resolve report",
                      "/admin/reports/" + r.id + "/resolve",
                    ),
              ])}
            />
          )}
        </>
    </main>
  );
}
