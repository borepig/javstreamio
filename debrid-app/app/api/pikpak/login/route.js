import { NextResponse } from "next/server";
import { pikpakLogin } from "../../../../lib/pikpak-auth.js";

export const dynamic = "force-dynamic";

export async function POST(req) {
  let body = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  if (!username || !password) {
    return NextResponse.json({ error: "Enter your PikPak email and password." }, { status: 400 });
  }
  try {
    const session = await pikpakLogin(username, password);
    return NextResponse.json({ ok: true, refreshToken: session.refreshToken });
  } catch (e) {
    return NextResponse.json({ error: e.message || "PikPak login failed" }, { status: 401 });
  }
}
