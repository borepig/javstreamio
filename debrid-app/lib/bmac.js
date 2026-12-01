import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SECRET_FILE = path.join(HERE, "../data/bmac-webhook.secret");
const ENV_FILE = path.join(HERE, "../data/bmac.env");
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function readEnvFile() {
  let text = "";
  try {
    text = readFileSync(ENV_FILE, "utf8");
  } catch {
    return {};
  }
  const out = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

export function loadBmacConfig() {
  const file = readEnvFile();
  let secret = String(process.env.BMAC_WEBHOOK_SECRET || file.BMAC_WEBHOOK_SECRET || "").trim();
  if (!secret) {
    try {
      secret = readFileSync(SECRET_FILE, "utf8").trim();
    } catch {
      secret = "";
    }
  }
  return {
    secret,
    resendKey: String(process.env.RESEND_API_KEY || file.RESEND_API_KEY || "").trim(),
    from: String(process.env.BMAC_FROM_EMAIL || file.BMAC_FROM_EMAIL || "").trim(),
    // Free mailbox path (Gmail / Outlook app password). Preferred over Resend
    // when SMTP_HOST + SMTP_USER + SMTP_PASS are set.
    smtpHost: String(process.env.SMTP_HOST || file.SMTP_HOST || "").trim(),
    smtpPort: String(process.env.SMTP_PORT || file.SMTP_PORT || "587").trim(),
    smtpUser: String(process.env.SMTP_USER || file.SMTP_USER || "").trim(),
    smtpPass: String(process.env.SMTP_PASS || file.SMTP_PASS || "").trim(),
  };
}

export function loadBmacSecret() {
  return loadBmacConfig().secret;
}

export function verifyBmacSignature(rawBody, secret, signature) {
  const given = String(signature || "").trim().replace(/^sha256=/i, "");
  if (!secret || !given) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function newKey() {
  return "javpro-" + createHash("sha256").update(randomBytes(16)).digest("hex").slice(0, 8);
}

function toIso(value) {
  if (value == null || value === "") return "";
  if (typeof value === "number" || /^\d+$/.test(String(value))) {
    const n = Number(value);
    const ms = n < 1e12 ? n * 1000 : n;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : "";
}

function amountOf(data) {
  const direct = Number(data.amount ?? data.total_amount_charged);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const extras = Array.isArray(data.extras) ? data.extras : [];
  return extras.reduce((sum, item) => sum + Number(item.amount || 0) * Number(item.quantity || 1), 0);
}

function textOf(data) {
  const extras = Array.isArray(data.extras) ? data.extras : [];
  return [data.membership_level_name, data.message, data.support_note, ...extras.flatMap((item) => [item.title, item.description])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function near(amount, target) {
  return Math.abs(amount - target) < 0.25;
}

// Memberships bill on a schedule. Shop extras and one-off payments are
// classified by the item name, then by the prices on the site ($1.99 / $49).
export function planForBmac(type, data) {
  const kind = String(type || "");
  if (kind.startsWith("membership.") || kind.startsWith("recurring_donation.")) {
    return data.duration_type === "year" ? "annual" : "monthly";
  }
  if (!kind.startsWith("extra_purchase.") && !kind.startsWith("donation.")) return "";
  const text = textOf(data);
  const amount = amountOf(data);
  if (text.includes("life") || amount >= 40 || near(amount, 49)) return "lifetime";
  if (text.includes("month") || near(amount, 1.99) || near(amount, 2.99)) return "monthly";
  return "";
}

function purchaseRef(type, data) {
  const kind = String(type || "");
  if (kind.startsWith("membership.") || kind.startsWith("recurring_donation.")) {
    const id = data.psp_id || data.id;
    return id ? `sub:${id}` : "";
  }
  const id = data.transaction_id || data.id;
  return id ? `pay:${id}` : "";
}

function isRefund(type, data) {
  return type.endsWith(".refunded") || data.refunded === "true" || data.refunded === true || data.status === "refunded";
}

function isRevoke(type, data) {
  if (isRefund(type, data)) return true;
  if (type === "membership.cancelled" || type === "membership.paused" || type === "recurring_donation.cancelled") {
    return true;
  }
  if (data.status === "canceled" || data.status === "paused" || data.paused === "true" || data.paused === true) {
    return true;
  }
  return false;
}

function revokeExpiry(type, data, now) {
  if (isRefund(type, data) || type === "membership.paused" || data.status === "paused" || data.paused === "true") {
    return new Date(now).toISOString();
  }
  const end = toIso(data.current_period_end);
  if (end && Date.parse(end) > now) return end;
  return new Date(now).toISOString();
}

function grantExpiry(plan, data, now) {
  if (plan === "lifetime") return null;
  const end = toIso(data.current_period_end);
  if (end) return end;
  const span = plan === "annual" ? YEAR_MS : MONTH_MS;
  return new Date(now + span).toISOString();
}

function ensureTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS paid_keys (
    key TEXT PRIMARY KEY,
    plan TEXT NOT NULL,
    issued_at TEXT,
    expires_at TEXT,
    max_devices INTEGER NOT NULL DEFAULT 3
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS bmac_purchases (
    ref TEXT PRIMARY KEY,
    key TEXT NOT NULL,
    email TEXT,
    plan TEXT NOT NULL,
    status TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
}

function grant(db, { ref, plan, email, expiresAt, now }) {
  const existing = db.prepare("SELECT key, plan FROM bmac_purchases WHERE ref = ?").get(ref);
  const issuedAt = new Date(now).toISOString().slice(0, 10);
  if (!existing) {
    const key = newKey();
    db.prepare(
      "INSERT INTO paid_keys (key, plan, issued_at, expires_at, max_devices) VALUES (?, ?, ?, ?, 3)",
    ).run(key, plan, issuedAt, expiresAt);
    db.prepare(
      "INSERT INTO bmac_purchases (ref, key, email, plan, status, updated_at) VALUES (?, ?, ?, ?, 'active', ?)",
    ).run(ref, key, email, plan, new Date(now).toISOString());
    return { action: "issued", key, plan, email };
  }
  if (plan === "lifetime") {
    db.prepare("UPDATE paid_keys SET plan = 'lifetime', expires_at = NULL WHERE key = ?").run(existing.key);
  } else if (expiresAt) {
    const row = db.prepare("SELECT expires_at FROM paid_keys WHERE key = ?").get(existing.key);
    const current = row?.expires_at ? Date.parse(row.expires_at) : 0;
    if (Date.parse(expiresAt) > current) {
      db.prepare("UPDATE paid_keys SET plan = ?, expires_at = ? WHERE key = ?").run(plan, expiresAt, existing.key);
    }
  }
  db.prepare("UPDATE bmac_purchases SET status = 'active', plan = ?, email = ?, updated_at = ? WHERE ref = ?").run(
    plan,
    email || "",
    new Date(now).toISOString(),
    ref,
  );
  return { action: "extended", key: existing.key, plan, email };
}

function revoke(db, { ref, expiresAt, now }) {
  const existing = db.prepare("SELECT key, plan, email FROM bmac_purchases WHERE ref = ?").get(ref);
  if (!existing) return { action: "ignored", key: "", plan: "", email: "" };
  db.prepare("UPDATE paid_keys SET expires_at = ? WHERE key = ?").run(expiresAt, existing.key);
  db.prepare("UPDATE bmac_purchases SET status = 'cancelled', updated_at = ? WHERE ref = ?").run(
    new Date(now).toISOString(),
    ref,
  );
  return { action: "revoked", key: existing.key, plan: existing.plan, email: existing.email || "" };
}

// Applies one Buy Me a Coffee event. Retries of the same purchase do not mint
// a second key. `now` is injectable so tests can pin the clock.
export function applyBmacEvent(db, event, now = Date.now()) {
  ensureTables(db);
  const type = String(event?.type || "");
  const data = event?.data && typeof event.data === "object" ? event.data : {};
  const ref = purchaseRef(type, data);
  const email = String(data.supporter_email || "").trim();
  if (!ref) return { action: "ignored", key: "", plan: "", email };

  if (isRevoke(type, data)) {
    return revoke(db, { ref, expiresAt: revokeExpiry(type, data, now), now });
  }

  const plan = planForBmac(type, data);
  if (!plan) return { action: "ignored", key: "", plan: "", email };
  const granting =
    type.endsWith(".started") ||
    type.endsWith(".created") ||
    type.endsWith(".updated") ||
    type === "membership.started";
  if (!granting) return { action: "ignored", key: "", plan: "", email };
  if (data.status && !["active", "succeeded"].includes(String(data.status))) {
    return { action: "ignored", key: "", plan: "", email };
  }
  return grant(db, { ref, plan, email, expiresAt: grantExpiry(plan, data, now), now });
}
