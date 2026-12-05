import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { ChannelBadge } from "@/components/badges";
import { CopyField } from "@/components/channel-connect";
import { Icon } from "@/components/icon";
import { Submit } from "@/components/submit";
import { requireUser } from "@/src/auth/session";
import { APPS, callbackPath } from "@/src/connect/apps";
import { appStatuses } from "@/src/connect/service";
import { getDb } from "@/src/db/client";
import { formatThai } from "@/src/lib/time";
import { saveAppAction, testAppAction } from "./actions";

/** หน้าตั้งค่าแอปนักพัฒนาของแต่ละแพลตฟอร์ม (เจ้าของระบบทำครั้งเดียว ทุกโปรเจกต์ใช้ร่วมกัน) */
export default async function SetupPage() {
  const user = await requireUser();
  if (!user.isSuperAdmin) notFound();
  const statuses = await appStatuses(getDb(), user.id);
  const base = (process.env.APP_URL ?? "").replace(/\/+$/, "");
  const baseOk = /^https:\/\//.test(base);
  let domain = "";
  try { domain = base ? new URL(base).hostname : ""; } catch { domain = ""; }
  const done = statuses.filter((s) => s.ready).length;
  return (
    <div className="login" style={{ placeItems: "start center" }}>
      <div className="login-box" style={{ width: "min(1100px, 100%)" }}>
        <div className="page-head">
          <div>
            <div className="eyebrow"><Link href="/projects">Content Studio</Link> / ตั้งค่าการเชื่อมต่อ</div>
            <h1>ตั้งค่าแอปนักพัฒนา (ครั้งแรกครั้งเดียว)</h1>
            <p className="muted">ทุกแพลตฟอร์มบังคับให้เจ้าของเว็บสมัคร “แอปนักพัฒนา” ก่อน ทำตามขั้นตอนของแต่ละแพลตฟอร์มด้านล่าง วางรหัสที่ได้ แล้วกดทดสอบ หลังจากนั้นแอดมินทุกโปรเจกต์กดเชื่อมต่อบัญชีของบริษัทได้เองด้วยปุ่มเดียว</p>
          </div>
          <span className={`pill ${done === APPS.length ? "t-ok" : "t-warn"}`}>ตั้งค่าแล้ว {done}/{APPS.length}</span>
        </div>
        {!baseOk && (
          <div className="banner bad"><Icon name="info" /><div><b>ยังไม่ได้ตั้ง APP_URL เป็นลิงก์ https</b> ลิงก์รับกลับด้านล่างจึงยังไม่ถูกต้อง ตั้งค่า APP_URL ใน .env บนเซิร์ฟเวอร์ (เช่น https://content.cosmdskin.com) แล้วรีสตาร์ตระบบก่อน</div></div>
        )}
        <div className="banner"><Icon name="info" /><div>
          ไม่ต้องรอแพลตฟอร์มอนุมัติ: ทุกขั้นตอนในหน้านี้เลือกวิธีที่ใช้ภายในบริษัทได้ทันที รหัสที่บันทึกถูกเข้ารหัสในฐานข้อมูล ช่องรหัสลับที่บันทึกแล้วจะไม่แสดงค่า เว้นว่างไว้ถ้าไม่ต้องการเปลี่ยน
          {" · "}คู่มือฉบับเต็มอยู่ในไฟล์ docs/connect-apis.md ของโค้ด
        </div></div>
        <nav className="row" style={{ gap: 8 }}>
          {APPS.map((a) => { const s = statuses.find((x) => x.key === a.key)!; return <a key={a.key} href={`#${a.key}`} className={`pill ${s.ready ? "t-ok" : "t-neutral"}`}>{s.ready ? "✓ " : ""}{a.name}</a>; })}
        </nav>
        {APPS.map((a) => {
          const s = statuses.find((x) => x.key === a.key)!;
          const copy = { callback: `${base}${callbackPath(a.key)}`, domain, site: base };
          return (
            <section className="card" id={a.key} key={a.key} style={{ scrollMarginTop: 16 }}>
              <div className="card-head">
                <span className="chs">{a.platforms.map((p) => <ChannelBadge key={p} p={p} lg />)}</span>
                <h2>{a.name}</h2>
                <span className={`pill sp ${s.ready ? "t-ok" : "t-neutral"}`}>{s.ready ? "ตั้งค่าแล้ว" : "ยังไม่ได้ตั้งค่า"}</span>
              </div>
              <div className="banner ok small" style={{ marginBottom: 14 }}><Icon name="check" size="sm" /><div>{a.noReview}{a.cost && <><br />{a.cost}</>}</div></div>
              <div className="setup-grid">
                <ol className="setup-steps">
                  {a.steps.map((st, i) => (
                    <li key={i}>
                      <div>
                        <b>{st.title}</b>
                        <p>{st.body}</p>
                        {st.link && <a className="small" href={st.link.href} target="_blank" rel="noopener">{st.link.label} <Icon name="ext" size="sm" /></a>}
                        {st.copy && <CopyField value={copy[st.copy]} label={st.copy === "callback" ? "ลิงก์รับกลับ (Redirect / Callback URI)" : st.copy === "domain" ? "โดเมน" : "ลิงก์เว็บไซต์"} />}
                      </div>
                    </li>
                  ))}
                </ol>
                <div style={{ display: "grid", gap: 12 }}>
                  <ActionForm action={saveAppAction} className="card" style={{ display: "grid", gap: 10, background: "var(--surface-2)" }}>
                    <input type="hidden" name="app" value={a.key} />
                    {a.fields.map((f) => (
                      <div className="field" key={f.name}>
                        <label htmlFor={`${a.key}-${f.name}`}>{f.label}{f.optional && <span className="faint"> (ไม่บังคับ)</span>} {s.filled[f.name] && <span className="pill t-ok plain">บันทึกแล้ว</span>}</label>
                        {f.multiline
                          ? <textarea className="textarea" id={`${a.key}-${f.name}`} name={f.name} placeholder={s.filled[f.name] ? "บันทึกแล้ว · วางใหม่เฉพาะเมื่อต้องการเปลี่ยน" : f.placeholder} autoComplete="off" spellCheck={false} style={{ minHeight: 90, fontFamily: "var(--f-mono)", fontSize: 12 }} />
                          : <input className="input" id={`${a.key}-${f.name}`} name={f.name} type={f.secret ? "password" : "text"} autoComplete="off" defaultValue={f.secret ? "" : s.shown[f.name] ?? ""} placeholder={f.secret && s.filled[f.name] ? "บันทึกแล้ว · เว้นว่างถ้าไม่เปลี่ยน" : f.placeholder} />}
                        {f.help && <span className="hint">{f.help}</span>}
                      </div>
                    ))}
                    <div className="row" style={{ gap: 8 }}><Submit><Icon name="check" size="sm" />บันทึก</Submit>{s.updatedAt && <span className="small muted">แก้ล่าสุด {formatThai(s.updatedAt, "datetime")}</span>}</div>
                  </ActionForm>
                  <ActionForm action={testAppAction}>
                    <input type="hidden" name="app" value={a.key} />
                    <Submit className="btn"><Icon name="refresh" size="sm" />ทดสอบรหัสที่บันทึกไว้</Submit>
                  </ActionForm>
                  {s.serviceEmail && <CopyField value={s.serviceEmail} label="อีเมล Service Account (เพิ่มเป็นผู้มีสิทธิ์อ่านใน GA4 ของแต่ละเว็บ)" />}
                </div>
              </div>
            </section>
          );
        })}
        <p className="small muted">LINE OA และ Lemon8 ไม่ต้องตั้งค่าในหน้านี้: LINE ใช้โทเค็นของแต่ละ OA ที่แอดมินโปรเจกต์วางในหน้าช่องทาง ส่วน Lemon8 ไม่มี API</p>
      </div>
    </div>
  );
}
