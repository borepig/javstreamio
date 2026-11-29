import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { NextResponse } from "next/server";
import { resolveKeysSqlitePath } from "../../../lib/paid-keys.js";

export const dynamic = "force-dynamic";

const TRIAL_MS = 7 * 24 * 60 * 60 * 1000;

function clientIp(req) {
  const forwarded = req.headers.get("x-forwarded-for") || "";
  return forwarded.split(",")[0].trim() || req.headers.get("x-real-ip") || "";
}

export async function POST(req) {
  const file = resolveKeysSqlitePath();
  if (!file) {
    return NextResponse.json({ error: "Trial is unavailable." }, { status: 503 });
  }
  let body = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const device = String(body.device || "").trim().slice(0, 64);
  if (!device) {
    return NextResponse.json({ error: "Missing device." }, { status: 400 });
  }
  const ip = clientIp(req).slice(0, 64);
  let db;
  try {
    db = new DatabaseSync(file);
    db.exec(`CREATE TABLE IF NOT EXISTS trials (
      key TEXT PRIMARY KEY,
      device TEXT,
      ip TEXT,
      created_at TEXT NOT NULL
    )`);
    const existing = db
      .prepare(
        "SELECT key FROM trials WHERE device = ? OR (ip <> '' AND ip = ?) ORDER BY created_at DESC LIMIT 1",
      )
      .get(device, ip);
    if (existing) {
      const row = db.prepare("SELECT expires_at FROM paid_keys WHERE key = ?").get(existing.key);
      return NextResponse.json({ key: existing.key, expiresAt: row?.expires_at || "", reused: true });
    }
    const key =
      "javpro-" +
      createHash("sha256").update(randomBytes(16)).digest("hex").slice(0, 8);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TRIAL_MS).toISOString();
    db.exec("BEGIN");
    db.prepare(
      "INSERT INTO paid_keys (key, plan, issued_at, expires_at, max_devices) VALUES (?, 'monthly', ?, ?, 3)",
    ).run(key, now.toISOString().slice(0, 10), expiresAt);
    db.prepare("INSERT INTO trials (key, device, ip, created_at) VALUES (?, ?, ?, ?)").run(
      key,
      device,
      ip,
      now.toISOString(),
    );
    db.exec("COMMIT");
    return NextResponse.json({ key, expiresAt, reused: false });
  } catch {
    try {
      db?.exec("ROLLBACK");
    } catch {
      /* no open transaction */
    }
    return NextResponse.json({ error: "Trial is unavailable." }, { status: 503 });
  } finally {
    try {
      db?.close();
    } catch {
      /* already closed */
    }
  }
}
