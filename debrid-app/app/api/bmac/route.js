import { DatabaseSync } from "node:sqlite";
import { NextResponse } from "next/server";
import { applyBmacEvent, loadBmacConfig, verifyBmacSignature } from "../../../lib/bmac.js";
import { resolveKeysSqlitePath } from "../../../lib/paid-keys.js";
import { sendSmtpMail, smtpConfigured } from "../../../lib/smtp-mail.js";

export const dynamic = "force-dynamic";

function keyMailBody({ key, plan }) {
  return [
    `Your ${plan} key is ${key}`,
    "",
    "Paste it into the Paid key field at https://javstremio.ddns.net",
  ].join("\n");
}

async function emailKey({ to, key, plan }, config) {
  if (!to || !key || !config.from) return false;
  const subject = "Your JAV Stremio key";
  const text = keyMailBody({ key, plan });

  // Prefer SMTP (free Gmail / Outlook) when configured.
  if (smtpConfigured(config)) {
    await sendSmtpMail({
      host: config.smtpHost,
      port: Number(config.smtpPort || 587),
      user: config.smtpUser,
      pass: config.smtpPass,
      from: config.from,
      to,
      subject,
      text,
    });
    return true;
  }

  const token = config.resendKey;
  if (!token) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: config.from, to, subject, text }),
  });
  return res.ok;
}

export async function POST(req) {
  const config = loadBmacConfig();
  const secret = config.secret;
  if (!secret) {
    return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  }
  const raw = await req.text();
  const signature = req.headers.get("x-signature-sha256");
  if (!verifyBmacSignature(raw, secret, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const file = resolveKeysSqlitePath();
  if (!file) {
    return NextResponse.json({ error: "Keys are unavailable." }, { status: 503 });
  }
  let db;
  try {
    db = new DatabaseSync(file);
    const result = applyBmacEvent(db, event);
    let emailed = false;
    if (result.action === "issued") {
      try {
        emailed = await emailKey(result, config);
      } catch {
        emailed = false;
      }
    }
    const body = { ok: true, action: result.action, plan: result.plan || "", emailed };
    // Without a mailer, the creator copies the new key from Buy Me a Coffee's
    // delivery log. Renewals and cancellations never include the key.
    if (result.action === "issued" && !emailed && result.key) body.key = result.key;
    return NextResponse.json(body);
  } catch {
    return NextResponse.json({ error: "Could not apply the event." }, { status: 500 });
  } finally {
    try {
      db?.close();
    } catch {
      /* already closed */
    }
  }
}
