import type { Platform } from "../db/constants";
import type { AppKey, FormField } from "./types";

export type SetupStep = { title: string; body: string; link?: { href: string; label: string }; copy?: "callback" | "domain" | "site" };

export type AppDef = {
  key: AppKey;
  name: string;
  platforms: Platform[];
  /** แอปที่ต้องมีลิงก์รับกลับ (OAuth) */
  oauth: boolean;
  fields: (FormField & { optional?: boolean })[];
  /** ต้องรอแพลตฟอร์มอนุมัติไหม และทำยังไงให้ไม่ต้องรอ */
  noReview: string;
  steps: SetupStep[];
  cost?: string;
};

export const callbackPath = (app: AppKey) => `/api/connect/callback/${app}`;

/**
 * คู่มือสมัครแอปนักพัฒนา (ทำครั้งเดียวต่อระบบ โดยเจ้าของระบบ)
 * หน้าตาเว็บของแต่ละแพลตฟอร์มเปลี่ยนบ่อย ถ้าชื่อเมนูไม่ตรง ให้ค้นด้วยชื่อภาษาอังกฤษที่อยู่ในวงเล็บ
 */
export const APPS: AppDef[] = [
  {
    key: "meta", name: "Meta (Facebook + Instagram)", platforms: ["facebook", "instagram"], oauth: true,
    fields: [
      { name: "appId", label: "App ID", placeholder: "เช่น 1234567890123456" },
      { name: "appSecret", label: "App Secret", secret: true },
      { name: "configId", label: "Configuration ID (ถ้ามี)", optional: true, help: "ใส่เฉพาะเมื่อแอปบังคับใช้ Facebook Login for Business แบบ Configuration ถ้าไม่มีปล่อยว่าง" },
    ],
    noReview: "ไม่ต้องส่ง App Review: ให้แอปอยู่โหมด Development แล้วเพิ่มทุกคนที่จะกดเชื่อมต่อเป็น Tester หรือ Developer ของแอป (Meta อนุญาตให้คนที่มีบทบาทในแอปใช้ได้ทุกสิทธิ์)",
    steps: [
      { title: "เข้าเว็บนักพัฒนาของ Meta", body: "ล็อกอินด้วยบัญชี Facebook ที่เป็นแอดมินเพจของบริษัท แล้วกด “สร้างแอป” (Create app)", link: { href: "https://developers.facebook.com/apps", label: "เปิด Meta for Developers" } },
      { title: "เลือกการใช้งาน", body: "ตั้งชื่อแอป เช่น “Content Studio CosMD” ใส่อีเมลติดต่อ ในหน้าเลือก Use case ให้ติ๊ก “จัดการทุกอย่างในเพจของคุณ” (Manage everything on your Page) และ “จัดการข้อความและเนื้อหาบน Instagram” (Manage messaging & content on Instagram) เลือก Business portfolio ของบริษัท (ถ้ามี) แล้วกดสร้างแอป" },
      { title: "เพิ่มสิทธิ์ที่ระบบใช้", body: "เมนูซ้าย Use cases > กด Customize ที่ Manage everything on your Page > เพิ่ม pages_show_list, pages_read_engagement, read_insights, pages_manage_posts, business_management และใน Use case ของ Instagram (แบบ API setup with Facebook login) เพิ่ม instagram_basic, instagram_manage_insights, instagram_content_publish" },
      { title: "ใส่ลิงก์รับกลับ", body: "เมนู Facebook Login for Business > Settings > ช่อง Valid OAuth Redirect URIs วางลิงก์ด้านล่าง เปิด Client OAuth login และ Web OAuth login ให้เป็น Yes แล้วกด Save changes", copy: "callback" },
      { title: "ใส่โดเมนเว็บ", body: "App settings > Basic > ช่อง App domains วางโดเมนด้านล่าง กด Save changes", copy: "domain" },
      { title: "เพิ่มทีมเป็นผู้ทดสอบ", body: "App roles > Roles > Add People > เลือก Tester ใส่ชื่อหรืออีเมล Facebook ของทุกคนที่จะกดเชื่อมต่อ แต่ละคนต้องเข้าไปกดยอมรับคำเชิญที่ developers.facebook.com/requests ก่อน (คนที่สร้างแอปเป็น Admin อยู่แล้ว)", link: { href: "https://developers.facebook.com/requests", label: "หน้ายอมรับคำเชิญ" } },
      { title: "คัดลอกรหัสมาวาง", body: "App settings > Basic > คัดลอก App ID และกด Show ที่ App Secret แล้วคัดลอก มาวางในช่องด้านล่าง กดบันทึก แล้วกดทดสอบ" },
    ],
  },
  {
    key: "tiktok", name: "TikTok", platforms: ["tiktok"], oauth: true,
    fields: [
      { name: "clientKey", label: "Client key" },
      { name: "clientSecret", label: "Client secret", secret: true },
    ],
    noReview: "ไม่ต้องรอตรวจ: ใช้โหมด Sandbox แล้วเพิ่มบัญชี TikTok ของบริษัทเป็น Target user (ได้สูงสุด 10 บัญชี) ถ้าต้องการไม่จำกัดค่อยส่งตรวจโหมด Production ภายหลัง",
    steps: [
      { title: "เข้าเว็บนักพัฒนาของ TikTok", body: "ล็อกอิน (สมัครด้วยอีเมลบริษัทได้) > รูปโปรไฟล์มุมขวาบน > Manage apps > Connect an app เลือกประเภท Web", link: { href: "https://developers.tiktok.com/apps", label: "เปิด TikTok for Developers" } },
      { title: "สร้าง Sandbox", body: "ในหน้าแอป สลับไปที่ Sandbox (มุมซ้ายบน) > Create sandbox ตั้งชื่ออะไรก็ได้ ขั้นต่อไปทั้งหมดทำในหน้า Sandbox นี้" },
      { title: "กรอกข้อมูลแอป", body: "App details: ใส่ชื่อ ไอคอน หมวดหมู่ ลิงก์เว็บไซต์บริษัท และลิงก์ Terms / Privacy policy ของเว็บบริษัท Platforms ติ๊ก Web แล้ววางลิงก์เว็บด้านล่าง", copy: "site" },
      { title: "เพิ่ม Login Kit และสิทธิ์อ่านวิดีโอ", body: "Products > Add products > เพิ่ม Login Kit และ Display API (บางบัญชีแสดงชื่อเป็น TikTok API) > ใน Login Kit ช่อง Redirect URI (Web) วางลิงก์ด้านล่าง > Scopes ติ๊ก user.info.basic และ video.list", copy: "callback" },
      { title: "เพิ่มบัญชี TikTok ของบริษัท", body: "Sandbox settings > Target users > Add account แล้วล็อกอินบัญชี TikTok ของบริษัท กด Apply changes (รายชื่ออาจใช้เวลาขึ้นถึง 1 ชม.)" },
      { title: "คัดลอกรหัสมาวาง", body: "Credentials ของ Sandbox > คัดลอก Client key และ Client secret มาวางด้านล่าง กดบันทึก แล้วกดทดสอบ" },
    ],
  },
  {
    key: "x", name: "X (Twitter)", platforms: ["x"], oauth: true,
    fields: [
      { name: "clientId", label: "OAuth 2.0 Client ID" },
      { name: "clientSecret", label: "OAuth 2.0 Client Secret", secret: true },
    ],
    noReview: "ไม่ต้องรออนุมัติ แต่ X คิดเงินตามการใช้งาน ต้องซื้อเครดิตก่อน แนะนำตั้งวงเงินสูงสุดต่อเดือนไว้",
    cost: "ทุกครั้งที่ระบบดึงตัวเลข (ทุก 6 ชม.) จะใช้เครดิตตามจำนวนโพสต์ โพสต์ไม่กี่สิบโพสต์ต่อเดือนใช้เงินน้อยมาก",
    steps: [
      { title: "เข้า Developer Console ของ X", body: "ล็อกอินด้วยบัญชี X ของบริษัท สมัครบัญชีนักพัฒนา แล้วเติมเครดิต (Billing) และตั้ง Spending limit", link: { href: "https://developer.x.com/en/portal/dashboard", label: "เปิด X Developer Console" } },
      { title: "สร้างแอป", body: "สร้าง Project และ App ใหม่ ตั้งชื่อ เช่น Content Studio" },
      { title: "ตั้งค่าการล็อกอิน", body: "App settings > User authentication settings > Set up: App permissions เลือก Read, Type of App เลือก Web App, Automated App or Bot (Confidential client), ช่อง Callback URI วางลิงก์ด้านล่าง ช่อง Website URL ใส่เว็บบริษัท แล้วกด Save", copy: "callback" },
      { title: "คัดลอกรหัสมาวาง", body: "Keys and tokens > OAuth 2.0 Client ID and Client Secret > คัดลอกทั้งสองค่ามาวางด้านล่าง (Client Secret แสดงครั้งเดียว ถ้าหายให้กด Regenerate)" },
    ],
  },
  {
    key: "google", name: "Google (YouTube + เว็บไซต์ GA4)", platforms: ["youtube", "web"], oauth: false,
    fields: [
      { name: "apiKey", label: "YouTube API key", secret: true, optional: true, help: "ใช้ดึงยอดวิว ไลก์ คอมเมนต์ของวิดีโอ" },
      { name: "serviceAccount", label: "กุญแจ Service Account (เนื้อหาไฟล์ .json)", secret: true, multiline: true, optional: true, help: "ใช้ดึงยอดวิวหน้าเว็บจาก Google Analytics 4" },
    ],
    noReview: "ไม่ต้องผ่านการตรวจแอปของ Google และไม่หมดอายุ เพราะใช้ API key กับ Service Account แทนการล็อกอิน",
    steps: [
      { title: "สร้างโปรเจกต์ใน Google Cloud", body: "ล็อกอินด้วยบัญชี Google ของบริษัท > เลือกโปรเจกต์มุมซ้ายบน > New project ตั้งชื่อ Content Studio > Create (ไม่ต้องผูกบัตร)", link: { href: "https://console.cloud.google.com/projectcreate", label: "เปิด Google Cloud Console" } },
      { title: "เปิดใช้ API 3 ตัว", body: "APIs & Services > Library ค้นหาแล้วกด Enable ทีละตัว: YouTube Data API v3, Google Analytics Data API, Google Analytics Admin API", link: { href: "https://console.cloud.google.com/apis/library", label: "เปิด API Library" } },
      { title: "สร้าง YouTube API key", body: "APIs & Services > Credentials > Create credentials > API key > กด Edit API key > API restrictions เลือก Restrict key ติ๊ก YouTube Data API v3 > Save แล้วคัดลอกคีย์มาวางในช่อง YouTube API key", link: { href: "https://console.cloud.google.com/apis/credentials", label: "เปิดหน้า Credentials" } },
      { title: "สร้าง Service Account สำหรับ GA4", body: "IAM & Admin > Service Accounts > Create service account ตั้งชื่อ content-studio-ga4 > Done (ไม่ต้องให้ Role) > กดเข้าไปที่ Service Account นั้น > แท็บ Keys > Add key > Create new key > JSON ไฟล์จะดาวน์โหลดลงเครื่อง เปิดไฟล์ด้วย TextEdit คัดลอกทั้งหมดมาวางในช่องกุญแจ", link: { href: "https://console.cloud.google.com/iam-admin/serviceaccounts", label: "เปิดหน้า Service Accounts" } },
      { title: "ให้ Service Account อ่าน GA4 ได้", body: "ทำทีละเว็บไซต์: Google Analytics > ผู้ดูแลระบบ (รูปเฟือง) > การจัดการสิทธิ์เข้าถึงพร็อพเพอร์ตี้ > ปุ่ม + > เพิ่มผู้ใช้ ใส่อีเมล Service Account (ระบบแสดงให้หลังบันทึก) บทบาท “ผู้มีสิทธิ์อ่าน” (Viewer) > เพิ่ม", link: { href: "https://analytics.google.com/", label: "เปิด Google Analytics" } },
    ],
  },
];

export const appOf = (key: AppKey) => APPS.find((a) => a.key === key)!;
