import { PgBoss } from "pg-boss";

export const Q = {
  scan: "scan-scheduled", publish: "publish-channel", dueSoon: "due-soon",
  /** ดึงสถิติจาก API ทุก 6 ชม. / ทันทีหลังเชื่อมต่อ / เตือนการเชื่อมต่อใกล้หมดอายุ */
  sync: "sync-metrics", syncOne: "sync-channel", expiry: "connection-expiry",
} as const;

let boss: PgBoss | undefined;
let starting: Promise<PgBoss> | undefined;

/** pg-boss สำหรับส่งงานเข้าคิวจากเว็บ (worker แยก process เป็นคนทำงาน) */
export async function getBoss(): Promise<PgBoss> {
  if (boss) return boss;
  starting ??= (async () => {
    const b = new PgBoss(process.env.DATABASE_URL!);
    b.on("error", (e) => console.error("[pg-boss]", e));
    await b.start();
    await ensureQueues(b);
    boss = b;
    return b;
  })();
  return starting;
}

export async function ensureQueues(b: PgBoss) {
  for (const [name, opts] of [
    [Q.scan, {}],
    [Q.publish, { retryLimit: 2, retryDelay: 60, retryBackoff: true }],
    [Q.dueSoon, {}],
    [Q.sync, {}],
    [Q.syncOne, { retryLimit: 1, retryDelay: 60 }],
    [Q.expiry, {}],
  ] as const) {
    if (!(await b.getQueue(name))) await b.createQueue(name, opts);
  }
}

export async function enqueueChannelPublishes(ids: string[]) {
  if (!ids.length) return;
  const b = await getBoss();
  for (const id of ids) await b.send(Q.publish, { id });
}

/** ขอให้ worker ดึงสถิติช่องทางนี้ทันที (หลังเชื่อมต่อเสร็จ) */
export async function enqueueChannelSync(channelId: string | undefined) {
  if (!channelId) return;
  try { await (await getBoss()).send(Q.syncOne, { channelId }); } catch (e) { console.error("[sync] enqueue failed", e); }
}
