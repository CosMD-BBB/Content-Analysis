import { currentUser } from "@/src/auth/session";
import { APPS } from "@/src/connect/apps";
import { finishConnect } from "@/src/connect/service";
import { ConnectError, type AppKey } from "@/src/connect/types";
import { getDb } from "@/src/db/client";
import { enqueueChannelSync } from "@/src/worker/queue";

/** แพลตฟอร์มส่งผู้ใช้กลับมาที่นี่หลังกดยืนยัน (ลิงก์นี้ต้องตรงกับที่วางไว้ในหน้าตั้งค่าแอปของแพลตฟอร์ม) */
export async function GET(req: Request, { params }: { params: Promise<{ app: string }> }) {
  const url = new URL(req.url);
  const app = (await params).app as AppKey;
  if (!APPS.some((a) => a.key === app && a.oauth)) return new Response("Not found", { status: 404 });
  const user = await currentUser();
  if (!user) return Response.redirect(new URL(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, url), 303);
  const go = (path: string) => Response.redirect(new URL(path, url), 303);
  const q = url.searchParams;
  try {
    const r = await finishConnect(getDb(), user.id, app, {
      code: q.get("code"), state: q.get("state"),
      error: q.get("error") ?? q.get("error_code"), errorText: q.get("error_description") ?? q.get("error_message") ?? q.get("error_reason"),
    });
    if (r.choose) return go(`/p/${r.projectId}/channels?choose=${encodeURIComponent(r.choose)}`);
    await enqueueChannelSync(r.channelId);
    return go(`/p/${r.projectId}/channels?connected=${r.platform}&account=${encodeURIComponent(r.account ?? "")}`);
  } catch (e) {
    if (!(e instanceof ConnectError)) {
      console.error("[connect] callback failed", e);
      e = new ConnectError("เกิดข้อผิดพลาดระหว่างเชื่อมต่อ ลองใหม่อีกครั้ง");
    }
    const err = e as ConnectError;
    const msg = encodeURIComponent(err.message);
    return go(err.context ? `/p/${err.context.projectId}/channels?error=${msg}&platform=${err.context.platform}` : `/projects?error=${msg}`);
  }
}
