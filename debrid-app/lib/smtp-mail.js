// Minimal SMTP client (AUTH LOGIN + STARTTLS) for free mailboxes like Gmail.
// No nodemailer dependency: Node net/tls only.
import net from "node:net";
import tls from "node:tls";

function encodeAddress(value) {
  return String(value || "").replace(/[\r\n<>]/g, "").trim();
}

function encodeHeader(value) {
  return String(value || "").replace(/[\r\n]/g, " ").trim();
}

function buildMessage({ from, to, subject, text }) {
  const body = String(text || "").replace(/\r?\n/g, "\r\n");
  return [
    `From: ${encodeHeader(from)}`,
    `To: ${encodeHeader(to)}`,
    `Subject: ${encodeHeader(subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    body,
    "",
  ].join("\r\n");
}

function readReply(socket) {
  return new Promise((resolve, reject) => {
    let buf = "";
    const onData = (chunk) => {
      buf += chunk.toString("utf8");
      // SMTP multiline replies end with "NNN " (space after code).
      const lines = buf.split(/\r?\n/).filter((line) => line.length > 0);
      if (!lines.length) return;
      const last = lines[lines.length - 1];
      if (/^\d{3}-/.test(last)) return;
      if (!/^\d{3} /.test(last)) return;
      socket.off("data", onData);
      socket.off("error", onError);
      resolve({ code: Number(last.slice(0, 3)), text: buf });
    };
    const onError = (err) => {
      socket.off("data", onData);
      socket.off("error", onError);
      reject(err);
    };
    socket.on("data", onData);
    socket.on("error", onError);
  });
}

async function expect(socket, okCodes) {
  const reply = await readReply(socket);
  if (!okCodes.includes(reply.code)) {
    throw new Error(`SMTP ${reply.code}: ${reply.text.trim()}`);
  }
  return reply;
}

function write(socket, line) {
  socket.write(`${line}\r\n`);
}

function connectPlain(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port }, () => resolve(socket));
    socket.setTimeout(timeoutMs);
    socket.once("error", reject);
    socket.once("timeout", () => {
      socket.destroy();
      reject(new Error("SMTP connect timeout"));
    });
  });
}

function upgradeTls(socket, host, timeoutMs) {
  return new Promise((resolve, reject) => {
    const secure = tls.connect(
      { socket, host, servername: host, rejectUnauthorized: true },
      () => resolve(secure),
    );
    secure.setTimeout(timeoutMs);
    secure.once("error", reject);
    secure.once("timeout", () => {
      secure.destroy();
      reject(new Error("SMTP TLS timeout"));
    });
  });
}

/**
 * Send one plain-text email over SMTP.
 * @param {{ host: string, port?: number, user: string, pass: string, from: string, to: string, subject: string, text: string, secure?: boolean, timeoutMs?: number }} opts
 */
export async function sendSmtpMail(opts) {
  const host = String(opts.host || "").trim();
  const user = String(opts.user || "").trim();
  const pass = String(opts.pass || "");
  const from = encodeAddress(opts.from);
  const to = encodeAddress(opts.to);
  const port = Number(opts.port || 587);
  const timeoutMs = Number(opts.timeoutMs || 20000);
  if (!host || !user || !pass || !from || !to) {
    throw new Error("SMTP is missing host, user, pass, from, or to");
  }

  let socket = await connectPlain(host, port, timeoutMs);
  try {
    await expect(socket, [220]);
    write(socket, `EHLO javstremio`);
    await expect(socket, [250]);

    if (opts.secure !== true && port !== 465) {
      write(socket, "STARTTLS");
      await expect(socket, [220]);
      socket = await upgradeTls(socket, host, timeoutMs);
      write(socket, `EHLO javstremio`);
      await expect(socket, [250]);
    }

    write(socket, "AUTH LOGIN");
    await expect(socket, [334]);
    write(socket, Buffer.from(user, "utf8").toString("base64"));
    await expect(socket, [334]);
    write(socket, Buffer.from(pass, "utf8").toString("base64"));
    await expect(socket, [235]);

    write(socket, `MAIL FROM:<${from}>`);
    await expect(socket, [250]);
    write(socket, `RCPT TO:<${to}>`);
    await expect(socket, [250, 251]);
    write(socket, "DATA");
    await expect(socket, [354]);
    const message = buildMessage({
      from,
      to,
      subject: opts.subject || "",
      text: opts.text || "",
    });
    // A lone "." ends DATA; escape lines that start with ".".
    const escaped = message.replace(/^\./gm, "..");
    socket.write(`${escaped}\r\n.\r\n`);
    await expect(socket, [250]);
    write(socket, "QUIT");
    try {
      await expect(socket, [221]);
    } catch {
      // some servers close without 221
    }
  } finally {
    socket.destroy();
  }
}

export function smtpConfigured(config) {
  return Boolean(config?.smtpHost && config?.smtpUser && config?.smtpPass && config?.from);
}

export { buildMessage };
