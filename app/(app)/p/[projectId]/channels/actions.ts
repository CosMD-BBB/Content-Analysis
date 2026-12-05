"use server";

import { revalidatePath } from "next/cache";
import type { PublicUser } from "@/src/auth/service";
import { chooseAccount, connectWithForm, disconnect, syncNow } from "@/src/connect/service";
import { ConnectError } from "@/src/connect/types";
import { getDb } from "@/src/db/client";
import { PLATFORMS, type Platform } from "@/src/db/constants";
import { act, type ActionResult } from "@/src/server/act";
import { enqueueChannelSync } from "@/src/worker/queue";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const platformOf = (f: FormData) => {
  const p = str(f, "platform") as Platform;
  if (!PLATFORMS.includes(p)) throw new Error("validation");
  return p;
};

/** ข้อผิดพลาดจากแพลตฟอร์มแสดงเป็นข้อความพร้อมวิธีแก้ */
async function run(f: FormData, fn: (u: PublicUser, projectId: string) => Promise<ActionResult>): Promise<ActionResult> {
  const projectId = str(f, "projectId");
  const r = await act(async (u) => {
    try { return await fn(u, projectId); } catch (e) { if (e instanceof ConnectError) return { error: `msg:${e.message}` }; throw e; }
  });
  revalidatePath(`/p/${projectId}/channels`);
  return r;
}

export async function connectFormAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(f, async (u, projectId) => {
    const values = Object.fromEntries([...f.entries()].filter(([k]) => !k.startsWith("$") && k !== "projectId" && k !== "platform").map(([k, v]) => [k, String(v)]));
    const r = await connectWithForm(getDb(), u.id, projectId, platformOf(f), values);
    await enqueueChannelSync(r.channelId);
    return { ok: true, message: `เชื่อมต่อ ${r.name} แล้ว กำลังดึงสถิติครั้งแรก` };
  });
}

export async function chooseAccountAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(f, async (u, projectId) => {
    const r = await chooseAccount(getDb(), u.id, projectId, str(f, "state"), str(f, "accountId"));
    await enqueueChannelSync(r.channelId);
    return { ok: true, message: `เชื่อมต่อ ${r.name} แล้ว กำลังดึงสถิติครั้งแรก` };
  });
}

export async function disconnectAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(f, async (u, projectId) => {
    await disconnect(getDb(), u.id, projectId, platformOf(f));
    return { ok: true, message: "ตัดการเชื่อมต่อแล้ว" };
  });
}

export async function syncNowAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(f, async (u, projectId) => {
    const r = await syncNow(getDb(), u.id, projectId, platformOf(f));
    if (r.error) return { error: `msg:ดึงสถิติไม่สำเร็จ: ${r.error}` };
    return { ok: true, message: r.posts ? `อัปเดตตัวเลข ${r.updated} จาก ${r.posts} โพสต์` : "ยังไม่มีโพสต์ที่มีลิงก์ใน 90 วันล่าสุด" };
  });
}
