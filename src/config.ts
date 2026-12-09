import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const candidateDir = path.resolve(__dirname, "..");

export const BASE_DIR = fs.existsSync(path.join(candidateDir, "views")) ? candidateDir : process.cwd();
export const VIEWS_DIR = path.join(BASE_DIR, "views");
export const STATIC_DIR = path.join(BASE_DIR, "static");

export const PORT = Number(process.env.PORT) || 3000;
export const SUPABASE_URL = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
export const SUPABASE_SERVICE_KEY = (process.env.SUPABASE_SERVICE_KEY || "").trim();
export const SECRET_KEY = process.env.SECRET_KEY || "everwork-super-secret-key-2026";
export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "admin@infinitywork.com").toLowerCase();

export const REFERRAL_NEW_USER_BONUS = 20.0;
export const REFERRAL_OWNER_BONUS = 5.0;
export const REFERRAL_WITHDRAW_BONUS_RATE = 0.10;

export const OFFICIAL_CHANNEL_URL = "https://t.me/EverWork_Official";
export const SUPPORT_URL = "https://t.me/help_EverWork";

export const SITE_URL = process.env.SITE_URL || "https://www.everwork.shop";
