import { and, eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { createContent } from "@/src/content/service";
import { appStatuses, checkExpiry, chooseAccount, connectWithForm, finishConnect, getAppCreds, pendingChoices, saveAppCreds, startConnect, syncChannel } from "@/src/connect/service";
import type { Fetch } from "@/src/connect/types";
import { appCredentials, channels, contentChannels, contents, metrics, oauthStates } from "@/src/db/schema";
import { getProjectContext } from "@/src/projects/service";
import { mkProject } from "../factories";
import { resetDb, testDb } from "../helpers";

const db = testDb();
beforeEach(() => resetDb(db));

/** เซิร์ฟเวอร์ปลอมของแพลตฟอร์ม */
function fake(routes: [(u: URL) => boolean, unknown, number?][]): Fetch {
  return (async (input: string | URL) => {
    const u = new URL(String(input));
    const r = routes.find(([m]) => m(u));
    return new Response(JSON.stringify(r ? r[1] : { error: { message: "no route" } }), { status: r ? r[2] ?? 200 : 404 });
  }) as Fetch;
}
const metaPages = fake([
  [(u) => u.pathname.endsWith("/oauth/access_token") && !!u.searchParams.get("code"), { access_token: "SHORT" }],
  [(u) => u.pathname.endsWith("/oauth/access_token"), { access_token: "LONG" }],
  [(u) => u.pathname.endsWith("/me/permissions"), { data: ["pages_read_engagement", "read_insights", "pages_manage_posts"].map((permission) => ({ permission, status: "granted" })) }],
  [(u) => u.pathname.endsWith("/me/accounts"), { data: [{ id: "P1", name: "Glow Lab", access_token: "PAGE-TOKEN-1" }, { id: "P2", name: "Bean Corner", access_token: "PAGE-TOKEN-2" }] }],
  [(u) => u.pathname.endsWith("/debug_token"), { data: { data_access_expires_at: Math.floor(Date.now() / 1000) + 80 * 86400 } }],
]);

test("only the system owner manages app credentials, and secrets never come back out", async () => {
  const f = await mkProject(db);
  await expect(saveAppCreds(db, f.manager.id, "meta", { appId: "1", appSecret: "s" })).rejects.toThrow();
  await saveAppCreds(db, f.owner.id, "meta", { appId: "1234", appSecret: "TOP-SECRET" });
  await saveAppCreds(db, f.owner.id, "meta", { appId: "1234", appSecret: "" });
  expect(await getAppCreds(db, "meta")).toEqual({ appId: "1234", appSecret: "TOP-SECRET" });
  const [row] = await db.select().from(appCredentials);
  expect(row.data).not.toContain("TOP-SECRET");
  const meta = (await appStatuses(db, f.owner.id)).find((s) => s.key === "meta")!;
  expect(meta.ready).toBe(true);
  expect(meta.shown).toEqual({ appId: "1234" });
  expect(meta.filled.appSecret).toBe(true);
  await expect(saveAppCreds(db, f.owner.id, "google", { serviceAccount: "{not json" })).rejects.toThrow("Service Account");
});

test("connect button needs the app set up first and project admin rights", async () => {
  const f = await mkProject(db);
  await expect(startConnect(db, f.owner.id, f.project.id, "facebook")).rejects.toThrow("ตั้งค่า");
  await saveAppCreds(db, f.owner.id, "meta", { appId: "1234", appSecret: "s" });
  await expect(startConnect(db, f.manager.id, f.project.id, "facebook")).rejects.toThrow();
  const url = new URL(await startConnect(db, f.owner.id, f.project.id, "facebook"));
  expect(url.searchParams.get("redirect_uri")).toBe(`${process.env.APP_URL}/api/connect/callback/meta`);
  const [st] = await db.select().from(oauthStates);
  expect(url.searchParams.get("state")).toBe(st.state);
});

test("several pages → choose one; the chosen page is saved encrypted and hidden from pages", async () => {
  const f = await mkProject(db);
  await saveAppCreds(db, f.owner.id, "meta", { appId: "1234", appSecret: "s" });
  const state = new URL(await startConnect(db, f.owner.id, f.project.id, "facebook")).searchParams.get("state")!;
  await expect(finishConnect(db, f.manager.id, "meta", { code: "C", state }, metaPages)).rejects.toThrow("หมดเวลา");
  const r = await finishConnect(db, f.owner.id, "meta", { code: "C", state }, metaPages);
  expect(r.choose).toBe(state);
  const pending = await pendingChoices(db, f.owner.id, f.project.id, state);
  expect(pending!.accounts.map((a) => a.name)).toEqual(["Glow Lab", "Bean Corner"]);
  expect(JSON.stringify(pending)).not.toContain("PAGE-TOKEN");
  await chooseAccount(db, f.owner.id, f.project.id, state, "P2");
  const [ch] = await db.select().from(channels).where(and(eq(channels.projectId, f.project.id), eq(channels.platform, "facebook")));
  expect(ch.status).toBe("connected");
  expect(ch.accountName).toBe("Bean Corner");
  expect(ch.secret).not.toContain("PAGE-TOKEN");
  expect(ch.expiresAt!.getTime()).toBeGreaterThan(Date.now());
  expect(await db.select().from(oauthStates)).toHaveLength(0);
  const ctx = await getProjectContext(db, f.manager.id, f.project.id);
  expect("secret" in ctx.channels[0]).toBe(false);
});

test("cancelling on the platform comes back with a clear message", async () => {
  const f = await mkProject(db);
  await saveAppCreds(db, f.owner.id, "meta", { appId: "1234", appSecret: "s" });
  const state = new URL(await startConnect(db, f.owner.id, f.project.id, "instagram")).searchParams.get("state")!;
  const e = await finishConnect(db, f.owner.id, "meta", { state, error: "access_denied" }, metaPages).catch((x) => x);
  expect(e.message).toContain("ยกเลิก");
  expect(e.context).toEqual({ projectId: f.project.id, platform: "instagram" });
});

test("youtube connects with a channel link, then the sync writes API numbers and flags a dead key", async () => {
  const f = await mkProject(db);
  await saveAppCreds(db, f.owner.id, "google", { apiKey: "KEY" });
  const yt = fake([
    [(u) => u.pathname.endsWith("/channels"), { items: [{ id: "UCx", snippet: { title: "Glow Lab TH" }, statistics: {} }] }],
    [(u) => u.pathname.endsWith("/videos"), { items: [{ id: "dQw4w9WgXcQ", statistics: { viewCount: "5000", likeCount: "210", commentCount: "18" } }] }],
  ]);
  await connectWithForm(db, f.owner.id, f.project.id, "youtube", { channel: "@glowlab" }, yt);
  const ctx = await getProjectContext(db, f.owner.id, f.project.id);
  const c = await createContent(db, f.creator.id, f.project.id, {
    title: "t", workTypeId: ctx.workTypes[0].id, format: "video", pillarId: null, date: "2030-01-01", time: "10:00", ownerId: f.creator.id, platforms: ["youtube"],
  });
  await db.update(contents).set({ status: "published", scheduledAt: new Date(Date.now() - 2 * 864e5) }).where(eq(contents.id, c.id));
  await db.update(contentChannels).set({ publishState: "manual_done", postUrl: "https://youtu.be/dQw4w9WgXcQ", postedAt: new Date() }).where(eq(contentChannels.contentId, c.id));
  const [ch] = await db.select().from(channels).where(and(eq(channels.projectId, f.project.id), eq(channels.platform, "youtube")));
  const r = await syncChannel(db, ch, yt);
  expect(r).toEqual({ platform: "youtube", updated: 1, posts: 1 });
  const [m] = await db.select().from(metrics);
  expect({ views: m.views, likes: m.likes, comments: m.comments, shares: m.shares, source: m.source }).toEqual({ views: 5000, likes: 210, comments: 18, shares: null, source: "api" });
  const dead = fake([[() => true, { error: { code: 401, message: "API key not valid" } }, 401]]);
  const r2 = await syncChannel(db, ch, dead);
  expect(r2.error).toContain("API key not valid");
  const [after] = await db.select().from(channels).where(eq(channels.id, ch.id));
  expect(after.status).toBe("expired");
});

test("daily check marks connections past their expiry date", async () => {
  const f = await mkProject(db);
  await db.update(channels).set({ status: "connected", expiresAt: new Date(Date.now() - 864e5), accountName: "Glow Lab" })
    .where(and(eq(channels.projectId, f.project.id), eq(channels.platform, "tiktok")));
  expect(await checkExpiry(db)).toBe(1);
  const [ch] = await db.select().from(channels).where(and(eq(channels.projectId, f.project.id), eq(channels.platform, "tiktok")));
  expect(ch.status).toBe("expired");
});
