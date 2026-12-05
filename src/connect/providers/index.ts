import type { Platform } from "../../db/constants";
import type { Provider } from "../types";
import { web, youtube } from "./google";
import { line } from "./line";
import { facebook, instagram } from "./meta";
import { tiktok } from "./tiktok";
import { x } from "./x";

/** ตัวเชื่อมต่อของแต่ละช่องทาง (Lemon8 ไม่มี API จึงไม่มีตัวเชื่อม) */
export const PROVIDERS: Partial<Record<Platform, Provider>> = { facebook, instagram, youtube, tiktok, x, line, web };

export const providerOf = (p: Platform): Provider | undefined => PROVIDERS[p];
