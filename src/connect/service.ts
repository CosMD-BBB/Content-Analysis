import { createHash } from "node:crypto";
import { and, eq, gte, inArray, isNotNull, lt } from "drizzle-orm";
import { requireMember, requirePerm } from "../access/guard";
import { can } from "../access/permissions";
import type { DB } from "../db/client";
import { appCredentials, channels, contentChannels, contents, memberships, metrics, oauthStates, projects, users, type Channel, type Platform } from "../db/schema";
import { ForbiddenError } from "../lib/errors";
import { open, seal } from "../lib/secret-box";
import { bangkokDayKey } from "../lib/time";
import { newToken } from "../lib/tokens";
import { emailConfigured, sendEmail } from "../notify/email";
import { CATALOG } from "../channels/catalog";
import { APPS, appOf, callbackPath } from "./apps";
import { testServiceAccount, testYoutubeKey } from "./providers/google";
import { providerOf } from "./providers";
import { testMetaApp } from "./providers/meta";
import { testTiktokApp } from "./providers/tiktok";
import { ConnectError, type Account, type AppCreds, type AppKey, type Fetch, type PostRef } from "./types";

const STATE_TTL_MS = 30 * 60 * 1000;
const SYNC_DAYS = 90;

/* ---------- ที่อยู่เว็บ ---------- */

export function appUrl(): string {
  const u = (process.env.APP_URL ?? "").replace(/\/+$/, "");
  if (!/^https?:\/\//.test(u)) throw new ConnectError("ยังไม่ได้ตั้ง APP_URL ใน .env (เช่น https://content.cosmdskin.com)");
  return u;
}
export const redirectUri = (app: AppKey) => `${appUrl()}${callbackPath(app)}`;

/* ---------- รหัสแอปนักพัฒนา (ตั้งครั้งเดียวต่อระบบ) ---------- */

/** ตั้งใน .env แทนการกรอกในหน้าเว็บก็ได้ (ค่าที่กรอกในหน้าเว็บมาก่อน) */
const ENV_KEYS: Record<AppKey, Record<string, string>> = {
  meta: { appId: "META_APP_ID", appSecret: "META_APP_SECRET", configId: "META_CONFIG_ID" },
  tiktok: { clientKey: "TIKTOK_CLIENT_KEY", clientSecret: "TIKTOK_CLIENT_SECRET" },
  x: { clientId: "X_CLIENT_ID", clientSecret: "X_CLIENT_SECRET" },
  google: { apiKey: "YOUTUBE_API_KEY", serviceAccount: "GOOGLE_SERVICE_ACCOUNT_JSON" },
};

export async function getAppCreds(db: DB, app: AppKey): Promise<AppCreds> {
  const out: AppCreds = {};
  for (const [k, env] of Object.entries(ENV_KEYS[app])) if (process.env[env]) out[k] = process.env[env]!;
  const [row] = await db.select().from(appCredentials).where(eq(appCredentials.app, app));
  if (row) for (const [k, v] of Object.entries(open<AppCreds>(row.data))) if (v) out[k] = v;
  return out;
}

async function requireSuperAdmin(db: DB, userId: string) {
  const [u] = await db.select({ s: users.isSuperAdmin }).from(users).where(eq(users.id, userId));
  if (!u?.s) throw new ForbiddenError();
}

export type AppStatus = { key: AppKey; filled: Record<string, boolean>; shown: Record<string, string>; updatedAt: Date | null; ready: boolean; serviceEmail?: string };

/** สถานะการตั้งค่าแอปสำหรับหน้าตั้งค่า (ไม่ส่งค่าลับออกไป แสดงแค่ว่ากรอกแล้วหรือยัง) */
export async function appStatuses(db: DB, userId: string): Promise<AppStatus[]> {
  await requireSuperAdmin(db, userId);
  const rows = await db.select({ app: appCredentials.app, updatedAt: appCredentials.updatedAt }).from(appCredentials);
  return Promise.all(APPS.map(async (a) => {
    const c = await getAppCreds(db, a.key);
    const filled = Object.fromEntries(a.fields.map((f) => [f.name, Boolean(c[f.name])]));
    const shown = Object.fromEntries(a.fields.filter((f) => !f.secret && c[f.name]).map((f) => [f.name, c[f.name]]));
    let serviceEmail: string | undefined;
    if (a.key === "google" && c.serviceAccount) { try { serviceEmail = JSON.parse(c.serviceAccount).client_email; } catch { /* แสดงข้อผิดพลาดตอนทดสอบ */ } }
    const ready = a.key === "google" ? Boolean(c.apiKey || c.serviceAccount) : a.fields.filter((f) => !f.optional).every((f) => c[f.name]);
    return { key: a.key, filled, shown, updatedAt: rows.find((r) => r.app === a.key)?.updatedAt ?? null, ready, serviceEmail };
  }));
}

/** บันทึกรหัสแอป ช่องที่เว้นว่างจะใช้ค่าเดิม */
export async function saveAppCreds(db: DB, userId: string, app: AppKey, values: Record<string, string>) {
  await requireSuperAdmin(db, userId);
  const def = appOf(app);
  const [row] = await db.select().from(appCredentials).where(eq(appCredentials.app, app));
  const cur = row ? open<AppCreds>(row.data) : {};
  const next: AppCreds = { ...cur };
  for (const f of def.fields) {
    const v = (values[f.name] ?? "").trim();
    if (values[`clear_${f.name}`] === "1") delete next[f.name];
    else if (v) next[f.name] = v;
  }
  if (next.serviceAccount) {
    try { const sa = JSON.parse(next.serviceAccount); if (!sa.client_email || !sa.private_key) throw new Error(); }
    catch { throw new ConnectError("กุญแจ Service Account ต้องเป็นเนื้อหาไฟล์ .json ทั้งไฟล์ (มี client_email และ private_key)"); }
  }
  const data = seal(next);
  await db.insert(appCredentials).values({ app, data, updatedBy: userId })
    .onConflictDoUpdate({ target: appCredentials.app, set: { data, updatedAt: new Date(), updatedBy: userId } });
}

/** ลองเรียกแพลตฟอร์มด้วยรหัสที่บันทึกไว้ คืนข้อความผลการทดสอบ */
export async function testApp(db: DB, userId: string, app: AppKey, f: Fetch = fetch): Promise<string[]> {
  await requireSuperAdmin(db, userId);
  const c = await getAppCreds(db, app);
  const out: string[] = [];
  const need = (k: string, label: string) => { if (!c[k]) throw new ConnectError(`ยังไม่ได้กรอก ${label}`); };
  if (app === "meta") { need("appId", "App ID"); need("appSecret", "App Secret"); out.push(await testMetaApp(c, f)); }
  if (app === "tiktok") { need("clientKey", "Client key"); need("clientSecret", "Client secret"); out.push(await testTiktokApp(c, f)); }
  if (app === "x") { need("clientId", "Client ID"); need("clientSecret", "Client Secret"); out.push("X ไม่มีวิธีทดสอบรหัสล่วงหน้า กดเชื่อมต่อในหน้าช่องทางเพื่อทดสอบจริงได้เลย"); }
  if (app === "google") {
    if (!c.apiKey && !c.serviceAccount) throw new ConnectError("ยังไม่ได้กรอก API key หรือกุญแจ Service Account");
    if (c.apiKey) out.push(`YouTube: ${await testYoutubeKey(c, f)}`);
    if (c.serviceAccount) out.push(`GA4: ${await testServiceAccount(c, f)}`);
  }
  return out;
}

/* ---------- ความพร้อมของแต่ละช่องทาง ---------- */

export type Readiness = { platform: Platform; app: AppKey | null; missing: string[] };

export async function readiness(db: DB): Promise<Record<string, Readiness>> {
  const cache = new Map<AppKey, AppCreds>();
  const out: Record<string, Readiness> = {};
  for (const p of ["facebook", "instagram", "youtube", "tiktok", "x", "line", "web"] as Platform[]) {
    const pr = providerOf(p)!;
    let creds: AppCreds = {};
    if (pr.app) { if (!cache.has(pr.app)) cache.set(pr.app, await getAppCreds(db, pr.app)); creds = cache.get(pr.app)!; }
    out[p] = { platform: p, app: pr.app, missing: pr.needs.filter((k) => !creds[k]) };
  }
  return out;
}

async function providerAndCreds(db: DB, platform: Platform) {
  const pr = providerOf(platform);
  if (!pr) throw new ConnectError("ช่องทางนี้ไม่มี API ให้เชื่อมต่อ");
  const creds = pr.app ? await getAppCreds(db, pr.app) : {};
  const missing = pr.needs.filter((k) => !creds[k]);
  if (missing.length) throw new ConnectError(`ยังไม่ได้ตั้งค่าแอป ${pr.app ? appOf(pr.app).name : ""} ให้เจ้าของระบบไปที่หน้า “ตั้งค่าการเชื่อมต่อ” ก่อน`);
  return { pr, creds };
}

/* ---------- เชื่อมต่อด้วยปุ่มเดียว (OAuth) ---------- */

const challengeOf = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

/** สร้างลิงก์ไปหน้ายืนยันของแพลตฟอร์ม */
export async function startConnect(db: DB, userId: string, projectId: string, platform: Platform): Promise<string> {
  await requirePerm(db, userId, projectId, "channels");
  const { pr, creds } = await providerAndCreds(db, platform);
  if (pr.kind !== "oauth") throw new ConnectError("ช่องทางนี้เชื่อมต่อด้วยการกรอกข้อมูล");
  await db.delete(oauthStates).where(lt(oauthStates.createdAt, new Date(Date.now() - STATE_TTL_MS)));
  const state = newToken(), verifier = newToken();
  await db.insert(oauthStates).values({ state, userId, projectId, platform, verifier });
  return pr.authorizeUrl({ creds, redirectUri: redirectUri(pr.app!), state, challenge: challengeOf(verifier) });
}

export type FinishResult = { projectId: string; platform: Platform; choose?: string; account?: string; channelId?: string };

/** แพลตฟอร์มส่งผู้ใช้กลับมาพร้อม code → แลกเป็นบัญชี ถ้ามีหลายบัญชีให้ผู้ใช้เลือก */
export async function finishConnect(db: DB, userId: string, app: AppKey, q: { code?: string | null; state?: string | null; error?: string | null; errorText?: string | null }, f: Fetch = fetch): Promise<FinishResult> {
  if (!q.state) throw new ConnectError("ลิงก์กลับจากแพลตฟอร์มไม่ครบ ลองกดเชื่อมต่อใหม่");
  const [st] = await db.select().from(oauthStates).where(eq(oauthStates.state, q.state));
  if (!st || st.userId !== userId || Date.now() - st.createdAt.getTime() > STATE_TTL_MS) throw new ConnectError("การเชื่อมต่อนี้หมดเวลาแล้ว (เกิน 30 นาที) ลองกดเชื่อมต่อใหม่");
  const base = { projectId: st.projectId, platform: st.platform };
  try {
    if (q.error || !q.code) throw new ConnectError(q.error === "access_denied" || /denied|cancel/i.test(q.error ?? "") ? "คุณกดยกเลิกในหน้าของแพลตฟอร์ม ยังไม่ได้เชื่อมต่อ" : `แพลตฟอร์มไม่อนุญาต: ${q.errorText || q.error || "ไม่ได้รับรหัส"}`);
    await requirePerm(db, userId, st.projectId, "channels");
    const { pr, creds } = await providerAndCreds(db, st.platform);
    if (pr.kind !== "oauth" || pr.app !== app) throw new ConnectError("ลิงก์กลับไม่ตรงกับช่องทางที่กำลังเชื่อมต่อ");
    const accounts = await pr.exchange({ creds, code: q.code, redirectUri: redirectUri(app), verifier: st.verifier }, f);
    if (!accounts.length) throw new ConnectError("ไม่พบบัญชีที่เชื่อมต่อได้");
    if (accounts.length === 1) {
      const channelId = await saveAccount(db, userId, st.projectId, st.platform, accounts[0]);
      await db.delete(oauthStates).where(eq(oauthStates.state, st.state));
      return { ...base, account: accounts[0].name, channelId };
    }
    await db.update(oauthStates).set({ accounts: seal(accounts) }).where(eq(oauthStates.state, st.state));
    return { ...base, choose: st.state };
  } catch (e) {
    if (e instanceof ConnectError) e.context = base;
    throw e;
  }
}

/** รายชื่อบัญชีให้เลือก (ไม่มีโทเค็น) */
export async function pendingChoices(db: DB, userId: string, projectId: string, state: string) {
  const [st] = await db.select().from(oauthStates).where(and(eq(oauthStates.state, state), eq(oauthStates.userId, userId), eq(oauthStates.projectId, projectId)));
  if (!st?.accounts || Date.now() - st.createdAt.getTime() > STATE_TTL_MS) return null;
  const list = open<Account[]>(st.accounts);
  return { platform: st.platform, accounts: list.map((a) => ({ id: a.id, name: a.name, checks: a.checks })) };
}

export async function chooseAccount(db: DB, userId: string, projectId: string, state: string, accountId: string) {
  await requirePerm(db, userId, projectId, "channels");
  const [st] = await db.select().from(oauthStates).where(and(eq(oauthStates.state, state), eq(oauthStates.userId, userId), eq(oauthStates.projectId, projectId)));
  if (!st?.accounts) throw new ConnectError("รายการนี้หมดเวลาแล้ว ลองกดเชื่อมต่อใหม่");
  const acct = open<Account[]>(st.accounts).find((a) => a.id === accountId);
  if (!acct) throw new ConnectError("ไม่พบบัญชีที่เลือก");
  const channelId = await saveAccount(db, userId, projectId, st.platform, { ...acct, expiresAt: acct.expiresAt ? new Date(acct.expiresAt) : null });
  await db.delete(oauthStates).where(eq(oauthStates.state, state));
  return { platform: st.platform, name: acct.name, channelId };
}

/* ---------- เชื่อมต่อด้วยการกรอกข้อมูล ---------- */

export async function connectWithForm(db: DB, userId: string, projectId: string, platform: Platform, values: Record<string, string>, f: Fetch = fetch) {
  await requirePerm(db, userId, projectId, "channels");
  const { pr, creds } = await providerAndCreds(db, platform);
  if (pr.kind !== "form") throw new ConnectError("ช่องทางนี้เชื่อมต่อด้วยปุ่มเชื่อมต่อ");
  for (const fl of pr.fields) if (!fl.optional && !(values[fl.name] ?? "").trim()) throw new ConnectError(`กรอก ${fl.label}`);
  const acct = await pr.verify(values, creds, f);
  const channelId = await saveAccount(db, userId, projectId, platform, acct);
  return { name: acct.name, channelId };
}

async function saveAccount(db: DB, userId: string, projectId: string, platform: Platform, a: Account): Promise<string | undefined> {
  const [row] = await db.update(channels).set({
    status: "connected", accountId: a.id, accountName: a.name, secret: seal(a.secret), expiresAt: a.expiresAt, checks: a.checks,
    connectedAt: new Date(), connectedBy: userId, lastError: null, lastSyncAt: null,
  }).where(and(eq(channels.projectId, projectId), eq(channels.platform, platform))).returning({ id: channels.id });
  return row?.id;
}

export async function disconnect(db: DB, userId: string, projectId: string, platform: Platform) {
  await requirePerm(db, userId, projectId, "channels");
  await db.update(channels).set({ status: "not_connected", accountId: null, accountName: null, secret: null, expiresAt: null, checks: null, connectedAt: null, connectedBy: null, lastSyncAt: null, lastError: null })
    .where(and(eq(channels.projectId, projectId), eq(channels.platform, platform)));
}

/* ---------- ดึงสถิติ ---------- */

/** โพสต์ที่ขึ้นแล้วและมีลิงก์ ภายใน 90 วัน */
async function postsOf(db: DB, ch: Channel, now: Date): Promise<PostRef[]> {
  const rows = await db.select({ id: contentChannels.id, url: contentChannels.postUrl, postedAt: contentChannels.postedAt, at: contents.scheduledAt })
    .from(contentChannels).innerJoin(contents, eq(contents.id, contentChannels.contentId))
    .where(and(eq(contents.projectId, ch.projectId), eq(contentChannels.platform, ch.platform), inArray(contentChannels.publishState, ["posted", "manual_done"]),
      isNotNull(contentChannels.postUrl), gte(contents.scheduledAt, new Date(now.getTime() - SYNC_DAYS * 864e5))));
  return rows.map((r) => ({ ccId: r.id, url: r.url!, postedAt: r.postedAt ?? r.at }));
}

export type SyncResult = { platform: Platform; updated: number; posts: number; error?: string };

/** ดึงสถิติของช่องทางเดียว บันทึกเป็นตัวเลขของวันนี้ (แหล่งที่มา API) */
export async function syncChannel(db: DB, ch: Channel, f: Fetch = fetch, now = new Date()): Promise<SyncResult> {
  const res: SyncResult = { platform: ch.platform, updated: 0, posts: 0 };
  try {
    if (ch.status !== "connected" || !ch.secret || !ch.accountId) throw new ConnectError("ยังไม่ได้เชื่อมต่อ");
    const { pr, creds } = await providerAndCreds(db, ch.platform);
    const posts = await postsOf(db, ch, now);
    res.posts = posts.length;
    const save = async (secret: Record<string, unknown>) => { await db.update(channels).set({ secret: seal(secret) }).where(eq(channels.id, ch.id)); };
    const { stats } = await pr.stats({ id: ch.accountId, secret: open<Record<string, unknown>>(ch.secret) }, creds, posts, f, save);
    const day = bangkokDayKey(now);
    for (const [ccId, s] of stats) {
      if (Object.values(s).every((v) => v === null)) continue;
      await db.insert(metrics).values({ contentChannelId: ccId, day, ...s, source: "api", enteredBy: null })
        .onConflictDoUpdate({ target: [metrics.contentChannelId, metrics.day], set: { ...s, source: "api", enteredBy: null } });
      res.updated++;
    }
    await db.update(channels).set({ lastSyncAt: now, lastError: null }).where(eq(channels.id, ch.id));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.error = msg;
    const expired = e instanceof ConnectError && e.auth;
    await db.update(channels).set({ lastError: msg.slice(0, 500), ...(expired ? { status: "expired" as const } : {}) }).where(eq(channels.id, ch.id));
    if (expired) await emailAdmins(db, ch.projectId, `การเชื่อมต่อ ${CATALOG[ch.platform].name} ใช้ไม่ได้แล้ว`, `ระบบดึงสถิติไม่ได้: ${msg}<br>เข้าไปที่หน้า “ช่องทางที่เชื่อมต่อ” แล้วกดเชื่อมต่อใหม่`);
  }
  return res;
}

/** worker: ดึงสถิติของช่องทางเดียวทันทีหลังเชื่อมต่อเสร็จ */
export async function syncChannelById(db: DB, channelId: string, f: Fetch = fetch): Promise<SyncResult | null> {
  const [ch] = await db.select().from(channels).where(eq(channels.id, channelId));
  return ch ? syncChannel(db, ch, f) : null;
}

/** worker: ดึงสถิติทุกช่องทางที่เชื่อมต่อแล้ว ทุกโปรเจกต์ */
export async function syncAll(db: DB, f: Fetch = fetch): Promise<SyncResult[]> {
  const list = await db.select().from(channels).where(eq(channels.status, "connected"));
  const out: SyncResult[] = [];
  for (const ch of list) out.push(await syncChannel(db, ch, f));
  return out;
}

/** ปุ่ม “ดึงสถิติตอนนี้” */
export async function syncNow(db: DB, userId: string, projectId: string, platform: Platform, f: Fetch = fetch): Promise<SyncResult> {
  const { role } = await requireMember(db, userId, projectId);
  if (!can(role, "channels") && !can(role, "metrics")) throw new ForbiddenError();
  const [ch] = await db.select().from(channels).where(and(eq(channels.projectId, projectId), eq(channels.platform, platform)));
  if (!ch) throw new ConnectError("ไม่พบช่องทาง");
  return syncChannel(db, ch, f);
}

/* ---------- เตือนก่อนหมดอายุ ---------- */

async function emailAdmins(db: DB, projectId: string, subject: string, html: string) {
  if (!emailConfigured()) return;
  const [p] = await db.select({ name: projects.name }).from(projects).where(eq(projects.id, projectId));
  const admins = await db.select({ email: users.email }).from(memberships).innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.projectId, projectId), eq(memberships.role, "admin")));
  const link = `${process.env.APP_URL ?? ""}/p/${projectId}/channels`;
  for (const a of admins) await sendEmail(a.email, `[${p?.name ?? "Content Studio"}] ${subject}`, `<p>${html}</p><p><a href="${link}">เปิดหน้าช่องทางที่เชื่อมต่อ</a></p>`).catch((e) => console.error("[email]", e));
}

/** worker รายวัน: เตือนแอดมินเมื่อเหลือ 7, 3, 1 วัน และเปลี่ยนสถานะเมื่อหมดอายุแล้ว */
export async function checkExpiry(db: DB, now = new Date()): Promise<number> {
  const list = await db.select().from(channels).where(and(eq(channels.status, "connected"), isNotNull(channels.expiresAt)));
  let n = 0;
  for (const ch of list) {
    const days = Math.ceil((ch.expiresAt!.getTime() - now.getTime()) / 864e5);
    if (days <= 0) {
      await db.update(channels).set({ status: "expired", lastError: "การเชื่อมต่อหมดอายุ ต้องกดเชื่อมต่อใหม่" }).where(eq(channels.id, ch.id));
      await emailAdmins(db, ch.projectId, `การเชื่อมต่อ ${CATALOG[ch.platform].name} หมดอายุแล้ว`, `บัญชี ${ch.accountName ?? ""} หมดอายุแล้ว กดเชื่อมต่อใหม่เพื่อให้ระบบดึงสถิติต่อ`);
      n++;
    } else if ([7, 3, 1].includes(days)) {
      await emailAdmins(db, ch.projectId, `การเชื่อมต่อ ${CATALOG[ch.platform].name} จะหมดอายุใน ${days} วัน`, `บัญชี ${ch.accountName ?? ""} จะหมดอายุใน ${days} วัน กด “เชื่อมต่อใหม่” ก่อนวันหมดอายุ ใช้เวลาไม่ถึงนาที`);
      n++;
    }
  }
  return n;
}
