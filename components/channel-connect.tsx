"use client";

import { useState } from "react";
import type { FormField } from "@/src/connect/types";
import { ActionForm } from "./action-form";
import { Icon } from "./icon";
import { Submit } from "./submit";
import type { ActionResult } from "@/src/server/act";

type Action = (s: ActionResult, f: FormData) => Promise<ActionResult>;

/** ช่องทางที่เชื่อมด้วยการกรอกข้อมูล (YouTube, LINE OA, เว็บไซต์) */
export function ConnectForm({ name, projectId, platform, fields, action, relabel }: { name: string; projectId: string; platform: string; fields: FormField[]; action: Action; relabel?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn primary" onClick={() => setOpen(true)}><Icon name="link" size="sm" />{relabel ? "เชื่อมต่อใหม่" : `เชื่อมต่อ ${name}`}</button>;
  return (
    <div className="modal-wrap">
      <div className="scrim" onClick={() => setOpen(false)} />
      <div className="modal" role="dialog" aria-modal="true" aria-label={`เชื่อมต่อ ${name}`} style={{ zIndex: 51, width: "min(560px, 100%)" }}>
        <ActionForm action={async (s, f) => { const r = await action(s, f); if (r?.ok) setOpen(false); return r; }}>
          <div className="m-head"><h2>เชื่อมต่อ {name}</h2><button type="button" className="btn icon ghost" style={{ marginLeft: "auto" }} onClick={() => setOpen(false)} aria-label="ปิด"><Icon name="x" /></button></div>
          <div className="m-body">
            <input type="hidden" name="projectId" value={projectId} />
            <input type="hidden" name="platform" value={platform} />
            {fields.map((f) => (
              <div className="field" key={f.name}>
                <label htmlFor={`cf-${f.name}`}>{f.label}{f.optional && <span className="faint"> (ไม่บังคับ)</span>}</label>
                {f.multiline
                  ? <textarea className="textarea" id={`cf-${f.name}`} name={f.name} placeholder={f.placeholder} required={!f.optional} autoComplete="off" spellCheck={false} style={{ minHeight: 90, fontFamily: "var(--f-mono)", fontSize: 12 }} />
                  : <input className="input" id={`cf-${f.name}`} name={f.name} placeholder={f.placeholder} required={!f.optional} autoComplete="off" type={f.secret ? "password" : "text"} />}
                {f.help && <span className="hint">{f.help}</span>}
              </div>
            ))}
            <p className="small muted">ระบบจะลองเรียกแพลตฟอร์มด้วยข้อมูลนี้ก่อนบันทึก ถ้าไม่ผ่านจะบอกวิธีแก้</p>
          </div>
          <div className="m-foot">
            <button type="button" className="btn" onClick={() => setOpen(false)}>ยกเลิก</button>
            <Submit><Icon name="check" size="sm" />ตรวจและบันทึก</Submit>
          </div>
        </ActionForm>
      </div>
    </div>
  );
}

/** ปุ่มยืนยันสองจังหวะ (ไม่ใช้ confirm() ของเบราว์เซอร์) */
export function ConfirmAction({ action, label, confirm, hidden, tone = "bad" }: { action: Action; label: string; confirm: string; hidden: Record<string, string>; tone?: "bad" | "ghost" }) {
  const [ask, setAsk] = useState(false);
  if (!ask) return <button type="button" className={`btn sm ${tone}`} onClick={() => setAsk(true)}>{label}</button>;
  return (
    <ActionForm action={action} className="row" style={{ gap: 6 }}>
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <span className="small">{confirm}</span>
      <Submit className="btn sm bad">ยืนยัน</Submit>
      <button type="button" className="btn sm" onClick={() => setAsk(false)}>ยกเลิก</button>
    </ActionForm>
  );
}

/** ช่องแสดงลิงก์พร้อมปุ่มคัดลอก */
export function CopyField({ value, label }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copy-field">
      {label && <span className="small muted">{label}</span>}
      <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
        <input className="input" readOnly value={value} onFocus={(e) => e.currentTarget.select()} style={{ fontFamily: "var(--f-mono)", fontSize: 12.5 }} aria-label={label ?? "ลิงก์"} />
        <button type="button" className="btn sm" onClick={() => {
          if (!navigator.clipboard) return;
          navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }).catch(() => {});
        }}>
          <Icon name={done ? "check" : "copy"} size="sm" />{done ? "คัดลอกแล้ว" : "คัดลอก"}
        </button>
      </div>
    </div>
  );
}
