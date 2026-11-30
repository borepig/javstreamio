"use client";
import { useEffect, useState } from "react";
import { ADDON_NAME, ADDON_VERSION } from "../lib/version.js";

const SERVICES = [
  { id: "pikpak", label: "PikPak — recommended" },
  { id: "torbox", label: "Torbox — also recommended" },
  { id: "real-debrid", label: "Real-Debrid" },
  { id: "alldebrid", label: "AllDebrid" },
  { id: "premiumize", label: "Premiumize" },
  { id: "debrid-link", label: "Debrid-Link" },
];

const CATALOGS = [
  { id: "jav-censored", name: "JAV Censored", access: "Free" },
  { id: "jav-censored-nosub", name: "JAV Censored (No subtitle)", access: "Free" },
  { id: "jav-uncensored", name: "JAV Uncensored", access: "Free" },
  { id: "jav-uncensored-nosub", name: "JAV Uncensored (No subtitle)", access: "Free" },
  { id: "others", name: "Others", access: "Free" },
  { id: "western", name: "Western", access: "Premium" },
  { id: "hentai", name: "Hentai", access: "Premium" },
  { id: "hongkong", name: "HK Cat III", access: "Premium" },
  { id: "korea", name: "Korea Cat III", access: "Premium" },
  { id: "japan", name: "Japan Cat III", access: "Premium" },
  { id: "japan-photo", name: "Japan Photo", access: "Premium" },
  { id: "france", name: "France Cat III", access: "Premium" },
  { id: "cat3-others", name: "Cat III Others", access: "Premium" },
];

const LS_SERVICE = "jsio_debrid_service";
const LS_KEY = "jsio_debrid_key";
const LS_PAID_KEY = "jsio_paid_key";
const LS_DEVICE = "jsio_device_id";

// Live home moved off Vercel (402 team fair-use block) to the user's EC2 +
// DynDNS domain. Keep this in sync with debrid-app/aws/cloudformation.yaml.
const ADDON_BASE = "https://javstremio.ddns.net";
// Buy Me a Coffee page. Preset amounts are not wired to $1.99 / $49 yet,
// so the buttons open the page rather than a fixed extra.
const BMAC_URL = "https://buymeacoffee.com/javstremio";
const SPECIAL_END = Date.parse("2026-12-24T23:59:59+11:00");

function pad(n) {
  return String(n).padStart(2, "0");
}

function Countdown() {
  const [now, setNow] = useState(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (now == null) return <div className="clock" aria-hidden="true" />;
  const left = Math.max(0, SPECIAL_END - now);
  const total = Math.floor(left / 1000);
  const parts = [
    ["Days", Math.floor(total / 86400)],
    ["Hours", Math.floor((total % 86400) / 3600)],
    ["Min", Math.floor((total % 3600) / 60)],
    ["Sec", total % 60],
  ];
  if (left === 0) return <p className="clock-done">Ended</p>;
  return (
    <div className="clock" aria-label="Time left until 24 Dec">
      {parts.map(([label, value]) => (
        <div className="unit" key={label}>
          <b key={value}>{label === "Days" ? value : pad(value)}</b>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

const INCLUDES = {
  free: [
    "JAV Censored, JAV Uncensored, no-subtitle catalogs, Others",
    "Browse every title",
    "Play the newest 15",
    "Older titles play a premium notice",
  ],
  monthly: [
    "All 13 catalogs",
    "Play every title",
    "Metadata refreshed daily",
    "7-day free trial",
  ],
  lifetime: [
    "All 13 catalogs",
    "Play every title",
    "Metadata refreshed daily",
    "Key never expires",
  ],
};

export default function Page() {
  const [service, setService] = useState("pikpak");
  const [key, setKey] = useState("");
  const [paidKey, setPaidKey] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [tier, setTier] = useState("lifetime");
  const [ready, setReady] = useState(false);
  const [trialMsg, setTrialMsg] = useState("");
  const [covers, setCovers] = useState({});
  const [pikpakEmail, setPikpakEmail] = useState("");
  const [pikpakPass, setPikpakPass] = useState("");
  const [pikpakMsg, setPikpakMsg] = useState("");

  useEffect(() => {
    const s = localStorage.getItem(LS_SERVICE);
    const k = localStorage.getItem(LS_KEY);
    const pk = localStorage.getItem(LS_PAID_KEY);
    if (s && SERVICES.some((item) => item.id === s)) setService(s);
    if (k) setKey(k);
    if (pk) setPaidKey(pk);
    let id = localStorage.getItem(LS_DEVICE);
    if (!id) {
      id = "dev-" + Math.random().toString(36).slice(2, 12);
      localStorage.setItem(LS_DEVICE, id);
    }
    setDeviceId(id);
    setReady(true);
    fetch("/api/covers")
      .then((res) => res.json())
      .then((data) => {
        const next = {};
        for (const item of data.catalogs || []) next[item.id] = item.posters || [];
        setCovers(next);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(LS_SERVICE, service);
    localStorage.setItem(LS_KEY, key);
    localStorage.setItem(LS_PAID_KEY, paidKey);
  }, [ready, service, key, paidKey]);

  // Stremio requires the custom addon URL to end with /manifest.json (stremio-core
  // http_transport.rs: resource() rejects URLs that don't end with /manifest.json).
  // Free tier: bare manifest.json — newest 15 per category, all debrid services
  // + P2P. Paid tier: ?service=&token=&key=&device= unlocks the full 41k
  // catalog/meta and one-click playback.
  const params = [];
  if (service) params.push(`service=${service}`);
  if (key) params.push(`token=${encodeURIComponent(key)}`);
  if (paidKey) params.push(`key=${encodeURIComponent(paidKey)}`);
  if (deviceId) params.push(`device=${deviceId}`);
  const query = params.length ? `?${params.join("&")}` : "";
  const addonUrl = `${ADDON_BASE}/manifest.json${query}`;
  const stremioUrl = `stremio://${ADDON_BASE.replace(/^https:\/\//, "")}/manifest.json${query}`;
  const webInstall = `https://web.stremio.com/#/addons?addon=${encodeURIComponent(addonUrl)}`;

  function chooseService(id) {
    setService(id);
    setPikpakMsg("");
    if (id === "pikpak" && key && !key.startsWith("ppref.")) setKey("");
    if (id !== "pikpak" && key.startsWith("ppref.")) setKey("");
  }

  async function signInPikpak(event) {
    event.preventDefault();
    setPikpakMsg("Signing in…");
    try {
      const res = await fetch("/api/pikpak/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: pikpakEmail, password: pikpakPass }),
      });
      const data = await res.json();
      if (!res.ok || !data.refreshToken) {
        setPikpakMsg(data.error || "Login failed");
        return;
      }
      setKey("ppref." + data.refreshToken);
      setPikpakPass("");
      setPikpakMsg("Signed in");
    } catch {
      setPikpakMsg("Login failed");
    }
  }

  async function copyAddon() {
    if (!addonUrl) return;
    await navigator.clipboard.writeText(addonUrl);
  }

  async function startTrial(event) {
    event.preventDefault();
    event.stopPropagation();
    setTier("monthly");
    setTrialMsg("Starting your 7-day trial…");
    try {
      const res = await fetch("/api/trial", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device: deviceId }),
      });
      const data = await res.json();
      if (!res.ok || !data.key) {
        setTrialMsg(data.error || "The trial could not be started.");
        return;
      }
      setPaidKey(data.key);
      setTrialMsg(
        data.reused
          ? "Trial already on this browser."
          : "Trial started.",
      );
    } catch {
      setTrialMsg("The trial could not be started.");
    }
  }

  return (
    <main className="wrap">
      <header className="head">
        <h1>
          {ADDON_NAME} <span className="version">{ADDON_VERSION}</span>
        </h1>
      </header>

      <video
        className="preview"
        src="/premium-preview.mp4?v=5"
        preload="metadata"
        muted
        loop
        playsInline
        controls
      />

      <section className="cat-grid">
        {CATALOGS.map((item) => {
          const posters = covers[item.id] || [];
          return (
            <article className="cat" key={item.id}>
              <div className={posters.length > 1 ? "mosaic" : "mosaic single"}>
                {posters.length ? (
                  posters.map((src) => (
                    <img key={src} src={src} alt="" onError={(e) => e.currentTarget.remove()} />
                  ))
                ) : (
                  <span className="poster-wait" />
                )}
              </div>
              <p className="cat-name">
                {item.name}
                <span>{item.access}</span>
              </p>
            </article>
          );
        })}
      </section>

      <section className="tiers">
        <div className="tier-grid">
          <div
            className={tier === "free" ? "tier active" : "tier dimmed"}
            role="button"
            tabIndex={0}
            onClick={() => setTier("free")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") setTier("free");
            }}
          >
            <h3>Free</h3>
            <p className="price">$0</p>
          </div>
          <div
            className={tier === "monthly" ? "tier active" : "tier dimmed"}
            role="button"
            tabIndex={0}
            onClick={() => setTier("monthly")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") setTier("monthly");
            }}
          >
            <span className="badge">Special</span>
            <h3>Monthly</h3>
            <p className="price">
              <s>$2.99</s> $1.99
            </p>
            <button type="button" className="buy trial" onClick={startTrial} disabled={!deviceId}>
              7 days free
            </button>
            {trialMsg ? <span className="free-note">{trialMsg}</span> : null}
            <a
              className="buy"
              href={BMAC_URL}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
            >
              Buy Me a Coffee
            </a>
          </div>
          <div
            className={tier === "lifetime" ? "tier best active" : "tier best dimmed"}
            role="button"
            tabIndex={0}
            onClick={() => setTier("lifetime")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") setTier("lifetime");
            }}
          >
            <span className="badge">Until 24 Dec</span>
            <h3>Lifetime</h3>
            <p className="price">
              <s>$99</s> $49
            </p>
            <Countdown />
            <a
              className="buy"
              href={BMAC_URL}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
            >
              Buy Me a Coffee
            </a>
          </div>
        </div>
        <div className="includes">
          <p>{tier === "free" ? "Free" : "Premium"}</p>
          <ul>
            {INCLUDES[tier].map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="card">
        <label>
          Debrid service
          <select value={service} onChange={(e) => chooseService(e.target.value)}>
            {SERVICES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </label>

        {service === "pikpak" ? (
          <>
            <label>
              PikPak email
              <input
                value={pikpakEmail}
                onChange={(e) => setPikpakEmail(e.target.value)}
                autoComplete="username"
                placeholder="Email"
              />
            </label>
            <label>
              PikPak password
              <input
                type="password"
                value={pikpakPass}
                onChange={(e) => setPikpakPass(e.target.value)}
                autoComplete="current-password"
                placeholder="Password"
              />
            </label>
            <button type="button" onClick={signInPikpak} disabled={!pikpakEmail || !pikpakPass}>
              Sign in
            </button>
            {pikpakMsg || key.startsWith("ppref.") ? (
              <span className="free-note">{pikpakMsg || "Signed in"}</span>
            ) : null}
          </>
        ) : (
          <label>
            API key
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Paste your debrid API key"
            />
          </label>
        )}

        <label>
          Paid key
          <input
            type="password"
            value={paidKey}
            onChange={(e) => setPaidKey(e.target.value)}
            placeholder="Paste your trial, monthly, or lifetime key"
          />
        </label>
      </section>

      <section className="card">
        <code className="url">{addonUrl}</code>
        <div className="row">
          <a className="install" href={stremioUrl}>Open in Stremio</a>
          <a className="secondary" href={webInstall}>Install on Stremio Web</a>
          <button className="secondary" onClick={copyAddon}>Copy link</button>
        </div>
      </section>

      <p className="disclaimer">
        Disclaimer. This is a metadata service only. We do not guarantee you can watch
        every video. What you can open depends on your debrid service.
      </p>
    </main>
  );
}
