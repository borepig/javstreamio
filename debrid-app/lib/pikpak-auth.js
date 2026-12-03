import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Public web-client values used by PikPak's own site and by rclone.
const CLIENT_ID = "YUMx5nI8ZU8Ap8pm";
const CLIENT_SECRET = "dbw2OtmVEeuUvIptb1Coyg";
const CLIENT_VERSION = "2.0.0";
const PACKAGE_NAME = "mypikpak.com";
const USER_API = "https://user.mypikpak.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.0.0 Safari/537.36";
const ALGORITHMS = [
  "C9qPpZLN8ucRTaTiUMWYS9cQvWOE",
  "+r6CQVxjzJV6LCV",
  "F",
  "pFJRC",
  "9WXYIDGrwTCz2OiVlgZa90qpECPD6olt",
  "/750aCr4lm/Sly/c",
  "RB+DT/gZCrbV",
  "",
  "CyLsf7hdkIRxRm215hl",
  "7xHvLi2tOYP0Y92b",
  "ZGTXXxu8E/MIWaEDB+Sm/",
  "1UI3",
  "E7fP5Pfijd+7K+t6Tg/NhuLq0eEUVChpJSkrKxpO",
  "ihtqpG6FMt65+Xk+tWUH2",
  "NhXXU9rg4XXdzo7u5o",
];

const REFRESH_PREFIX = "ppref.";
const sessions = new Map();
// Stremio opens several /play requests at once. PikPak rotates refresh tokens,
// so concurrent refreshSession calls invalidate each other and the login dies
// with "invalid refresh token". One in-flight refresh per credential.
const refreshInflight = new Map();
const sessionFile = join(dirname(fileURLToPath(import.meta.url)), "../data/pikpak-sessions.json");

function readStored(original) {
  try {
    const all = JSON.parse(readFileSync(sessionFile, "utf8"));
    return all[original] || null;
  } catch {
    return null;
  }
}

function writeStored(original, session) {
  let all = {};
  try {
    all = JSON.parse(readFileSync(sessionFile, "utf8"));
  } catch {
    all = {};
  }
  all[original] = {
    refreshToken: session.refreshToken,
    userId: session.userId || "",
    deviceId: session.deviceId || "",
  };
  mkdirSync(dirname(sessionFile), { recursive: true });
  writeFileSync(sessionFile, JSON.stringify(all));
}

export function pikpakRefreshCredential(refreshToken) {
  return REFRESH_PREFIX + String(refreshToken || "");
}

export function isPikpakRefreshCredential(credential) {
  return String(credential || "").startsWith(REFRESH_PREFIX);
}

function deviceIdFor(seed) {
  return createHash("md5").update(String(seed)).digest("hex");
}

function captchaSign(deviceId) {
  const timestamp = String(Date.now());
  let str = CLIENT_ID + CLIENT_VERSION + PACKAGE_NAME + deviceId + timestamp;
  for (const alg of ALGORITHMS) {
    str = createHash("md5").update(str + alg).digest("hex");
  }
  return { timestamp, captcha_sign: "1." + str };
}

async function postJson(url, body, headers) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA, ...headers },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  return { ok: res.ok, status: res.status, data };
}

function fail(data, fallback) {
  const err = new Error(data?.error_description || data?.error || fallback);
  err.authError = true;
  return err;
}

async function initCaptcha({ action, deviceId, username, userId, prev }) {
  const meta = username
    ? { username }
    : {
        ...captchaSign(deviceId),
        client_version: CLIENT_VERSION,
        package_name: PACKAGE_NAME,
        user_id: userId || "",
      };
  const headers = { "X-Device-Id": deviceId };
  if (prev) headers["X-Captcha-Token"] = prev;
  const { data } = await postJson(
    `${USER_API}/v1/shield/captcha/init?client_id=${CLIENT_ID}`,
    {
      action,
      captcha_token: prev || "",
      client_id: CLIENT_ID,
      device_id: deviceId,
      meta,
      redirect_uri: "xlaccsdk01://xbase.cloud/callback?state=harbor",
    },
    headers,
  );
  if (data.url) {
    throw fail(data, "PikPak is asking for a captcha. Log in at mypikpak.com, then try again.");
  }
  if (!data.captcha_token) throw fail(data, "PikPak captcha failed");
  return data.captcha_token;
}

export async function pikpakLogin(username, password) {
  const user = String(username || "").trim();
  if (!user || !password) throw fail({}, "Enter your PikPak email and password.");
  const deviceId = deviceIdFor(user.toLowerCase());
  const captcha = await initCaptcha({ action: "POST:/v1/auth/signin", deviceId, username: user });
  const { data } = await postJson(
    `${USER_API}/v1/auth/signin?client_id=${CLIENT_ID}`,
    {
      username: user,
      password,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      captcha_token: captcha,
    },
    { "X-Device-Id": deviceId, "X-Captcha-Token": captcha },
  );
  if (!data.access_token || !data.refresh_token) throw fail(data, "PikPak login failed");
  const session = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    userId: data.sub || "",
    deviceId,
    captchaToken: "",
    exp: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  sessions.set(data.refresh_token, session);
  return { refreshToken: data.refresh_token };
}

async function refreshSession(refreshToken, original) {
  const deviceId = deviceIdFor(original || refreshToken);
  // PikPak rejects this call when it looks like a browser. The web client
  // still needs client_secret, so the User-Agent has to be empty.
  const { data } = await postJson(
    `${USER_API}/v1/auth/token?client_id=${CLIENT_ID}`,
    {
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    },
    { "User-Agent": "" },
  );
  if (!data.access_token) throw fail(data, "PikPak login expired. Sign in again.");
  const session = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    userId: data.sub || "",
    deviceId,
    captchaToken: "",
    captchas: {},
    exp: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  try {
    writeStored(original || refreshToken, session);
  } catch {
    // Playback can continue with the in-memory access token.
  }
  return session;
}

async function refreshSessionSingleflight(refreshToken, original) {
  const key = String(original || refreshToken);
  const existing = refreshInflight.get(key);
  if (existing) return existing;
  const pending = refreshSession(refreshToken, original).finally(() => {
    if (refreshInflight.get(key) === pending) refreshInflight.delete(key);
  });
  refreshInflight.set(key, pending);
  return pending;
}

export async function pikpakHeaders(credential, action = "GET:/drive/v1/files", opts = {}) {
  const raw = String(credential || "");
  if (!isPikpakRefreshCredential(raw)) {
    return { headers: { Authorization: `Bearer ${raw}` } };
  }
  const original = raw.slice(REFRESH_PREFIX.length);
  try {
    let session = sessions.get(original);
    if (!session || session.exp < Date.now() + 60_000) {
      const stored = readStored(original);
      session = await refreshSessionSingleflight(
        session?.refreshToken || stored?.refreshToken || original,
        original,
      );
      sessions.set(original, session);
    }
    session.captchas = session.captchas || {};
    if (opts.force || !session.captchas[action]) {
      session.captchas[action] = await initCaptcha({
        action,
        deviceId: session.deviceId,
        userId: session.userId,
        prev: session.captchas[action] || "",
      });
    }
    const headers = {
      Authorization: `Bearer ${session.accessToken}`,
      "User-Agent": UA,
      "X-Device-Id": session.deviceId,
    };
    if (session.captchas[action]) headers["X-Captcha-Token"] = session.captchas[action];
    return { headers };
  } catch (e) {
    return { authError: true, error: e.message || "PikPak login expired. Sign in again." };
  }
}
