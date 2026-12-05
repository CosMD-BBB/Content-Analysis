import { call, chunk, num } from "../http";
import { tweetId } from "../post-url";
import type { AppCreds, Fetch, OAuthProvider, Stats } from "../types";

const API = "https://api.x.com/2";
const SCOPES = ["tweet.read", "users.read", "offline.access"];

type TokenRes = { access_token: string; refresh_token?: string; expires_in: number; scope?: string };

const basic = (c: AppCreds) => `Basic ${Buffer.from(`${encodeURIComponent(c.clientId)}:${encodeURIComponent(c.clientSecret)}`).toString("base64")}`;
const tokenSecret = (t: TokenRes, prevRefresh?: string) => ({
  accessToken: t.access_token, refreshToken: t.refresh_token ?? prevRefresh, accessExpiresAt: Date.now() + (t.expires_in - 120) * 1000,
});

/** access token ของ X อยู่ได้ 2 ชม. และ refresh token เปลี่ยนทุกครั้งที่ต่ออายุ ต้องเก็บตัวใหม่เสมอ */
async function fresh(secret: Record<string, unknown>, creds: AppCreds, f: Fetch) {
  if (Number(secret.accessExpiresAt) > Date.now()) return { token: String(secret.accessToken) };
  const t = await call<TokenRes>(f, `${API}/oauth2/token`, {
    label: "X", headers: { authorization: basic(creds) },
    form: { grant_type: "refresh_token", refresh_token: String(secret.refreshToken), client_id: creds.clientId },
  });
  const next = tokenSecret(t, String(secret.refreshToken));
  return { token: next.accessToken, secret: next };
}

export const x: OAuthProvider = {
  platform: "x", kind: "oauth", app: "x", needs: ["clientId", "clientSecret"], pkce: true,
  authorizeUrl({ creds, redirectUri, state, challenge }) {
    const q = new URLSearchParams({ response_type: "code", client_id: creds.clientId, redirect_uri: redirectUri, scope: SCOPES.join(" "), state, code_challenge: challenge, code_challenge_method: "S256" });
    return `https://x.com/i/oauth2/authorize?${q}`;
  },
  async exchange({ creds, code, redirectUri, verifier }, f) {
    const t = await call<TokenRes>(f, `${API}/oauth2/token`, {
      label: "X", headers: { authorization: basic(creds) },
      form: { code, grant_type: "authorization_code", redirect_uri: redirectUri, code_verifier: verifier, client_id: creds.clientId },
    });
    const me = await call(f, `${API}/users/me`, { label: "X", headers: { authorization: `Bearer ${t.access_token}` } });
    const scopes = (t.scope ?? "").split(" ");
    return [{
      id: me.data.id, name: `@${me.data.username}`, secret: tokenSecret(t), expiresAt: null,
      checks: [
        { label: "อ่านโพสต์และตัวเลข (tweet.read)", ok: scopes.includes("tweet.read") },
        { label: "เชื่อมต่อค้างไว้ได้ไม่ต้องล็อกอินใหม่ (offline.access)", ok: scopes.includes("offline.access"), hint: "เปิด OAuth 2.0 แบบ Confidential client ในแอป X แล้วเชื่อมต่อใหม่" },
        { label: "มีเครดิต API ในบัญชีนักพัฒนา X", ok: true, hint: "X คิดเงินตามการใช้งาน ถ้าเครดิตหมด ระบบจะดึงสถิติไม่ได้" },
      ],
    }];
  },
  async stats(acct, creds, posts, f, save) {
    const stats = new Map<string, Stats>();
    const byId = new Map<string, string[]>();
    for (const p of posts) { const id = tweetId(p.url); if (id) byId.set(id, [...(byId.get(id) ?? []), p.ccId]); }
    if (!byId.size) return { stats };
    const { token, secret } = await fresh(acct.secret, creds, f);
    if (secret) await save(secret);
    for (const ids of chunk([...byId.keys()], 100)) {
      const r = await call(f, `${API}/tweets?${new URLSearchParams({ ids: ids.join(","), "tweet.fields": "public_metrics" })}`, { label: "X", headers: { authorization: `Bearer ${token}` } });
      for (const t of r.data ?? []) {
        const m = t.public_metrics ?? {};
        for (const cc of byId.get(String(t.id)) ?? []) {
          stats.set(cc, { views: num(m.impression_count), likes: num(m.like_count), comments: num(m.reply_count), shares: num((m.retweet_count ?? 0) + (m.quote_count ?? 0)), clicks: null });
        }
      }
    }
    return { stats };
  },
};
