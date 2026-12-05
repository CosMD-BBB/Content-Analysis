import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { ChannelBadge } from "@/components/badges";
import { ConfirmAction, ConnectForm } from "@/components/channel-connect";
import { ConnectWizard } from "@/components/connect-wizard";
import { Icon } from "@/components/icon";
import { PageHead } from "@/components/page-head";
import { Submit } from "@/components/submit";
import { CAP_LABEL, CATALOG } from "@/src/channels/catalog";
import { GUIDES } from "@/src/channels/guides";
import { appOf } from "@/src/connect/apps";
import { PROVIDERS } from "@/src/connect/providers";
import { pendingChoices, readiness } from "@/src/connect/service";
import { getDb } from "@/src/db/client";
import { PLATFORMS, type Platform } from "@/src/db/constants";
import { formatThai } from "@/src/lib/time";
import { projectPage } from "@/src/server/context";
import { chooseAccountAction, connectFormAction, disconnectAction, syncNowAction } from "./actions";

const POST_NOTE: Record<Platform, string> = {
  facebook: "API โพสต์ข้อความ รูป อัลบั้ม วิดีโอ และ Reels ลงเพจได้",
  instagram: "API โพสต์รูป อัลบั้ม และ Reels ได้ (บทความยาวไม่รองรับ)",
  youtube: "API อัปโหลดวิดีโอและ Shorts ได้ (ต้องให้ Google ตรวจแอปก่อน)",
  tiktok: "ถ้าแอปผ่านการตรวจของ TikTok จะโพสต์ตรงได้ ถ้ายังไม่ผ่าน คลิปจะไปรอใน Inbox ของแอป",
  x: "API โพสต์ข้อความ รูป และวิดีโอได้ (คิดเครดิตต่อโพสต์)",
  lemon8: "ไม่มี API ต้องโพสต์เองในแอป ระบบสร้างงานพร้อมแคปชันให้คัดลอก",
  line: "API บรอดแคสต์ข้อความ รูป และการ์ดลิงก์ถึงเพื่อนได้",
  web: "WordPress REST API สร้างบทความพร้อมตั้งเวลาได้",
};
const STATS_NOTE: Record<Platform, string> = {
  facebook: "ยอดดู รีแอค คอมเมนต์ แชร์ คลิกลิงก์ ของแต่ละโพสต์",
  instagram: "ยอดดู ไลก์ คอมเมนต์ แชร์",
  youtube: "ยอดวิว ไลก์ คอมเมนต์ (ด้วย API key ไม่หมดอายุ)",
  tiktok: "ยอดวิว ไลก์ คอมเมนต์ แชร์",
  x: "ยอดการมองเห็น ไลก์ ตอบกลับ รีโพสต์",
  lemon8: "ต้องกรอกตัวเลขเองในหน้ารายงาน",
  line: "เฉพาะข้อความที่ส่งผ่านระบบ (ข้อความจาก LINE OA Manager ต้องกรอกเอง)",
  web: "ยอดวิวหน้าของแต่ละบทความ จาก Google Analytics 4",
};

type SP = { connected?: string; account?: string; error?: string; platform?: string; choose?: string };

export default async function ChannelsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<SP> }) {
  const { projectId } = await params;
  const sp = await searchParams;
  const ctx = await projectPage(projectId);
  const db = getDb();
  const admin = ctx.can("channels");
  const canSync = admin || ctx.can("metrics");
  const ready = await readiness(db);
  const choices = sp.choose ? await pendingChoices(db, ctx.user.id, projectId, sp.choose) : null;
  const connected = ctx.channels.filter((c) => c.status === "connected").length;
  const nameOf = (p?: string) => (p && p in CATALOG ? CATALOG[p as Platform].name : "");
  return (
    <>
      <PageHead
        eyebrow="การเชื่อมต่อ API"
        title="ช่องทางที่เชื่อมต่อ"
        sub={`เชื่อมต่อแล้ว ${connected} จาก ${PLATFORMS.length - 1} ช่องทางที่มี API · ระบบดึงสถิติของโพสต์ที่มีลิงก์ในระบบให้อัตโนมัติทุก 6 ชั่วโมง`}
      />
      {sp.connected && <div className="banner ok" role="status"><Icon name="check" /><div><b>เชื่อมต่อ {nameOf(sp.connected)} สำเร็จ</b>{sp.account ? ` · ${sp.account}` : ""} · ระบบกำลังดึงสถิติครั้งแรก ตัวเลขจะขึ้นในรายงานภายในไม่กี่นาที</div></div>}
      {sp.error && <div className="banner bad" role="alert"><Icon name="info" /><div><b>เชื่อมต่อ{nameOf(sp.platform) ? ` ${nameOf(sp.platform)}` : ""}ไม่สำเร็จ</b><br />{sp.error}</div></div>}
      {sp.choose && !choices && <div className="banner warn"><Icon name="clock" /><div>รายการให้เลือกบัญชีหมดเวลาแล้ว (เกิน 30 นาที) กดเชื่อมต่อใหม่อีกครั้ง</div></div>}
      {choices && (
        <section className="card">
          <div className="card-head"><h2>เลือก{choices.platform === "facebook" ? "เพจ" : "บัญชี"} {nameOf(choices.platform)} ที่จะใช้กับ {ctx.project.name}</h2></div>
          <ActionForm action={chooseAccountAction} className="choose-list">
            <input type="hidden" name="projectId" value={projectId} />
            <input type="hidden" name="state" value={sp.choose} />
            {choices.accounts.map((a, i) => (
              <label className="choose-item" key={a.id}>
                <input type="radio" name="accountId" value={a.id} defaultChecked={i === 0} required />
                <span><b>{a.name}</b><br /><span className="small muted">{a.checks.filter((c) => !c.ok).length ? `ยังขาดสิทธิ์ ${a.checks.filter((c) => !c.ok).length} ข้อ` : "สิทธิ์ครบ"}</span></span>
              </label>
            ))}
            <div><Submit><Icon name="check" size="sm" />ใช้บัญชีนี้</Submit></div>
          </ActionForm>
        </section>
      )}
      <div className="banner"><Icon name="info" /><div>
        ตอนนี้การเชื่อมต่อใช้<b>ดึงสถิติ</b>เข้ารายงานและ Dashboard อัตโนมัติ ส่วนการโพสต์ยังทำผ่านแท็บ “ต้องโพสต์เอง” (ปุ่มคัดลอกแคปชัน + วางลิงก์) การโพสต์อัตโนมัติจะเปิดในขั้นถัดไปโดยใช้การเชื่อมต่อเดียวกันนี้
        {!admin && " · การเชื่อมต่อทำได้เฉพาะผู้ดูแลโปรเจกต์"}
        {ctx.user.isSuperAdmin && <> · <Link href="/setup">ตั้งค่าแอปนักพัฒนา (ครั้งแรก)</Link></>}
      </div></div>
      <div className="legend"><span><span className="cap yes">ได้</span> ทำผ่าน API ได้เต็มที่</span><span><span className="cap partial">บางส่วน</span> ทำได้แต่มีเงื่อนไข</span><span><span className="cap no">ไม่ได้</span> ต้องทำเอง</span></div>
      <div className="ch-grid">
        {PLATFORMS.map((p) => {
          const c = CATALOG[p], g = GUIDES[p], st = ctx.channels.find((x) => x.platform === p), pr = PROVIDERS[p];
          const r = ready[p];
          const isOn = st?.status === "connected", isExpired = st?.status === "expired";
          const status = !pr ? <span className="pill t-warn">ไม่มี API · โพสต์เอง</span>
            : isOn ? <span className="pill t-ok">เชื่อมต่อแล้ว</span>
            : isExpired ? <span className="pill t-bad">ต้องเชื่อมต่อใหม่</span>
            : <span className="pill t-neutral">ยังไม่เชื่อมต่อ</span>;
          const connectBtn = !pr || !admin ? null
            : r?.missing.length ? null
            : pr.kind === "oauth"
              ? <a className="btn primary" href={`/api/connect/start?project=${projectId}&platform=${p}`}><Icon name="link" size="sm" />{isOn || isExpired ? "เชื่อมต่อใหม่" : `เชื่อมต่อ ${c.name}`}</a>
              : <ConnectForm name={c.name} projectId={projectId} platform={p} fields={pr.fields} action={connectFormAction} relabel={isOn || isExpired} />;
          return (
            <section className="card ch-card" key={p} id={p}>
              <div className="ch-top">
                <ChannelBadge p={p} lg />
                <div className="grow"><h2>{c.name}</h2><div className="small muted">{c.api}</div>{st?.accountName && <div className="small">บัญชี: <b>{st.accountName}</b></div>}</div>
                {status}
              </div>
              {(isOn || isExpired) && (
                <div className="ch-meta">
                  {st?.lastSyncAt ? <span>ดึงสถิติล่าสุด {formatThai(st.lastSyncAt, "datetime")}</span> : isOn ? <span>รอดึงสถิติครั้งแรก</span> : null}
                  {st?.expiresAt && <span>ต้องเชื่อมต่อใหม่ก่อน {formatThai(st.expiresAt, "date")}</span>}
                </div>
              )}
              {st?.lastError && (isOn || isExpired) && <div className="banner bad small"><Icon name="info" size="sm" /><div>{st.lastError}</div></div>}
              {st?.checks && (isOn || isExpired) && (
                <ul className="checks">
                  {st.checks.map((k, i) => (
                    <li key={i}><span className={`ck ${k.ok ? "ok" : "no"}`}>{k.ok ? "✓" : "✗"}</span><span>{k.label}</span>{!k.ok && k.hint && <span className="hint">{k.hint}</span>}</li>
                  ))}
                </ul>
              )}
              <div>
                <div className="capline"><span className="k">ดึงสถิติ</span><div className="v"><span><span className={`cap ${c.stats}`}>{CAP_LABEL[c.stats]}</span></span><span>{STATS_NOTE[p]}</span></div></div>
                <div className="capline"><span className="k">โพสต์อัตโนมัติ</span><div className="v"><span><span className={`cap ${c.post}`}>{CAP_LABEL[c.post]}</span></span><span>{POST_NOTE[p]}</span></div></div>
              </div>
              {pr && r?.missing.length ? (
                <div className="req">
                  <b>ต้องตั้งค่าแอป {r.app ? appOf(r.app).name : ""} ครั้งแรกก่อน</b> (ทำครั้งเดียวใช้ได้ทุกโปรเจกต์)
                  {ctx.user.isSuperAdmin ? <> · <Link href={`/setup#${r.app}`}>ไปตั้งค่า</Link></> : " · ให้เจ้าของระบบตั้งค่าในหน้า “ตั้งค่าการเชื่อมต่อ”"}
                </div>
              ) : null}
              <div className="ch-foot">
                {connectBtn}
                <ConnectWizard name={c.name} badge={<ChannelBadge p={p} lg />} guide={g} connectSlot={connectBtn} />
                {isOn && canSync && (
                  <ActionForm action={syncNowAction}>
                    <input type="hidden" name="projectId" value={projectId} /><input type="hidden" name="platform" value={p} />
                    <Submit className="btn sm"><Icon name="refresh" size="sm" />ดึงสถิติตอนนี้</Submit>
                  </ActionForm>
                )}
                {(isOn || isExpired) && admin && <ConfirmAction action={disconnectAction} label="ตัดการเชื่อมต่อ" confirm="ตัวเลขเดิมยังอยู่ แต่จะไม่อัปเดตอีก" hidden={{ projectId, platform: p }} tone="ghost" />}
                <a className="btn ghost sm" href={c.url} target="_blank" rel="noopener"><Icon name="ext" size="sm" />เปิด {c.name}</a>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
