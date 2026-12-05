import { ConnectError, type Fetch } from "./types";

type Opts = { method?: string; headers?: Record<string, string>; form?: Record<string, string>; json?: unknown; label: string };

/** ข้อความผิดพลาดจากแพลตฟอร์มในรูปแบบที่พบบ่อย (Meta, Google, TikTok, X, LINE) */
function platformMessage(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const b = body as Record<string, any>;
  const e = b.error;
  if (typeof e === "string") return b.error_description ? `${e}: ${b.error_description}` : e;
  if (e && typeof e === "object") return [e.message, e.code && e.code !== "ok" ? `(${e.code})` : ""].filter(Boolean).join(" ");
  if (Array.isArray(b.errors) && b.errors[0]) return b.errors[0].message ?? b.errors[0].detail ?? "";
  return b.message ?? b.detail ?? "";
}

/** เรียก API แล้วคืน JSON; ถ้าแพลตฟอร์มตอบว่าโทเค็นใช้ไม่ได้ จะโยน ConnectError(auth=true) */
export async function call<T = any>(f: Fetch, url: string, o: Opts): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", ...o.headers };
  let body: string | undefined;
  if (o.form) { headers["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(o.form).toString(); }
  else if (o.json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(o.json); }
  let res: Response;
  try {
    res = await f(url, { method: o.method ?? (body ? "POST" : "GET"), headers, body, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    throw new ConnectError(`ติดต่อ ${o.label} ไม่ได้ (${e instanceof Error ? e.message : String(e)})`);
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  const tiktokError = (data as any)?.error?.code && (data as any).error.code !== "ok";
  if (!res.ok || tiktokError) {
    const msg = platformMessage(data) || `HTTP ${res.status}`;
    const auth = res.status === 401 || (data as any)?.error?.code === 190 || /access_token_invalid|invalid_grant|expired|revoked/i.test(msg);
    throw new ConnectError(`${o.label}: ${msg}`, auth);
  }
  return data as T;
}

export const chunk = <T,>(a: T[], n: number): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
export const num = (v: unknown): number | null => (v === undefined || v === null || v === "" || Number.isNaN(Number(v)) ? null : Math.round(Number(v)));
