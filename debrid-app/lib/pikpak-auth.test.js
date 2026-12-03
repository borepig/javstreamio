import { test } from "node:test";
import assert from "node:assert/strict";
import { pikpakHeaders, pikpakLogin, pikpakRefreshCredential } from "./pikpak-auth.js";

function jsonResponse(body, status = 200) {
  return {
    ok: status < 400,
    status,
    json: async () => body,
  };
}

test("login exchanges email and password for a refresh token and does not keep the password", async () => {
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url: String(url), keys: Object.keys(body).sort(), password: body.password });
    if (String(url).includes("captcha/init")) return jsonResponse({ captcha_token: "cap" });
    if (String(url).includes("/signin")) return jsonResponse({ access_token: "access", refresh_token: "refresh", sub: "user", expires_in: 3600 });
    return jsonResponse({ error: "unexpected" }, 500);
  };
  try {
    const out = await pikpakLogin("person@example.com", "secret-pass");
    assert.deepEqual(out, { refreshToken: "refresh" });
    assert.equal(pikpakRefreshCredential(out.refreshToken), "ppref.refresh");
    const signin = seen.find((call) => call.url.includes("/signin"));
    assert.equal(signin.password, "secret-pass");
    assert.equal(Object.hasOwn(out, "password"), false);
  } finally {
    globalThis.fetch = original;
  }
});

test("a saved PikPak login refreshes to an access token", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("/auth/token")) {
      assert.equal(init.headers["User-Agent"], "");
      return jsonResponse({ access_token: "fresh-access", refresh_token: "refresh", sub: "user", expires_in: 3600 });
    }
    if (String(url).includes("captcha/init")) return jsonResponse({ captcha_token: "cap" });
    return jsonResponse({ error: "unexpected" }, 500);
  };
  try {
    const auth = await pikpakHeaders("ppref.other-refresh");
    assert.equal(auth.headers.Authorization, "Bearer fresh-access");
    assert.equal(auth.headers["X-Captcha-Token"], "cap");
    assert.ok(auth.headers["X-Device-Id"]);
  } finally {
    globalThis.fetch = original;
  }
});

test("an ordinary api key is sent as-is", async () => {
  const auth = await pikpakHeaders("pikpak-test-key");
  assert.equal(auth.headers.Authorization, "Bearer pikpak-test-key");
  assert.equal(auth.headers["X-Captcha-Token"], undefined);
});

test("parallel header builds share one refresh so the token is not rotated twice", async () => {
  let refreshCalls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/token")) {
      refreshCalls += 1;
      await new Promise((r) => setTimeout(r, 40));
      return jsonResponse({
        access_token: "shared-access",
        refresh_token: "rotated-once",
        sub: "user",
        expires_in: 3600,
      });
    }
    if (String(url).includes("captcha/init")) return jsonResponse({ captcha_token: "cap" });
    return jsonResponse({ error: "unexpected" }, 500);
  };
  try {
    const cred = "ppref.singleflight-refresh";
    const [a, b, c] = await Promise.all([
      pikpakHeaders(cred, "GET:/drive/v1/tasks"),
      pikpakHeaders(cred, "GET:/drive/v1/files"),
      pikpakHeaders(cred, "GET:/drive/v1/files/x"),
    ]);
    assert.equal(refreshCalls, 1);
    assert.equal(a.headers.Authorization, "Bearer shared-access");
    assert.equal(b.headers.Authorization, "Bearer shared-access");
    assert.equal(c.headers.Authorization, "Bearer shared-access");
  } finally {
    globalThis.fetch = original;
  }
});
