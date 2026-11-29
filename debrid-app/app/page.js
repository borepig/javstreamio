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
  { name: "JAV Censored", access: "Free to browse", text: "Censored Japanese titles, newest first. The newest 15 play without a key." },
  { name: "JAV Uncensored", access: "Free to browse", text: "Uncensored Japanese titles, newest first. The newest 15 play without a key." },
  { name: "Others", access: "Free to browse", text: "FC2 and the rest of that board. The newest 15 play without a key." },
  { name: "Western", access: "Premium", text: "Studio scenes, with their covers." },
  { name: "Hentai", access: "Premium", text: "Series, with the episodes on the title page." },
  { name: "HK Cat III", access: "Premium", text: "Hong Kong Category III. One copy of each film." },
  { name: "Korea Cat III", access: "Premium", text: "Korean Category III. Covers that still load are listed first." },
  { name: "Japan Cat III", access: "Premium", text: "Japanese Category III. The forum image when it still loads, otherwise the card." },
  { name: "Japan Photo", access: "Premium", text: "Gravure jackets." },
  { name: "France Cat III", access: "Premium", text: "French Category III." },
  { name: "Cat III Others", access: "Premium", text: "Category III from the rest of the forum." },
];

const LS_SERVICE = "jsio_debrid_service";
const LS_KEY = "jsio_debrid_key";
const LS_PAID_KEY = "jsio_paid_key";
const LS_DEVICE = "jsio_device_id";

// Live home moved off Vercel (402 team fair-use block) to the user's EC2 +
// DynDNS domain. Keep this in sync with debrid-app/aws/cloudformation.yaml.
const ADDON_BASE = "https://javstremio.ddns.net";
// Buy Me a Coffee payment links (borepig). After payment, a pool key is
// issued via scripts/issue-key.mjs and emailed to the buyer.
// Buy Me a Coffee page. Preset amounts are not wired to $1.99 / $49 yet,
// so the buttons open the page rather than the old $10 extra.
const BMAC_URL = "https://buymeacoffee.com/borepig";

export default function Page() {
  const [service, setService] = useState("pikpak");
  const [key, setKey] = useState("");
  const [paidKey, setPaidKey] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [tier, setTier] = useState("lifetime");
  const [ready, setReady] = useState(false);
  const [trialMsg, setTrialMsg] = useState("");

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
          ? "This browser already has a trial. The key is in the Paid key field."
          : "Trial started. The 7-day key is in the Paid key field below.",
      );
    } catch {
      setTrialMsg("The trial could not be started.");
    }
  }

  return (
    <main className="wrap">
      <header className="head">
        <p className="eyebrow">Stremio Addon</p>
        <h1>
          {ADDON_NAME} <span className="version">{ADDON_VERSION}</span>
        </h1>
        <p className="sub">
          Pick a debrid service, paste your keys, copy the addon link into Stremio. Keys
          stay in this browser only.
        </p>
      </header>

      <section className="card">
        <p className="micro">Catalogs</p>
        <h2>A look through the library</h2>
        <video
          className="preview"
          src="/premium-preview.mp4?v=5"
          controls
          playsInline
          preload="metadata"
        />
        <p className="notice">
          Disclaimer. This is a metadata service only. We do not guarantee you can watch
          every video. What you can open depends on your debrid service. We recommend
          PikPak, then Torbox.
        </p>
      </section>

      <section className="card">
        <p className="micro">Library</p>
        <h2>The catalogs</h2>
        <div className="cat-grid">
          {CATALOGS.map((item) => (
            <article className="cat" key={item.name}>
              <p className="tag">{item.access}</p>
              <h3>{item.name}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="card tiers">
        <p className="micro">Plans</p>
        <h2>Choose your access</h2>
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
            <ul>
              <li>3 categories: JAV Censored, JAV Uncensored, Others — browse every title, play the newest 15. Older titles play a short premium notice</li>
              <li>Meta refreshed once a fortnight</li>
              <li>All debrid services + P2P / magnet fallback</li>
            </ul>
            {tier === "free" ? (
              <span className="free-note">
                No payment, no key — copy the addon link above and paste it into Stremio.
              </span>
            ) : (
              <span className="free-note">Included with the addon</span>
            )}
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
              <s>$2.99</s> $1.99 <span className="once">a month</span>
            </p>
            <ul>
              <li>7-day free trial</li>
              <li>Every catalog, not just the newest 15 titles</li>
              <li>Meta refreshed daily</li>
            </ul>
            <button type="button" className="buy trial" onClick={startTrial} disabled={!deviceId}>
              Start 7-day free trial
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
            <span className="badge">Lifetime</span>
            <h3>Lifetime</h3>
            <p className="price">
              $49 <span className="once">once</span>
            </p>
            <ul>
              <li>Key never expires</li>
              <li>Every catalog, not just the newest 15 titles</li>
              <li>Meta refreshed daily</li>
            </ul>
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
        <p className="getkey">
          After you pay, a key from our pool is issued to you by email. Paste it into the
          "Paid key" field below to unlock the full catalog.
        </p>
      </section>

      <section className="card">
        <p className="micro">Setup</p>
        <h2>Debrid service &amp; keys</h2>
        <label>
          Debrid service
          <select value={service} onChange={(e) => setService(e.target.value)}>
            {SERVICES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <span className="hint">We recommend PikPak, then Torbox. What you can open depends on your debrid service.</span>
        </label>

        <label>
          API key <span className="hint">stored in browser localStorage only</span>
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="Paste your debrid API key"
          />
        </label>

        <label>
          Paid key <span className="hint">optional — unlocks the full 41k library</span>
          <input
            type="password"
            value={paidKey}
            onChange={(e) => setPaidKey(e.target.value)}
            placeholder="Paste your trial, monthly, or lifetime key"
          />
        </label>
      </section>

      <section className="card">
        <p className="micro">Install</p>
        <h2>Stremio addon link</h2>
        <p>
          Uninstall any older copy first. Add this URL (Settings → Add-ons → Custom URL).
          Without a paid key this is the free tier: 3 categories (JAV Censored, JAV
          Uncensored, Others). You can browse every title and play the newest 15;
          anything older plays a short premium notice. A paid key unlocks playback of
          every title, including Hentai and the Cat III catalogs.
          {key &&
            ` It includes your ${SERVICES.find((item) => item.id === service)?.label || service} key, which powers one-click debrid playback. Without that key, Play is a black screen.`}
          {paidKey &&
            " Your paid key unlocks the full 41k catalog and enriched metadata."}
        </p>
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
