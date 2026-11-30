import { NextResponse } from "next/server";
import { bundledCatalog, withPublicPosters } from "../../../lib/addon-data.js";

export const dynamic = "force-dynamic";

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

function originOf(req) {
  const proto = req.headers.get("x-forwarded-proto") || "https";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "javstremio.ddns.net";
  return `${proto}://${host}`;
}

export function GET(req) {
  const origin = originOf(req);
  const catalogs = CATALOGS.map((cat) => {
    let posters = [];
    try {
      const body = withPublicPosters(bundledCatalog(cat.id, 0, 4), "catalog", origin);
      posters = (body.metas || [])
        .map((item) => item.poster)
        .filter((url) => typeof url === "string" && url.startsWith("http"))
        .slice(0, 4);
    } catch {
      posters = [];
    }
    return { ...cat, posters };
  });
  return NextResponse.json(
    { catalogs },
    { headers: { "Cache-Control": "public, max-age=600" } },
  );
}
