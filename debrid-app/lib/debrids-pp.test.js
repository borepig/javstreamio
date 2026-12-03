import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePikpakPlay, lookupDebridCache, pikpakTokenProblem, rdShouldServeCachingClip } from "./debrids.js";

// infoHash from the live probe: two COMPLETED tasks shared this hash.
const HASH = "a5a89220191128a549c76eadddc4726a63164d1b";
const KEY = "pikpak-test-key";
const PP = "https://api-drive.mypikpak.com";
const FOLDER_FILES = {
  files: [{ id: 42, name: "movie.mp4", size: 5_000_000 }],
};
const FILE_DETAIL = {
  phase: "PHASE_TYPE_COMPLETE",
  medias: [{ link: { url: "http://cdn.pikpak.example/video.mp4" }}],
};

function magnetUrl(hash) {
  return `magnet:?xt=urn:btih:${hash}`;
}

function tasksBody(tasks) {
  return { tasks };
}

// Route fetch by URL prefix, most-specific first.
function mockFetch(routes) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => {
    const u = String(url);
    calls.push({ method: init.method || "GET", url: u, body: init.body || null });
    for (const route of routes) {
      if (u.startsWith(route.url)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers(),
          text: () => Promise.resolve(JSON.stringify(route.body)),
        });
      }
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: () => Promise.resolve(JSON.stringify({ error: { code: "NOT_FOUND" }})),
    });
  };
  return {
    calls,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

test("re-opened video resolves by task id without adding a new download", async () => {
  const tasks = [
    {
      id: "t-err",
      phase: "PHASE_TYPE_ERROR",
      file_id: "FID-ERR",
      params: { url: magnetUrl(HASH) },
    },
    {
      id: "t-done",
      phase: "PHASE_TYPE_COMPLETE",
      file_id: "FID-DONE",
      params: { url: magnetUrl(HASH) },
    },
  ];
  const { calls, restore } = mockFetch([
    { url: `${PP}/drive/v1/tasks`, body: tasksBody(tasks) },
    { url: `${PP}/drive/v1/files/`, body: FILE_DETAIL },
    { url: `${PP}/drive/v1/files?parent_id`, body: FOLDER_FILES },
  ]);
  const res = await resolvePikpakPlay(KEY, { torrentId: "t-done", infoHash: HASH });
  restore();
  assert.equal(res.success, true);
  assert.equal(res.url, "https://cdn.pikpak.example/video.mp4");
  assert.equal(res.cached, true);
  // The fix: no POST to /drive/v1/files (no duplicate offline download).
  const posts = calls.filter((c) => c.method === "POST");
  assert.equal(posts.length, 0);
});

test("hash-only lookup prefers the COMPLETED task over an errored duplicate", async () => {
  const tasks = [
    {
      id: "t-err",
      phase: "PHASE_TYPE_ERROR",
      file_id: "FID-ERR",
      params: { url: magnetUrl(HASH) },
    },
    {
      id: "t-done",
      phase: "PHASE_TYPE_COMPLETE",
      file_id: "FID-DONE",
      params: { url: magnetUrl(HASH) },
    },
  ];
  const { calls, restore } = mockFetch([
    { url: `${PP}/drive/v1/tasks`, body: tasksBody(tasks) },
    { url: `${PP}/drive/v1/files/`, body: FILE_DETAIL },
    { url: `${PP}/drive/v1/files?parent_id`, body: FOLDER_FILES },
  ]);
  const res = await resolvePikpakPlay(KEY, { infoHash: HASH });
  restore();
  // Picked the completed task's folder, not the errored duplicate.
  const listCalls = calls.filter((c) => c.url.includes("parent_id=FID-DONE"));
  assert.equal(listCalls.length, 1);
  assert.equal(res.success, true);
  assert.equal(res.cached, true);
});

test("when no task matches the hash, one new offline task is added", async () => {
  const tasks = [
    {
      id: "t-other",
      phase: "PHASE_TYPE_COMPLETE",
      file_id: "FID-OTHER",
      params: { url: magnetUrl("ffffffffffffffffffffffffffffffffffffffff") },
    },
  ];
  const { calls, restore } = mockFetch([
    { url: `${PP}/drive/v1/tasks`, body: tasksBody(tasks) },
    { url: `${PP}/drive/v1/files/`, body: FILE_DETAIL },
    { url: `${PP}/drive/v1/files?parent_id`, body: FOLDER_FILES },
    {
      url: `${PP}/drive/v1/files`,
      method: "POST",
      body: { task: { id: "t-new", file_id: "FID-NEW", phase: "PHASE_TYPE_RUNNING" } },
    },
  ]);
  const res = await resolvePikpakPlay(KEY, { infoHash: HASH });
  restore();
  const posts = calls.filter((c) => c.method === "POST");
  assert.equal(posts.length, 1);
  assert.ok(posts[0].url.startsWith(`${PP}/drive/v1/files`));
  const listCalls = calls.filter((c) => c.url.includes("parent_id=FID-NEW"));
  assert.equal(listCalls.length, 1);
  assert.equal(res.success, true);
  assert.equal(res.url, "https://cdn.pikpak.example/video.mp4");
});

test("in-flight task is polled to completion, not re-downloaded on re-open", async () => {
  const inFlight = [
    {
      id: "t-prog",
      phase: "PHASE_TYPE_RUNNING",
      file_id: "",
      params: { url: magnetUrl(HASH) },
    },
  ];
  const completed = [
    {
      id: "t-prog",
      phase: "PHASE_TYPE_COMPLETE",
      file_id: "FID-NEW",
      params: { url: magnetUrl(HASH) },
    },
  ];
  // Stateful: the first /drive/v1/tasks call reports the task in-flight (no
  // file_id yet); later calls report it COMPLETED with a file_id. This is the
  // scenario where a second open lands while the first download is still
  // running — it must poll the single task, not add a duplicate.
  let tasksCall = 0;
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => {
    const u = String(url);
    calls.push({ method: init.method || "GET", url: u, body: init.body || null });
    if (u.startsWith(`${PP}/drive/v1/tasks`)) {
      const body = tasksCall === 0 ? tasksBody(inFlight) : tasksBody(completed);
      tasksCall++;
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: () => Promise.resolve(JSON.stringify(body)),
      });
    }
    if (u.startsWith(`${PP}/drive/v1/files/`)) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: () => Promise.resolve(JSON.stringify(FILE_DETAIL)),
      });
    }
    if (u.includes("parent_id")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: () => Promise.resolve(JSON.stringify(FOLDER_FILES)),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: () => Promise.resolve(JSON.stringify({ error: { code: "NOT_FOUND" }})),
    });
  };
  const res = await resolvePikpakPlay(KEY, { infoHash: HASH });
  globalThis.fetch = original;
  assert.equal(res.success, true);
  assert.equal(res.url, "https://cdn.pikpak.example/video.mp4");
  assert.equal(res.cached, true);
  // The in-flight task was reused and polled to completion — no new offline
  // download was added on the re-open.
  const posts = calls.filter((c) => c.method === "POST");
  assert.equal(posts.length, 0);
  const listCalls = calls.filter((c) => c.url.includes("parent_id=FID-NEW"));
  assert.equal(listCalls.length, 1);
});

test("live API shape: params.url object { url } still matches — no duplicate task added", async () => {
  const tasks = [
    {
      id: "t-done",
      phase: "PHASE_TYPE_COMPLETE",
      file_id: "FID-DONE",
      params: { url: { url: magnetUrl(HASH) }, upload_type: "UPLOAD_TYPE_URL" },
    },
  ];
  const { calls, restore } = mockFetch([
    { url: `${PP}/drive/v1/tasks`, body: tasksBody(tasks) },
    { url: `${PP}/drive/v1/files/`, body: FILE_DETAIL },
    { url: `${PP}/drive/v1/files?parent_id`, body: FOLDER_FILES },
  ]);
  const res = await resolvePikpakPlay(KEY, { infoHash: HASH });
  restore();
  const posts = calls.filter((c) => c.method === "POST");
  assert.equal(posts.length, 0);
  assert.equal(res.success, true);
  assert.equal(res.cached, true);
  assert.equal(res.url, "https://cdn.pikpak.example/video.mp4");
});

test("lookupDebridCache(pikpak) matches object-shaped params.url", async () => {
  const tasks = [
    {
      id: "t-done",
      phase: "PHASE_TYPE_COMPLETE",
      file_id: "FID-DONE",
      params: { url: { url: magnetUrl(HASH) } },
    },
  ];
  const { restore } = mockFetch([
    { url: `${PP}/drive/v1/tasks`, body: tasksBody(tasks) },
  ]);
  const hit = await lookupDebridCache("pikpak", KEY, HASH);
  restore();
  assert.equal(hit.cached, true);
  assert.equal(hit.fileId, "FID-DONE");
  assert.equal(hit.torrentId, "t-done");
});

test("lookupDebridCache(pikpak) reports cached only when a completed task exists", async () => {
  const withComplete = [
    {
      id: "t-done",
      phase: "PHASE_TYPE_COMPLETE",
      file_id: "FID-DONE",
      params: { url: magnetUrl(HASH) },
    },
  ];
  let { calls, restore } = mockFetch([
    { url: `${PP}/drive/v1/tasks`, body: tasksBody(withComplete) },
  ]);
  const hit = await lookupDebridCache("pikpak", KEY, HASH);
  restore();
  assert.equal(hit.cached, true);
  assert.equal(hit.fileId, "FID-DONE");
  assert.equal(hit.torrentId, "t-done");

  const withError = [
    {
      id: "t-err",
      phase: "PHASE_TYPE_ERROR",
      file_id: "FID-ERR",
      params: { url: magnetUrl(HASH) },
    },
  ];
  ({ calls, restore } = mockFetch([
    { url: `${PP}/drive/v1/tasks`, body: tasksBody(withError) },
  ]));
  const miss = await lookupDebridCache("pikpak", KEY, HASH);
  restore();
  assert.equal(miss.cached, false);
  assert.equal(miss.fileId, "FID-ERR");
});

test("a rejected PikPak token is not played as the caching clip", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    headers: new Headers(),
    text: async () => JSON.stringify({ error: "unauthenticated", error_code: 16 }),
  });
  try {
    const played = await resolvePikpakPlay(KEY, { infoHash: HASH });
    assert.equal(played.authError, true);
    assert.equal(played.added, false);
    assert.equal(rdShouldServeCachingClip(played), false);
    const look = await lookupDebridCache("pikpak", KEY, HASH);
    assert.equal(look.authError, true);
  } finally {
    globalThis.fetch = original;
  }
});

test("a PikPak login token is not an access token", () => {
  const body = Buffer.from(JSON.stringify({ at_hash: "abc", sub: "user" })).toString("base64url");
  assert.ok(pikpakTokenProblem(`eyJhbGciOiJub25lIn0.${body}.sig`));
  const access = Buffer.from(JSON.stringify({ scope: "files:read" })).toString("base64url");
  assert.equal(pikpakTokenProblem(`eyJhbGciOiJub25lIn0.${access}.sig`), "");
});

test("playback prefers the medias streaming URL over web_content_link", async () => {
  const tasks = [
    {
      id: "t-done",
      phase: "PHASE_TYPE_COMPLETE",
      file_id: "FID-DONE",
      params: { url: magnetUrl(HASH) },
    },
  ];
  const { restore } = mockFetch([
    { url: `${PP}/drive/v1/tasks`, body: tasksBody(tasks) },
    {
      url: `${PP}/drive/v1/files/`,
      body: {
        phase: "PHASE_TYPE_COMPLETE",
        web_content_link: "https://dl.mypikpak.com/slow-download.bin",
        medias: [
          { media_name: "720p", height: 720, link: { url: "https://stream.mypikpak.com/720.mp4" } },
          { media_name: "Original", height: 1080, link: { url: "https://stream.mypikpak.com/original.mp4" } },
        ],
      },
    },
    { url: `${PP}/drive/v1/files?parent_id`, body: FOLDER_FILES },
  ]);
  const res = await resolvePikpakPlay(KEY, { torrentId: "t-done", infoHash: HASH });
  restore();
  assert.equal(res.success, true);
  assert.equal(res.url, "https://stream.mypikpak.com/720.mp4");
});

test("playback prefers PikPak is_default media over Original", async () => {
  const tasks = [
    {
      id: "t-done",
      phase: "PHASE_TYPE_COMPLETE",
      file_id: "FID-DONE",
      params: { url: magnetUrl(HASH) },
    },
  ];
  const { restore } = mockFetch([
    { url: `${PP}/drive/v1/tasks`, body: tasksBody(tasks) },
    {
      url: `${PP}/drive/v1/files/`,
      body: {
        phase: "PHASE_TYPE_COMPLETE",
        web_content_link: "https://dl.mypikpak.com/slow-download.bin",
        medias: [
          { media_name: "Original", height: 1080, is_default: false, link: { url: "https://dl.mypikpak.com/original.bin" } },
          { media_name: "1080P", height: 1080, is_default: true, link: { url: "https://dl.mypikpak.com/1080.bin" } },
          { media_name: "720P", height: 720, is_default: false, link: { url: "https://dl.mypikpak.com/720.bin" } },
        ],
      },
    },
    { url: `${PP}/drive/v1/files?parent_id`, body: FOLDER_FILES },
  ]);
  const res = await resolvePikpakPlay(KEY, { torrentId: "t-done", infoHash: HASH });
  restore();
  assert.equal(res.success, true);
  assert.equal(res.url, "https://dl.mypikpak.com/1080.bin");
});
