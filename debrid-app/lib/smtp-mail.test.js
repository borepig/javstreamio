import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { buildMessage, sendSmtpMail, smtpConfigured } from "./smtp-mail.js";

test("smtpConfigured needs host, user, pass, and from", () => {
  assert.equal(smtpConfigured({}), false);
  assert.equal(
    smtpConfigured({ smtpHost: "smtp.gmail.com", smtpUser: "a@b.c", smtpPass: "x", from: "a@b.c" }),
    true,
  );
});

test("buildMessage is plain text with CRLF lines", () => {
  const msg = buildMessage({ from: "a@b.c", to: "d@e.f", subject: "hi", text: "line1\nline2" });
  assert.match(msg, /^From: a@b\.c\r\n/);
  assert.match(msg, /\r\nTo: d@e\.f\r\n/);
  assert.match(msg, /\r\nSubject: hi\r\n/);
  assert.match(msg, /\r\n\r\nline1\r\nline2\r\n/);
});

test("sendSmtpMail talks AUTH LOGIN over a local fake server", async () => {
  const sessions = [];
  const server = net.createServer((socket) => {
    const lines = [];
    sessions.push(lines);
    let stage = "banner";
    socket.write("220 test.local ESMTP\r\n");
    let buf = "";
    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      while (buf.includes("\r\n")) {
        const i = buf.indexOf("\r\n");
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        lines.push(line);
        if (stage === "banner" && line.startsWith("EHLO")) {
          socket.write("250-test.local\r\n250 AUTH LOGIN\r\n");
          stage = "auth";
        } else if (line === "AUTH LOGIN") {
          socket.write("334 VXNlcm5hbWU6\r\n");
        } else if (stage === "auth" && line === Buffer.from("user@example.com").toString("base64")) {
          socket.write("334 UGFzc3dvcmQ6\r\n");
        } else if (line === Buffer.from("app-pass").toString("base64")) {
          socket.write("235 2.7.0 Accepted\r\n");
          stage = "mail";
        } else if (line.startsWith("MAIL FROM:")) {
          socket.write("250 2.1.0 Ok\r\n");
        } else if (line.startsWith("RCPT TO:")) {
          socket.write("250 2.1.5 Ok\r\n");
        } else if (line === "DATA") {
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
          stage = "data";
        } else if (stage === "data" && line === ".") {
          socket.write("250 2.0.0 Queued\r\n");
          stage = "quit";
        } else if (line === "QUIT") {
          socket.write("221 Bye\r\n");
          socket.end();
        } else if (stage === "data") {
          // message body lines, ignore
        } else if (line.startsWith("EHLO") || line.startsWith("STARTTLS")) {
          // STARTTLS is not offered by this fake; port 587 path upgrades only
          // when the real server answers 220 to STARTTLS. Force secure=true.
          socket.write("250 OK\r\n");
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await sendSmtpMail({
      host: "127.0.0.1",
      port,
      user: "user@example.com",
      pass: "app-pass",
      from: "user@example.com",
      to: "buyer@example.com",
      subject: "Your JAV Stremio key",
      text: "Your monthly key is javpro-test",
      secure: true, // skip STARTTLS against the plain fake
    });
    const flat = sessions.flat();
    assert.ok(flat.some((l) => l.startsWith("MAIL FROM:<user@example.com>")));
    assert.ok(flat.some((l) => l.startsWith("RCPT TO:<buyer@example.com>")));
    assert.ok(flat.some((l) => l.includes("Your monthly key is javpro-test")));
  } finally {
    server.close();
  }
});
