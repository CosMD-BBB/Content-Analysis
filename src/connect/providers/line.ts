import { call, num } from "../http";
import { ConnectError, type FormProvider, type Stats } from "../types";

/**
 * LINE OA: ใช้ Channel access token (long-lived) ของ Messaging API ที่ผูกกับ OA
 * สถิติรายข้อความดึงได้เฉพาะข้อความที่ส่งผ่าน API ด้วย ข้อความที่บรอดแคสต์จาก LINE OA Manager ยังต้องกรอกตัวเลขเอง
 */
export const line: FormProvider = {
  platform: "line", kind: "form", app: null, needs: [],
  fields: [{
    name: "token", label: "Channel access token (long-lived)", secret: true, multiline: true,
    help: "LINE Developers Console > Provider ของบริษัท > Channel ของ OA > แท็บ Messaging API > Channel access token (long-lived) > กด Issue แล้วคัดลอก",
  }],
  async verify(values, _creds, f) {
    const token = (values.token ?? "").trim();
    if (token.length < 50) throw new ConnectError("โทเค็นสั้นเกินไป คัดลอก Channel access token (long-lived) มาทั้งหมด");
    const info = await call(f, "https://api.line.me/v2/bot/info", { label: "LINE", headers: { authorization: `Bearer ${token}` } });
    let followers: number | null = null;
    try {
      const d = new Date(Date.now() + 9 * 36e5 - 864e5).toISOString().slice(0, 10).replace(/-/g, "");
      const r = await call(f, `https://api.line.me/v2/bot/insight/followers?date=${d}`, { label: "LINE", headers: { authorization: `Bearer ${token}` } });
      followers = num(r.followers);
    } catch { /* บัญชีใหม่อาจยังไม่มีสถิติ */ }
    return {
      id: info.userId, name: `${info.displayName} (${info.basicId})`, secret: { token }, expiresAt: null,
      checks: [
        { label: "โทเค็นใช้ได้ และเป็นของ OA นี้", ok: true },
        { label: followers === null ? "ยังอ่านจำนวนเพื่อนไม่ได้ (บัญชีใหม่ หรือรอข้อมูล 1 วัน)" : `เพื่อน ${followers.toLocaleString("en-US")} คน`, ok: followers !== null },
        { label: "สถิติรายข้อความ: ได้เฉพาะข้อความที่ระบบส่งเอง (เปิดพร้อมการโพสต์อัตโนมัติ) ระหว่างนี้กรอกตัวเลขจาก LINE OA Manager", ok: true },
      ],
    };
  },
  async stats() {
    return { stats: new Map<string, Stats>() };
  },
};
