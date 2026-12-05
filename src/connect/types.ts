import type { Platform } from "../db/constants";

/** แอปนักพัฒนาที่ต้องสมัครครั้งเดียวต่อระบบ (หนึ่งแอปใช้ได้กับทุกโปรเจกต์) */
export type AppKey = "meta" | "tiktok" | "x" | "google";
export type AppCreds = Record<string, string>;

export type Fetch = typeof fetch;
export type Check = { label: string; ok: boolean; hint?: string };

/** บัญชีบนแพลตฟอร์มที่ผูกกับช่องทางของโปรเจกต์ (secret ถูกเข้ารหัสก่อนเก็บ) */
export type Account = {
  id: string;
  name: string;
  secret: Record<string, unknown>;
  /** วันที่ต้องกดเชื่อมต่อใหม่ (null = ไม่หมดอายุ) */
  expiresAt: Date | null;
  checks: Check[];
};

/** โพสต์ที่จะดึงสถิติ: ลิงก์โพสต์จริงบนแพลตฟอร์ม */
export type PostRef = { ccId: string; url: string; postedAt: Date };
export type Stats = { views: number | null; likes: number | null; comments: number | null; shares: number | null; clicks: number | null };
export const emptyStats = (): Stats => ({ views: null, likes: null, comments: null, shares: null, clicks: null });

export type Connected = { id: string; secret: Record<string, unknown> };
export type StatsResult = { stats: Map<string, Stats> };
/** บันทึกโทเค็นใหม่ทันทีที่ต่ออายุ (บางแพลตฟอร์มใช้ refresh token ได้ครั้งเดียว) */
export type SaveSecret = (secret: Record<string, unknown>) => Promise<void>;

type Base = {
  platform: Platform;
  app: AppKey | null;
  /** ค่าใน AppCreds ที่ต้องมีก่อนกดเชื่อมต่อได้ */
  needs: string[];
  /** ดึงสถิติของโพสต์ */
  stats(acct: Connected, creds: AppCreds, posts: PostRef[], f: Fetch, save: SaveSecret): Promise<StatsResult>;
};

/** เชื่อมต่อด้วยปุ่มเดียว: พาไปหน้ายืนยันของแพลตฟอร์ม แล้วกลับมาที่ระบบ */
export type OAuthProvider = Base & {
  kind: "oauth";
  pkce: boolean;
  authorizeUrl(a: { creds: AppCreds; redirectUri: string; state: string; challenge: string }): string;
  /** แลกรหัสที่ได้กลับมาเป็นรายการบัญชีที่เลือกได้ (เช่น เพจที่คนกดเป็นแอดมิน) */
  exchange(a: { creds: AppCreds; code: string; redirectUri: string; verifier: string }, f: Fetch): Promise<Account[]>;
};

export type FormField = { name: string; label: string; placeholder?: string; help?: string; secret?: boolean; multiline?: boolean; optional?: boolean };

/** เชื่อมต่อด้วยการกรอกข้อมูล (ช่องทางที่แพลตฟอร์มไม่มีหน้ายืนยันแบบ OAuth หรือใช้คีย์ของระบบ) */
export type FormProvider = Base & {
  kind: "form";
  fields: FormField[];
  verify(values: Record<string, string>, creds: AppCreds, f: Fetch): Promise<Account>;
};

export type Provider = OAuthProvider | FormProvider;

/** ข้อผิดพลาดที่แสดงให้ผู้ใช้อ่านได้เลย (ภาษาไทย) */
export class ConnectError extends Error {
  /** โปรเจกต์และช่องทางที่กำลังเชื่อมต่อ ใช้พากลับไปหน้าเดิมพร้อมข้อความ */
  context?: { projectId: string; platform: string };
  /** true = โทเค็นใช้ไม่ได้แล้ว ต้องกดเชื่อมต่อใหม่ */
  readonly auth: boolean;
  constructor(message: string, auth = false) {
    super(message);
    this.name = "ConnectError";
    this.auth = auth;
  }
}
