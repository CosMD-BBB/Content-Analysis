import { createSign } from "node:crypto";
import { call, chunk, num } from "../http";
import { pagePath, youtubeId } from "../post-url";
import { ConnectError, type AppCreds, type Fetch, type FormProvider, type Stats } from "../types";

/* ---------- YouTube: ใช้ API key (ยอดวิว ไลก์ คอมเมนต์ของวิดีโอสาธารณะ) ไม่ต้องผ่านการตรวจแอปของ Google ---------- */

const YT = "https://www.googleapis.com/youtube/v3";

/** แปลงสิ่งที่ผู้ใช้วาง (ลิงก์ช่อง, @handle, รหัส UC...) เป็นคำค้นของ API */
export function channelQuery(input: string): Record<string, string> | null {
  const s = input.trim();
  const id = s.match(/(UC[0-9A-Za-z_-]{22})/)?.[1];
  if (id) return { id };
  const handle = s.match(/@([0-9A-Za-z._-]{3,})/)?.[1];
  if (handle) return { forHandle: `@${handle}` };
  if (/^[0-9A-Za-z._-]{3,}$/.test(s)) return { forHandle: `@${s}` };
  return null;
}

export const youtube: FormProvider = {
  platform: "youtube", kind: "form", app: "google", needs: ["apiKey"],
  fields: [{ name: "channel", label: "ลิงก์ช่อง YouTube หรือ @ชื่อช่อง", placeholder: "https://www.youtube.com/@glowlab", help: "เปิดช่องของบริษัทใน YouTube แล้วคัดลอกลิงก์จากแถบที่อยู่" }],
  async verify(values, creds, f) {
    const q = channelQuery(values.channel ?? "");
    if (!q) throw new ConnectError("ไม่เข้าใจลิงก์ช่อง ลองวางลิงก์แบบ https://www.youtube.com/@ชื่อช่อง");
    const r = await call(f, `${YT}/channels?${new URLSearchParams({ part: "snippet,statistics", ...q, key: creds.apiKey })}`, { label: "YouTube" });
    const ch = r.items?.[0];
    if (!ch) throw new ConnectError("ไม่พบช่องนี้ ตรวจลิงก์อีกครั้ง (ช่องต้องเป็นสาธารณะ)");
    return {
      id: ch.id, name: ch.snippet?.title ?? ch.id, secret: {}, expiresAt: null,
      checks: [
        { label: "API key ใช้ได้", ok: true },
        { label: `พบช่อง ${ch.snippet?.title} (${num(ch.statistics?.subscriberCount)?.toLocaleString("en-US") ?? "–"} ผู้ติดตาม)`, ok: true },
        { label: "ยอดแชร์ไม่มีใน API สาธารณะ จะว่างไว้", ok: true },
      ],
    };
  },
  async stats(_acct, creds, posts, f) {
    const stats = new Map<string, Stats>();
    const byId = new Map<string, string[]>();
    for (const p of posts) { const id = youtubeId(p.url); if (id) byId.set(id, [...(byId.get(id) ?? []), p.ccId]); }
    for (const ids of chunk([...byId.keys()], 50)) {
      const r = await call(f, `${YT}/videos?${new URLSearchParams({ part: "statistics", id: ids.join(","), key: creds.apiKey })}`, { label: "YouTube" });
      for (const v of r.items ?? []) {
        for (const cc of byId.get(v.id) ?? []) stats.set(cc, { views: num(v.statistics?.viewCount), likes: num(v.statistics?.likeCount), comments: num(v.statistics?.commentCount), shares: null, clicks: null });
      }
    }
    return { stats };
  },
};

export async function testYoutubeKey(creds: AppCreds, f: Fetch): Promise<string> {
  await call(f, `${YT}/channels?${new URLSearchParams({ part: "id", forHandle: "@YouTube", key: creds.apiKey })}`, { label: "YouTube" });
  return "API key ใช้ได้";
}

/* ---------- เว็บไซต์: Google Analytics 4 ผ่าน Service Account (ไม่ต้องมีหน้ายืนยัน ไม่หมดอายุ) ---------- */

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

export function parseServiceAccount(json: string): ServiceAccount {
  let sa: ServiceAccount;
  try { sa = JSON.parse(json); } catch { throw new ConnectError("ไฟล์ Service Account ไม่ใช่ JSON ที่ถูกต้อง คัดลอกเนื้อหาไฟล์ .json ทั้งหมดมาวาง"); }
  if (!sa.client_email || !sa.private_key) throw new ConnectError("ไฟล์ JSON นี้ไม่ใช่กุญแจ Service Account (ไม่มี client_email / private_key)");
  return sa;
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** ขอ access token ด้วย JWT ที่เซ็นด้วยกุญแจของ Service Account */
export async function serviceAccountToken(saJson: string, scope: string, f: Fetch): Promise<string> {
  const sa = parseServiceAccount(saJson);
  const aud = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64(JSON.stringify({ iss: sa.client_email, scope, aud, iat, exp: iat + 3600 }))}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key);
  const r = await call(f, aud, { label: "Google", form: { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64(sig)}` } });
  return r.access_token;
}

const GA_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const propertyId = (s: string) => s.trim().match(/(\d{5,})/)?.[1] ?? null;
const ymd = (d: Date) => new Date(d.getTime() + 7 * 36e5).toISOString().slice(0, 10);

async function runReport(token: string, prop: string, body: unknown, f: Fetch) {
  return call(f, `https://analyticsdata.googleapis.com/v1beta/properties/${prop}:runReport`, { label: "Google Analytics", headers: { authorization: `Bearer ${token}` }, json: body });
}

export const web: FormProvider = {
  platform: "web", kind: "form", app: "google", needs: ["serviceAccount"],
  fields: [
    { name: "propertyId", label: "GA4 Property ID", placeholder: "123456789", help: "Google Analytics > ผู้ดูแลระบบ (รูปเฟือง) > รายละเอียดพร็อพเพอร์ตี้ > PROPERTY ID (ตัวเลขมุมขวาบน)" },
    { name: "siteUrl", label: "ลิงก์เว็บไซต์", placeholder: "https://www.cosmdskin.com", help: "ใช้ตรวจว่าลิงก์บทความเป็นของเว็บนี้", optional: true },
  ],
  async verify(values, creds, f) {
    const prop = propertyId(values.propertyId ?? "");
    if (!prop) throw new ConnectError("Property ID ต้องเป็นตัวเลข เช่น 123456789");
    const sa = parseServiceAccount(creds.serviceAccount);
    const token = await serviceAccountToken(creds.serviceAccount, GA_SCOPE, f);
    try {
      await runReport(token, prop, { dateRanges: [{ startDate: "7daysAgo", endDate: "today" }], metrics: [{ name: "screenPageViews" }], limit: 1 }, f);
    } catch (e) {
      if (e instanceof ConnectError && /permission|403|PERMISSION_DENIED/i.test(e.message)) {
        throw new ConnectError(`Service Account ยังไม่มีสิทธิ์ดูพร็อพเพอร์ตี้นี้ ไปที่ Google Analytics > ผู้ดูแลระบบ > การจัดการสิทธิ์เข้าถึงพร็อพเพอร์ตี้ > เพิ่มผู้ใช้ ใส่อีเมล ${sa.client_email} บทบาท “ผู้มีสิทธิ์อ่าน” แล้วลองใหม่`);
      }
      throw e;
    }
    let name = `GA4 ${prop}`;
    try {
      const p = await call(f, `https://analyticsadmin.googleapis.com/v1beta/properties/${prop}`, { label: "Google Analytics", headers: { authorization: `Bearer ${token}` } });
      if (p.displayName) name = p.displayName;
    } catch { /* ไม่ได้เปิด Admin API ก็ยังใช้งานได้ */ }
    const site = (values.siteUrl ?? "").trim();
    let siteHost = "";
    try { siteHost = site ? new URL(site.startsWith("http") ? site : `https://${site}`).hostname.replace(/^www\./, "") : ""; } catch { throw new ConnectError("ลิงก์เว็บไซต์ไม่ถูกต้อง เช่น https://www.cosmdskin.com"); }
    return {
      id: prop, name, secret: { siteHost }, expiresAt: null,
      checks: [{ label: "Service Account อ่านข้อมูล GA4 ได้", ok: true }, { label: "นับยอดวิวหน้า (Views) ของแต่ละบทความจาก path ของลิงก์", ok: true }],
    };
  },
  async stats(acct, creds, posts, f) {
    const stats = new Map<string, Stats>();
    const host = String(acct.secret.siteHost ?? "");
    const byPath = new Map<string, { cc: string; since: Date }[]>();
    for (const p of posts) {
      let h = "";
      try { h = new URL(p.url).hostname.replace(/^www\./, ""); } catch { continue; }
      if (host && h !== host) continue;
      const path = pagePath(p.url);
      if (path) byPath.set(path.replace(/\/+$/, "") || "/", [...(byPath.get(path.replace(/\/+$/, "") || "/") ?? []), { cc: p.ccId, since: p.postedAt }]);
    }
    if (!byPath.size) return { stats };
    const token = await serviceAccountToken(creds.serviceAccount, GA_SCOPE, f);
    const since = new Date(Math.min(...[...byPath.values()].flat().map((x) => x.since.getTime())));
    const values = [...byPath.keys()].flatMap((p) => (p === "/" ? ["/"] : [p, `${p}/`]));
    const totals = new Map<string, number>();
    for (const part of chunk(values, 200)) {
      const r = await runReport(token, String(acct.id), {
        dateRanges: [{ startDate: ymd(since), endDate: "today" }],
        dimensions: [{ name: "pagePath" }], metrics: [{ name: "screenPageViews" }],
        dimensionFilter: { filter: { fieldName: "pagePath", inListFilter: { values: part } } }, limit: 10000,
      }, f);
      for (const row of r.rows ?? []) {
        const key = String(row.dimensionValues?.[0]?.value ?? "").replace(/\/+$/, "") || "/";
        totals.set(key, (totals.get(key) ?? 0) + Number(row.metricValues?.[0]?.value ?? 0));
      }
    }
    for (const [path, ccs] of byPath) {
      if (!totals.has(path)) continue;
      for (const { cc } of ccs) stats.set(cc, { views: totals.get(path)!, likes: null, comments: null, shares: null, clicks: null });
    }
    return { stats };
  },
};

export async function testServiceAccount(creds: AppCreds, f: Fetch): Promise<string> {
  const sa = parseServiceAccount(creds.serviceAccount);
  await serviceAccountToken(creds.serviceAccount, GA_SCOPE, f);
  return `Service Account ใช้ได้ · เพิ่มอีเมล ${sa.client_email} เป็นผู้มีสิทธิ์อ่านใน GA4 ของแต่ละเว็บ`;
}
