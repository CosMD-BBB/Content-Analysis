import { createVerify, generateKeyPairSync } from "node:crypto";
import { expect, test } from "vitest";
import { call } from "@/src/connect/http";
import { facebookIds, instagramShortcode, normalizeUrl, pagePath, tiktokId, tweetId, youtubeId } from "@/src/connect/post-url";
import { channelQuery, web, youtube } from "@/src/connect/providers/google";
import { line } from "@/src/connect/providers/line";
import { facebook, instagram, matchFacebookPost } from "@/src/connect/providers/meta";
import { tiktok } from "@/src/connect/providers/tiktok";
import { x } from "@/src/connect/providers/x";
import { ConnectError, type Fetch, type PostRef } from "@/src/connect/types";
import { open, seal } from "@/src/lib/secret-box";

/* ---------- เครื่องมือ: เซิร์ฟเวอร์ปลอมที่ตอบตามรูปแบบจริงของแต่ละแพลตฟอร์ม ---------- */

type Route = [match: (u: URL, init: RequestInit) => boolean, reply: (u: URL, init: RequestInit) => unknown, status?: number];
function fakeFetch(routes: Route[]) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const f = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const r = routes.find(([m]) => m(url, init));
    if (!r) return new Response(JSON.stringify({ error: { message: `no route for ${url}` } }), { status: 404 });
    return new Response(JSON.stringify(r[1](url, init)), { status: r[2] ?? 200 });
  }) as Fetch;
  return { f, calls };
}
const path = (p: string) => (u: URL) => u.pathname.endsWith(p);
const form = (init: RequestInit) => new URLSearchParams(String(init.body));
const noSave = async () => {};
const SECRET = "x".repeat(40);
const post = (ccId: string, url: string, daysAgo = 3): PostRef => ({ ccId, url, postedAt: new Date(Date.now() - daysAgo * 864e5) });

/* ---------- การเข้ารหัส ---------- */

test("secret box round-trips and rejects tampering or a different key", () => {
  const s = seal({ token: "abc", n: 1 }, SECRET);
  expect(open(s, SECRET)).toEqual({ token: "abc", n: 1 });
  const parts = s.split(".");
  parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("A") ? "BB" : "AA");
  expect(() => open(parts.join("."), SECRET)).toThrow();
  expect(() => open(s, "y".repeat(40))).toThrow();
  expect(() => seal({}, "short")).toThrow("SECRET_KEY");
});

/* ---------- อ่านรหัสโพสต์จากลิงก์ ---------- */

test("post links are parsed for every platform", () => {
  expect(instagramShortcode("https://www.instagram.com/reel/DAbC_12-xY/?igsh=abc")).toBe("DAbC_12-xY");
  expect(instagramShortcode("https://instagram.com/p/Cxyz123/")).toBe("Cxyz123");
  expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10")).toBe("dQw4w9WgXcQ");
  expect(youtubeId("https://youtu.be/dQw4w9WgXcQ?si=x")).toBe("dQw4w9WgXcQ");
  expect(youtubeId("https://youtube.com/shorts/abcdefghijk")).toBe("abcdefghijk");
  expect(tiktokId("https://www.tiktok.com/@glowlab/video/7301234567890123456?lang=th")).toBe("7301234567890123456");
  expect(tweetId("https://x.com/glowlab/status/1790000000000000001")).toBe("1790000000000000001");
  expect(tweetId("https://twitter.com/a/status/123456789")).toBe("123456789");
  expect(pagePath("https://www.cosmdskin.com/blog/%E0%B8%AA%E0%B8%B4%E0%B8%A7/?utm=1")).toBe("/blog/สิว/");
  expect(normalizeUrl("https://m.facebook.com/GlowLab/posts/123456789/?ref=x")).toBe("facebook.com/glowlab/posts/123456789");
  expect(facebookIds("https://www.facebook.com/permalink.php?story_fbid=pfbid02abc&id=1000")).toContain("pfbid02abc");
  expect(facebookIds("https://www.facebook.com/glowlab/posts/987654321012")).toContain("987654321012");
});

test("facebook links match page posts by permalink, post id or video id", () => {
  const posts = [
    { id: "111_222333444555", permalink_url: "https://www.facebook.com/glowlab/posts/pfbid0AbC" },
    { id: "111_999888777666", permalink_url: "https://www.facebook.com/111/posts/999888777666" },
  ];
  expect(matchFacebookPost("https://facebook.com/glowlab/posts/pfbid0AbC?mibextid=x", posts)).toBe("111_222333444555");
  expect(matchFacebookPost("https://www.facebook.com/glowlab/posts/999888777666", posts)).toBe("111_999888777666");
  expect(matchFacebookPost("https://www.facebook.com/reel/123456789012", posts)).toBe("123456789012");
  expect(matchFacebookPost("https://www.facebook.com/glowlab/posts/555", posts)).toBeNull();
});

test("youtube channel input accepts links, handles and channel ids", () => {
  expect(channelQuery("https://www.youtube.com/@GlowLab.TH/videos")).toEqual({ forHandle: "@GlowLab.TH" });
  expect(channelQuery("https://www.youtube.com/channel/UC1234567890123456789012")).toEqual({ id: "UC1234567890123456789012" });
  expect(channelQuery("glowlab")).toEqual({ forHandle: "@glowlab" });
  expect(channelQuery("https://example.com/")).toBeNull();
});

/* ---------- การเรียก API ---------- */

test("expired tokens are flagged so the channel can ask to reconnect", async () => {
  const meta = fakeFetch([[() => true, () => ({ error: { message: "Error validating access token", code: 190 } }), 400]]);
  const e1 = await call(meta.f, "https://graph.facebook.com/v26.0/me", { label: "Facebook" }).catch((e) => e);
  expect(e1).toBeInstanceOf(ConnectError);
  expect(e1.auth).toBe(true);
  expect(e1.message).toContain("Facebook: Error validating access token");
  const tt = fakeFetch([[() => true, () => ({ data: {}, error: { code: "access_token_invalid", message: "The access token is invalid" } })]]);
  expect((await call(tt.f, "https://open.tiktokapis.com/v2/x", { label: "TikTok" }).catch((e) => e)).auth).toBe(true);
  const other = fakeFetch([[() => true, () => ({ error: { message: "Unsupported get request", code: 100 } }), 400]]);
  expect((await call(other.f, "https://graph.facebook.com/x", { label: "Facebook" }).catch((e) => e)).auth).toBe(false);
});

/* ---------- Meta ---------- */

const META = { appId: "1234", appSecret: "s3cret" };
function metaServer(pages: unknown[], perms = ["pages_show_list", "pages_read_engagement", "read_insights", "pages_manage_posts", "instagram_basic", "instagram_manage_insights", "instagram_content_publish"]) {
  return fakeFetch([
    [(u) => u.pathname.endsWith("/oauth/access_token") && u.searchParams.get("code") === "CODE", () => ({ access_token: "SHORT" })],
    [(u) => u.pathname.endsWith("/oauth/access_token") && u.searchParams.get("grant_type") === "fb_exchange_token", (u) => ({ access_token: u.searchParams.get("fb_exchange_token") === "SHORT" ? "LONG" : "BAD", expires_in: 5184000 })],
    [path("/me/permissions"), () => ({ data: perms.map((permission) => ({ permission, status: "granted" })) })],
    [path("/me/accounts"), (u) => (u.searchParams.get("access_token") === "LONG" ? { data: pages } : { data: [] })],
    [path("/debug_token"), () => ({ data: { data_access_expires_at: 1900000000 } })],
  ]);
}

test("facebook login uses scopes, or the business configuration when one is set", () => {
  const a = new URL(facebook.authorizeUrl({ creds: META, redirectUri: "https://c.test/cb", state: "S", challenge: "" }));
  expect(a.hostname).toBe("www.facebook.com");
  expect(a.searchParams.get("scope")).toContain("read_insights");
  expect(a.searchParams.get("state")).toBe("S");
  const b = new URL(facebook.authorizeUrl({ creds: { ...META, configId: "CFG" }, redirectUri: "https://c.test/cb", state: "S", challenge: "" }));
  expect(b.searchParams.get("config_id")).toBe("CFG");
  expect(b.searchParams.get("scope")).toBeNull();
});

test("facebook connect returns each page with its own token and permission checks", async () => {
  const s = metaServer([{ id: "P1", name: "Glow Lab", access_token: "PAGE1", tasks: ["ANALYZE", "CREATE_CONTENT"] }, { id: "P2", name: "Bean", access_token: "PAGE2", tasks: ["MODERATE"] }], ["pages_show_list", "pages_read_engagement"]);
  const list = await facebook.exchange({ creds: META, code: "CODE", redirectUri: "https://c.test/cb", verifier: "" }, s.f);
  expect(list).toHaveLength(2);
  expect(list[0].secret).toEqual({ pageToken: "PAGE1" });
  expect(list[0].expiresAt?.getTime()).toBe(1900000000 * 1000);
  expect(list[0].checks.find((c) => c.label.includes("Insights"))?.ok).toBe(false);
  expect(list[1].checks.find((c) => c.label.includes("ดูสถิติ"))?.ok).toBe(false);
});

test("facebook connect explains what to do when no page was shared", async () => {
  await expect(facebook.exchange({ creds: META, code: "CODE", redirectUri: "https://c.test/cb", verifier: "" }, metaServer([]).f)).rejects.toThrow("ไม่พบเพจ");
});

test("facebook stats read reactions, comments, shares, views and clicks of matched posts", async () => {
  const s = fakeFetch([
    [path("/P1/published_posts"), () => ({ data: [{ id: "P1_100200300", permalink_url: "https://www.facebook.com/glowlab/posts/pfbidX" }] })],
    [(u) => u.pathname.endsWith("/P1_100200300") && !u.pathname.includes("insights"), () => ({ shares: { count: 7 }, reactions: { summary: { total_count: 120 } }, comments: { summary: { total_count: 9 } } })],
    [(u) => u.pathname.endsWith("/insights") && u.searchParams.get("metric") === "post_media_view", () => ({ data: [{ values: [{ value: 5400 }] }] })],
    [(u) => u.pathname.endsWith("/insights") && u.searchParams.get("metric") === "post_clicks", () => ({ error: { message: "(#100) invalid metric" } }), 400],
  ]);
  const r = await facebook.stats({ id: "P1", secret: { pageToken: "PAGE1" } }, META, [post("cc1", "https://facebook.com/glowlab/posts/pfbidX"), post("cc2", "https://facebook.com/other/posts/1")], s.f, noSave);
  expect(r.stats.get("cc1")).toEqual({ views: 5400, likes: 120, comments: 9, shares: 7, clicks: null });
  expect(r.stats.has("cc2")).toBe(false);
});

test("instagram connect finds the business account linked to each page", async () => {
  const none = metaServer([{ id: "P1", name: "Glow Lab", access_token: "PAGE1" }]);
  await expect(instagram.exchange({ creds: META, code: "CODE", redirectUri: "https://c.test/cb", verifier: "" }, none.f)).rejects.toThrow("บัญชีมืออาชีพ");
  const ok = metaServer([{ id: "P1", name: "Glow Lab", access_token: "PAGE1", instagram_business_account: { id: "IG1", username: "glowlab.th" } }]);
  const [a] = await instagram.exchange({ creds: META, code: "CODE", redirectUri: "https://c.test/cb", verifier: "" }, ok.f);
  expect(a.id).toBe("IG1");
  expect(a.name).toBe("@glowlab.th");
  expect(a.secret).toEqual({ pageToken: "PAGE1", pageId: "P1" });
  expect(a.checks.every((c) => c.ok)).toBe(true);
});

test("instagram stats match media by shortcode", async () => {
  const s = fakeFetch([
    [path("/IG1/media"), () => ({ data: [{ id: "M1", permalink: "https://www.instagram.com/reel/AbC123/", timestamp: new Date().toISOString(), like_count: 300, comments_count: 12 }] })],
    [(u) => u.pathname.endsWith("/M1/insights") && u.searchParams.get("metric") === "views", () => ({ data: [{ values: [{ value: 9100 }] }] })],
    [(u) => u.pathname.endsWith("/M1/insights") && u.searchParams.get("metric") === "shares", () => ({ data: [{ values: [{ value: 41 }] }] })],
  ]);
  const r = await instagram.stats({ id: "IG1", secret: { pageToken: "T" } }, META, [post("cc1", "https://instagram.com/reel/AbC123?igsh=1")], s.f, noSave);
  expect(r.stats.get("cc1")).toEqual({ views: 9100, likes: 300, comments: 12, shares: 41, clicks: null });
});

/* ---------- TikTok ---------- */

const TT = { clientKey: "ck", clientSecret: "cs" };

test("tiktok connect exchanges the code and checks the video.list scope", async () => {
  const s = fakeFetch([
    [(u, i) => path("/oauth/token/")(u) && form(i).get("grant_type") === "authorization_code", () => ({ access_token: "A1", expires_in: 86400, refresh_token: "R1", refresh_expires_in: 31536000, open_id: "OID", scope: "user.info.basic" })],
    [path("/user/info/"), () => ({ data: { user: { display_name: "Glow Lab" } }, error: { code: "ok" } })],
  ]);
  const [a] = await tiktok.exchange({ creds: TT, code: "C", redirectUri: "https://c.test/cb", verifier: "" }, s.f);
  expect(a.name).toBe("Glow Lab");
  expect(a.checks.find((c) => c.label.includes("video.list"))?.ok).toBe(false);
  expect(new URL(tiktok.authorizeUrl({ creds: TT, redirectUri: "https://c.test/cb", state: "S", challenge: "" })).searchParams.get("scope")).toBe("user.info.basic,video.list");
});

test("tiktok stats refresh an expired token, save it first, then query videos", async () => {
  const saved: unknown[] = [];
  const s = fakeFetch([
    [(u, i) => path("/oauth/token/")(u) && form(i).get("grant_type") === "refresh_token", () => ({ access_token: "A2", expires_in: 86400, refresh_token: "R2", refresh_expires_in: 31536000, open_id: "OID", scope: "user.info.basic,video.list" })],
    [path("/video/query/"), (_u, i) => ({ data: { videos: JSON.parse(String(i.body)).filters.video_ids.map((id: string) => ({ id, view_count: 25000, like_count: 1800, comment_count: 40, share_count: 77 })) }, error: { code: "ok" } })],
  ]);
  const r = await tiktok.stats({ id: "OID", secret: { accessToken: "A1", refreshToken: "R1", accessExpiresAt: Date.now() - 1000 } }, TT,
    [post("cc1", "https://www.tiktok.com/@glowlab/video/7301234567890123456")], s.f, async (x) => { saved.push(x); });
  expect((saved[0] as { refreshToken: string }).refreshToken).toBe("R2");
  expect(r.stats.get("cc1")).toEqual({ views: 25000, likes: 1800, comments: 40, shares: 77, clicks: null });
  expect(s.calls.find((c) => c.url.pathname.endsWith("/video/query/"))!.init.headers).toEqual({ accept: "application/json", authorization: "Bearer A2", "content-type": "application/json" });
});

/* ---------- X ---------- */

const XC = { clientId: "xid", clientSecret: "xsec" };

test("x login uses PKCE with S256", () => {
  const u = new URL(x.authorizeUrl({ creds: XC, redirectUri: "https://c.test/cb", state: "S", challenge: "CH" }));
  expect(u.searchParams.get("code_challenge")).toBe("CH");
  expect(u.searchParams.get("code_challenge_method")).toBe("S256");
  expect(u.searchParams.get("scope")).toContain("offline.access");
});

test("x stats use public metrics and keep the rotated refresh token", async () => {
  const saved: Record<string, unknown>[] = [];
  const s = fakeFetch([
    [(u, i) => path("/oauth2/token")(u) && form(i).get("grant_type") === "refresh_token", (_u, i) => {
      expect(String((i.headers as Record<string, string>).authorization)).toMatch(/^Basic /);
      return { access_token: "NEW", refresh_token: "ROT", expires_in: 7200 };
    }],
    [path("/2/tweets"), (u) => ({ data: u.searchParams.get("ids")!.split(",").map((id) => ({ id, public_metrics: { impression_count: 900, like_count: 30, reply_count: 4, retweet_count: 5, quote_count: 1 } })) })],
  ]);
  const r = await x.stats({ id: "U", secret: { accessToken: "OLD", refreshToken: "R", accessExpiresAt: 0 } }, XC, [post("cc1", "https://x.com/glowlab/status/1790000000000000001")], s.f, async (v) => { saved.push(v); });
  expect(saved[0].refreshToken).toBe("ROT");
  expect(r.stats.get("cc1")).toEqual({ views: 900, likes: 30, comments: 4, shares: 6, clicks: null });
});

/* ---------- Google: YouTube + GA4 ---------- */

test("youtube connect finds the channel by handle and reads video statistics", async () => {
  const s = fakeFetch([
    [path("/channels"), (u) => (u.searchParams.get("forHandle") === "@glowlab" ? { items: [{ id: "UCx", snippet: { title: "Glow Lab TH" }, statistics: { subscriberCount: "12000" } }] } : { items: [] })],
    [path("/videos"), () => ({ items: [{ id: "dQw4w9WgXcQ", statistics: { viewCount: "5000", likeCount: "210", commentCount: "18" } }] })],
  ]);
  const a = await youtube.verify({ channel: "https://www.youtube.com/@glowlab" }, { apiKey: "K" }, s.f);
  expect(a.id).toBe("UCx");
  await expect(youtube.verify({ channel: "@nobody" }, { apiKey: "K" }, s.f)).rejects.toThrow("ไม่พบช่อง");
  const r = await youtube.stats({ id: "UCx", secret: {} }, { apiKey: "K" }, [post("cc1", "https://youtu.be/dQw4w9WgXcQ")], s.f, noSave);
  expect(r.stats.get("cc1")).toEqual({ views: 5000, likes: 210, comments: 18, shares: null, clicks: null });
});

test("ga4 signs a service-account JWT, explains missing access, and totals page views per path", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const sa = JSON.stringify({ client_email: "cs@proj.iam.gserviceaccount.com", private_key: privateKey, token_uri: "https://oauth2.googleapis.com/token" });
  let allowed = false;
  const s = fakeFetch([
    [(u) => u.hostname === "oauth2.googleapis.com", (_u, i) => {
      const jwt = form(i).get("assertion")!.split(".");
      const ok = createVerify("RSA-SHA256").update(`${jwt[0]}.${jwt[1]}`).verify(publicKey, Buffer.from(jwt[2], "base64url"));
      const claims = JSON.parse(Buffer.from(jwt[1], "base64url").toString());
      expect(ok).toBe(true);
      expect(claims.scope).toContain("analytics.readonly");
      return { access_token: "GA" };
    }],
    [(u) => u.hostname === "analyticsdata.googleapis.com" && !allowed, () => ({ error: { code: 403, message: "User does not have sufficient permissions", status: "PERMISSION_DENIED" } }), 403],
    [(u) => u.hostname === "analyticsdata.googleapis.com", (_u, i) => {
      const body = JSON.parse(String(i.body));
      if (!body.dimensions) return { rows: [] };
      expect(body.dimensionFilter.filter.inListFilter.values).toContain("/blog/acne/");
      return { rows: [{ dimensionValues: [{ value: "/blog/acne" }], metricValues: [{ value: "120" }] }, { dimensionValues: [{ value: "/blog/acne/" }], metricValues: [{ value: "30" }] }] };
    }],
    [(u) => u.hostname === "analyticsadmin.googleapis.com", () => ({ displayName: "cosmdskin.com" })],
  ]);
  await expect(web.verify({ propertyId: "123456789", siteUrl: "https://www.cosmdskin.com" }, { serviceAccount: sa }, s.f)).rejects.toThrow("cs@proj.iam.gserviceaccount.com");
  allowed = true;
  const a = await web.verify({ propertyId: "properties/123456789", siteUrl: "https://www.cosmdskin.com" }, { serviceAccount: sa }, s.f);
  expect(a).toEqual({ ...a, id: "123456789", name: "cosmdskin.com", secret: { siteHost: "cosmdskin.com" } });
  const r = await web.stats({ id: "123456789", secret: { siteHost: "cosmdskin.com" } }, { serviceAccount: sa },
    [post("cc1", "https://cosmdskin.com/blog/acne/?utm_source=fb"), post("cc2", "https://other.com/blog/acne")], s.f, noSave);
  expect(r.stats.get("cc1")?.views).toBe(150);
  expect(r.stats.has("cc2")).toBe(false);
});

/* ---------- LINE ---------- */

test("line verifies the channel access token and reads the friend count", async () => {
  const s = fakeFetch([
    [path("/v2/bot/info"), () => ({ userId: "Uabc", basicId: "@glowlab", displayName: "Glow Lab" })],
    [path("/insight/followers"), () => ({ status: "ready", followers: 5321 })],
  ]);
  const a = await line.verify({ token: "t".repeat(120) }, {}, s.f);
  expect(a.name).toBe("Glow Lab (@glowlab)");
  expect(a.checks[1].label).toContain("5,321");
  await expect(line.verify({ token: "short" }, {}, s.f)).rejects.toThrow("สั้นเกินไป");
});
