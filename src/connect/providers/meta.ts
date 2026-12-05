import { call, num } from "../http";
import { facebookIds, instagramShortcode, normalizeUrl } from "../post-url";
import { ConnectError, emptyStats, type Account, type AppCreds, type Check, type Fetch, type OAuthProvider, type PostRef, type Stats } from "../types";

/** เวอร์ชัน Graph API (v26.0 ออก ก.ค. 2026) เปลี่ยนได้ด้วย META_GRAPH_VERSION */
export const graphVersion = () => process.env.META_GRAPH_VERSION || "v26.0";
const G = () => `https://graph.facebook.com/${graphVersion()}`;

const FB_SCOPES = ["pages_show_list", "pages_read_engagement", "read_insights", "pages_manage_posts", "business_management"];
const IG_SCOPES = [...FB_SCOPES, "instagram_basic", "instagram_manage_insights", "instagram_content_publish"];

type Page = { id: string; name: string; access_token?: string; tasks?: string[]; instagram_business_account?: { id: string; username?: string; name?: string } };

function authorizeUrl(scopes: string[]) {
  return ({ creds, redirectUri, state }: { creds: AppCreds; redirectUri: string; state: string }) => {
    const q = new URLSearchParams({ client_id: creds.appId, redirect_uri: redirectUri, state, response_type: "code" });
    // แอปที่สร้างแบบ Facebook Login for Business ใช้ config_id แทนรายการสิทธิ์
    if (creds.configId) q.set("config_id", creds.configId);
    else q.set("scope", scopes.join(","));
    return `https://www.facebook.com/${graphVersion()}/dialog/oauth?${q}`;
  };
}

/** รหัส → โทเค็นผู้ใช้อายุยาว → รายการเพจพร้อมโทเค็นเพจ (โทเค็นเพจที่ได้จากโทเค็นอายุยาวไม่หมดอายุเอง) */
async function login(creds: AppCreds, code: string, redirectUri: string, f: Fetch) {
  const short = await call(f, `${G()}/oauth/access_token?${new URLSearchParams({ client_id: creds.appId, client_secret: creds.appSecret, redirect_uri: redirectUri, code })}`, { label: "Facebook" });
  const long = await call(f, `${G()}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: creds.appId, client_secret: creds.appSecret, fb_exchange_token: short.access_token })}`, { label: "Facebook" });
  const userToken: string = long.access_token;
  const perms = await call<{ data: { permission: string; status: string }[] }>(f, `${G()}/me/permissions?access_token=${encodeURIComponent(userToken)}`, { label: "Facebook" });
  const granted = new Set(perms.data.filter((p) => p.status === "granted").map((p) => p.permission));
  const pages: Page[] = [];
  let next: string | undefined = `${G()}/me/accounts?${new URLSearchParams({ fields: "id,name,access_token,tasks,instagram_business_account{id,username,name}", limit: "100", access_token: userToken })}`;
  for (let i = 0; next && i < 10; i++) {
    const r: { data: Page[]; paging?: { next?: string } } = await call(f, next, { label: "Facebook" });
    pages.push(...r.data);
    next = r.paging?.next;
  }
  return { userToken, granted, pages };
}

/** วันที่ Meta จะตัดสิทธิ์อ่านข้อมูล (ต้องกดเชื่อมต่อใหม่ก่อนวันนั้น) */
async function dataAccessExpiry(creds: AppCreds, token: string, f: Fetch): Promise<Date | null> {
  try {
    const r = await call(f, `${G()}/debug_token?${new URLSearchParams({ input_token: token, access_token: `${creds.appId}|${creds.appSecret}` })}`, { label: "Facebook" });
    const t = r.data?.data_access_expires_at || r.data?.expires_at;
    return t ? new Date(t * 1000) : null;
  } catch { return null; }
}

const permCheck = (granted: Set<string>, p: string, label: string, hint: string): Check => ({ label, ok: granted.has(p), hint: granted.has(p) ? undefined : hint });
const REAUTH = "กดเชื่อมต่อใหม่ แล้วในหน้าต่าง Facebook กด “แก้ไขการตั้งค่า” และอนุญาตทุกข้อ";

/* ---------- Facebook Page ---------- */

async function pagePosts(pageId: string, token: string, since: Date, f: Fetch) {
  const out: { id: string; permalink_url?: string }[] = [];
  let next: string | undefined = `${G()}/${pageId}/published_posts?${new URLSearchParams({ fields: "id,permalink_url,created_time", since: String(Math.floor(since.getTime() / 1000)), limit: "100", access_token: token })}`;
  for (let i = 0; next && i < 20; i++) {
    const r: { data: { id: string; permalink_url?: string }[]; paging?: { next?: string } } = await call(f, next, { label: "Facebook" });
    out.push(...r.data);
    next = r.paging?.next;
  }
  return out;
}

/** จับคู่ลิงก์ที่ทีมวางกับโพสต์ของเพจ: ลิงก์ตรงกัน หรือมีรหัสโพสต์/วิดีโอเดียวกัน */
export function matchFacebookPost(url: string, posts: { id: string; permalink_url?: string }[]): string | null {
  const norm = normalizeUrl(url), ids = facebookIds(url);
  for (const p of posts) {
    if (p.permalink_url && normalizeUrl(p.permalink_url) === norm) return p.id;
    const tail = p.id.split("_").pop()!;
    if (ids.includes(tail) || ids.includes(p.id)) return p.id;
    if (p.permalink_url && ids.some((x) => x.length > 8 && p.permalink_url!.includes(x))) return p.id;
  }
  // ลิงก์ Reels / วิดีโอ ใช้รหัสวิดีโอได้โดยตรง
  return /\/(reel|videos|watch)\b/.test(url) && ids[0] && /^\d+$/.test(ids[0]) ? ids[0] : null;
}

async function insight(objectId: string, metric: string, token: string, f: Fetch): Promise<number | null> {
  try {
    const r = await call(f, `${G()}/${objectId}/insights?${new URLSearchParams({ metric, access_token: token })}`, { label: "Facebook" });
    const v = r.data?.[0]?.values?.[0]?.value;
    return typeof v === "object" && v ? num(Object.values(v).reduce((a: number, b) => a + Number(b), 0)) : num(v);
  } catch (e) {
    if (e instanceof ConnectError && e.auth) throw e;
    return null; // ตัวชี้วัดบางตัวไม่มีในโพสต์บางประเภท
  }
}

async function facebookStats(acct: { id: string; secret: Record<string, unknown> }, _c: AppCreds, posts: PostRef[], f: Fetch) {
  const token = String(acct.secret.pageToken);
  const stats = new Map<string, Stats>();
  if (!posts.length) return { stats };
  const since = new Date(Math.min(...posts.map((p) => p.postedAt.getTime())) - 3 * 864e5);
  const list = await pagePosts(acct.id, token, since, f);
  for (const p of posts) {
    const id = matchFacebookPost(p.url, list);
    if (!id) continue;
    const s = emptyStats();
    try {
      const o = await call(f, `${G()}/${id}?${new URLSearchParams({ fields: "shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)", access_token: token })}`, { label: "Facebook" });
      s.likes = num(o.reactions?.summary?.total_count);
      s.comments = num(o.comments?.summary?.total_count);
      s.shares = num(o.shares?.count ?? 0);
    } catch (e) {
      if (e instanceof ConnectError && e.auth) throw e;
    }
    // post_impressions ถูกยกเลิกแล้ว ใช้ post_media_view (ยอดดู) แทน
    s.views = await insight(id, "post_media_view", token, f);
    s.clicks = await insight(id, "post_clicks", token, f);
    stats.set(p.ccId, s);
  }
  return { stats };
}

export const facebook: OAuthProvider = {
  platform: "facebook", kind: "oauth", app: "meta", needs: ["appId", "appSecret"], pkce: false,
  authorizeUrl: authorizeUrl(FB_SCOPES),
  async exchange({ creds, code, redirectUri }, f) {
    const { granted, pages } = await login(creds, code, redirectUri, f);
    if (!pages.length) throw new ConnectError("ไม่พบเพจที่บัญชีนี้เป็นแอดมิน หรือตอนอนุญาตไม่ได้ติ๊กเลือกเพจ " + REAUTH);
    const out: Account[] = [];
    for (const p of pages) {
      if (!p.access_token) continue;
      out.push({
        id: p.id, name: p.name, secret: { pageToken: p.access_token },
        expiresAt: await dataAccessExpiry(creds, p.access_token, f),
        checks: [
          permCheck(granted, "pages_read_engagement", "อ่านโพสต์และยอดรีแอค/คอมเมนต์ของเพจ", REAUTH),
          permCheck(granted, "read_insights", "อ่านยอดดูและคลิก (Insights)", REAUTH),
          permCheck(granted, "pages_manage_posts", "โพสต์ลงเพจ (ใช้ตอนเปิดโพสต์อัตโนมัติ)", REAUTH),
          { label: "บัญชีนี้มีสิทธิ์ดูสถิติของเพจ", ok: !p.tasks || p.tasks.includes("ANALYZE"), hint: "ให้แอดมินเพจเพิ่มสิทธิ์ “ดูข้อมูลเชิงลึก” ให้บัญชีนี้ในการตั้งค่าเพจ" },
        ],
      });
    }
    return out;
  },
  stats: facebookStats,
};

/* ---------- Instagram (ผ่านเพจ Facebook ที่ผูกไว้) ---------- */

async function igMedia(igId: string, token: string, since: Date, f: Fetch) {
  const out: { id: string; permalink?: string; timestamp?: string; like_count?: number; comments_count?: number }[] = [];
  let next: string | undefined = `${G()}/${igId}/media?${new URLSearchParams({ fields: "id,permalink,timestamp,like_count,comments_count", limit: "50", access_token: token })}`;
  for (let i = 0; next && i < 20; i++) {
    const r: { data: typeof out; paging?: { next?: string } } = await call(f, next, { label: "Instagram" });
    out.push(...r.data);
    const last = r.data[r.data.length - 1]?.timestamp;
    if (last && new Date(last) < since) break;
    next = r.paging?.next;
  }
  return out;
}

async function instagramStats(acct: { id: string; secret: Record<string, unknown> }, _c: AppCreds, posts: PostRef[], f: Fetch) {
  const token = String(acct.secret.pageToken);
  const stats = new Map<string, Stats>();
  if (!posts.length) return { stats };
  const since = new Date(Math.min(...posts.map((p) => p.postedAt.getTime())) - 3 * 864e5);
  const media = await igMedia(acct.id, token, since, f);
  for (const p of posts) {
    const code = instagramShortcode(p.url);
    const m = code ? media.find((x) => x.permalink && instagramShortcode(x.permalink) === code) : undefined;
    if (!m) continue;
    const s = emptyStats();
    s.likes = num(m.like_count);
    s.comments = num(m.comments_count);
    s.views = await insight(m.id, "views", token, f);
    s.shares = await insight(m.id, "shares", token, f);
    stats.set(p.ccId, s);
  }
  return { stats };
}

export const instagram: OAuthProvider = {
  platform: "instagram", kind: "oauth", app: "meta", needs: ["appId", "appSecret"], pkce: false,
  authorizeUrl: authorizeUrl(IG_SCOPES),
  async exchange({ creds, code, redirectUri }, f) {
    const { granted, pages } = await login(creds, code, redirectUri, f);
    const withIg = pages.filter((p) => p.instagram_business_account && p.access_token);
    if (!withIg.length) {
      throw new ConnectError("ไม่พบบัญชี Instagram ที่ผูกกับเพจ ต้องเป็นบัญชีมืออาชีพ (ธุรกิจ/ครีเอเตอร์) และผูกกับเพจ Facebook ที่คุณเป็นแอดมิน แล้วกดเชื่อมต่อใหม่ โดยติ๊กเลือกทั้งเพจและบัญชี Instagram");
    }
    const out: Account[] = [];
    for (const p of withIg) {
      const ig = p.instagram_business_account!;
      out.push({
        id: ig.id, name: ig.username ? `@${ig.username}` : ig.name ?? p.name, secret: { pageToken: p.access_token, pageId: p.id },
        expiresAt: await dataAccessExpiry(creds, p.access_token!, f),
        checks: [
          permCheck(granted, "instagram_basic", "อ่านโพสต์ของบัญชี Instagram", REAUTH),
          permCheck(granted, "instagram_manage_insights", "อ่านยอดดูและสถิติ", REAUTH),
          permCheck(granted, "instagram_content_publish", "โพสต์ลง Instagram (ใช้ตอนเปิดโพสต์อัตโนมัติ)", REAUTH),
          { label: `ผูกกับเพจ ${p.name}`, ok: true },
        ],
      });
    }
    return out;
  },
  stats: instagramStats,
};

/** ตรวจว่า App ID / App Secret ใช้ได้ (หน้าตั้งค่าครั้งแรก) */
export async function testMetaApp(creds: AppCreds, f: Fetch): Promise<string> {
  const r = await call(f, `${G()}/${creds.appId}?${new URLSearchParams({ fields: "name", access_token: `${creds.appId}|${creds.appSecret}` })}`, { label: "Meta" });
  return `แอป “${r.name ?? creds.appId}” ใช้ได้`;
}
