"use client";
import { useEffect, useRef, useState } from "react";
import { createClient } from "./client.js";
import { useResendCountdown } from "./email-verification.js";
export const api = createClient("/api", {
  get: () => JSON.parse(sessionStorage.getItem("circleup.session") || "null"),
  set: (value) =>
    value
      ? sessionStorage.setItem("circleup.session", JSON.stringify(value))
      : sessionStorage.removeItem("circleup.session"),
});
export function CircleUpMark({ size = 24, color = "currentColor" }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <g transform="translate(512 512) scale(1.25) translate(-476 -512)">
        <path
          d="M 672.14 672.14 A 242 242 0 1 1 672.14 351.86"
          fill="none"
          stroke={color}
          strokeWidth={64}
          strokeLinecap="round"
        />
        <path
          d="M 556.07 645.28 A 144 144 0 1 1 603.30 417.66"
          fill="none"
          stroke={color}
          strokeWidth={34}
          strokeLinecap="round"
        />
        <circle cx={611} cy={611} r={26} fill={color} />
      </g>
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <span className="mark" aria-hidden="true">
        <CircleUpMark size={22} />
      </span>
      CircleUp
    </div>
  );
}
export function LoadingMark({ size = 160, color = "currentColor" }) {
  return (
    <>
      <style>{`
        @keyframes circleup-spin-cw {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes circleup-spin-ccw {
          from { transform: rotate(0deg); }
          to { transform: rotate(-360deg); }
        }
        .circleup-c-outer {
          transform-origin: 490.74px 512px;
          animation: circleup-spin-ccw 2.4s linear infinite;
        }
        .circleup-c-inner {
          transform-origin: 496.45px 514.2px;
          animation: circleup-spin-cw 2.4s linear infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .circleup-c-outer,
          .circleup-c-inner {
            animation: none;
          }
        }
      `}</style>
      <svg
        width={size}
        height={size}
        viewBox="0 0 1024 1024"
        aria-hidden="true"
        style={{ display: "block", margin: "0 auto", color }}
      >
        <path
          className="circleup-c-outer"
          d="M 672.14 672.14 A 242 242 0 1 1 672.14 351.86"
          fill="none"
          stroke={color}
          strokeWidth={64}
          strokeLinecap="round"
        />
        <path
          className="circleup-c-inner"
          d="M 556.07 645.28 A 144 144 0 1 1 603.30 417.66"
          fill="none"
          stroke={color}
          strokeWidth={34}
          strokeLinecap="round"
        />
        <circle cx={611} cy={611} r={26} fill={color} />
      </svg>
    </>
  );
}
function EmailVerification({ pending, setPending, done, run, busy }) {
  const [digits, setDigits] = useState(() => Array(6).fill(""));
  const [changing, setChanging] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const inputs = useRef([]);
  const seconds = useResendCountdown(pending.resendAvailableAt);
  useEffect(() => {
    if (!changing) inputs.current[0]?.focus();
  }, [changing]);

  function update(index, raw) {
    const value = raw.replace(/\D/g, "").slice(0, 6);
    const start = value.length === 6 ? 0 : index;
    const next = [...digits];
    if (!value) next[index] = "";
    else
      for (let i = 0; i < value.length && start + i < 6; i++)
        next[start + i] = value[i];
    setDigits(next);
    setError("");
    if (value) inputs.current[Math.min(5, start + value.length)]?.focus();
  }

  function task(action) {
    return run(async () => {
      setError("");
      setNotice("");
      try {
        await action();
      } catch (e) {
        if (e.retryAt)
          setPending((current) => ({
            ...current,
            resendAvailableAt: e.retryAt,
          }));
        setError(e.message);
      }
    });
  }

  return (
    <>
      <h1>Verify your email</h1>
      <p className="otpStatus">
        Enter the six-digit code for <strong>{pending.maskedEmail}</strong>.
      </p>
      {pending.deliveryFailed && !notice && (
        <p role="status">Email delivery failed. Request another code below.</p>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p role="alert" id="otp-error">
          {error}
        </p>
      )}
      {changing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const newEmail = new FormData(event.currentTarget).get("newEmail");
            task(async () => {
              const next = await api.emailVerification(
                "change-email",
                pending,
                { newEmail },
              );
              setPending(next);
              setDigits(Array(6).fill(""));
              setChanging(false);
              if (!next.deliveryFailed)
                setNotice("A code was sent to the new address.");
            });
          }}
        >
          <label>
            New email{" "}
            <input
              name="newEmail"
              type="email"
              autoComplete="email"
              required
              autoFocus
            />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? "Sending…" : "Change email and send code"}
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              setChanging(false);
              setError("");
            }}
          >
            Cancel
          </button>
        </form>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (digits.some((digit) => !digit)) {
              setError("Enter all six digits.");
              inputs.current[digits.indexOf("")]?.focus();
              return;
            }
            task(async () => {
              await api.emailVerification("verify-otp", pending, {
                otp: digits.join(""),
              });
              setNotice("Email verified.");
              await done();
            });
          }}
        >
          <div
            className="otpDigits"
            role="group"
            aria-label="Verification code"
          >
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(node) => {
                  inputs.current[index] = node;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                aria-label={`Digit ${index + 1} of 6`}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "otp-error" : undefined}
                value={digit}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => update(index, event.currentTarget.value)}
                onPaste={(event) => {
                  event.preventDefault();
                  update(index, event.clipboardData.getData("text"));
                }}
                onKeyDown={(event) => {
                  const back = event.key === "Backspace" && !digit;
                  const next =
                    back || event.key === "ArrowLeft"
                      ? index - 1
                      : event.key === "ArrowRight"
                        ? index + 1
                        : index;
                  if (next !== index && inputs.current[next]) {
                    event.preventDefault();
                    if (back) update(next, "");
                    inputs.current[next].focus();
                  }
                }}
              />
            ))}
          </div>
          <button className="primary" disabled={busy}>
            {busy ? "Please wait…" : "Verify email"}
          </button>
          <button
            type="button"
            className="link"
            disabled={busy || seconds > 0}
            onClick={() =>
              task(async () => {
                const result = await api.emailVerification(
                  "resend-otp",
                  pending,
                );
                setPending({ ...pending, ...result, deliveryFailed: false });
                setDigits(Array(6).fill(""));
                setNotice("A new code was sent.");
                inputs.current[0]?.focus();
              })
            }
          >
            {seconds ? `Resend in ${seconds}s` : "Resend code"}
          </button>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => {
              setError("");
              setNotice("");
              setChanging(true);
            }}
          >
            Change email
          </button>
        </form>
      )}
      <button className="link" disabled={busy} onClick={() => setPending(null)}>
        Back to sign in
      </button>
    </>
  );
}

export function Auth({ admin = false, joined, done, run, busy }) {
  const [register, set] = useState(false);
  const [pending, setPending] = useState(null);
  return (
    <div className="authWrap">
      <section className="auth">
        <Brand />
        {pending ? (
          <EmailVerification
            pending={pending}
            setPending={(next) => {
              set(false);
              setPending(next);
            }}
            done={done}
            run={run}
            busy={busy}
          />
        ) : (
          <>
            <h1>
              {joined
                ? "Join " + joined
                : admin
                  ? "Admin sign in"
                  : register
                    ? "Create your account"
                    : "Sign in to CircleUp"}
            </h1>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const fields = Object.fromEntries(
                  new FormData(e.currentTarget),
                );
                run(async () => {
                  const result = await api.authenticate(
                    register ? "register" : "login",
                    fields,
                  );
                  if (result.verificationRequired) setPending(result);
                  else await done();
                });
              }}
            >
              {register && (
                <label>
                  Your name
                  <input
                    name="name"
                    autoComplete="name"
                    required
                    maxLength={80}
                  />
                </label>
              )}
              <label>
                Email
                <input
                  name="contact"
                  type="email"
                  autoComplete="email"
                  required
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete={register ? "new-password" : "current-password"}
                  minLength={register ? 12 : 1}
                  required
                />
              </label>
              {register && (
                <label>
                  Date of birth
                  <input name="dob" type="date" required />
                </label>
              )}
              <button className="primary" disabled={busy}>
                {register ? "Create account" : "Sign in"}
              </button>
            </form>
            {!admin && (
              <button className="link" onClick={() => set(!register)}>
                {register ? "Already registered? Sign in" : "Create an account"}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}
