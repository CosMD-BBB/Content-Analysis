import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * เข้ารหัสข้อมูลลับ (โทเค็นของแพลตฟอร์ม, App Secret) ก่อนเก็บลงฐานข้อมูล ด้วย AES-256-GCM
 * กุญแจมาจาก SECRET_KEY ใน .env (สร้างด้วย `openssl rand -hex 32`) ถ้ากุญแจหาย ข้อมูลที่เข้ารหัสไว้จะอ่านไม่ได้ ต้องเชื่อมต่อใหม่
 */
function key(secret = process.env.SECRET_KEY): Buffer {
  if (!secret || secret.length < 32) throw new Error("ตั้งค่า SECRET_KEY ใน .env ก่อน (อย่างน้อย 32 ตัวอักษร สร้างด้วย openssl rand -hex 32)");
  return createHash("sha256").update(secret).digest();
}

export function seal(value: unknown, secret?: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(secret), iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function open<T = unknown>(sealed: string, secret?: string): T {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || body === undefined) throw new Error("ข้อมูลที่เข้ารหัสไว้ไม่ถูกรูปแบบ");
  const d = createDecipheriv("aes-256-gcm", key(secret), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8")) as T;
}
