import { call, chunk, num } from "../http";
import { isTiktokShortLink, tiktokId } from "../post-url";
import { ConnectError, type AppCreds, type Fetch, type OAuthProvider, type Stats } from "../types";

const API = "https://open.tiktokapis.com/v2";
const SCOPES = ["user.info.basic", "video.list"];

type TokenRes = { access_token: string; expires_in: number; refresh_token: string; refresh_expires_in: number; open_id: string; scope: string };

const tokenSecret = (t: TokenRes, now = Date.now()) => ({
  accessToken: t.access_token, refreshToken: t.refresh_token, openId: t.open_id,
  accessExpiresAt: now + (t.expires_in - 300) * 1000, scope: t.scope,
});

/** access token ของ TikTok อยู่ได้ 24 ชม. ต่ออายุด้วย refresh token (อยู่ได้ 1 ปี) ก่อนเรียก API ทุกครั้ง */
async function fresh(secret: Record<string, unknown>, creds: AppCreds, f: Fetch): Promise<{ token: string; secret?: Record<string, unknown> }> {
  if (Number(secret.accessExpiresAt) > Date.now()) return { token: String(secret.accessToken) };
  const t = await call<TokenRes>(f, `${API}/oauth/token/`, {
    label: "TikTok",
    form: { client_key: creds.clientKey, client_secret: creds.clientSecret, grant_type: "refresh_token", refresh_token: String(secret.refreshToken) },
  });
  const next = tokenSecret(t);
  return { token: next.accessToken, secret: next };
}

/** เปิดลิงก์ย่อ vt.tiktok.com เพื่อหาลิงก์จริงที่มีรหัสวิดีโอ */
async function resolveShort(url: string, f: Fetch): Promise<string> {
  try {
    const r = await f(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(10_000) });
    return r.headers.get("location") ?? url;
  } catch { return url; }
}

export const tiktok: OAuthProvider = {
  platform: "tiktok", kind: "oauth", app: "tiktok", needs: ["clientKey", "clientSecret"], pkce: false,
  authorizeUrl({ creds, redirectUri, state }) {
    const q = new URLSearchParams({ client_key: creds.clientKey, scope: SCOPES.join(","), response_type: "code", redirect_uri: redirectUri, state });
    return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
  },
  async exchange({ creds, code, redirectUri }, f) {
    const t = await call<TokenRes>(f, `${API}/oauth/token/`, {
      label: "TikTok",
      form: { client_key: creds.clientKey, client_secret: creds.clientSecret, code, grant_type: "authorization_code", redirect_uri: redirectUri },
    });
    const me = await call(f, `${API}/user/info/?fields=open_id,display_name`, { label: "TikTok", headers: { authorization: `Bearer ${t.access_token}` } });
    const scopes = (t.scope ?? "").split(",");
    const hasList = scopes.includes("video.list");
    return [{
      id: t.open_id, name: me.data?.user?.display_name ?? "TikTok", secret: tokenSecret(t),
      expiresAt: new Date(Date.now() + t.refresh_expires_in * 1000),
      checks: [
        { label: "อ่านข้อมูลบัญชี", ok: true },
        { label: "อ่านรายการวิดีโอและยอดวิว (video.list)", ok: hasList, hint: hasList ? undefined : "ในหน้าตั้งค่าแอป TikTok ต้องเพิ่ม scope video.list แล้วกดเชื่อมต่อใหม่และติ๊กอนุญาต" },
      ],
    }];
  },
  async stats(acct, creds, posts, f, save) {
    const stats = new Map<string, Stats>();
    if (!posts.length) return { stats };
    const { token, secret } = await fresh(acct.secret, creds, f);
    if (secret) await save(secret);
    const byId = new Map<string, string[]>();
    for (const p of posts) {
      const url = isTiktokShortLink(p.url) ? await resolveShort(p.url, f) : p.url;
      const id = tiktokId(url);
      if (id) byId.set(id, [...(byId.get(id) ?? []), p.ccId]);
    }
    for (const ids of chunk([...byId.keys()], 20)) {
      const r = await call(f, `${API}/video/query/?fields=id,view_count,like_count,comment_count,share_count`, {
        label: "TikTok", headers: { authorization: `Bearer ${token}` }, json: { filters: { video_ids: ids } },
      });
      for (const v of r.data?.videos ?? []) {
        for (const cc of byId.get(String(v.id)) ?? []) {
          stats.set(cc, { views: num(v.view_count), likes: num(v.like_count), comments: num(v.comment_count), shares: num(v.share_count), clicks: null });
        }
      }
    }
    return { stats };
  },
};

/** ตรวจ Client Key / Secret ด้วยการขอโทเค็นของแอป */
export async function testTiktokApp(creds: AppCreds, f: Fetch): Promise<string> {
  const r = await call(f, `${API}/oauth/token/`, { label: "TikTok", form: { client_key: creds.clientKey, client_secret: creds.clientSecret, grant_type: "client_credentials" } });
  if (!r.access_token) throw new ConnectError("TikTok ไม่ยอมรับ Client Key / Client Secret นี้");
  return "Client Key และ Client Secret ใช้ได้";
}
