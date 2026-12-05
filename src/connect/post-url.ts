/**
 * อ่านรหัสโพสต์จากลิงก์ที่ทีมวางไว้ตอนปิดงาน (หรือที่ระบบได้จากการโพสต์อัตโนมัติ)
 * ใช้จับคู่ลิงก์กับโพสต์ที่ API คืนมา
 */
function parse(url: string): URL | null {
  try { return new URL(url.trim()); } catch { return null; }
}

/** ลิงก์ที่ตัดส่วนเกินออก ใช้เทียบกันตรงๆ */
export function normalizeUrl(url: string): string {
  const u = parse(url);
  if (!u) return url.trim().toLowerCase();
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, "");
  return `${host}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
}

/** Facebook: ตัวเลขยาวๆ และรหัส pfbid ทั้งหมดในลิงก์ (โพสต์, รูป, วิดีโอ, Reels) */
export function facebookIds(url: string): string[] {
  const u = parse(url);
  if (!u) return [];
  const out = new Set<string>();
  for (const m of u.pathname.matchAll(/(pfbid[0-9A-Za-z]+|\d{6,})/g)) out.add(m[1]);
  for (const k of ["story_fbid", "fbid", "v", "id"]) { const v = u.searchParams.get(k); if (v) out.add(v); }
  return [...out];
}

/** Instagram: shortcode จาก /p/, /reel/, /reels/, /tv/ */
export function instagramShortcode(url: string): string | null {
  return parse(url)?.pathname.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/)?.[1] ?? null;
}

/** YouTube: รหัสวิดีโอ 11 ตัว */
export function youtubeId(url: string): string | null {
  const u = parse(url);
  if (!u) return null;
  const host = u.hostname.replace(/^(www|m)\./, "");
  if (host === "youtu.be") return u.pathname.slice(1, 12) || null;
  const v = u.searchParams.get("v");
  if (v) return v.slice(0, 11);
  return u.pathname.match(/\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/)?.[1] ?? null;
}

/** TikTok: /@user/video/123 หรือ /@user/photo/123 */
export function tiktokId(url: string): string | null {
  return parse(url)?.pathname.match(/\/(?:video|photo|v)\/(\d{8,})/)?.[1] ?? null;
}

/** ลิงก์ย่อ vt.tiktok.com / vm.tiktok.com ต้องเปิดดูปลายทางก่อน */
export const isTiktokShortLink = (url: string) => /^(vt|vm)\.tiktok\.com$/i.test(parse(url)?.hostname ?? "");

/** X / Twitter: /status/123 */
export function tweetId(url: string): string | null {
  return parse(url)?.pathname.match(/\/status(?:es)?\/(\d{5,})/)?.[1] ?? null;
}

/** เว็บไซต์: path ของหน้า (ใช้กับ GA4) */
export function pagePath(url: string): string | null {
  const u = parse(url);
  if (!u) return null;
  return decodeURIComponent(u.pathname) || "/";
}
