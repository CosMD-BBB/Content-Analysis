"use server";

import { revalidatePath } from "next/cache";
import { APPS } from "@/src/connect/apps";
import { saveAppCreds, testApp } from "@/src/connect/service";
import { ConnectError, type AppKey } from "@/src/connect/types";
import { getDb } from "@/src/db/client";
import { act, type ActionResult } from "@/src/server/act";

const appOfForm = (f: FormData) => {
  const k = String(f.get("app") ?? "") as AppKey;
  if (!APPS.some((a) => a.key === k)) throw new Error("validation");
  return k;
};

const wrap = (fn: () => Promise<ActionResult>) => async () => {
  try { return await fn(); } catch (e) { if (e instanceof ConnectError) return { error: `msg:${e.message}` }; throw e; }
};

export async function saveAppAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const r = await act((u) => wrap(async () => {
    const values = Object.fromEntries([...f.entries()].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v)]));
    await saveAppCreds(getDb(), u.id, appOfForm(f), values);
    return { ok: true, message: "บันทึกแล้ว กดทดสอบเพื่อตรวจว่าใช้ได้" };
  })());
  revalidatePath("/setup");
  return r;
}

export async function testAppAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return act((u) => wrap(async () => {
    const lines = await testApp(getDb(), u.id, appOfForm(f));
    return { ok: true, message: lines.join(" · ") };
  })());
}
