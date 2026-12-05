import { currentUser } from "@/src/auth/session";
import { startConnect } from "@/src/connect/service";
import { ConnectError } from "@/src/connect/types";
import { getDb } from "@/src/db/client";
import { PLATFORMS, type Platform } from "@/src/db/constants";
import { ForbiddenError } from "@/src/lib/errors";

/** ปุ่ม “เชื่อมต่อ”: GET /api/connect/start?project=...&platform=... → หน้ายืนยันของแพลตฟอร์ม */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const project = url.searchParams.get("project") ?? "";
  const platform = url.searchParams.get("platform") as Platform;
  const back = (q: string) => Response.redirect(new URL(`/p/${project}/channels?${q}`, url), 303);
  const user = await currentUser();
  if (!user) return Response.redirect(new URL(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, url), 303);
  if (!/^[0-9a-f-]{36}$/.test(project) || !PLATFORMS.includes(platform)) return new Response("Bad request", { status: 400 });
  try {
    return Response.redirect(await startConnect(getDb(), user.id, project, platform), 303);
  } catch (e) {
    if (e instanceof ForbiddenError) return back(`error=${encodeURIComponent("การเชื่อมต่อทำได้เฉพาะผู้ดูแลโปรเจกต์")}`);
    if (e instanceof ConnectError) return back(`error=${encodeURIComponent(e.message)}&platform=${platform}`);
    throw e;
  }
}
