const B64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decodeBase64Url(segment) {
  let clean = String(segment || "").replace(/-/g, "+").replace(/_/g, "/");
  while (clean.length % 4) clean += "=";
  let out = "";
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_ALPHABET.indexOf(clean[i]);
    const b = B64_ALPHABET.indexOf(clean[i + 1]);
    const c = clean[i + 2] === "=" ? -1 : B64_ALPHABET.indexOf(clean[i + 2]);
    const d = clean[i + 3] === "=" ? -1 : B64_ALPHABET.indexOf(clean[i + 3]);
    if (a < 0 || b < 0) return "";
    const n = (a << 18) | (b << 12) | ((c < 0 ? 0 : c) << 6) | (d < 0 ? 0 : d);
    out += String.fromCharCode((n >> 16) & 255);
    if (c >= 0) out += String.fromCharCode((n >> 8) & 255);
    if (d >= 0) out += String.fromCharCode(n & 255);
  }
  return out;
}

function jwtExpiresSoon(accessToken, skewSeconds = 10) {
  if (typeof accessToken !== "string") return false;
  const parts = accessToken.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(decodeBase64Url(parts[1]));
    if (typeof payload?.exp !== "number") return false;
    return Date.now() / 1000 >= payload.exp - skewSeconds;
  } catch {
    return false;
  }
}

export function createClient(base, store) {
  let refreshing;
  async function send(path, method, body, accessToken, timeoutMs = 0) {
    const headers = new Headers();
    if (body !== undefined) headers.set("Content-Type", "application/json");
    if (accessToken) headers.set("Authorization", "Bearer " + accessToken);
    const controller =
      timeoutMs > 0 && typeof AbortController === "function"
        ? new AbortController()
        : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
    let response;
    try {
      response = await fetch(base + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (error) {
      if (error?.name === "AbortError") {
        throw Object.assign(
          new Error("Request timed out. Check your connection and try again."),
          { code: "TIMEOUT" },
        );
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
    const data = await response.json();
    if (!response.ok)
      throw Object.assign(
        new Error(data.message || "Request failed. Try again."),
        { status: response.status, code: data.code, retryAt: data.retryAt },
      );
    return data;
  }
  async function refresh(current) {
    const stored = await store.get();
    if (stored?.accessToken !== current.accessToken) return stored;
    try {
      const next = await send(
        "/auth/refresh",
        "POST",
        { refreshToken: current.refreshToken },
        null,
      );
      await store.set(next);
      return next;
    } catch (error) {
      if (error.status === 401) await store.set(null);
      throw error;
    }
  }
  async function ensureFreshSession(current) {
    if (
      !current?.accessToken ||
      !current?.refreshToken ||
      !jwtExpiresSoon(current.accessToken)
    ) {
      return current;
    }
    refreshing ??= refresh(current).finally(() => {
      refreshing = null;
    });
    return refreshing;
  }
  /**
   * Ensure a valid access token is available, refreshing if needed.
   * @returns {Promise<string | undefined>}
   */
  async function token() {
    const current = await ensureFreshSession(await store.get());
    return current?.accessToken;
  }
  return {
    token,
    async request(path, method = "GET", body = undefined, options = {}) {
      const timeoutMs = Number(options?.timeoutMs) || 0;
      const current = await ensureFreshSession(await store.get());
      try {
        return await send(path, method, body, current?.accessToken, timeoutMs);
      } catch (error) {
        if (error.code === "EMAIL_VERIFICATION_REQUIRED" && current?.accessToken) {
          if ((await store.get())?.accessToken === current.accessToken) await store.set(null);
          throw error;
        }
        if (error.status !== 401 || !current) throw error;
        refreshing ??= refresh(current).finally(() => {
          refreshing = null;
        });
        const next = await refreshing;
        return send(path, method, body, next?.accessToken, timeoutMs);
      }
    },
    /**
     * Upload binary file data either to an internal API upload route or an external pre-signed URL.
     * @param {string} targetUrl
     * @param {BodyInit} body
     * @param {string} contentType
     */
    async upload(targetUrl, body, contentType) {
      const isInternal = targetUrl.startsWith("/");
      const put = async (accessToken) => {
        const headers = new Headers({ "Content-Type": contentType });
        if (isInternal && accessToken) {
          headers.set("Authorization", "Bearer " + accessToken);
        }
        const response = await fetch(isInternal ? base + targetUrl : targetUrl, {
          method: "PUT",
          headers,
          body,
        });
        if (!response.ok) {
          let message = "Upload failed. Try again.";
          try {
            const data = await response.json();
            if (data?.message) message = data.message;
          } catch {}
          throw Object.assign(new Error(message), { status: response.status });
        }
      };
      const rawCurrent = await store.get();
      const current = isInternal
        ? await ensureFreshSession(rawCurrent)
        : rawCurrent;
      try {
        await put(current?.accessToken);
      } catch (error) {
        if (!isInternal || error.status !== 401 || !current) throw error;
        refreshing ??= refresh(current).finally(() => {
          refreshing = null;
        });
        const next = await refreshing;
        await put(next?.accessToken);
      }
    },
    async authenticate(mode, fields) {
      const result = await send("/auth/" + mode, "POST", fields, null);
      await store.set(result.verificationRequired ? null : result);
      return result;
    },
    async emailVerification(action, pending, fields = {}) {
      const result = await send("/auth/" + action, "POST", { email: pending.email, ...fields }, pending.verificationToken, 15_000);
      if (action === "verify-otp") await store.set(result);
      return result;
    },
    async logout() {
      const current = await store.get();
      if (current)
        await send(
          "/auth/logout",
          "POST",
          { refreshToken: current.refreshToken },
          null,
        );
      await store.set(null);
    },
    async signedIn() {
      return Boolean(await store.get());
    },
  };
}
/**
 * Subscribe to live server events over WebSocket with automatic reconnection.
 * @param {string} url
 * @param {(event: any) => void} reload
 * @param {() => Promise<string | undefined>} [getToken]
 */
export function watchRules(url, reload, getToken) {
  let closed = false,
    timer,
    socket;
  function connect() {
    socket = new WebSocket(url);
    socket.onopen = async () => {
      if (getToken) {
        try {
          const accessToken = await getToken();
          if (accessToken && socket.readyState === 1) {
            socket.send(JSON.stringify({ type: "auth", token: accessToken }));
          }
        } catch {}
      }
      reload({ type: "connected" });
    };
    socket.onmessage = (event) => {
      try {
        reload(JSON.parse(event.data));
      } catch {
        reload({ type: "message" });
      }
    };
    socket.onclose = () => {
      if (!closed) timer = setTimeout(connect, 3000);
    };
  }
  connect();
  const stop = () => {
    closed = true;
    clearTimeout(timer);
    socket?.close();
  };
  return Object.assign(stop, {
    /** @param {unknown} payload */
    send(payload) {
      if (socket && socket.readyState === 1) {
        socket.send(JSON.stringify(payload));
        return true;
      }
      return false;
    },
  });
}
