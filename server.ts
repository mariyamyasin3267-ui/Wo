import crypto from "crypto";
import zlib from "zlib";
import express, { type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import multer from "multer";

import {
  PORT,
  VIEWS_DIR,
  STATIC_DIR,
  ADMIN_EMAIL,
  REFERRAL_NEW_USER_BONUS,
  REFERRAL_OWNER_BONUS,
  REFERRAL_WITHDRAW_BONUS_RATE,
  OFFICIAL_CHANNEL_URL,
  SUPPORT_URL,
  SECRET_KEY,
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY,
} from "./src/config.js";
import { db } from "./src/db.js";
import { uploadWithLoadBalancer } from "./src/imgbb.js";
import {
  hashPassword,
  verifyPassword,
  generateReferralCode,
  createSessionToken,
  decodeSessionTokenDetails,
  SESSION_DURATION_MS,
  setFlash,
  popFlashes,
  isValidEmailFormat,
  isDisposableEmail,
  canonicalizeEmail,
  createSignupFormToken,
  verifySignupFormToken,
} from "./src/security.js";

const app = express();
app.set("trust proxy", 1);
app.set("etag", false);
app.set("view engine", "ejs");
app.set("views", VIEWS_DIR);

app.use((req: Request, res: Response, next) => {
  const p = req.path || "";
  if (
    !p.startsWith("/static/") &&
    !p.startsWith("/pwa-icon") &&
    p !== "/favicon.ico" &&
    p !== "/manifest.json" &&
    p !== "/sw.js"
  ) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
  }
  next();
});

app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use("/static", express.static(STATIC_DIR));

const upload = multer({ storage: multer.memoryStorage() });

const DAILY_GAME_LIMIT_RUNS = 7;

let cachedSiteLinks: { value: { support_url: string; channel_url: string }; fetchedAt: number } | null = null;
let siteLinksInflight: Promise<{ support_url: string; channel_url: string }> | null = null;

async function getDynamicSiteLinks(): Promise<{ support_url: string; channel_url: string }> {
  const now = Date.now();
  if (cachedSiteLinks && now - cachedSiteLinks.fetchedAt < 30_000) {
    return cachedSiteLinks.value;
  }
  if (siteLinksInflight) return siteLinksInflight;

  siteLinksInflight = (async () => {
    let supportUrl = SUPPORT_URL;
    let channelUrl = OFFICIAL_CHANNEL_URL;
    try {
      const rows = await db.select("site_settings", {
        inFilters: { key: ["support_url", "channel_url"] },
        columns: "key,value",
      });
      for (const r of rows) {
        if (r.key === "support_url" && r.value) supportUrl = String(r.value);
        if (r.key === "channel_url" && r.value) channelUrl = String(r.value);
      }
    } catch {}
    const val = { support_url: supportUrl, channel_url: channelUrl };
    cachedSiteLinks = { value: val, fetchedAt: Date.now() };
    return val;
  })().finally(() => {
    siteLinksInflight = null;
  });

  return siteLinksInflight;
}

app.use(async (req: Request, res: Response, next) => {
  const p = req.path || "";
  if (
    req.method === "GET" &&
    !p.startsWith("/static/") &&
    !p.startsWith("/api/") &&
    !p.startsWith("/pwa-icon") &&
    p !== "/favicon.ico" &&
    p !== "/manifest.json" &&
    p !== "/sw.js"
  ) {
    const links = await getDynamicSiteLinks();
    res.locals.support_url = links.support_url;
    res.locals.channel_url = links.channel_url;
  }
  next();
});

const PRO_PACKAGES: Record<string, any> = {
  silver: { key: "silver", name: "Silver Pass", price: 100.0, days: 7, daily_claim: 12.0, min_withdraw: 200.0 },
  gold: { key: "gold", name: "Gold Pass", price: 180.0, days: 10, daily_claim: 22.0, min_withdraw: 100.0 },
  platinum: { key: "platinum", name: "Platinum Pro", price: 300.0, days: 14, daily_claim: 35.0, min_withdraw: 50.0 },
  diamond: { key: "diamond", name: "Diamond Elite", price: 500.0, days: 21, daily_claim: 55.0, min_withdraw: 50.0 },
  royal: { key: "royal", name: "Royal Sovereign", price: 800.0, days: 30, daily_claim: 85.0, min_withdraw: 30.0 },
};

const PREMIUM_TASKS_CATALOG = [
  { title: "YouTube ভিডিও ৩ মিনিট দেখে লাইক ও সাবস্ক্রাইব", category: "YouTube", rate: 25.0, time: "৩ মিনিট", icon: "fa-youtube" },
  { title: "Facebook পেজ ফলো, লাইক ও পোস্টে রিঅ্যাক্ট", category: "Facebook", rate: 22.0, time: "২ মিনিট", icon: "fa-facebook-f" },
  { title: "মোবাইল ইন্টারনেট স্পিড ও নেটওয়ার্ক অভিজ্ঞতা জরিপ", category: "Survey", rate: 25.0, time: "৩ মিনিট", icon: "fa-clipboard-question" },
  { title: "Play Store থেকে অ্যাপ ডাউনলোড ও রেজিস্ট্রেশন", category: "Apps", rate: 60.0, time: "৫ মিনিট", icon: "fa-mobile-screen-button" },
  { title: "Play Store-এ অ্যাপের ৫-স্টার রেটিং ও রিভিউ", category: "Review", rate: 38.0, time: "৩ মিনিট", icon: "fa-star" },
  { title: "নতুন ফ্রেশ Gmail অ্যাকাউন্ট তৈরি ও তথ্য জমা", category: "Account", rate: 55.0, time: "৫ মিনিট", icon: "fa-user-plus" },
  { title: "Google Form ওপেন করে সহজ তথ্য পূরণ ও সাবমিট", category: "Form Open", rate: 24.0, time: "২ মিনিট", icon: "fa-file-pen" },
  { title: "অফিশিয়াল পার্টনার ওয়েবসাইটে নতুন অ্যাকাউন্ট ভেরিফাই", category: "Account", rate: 75.0, time: "৬ মিনিট", icon: "fa-user-check" },
];

const COMING_SOON_TASKS: Record<string, {
  title: string;
  badge: string;
  icon: string;
  color: string;
  accent_bg: string;
  rate_est: string;
  desc: string;
  features: string[];
}> = {
  "gmail-sell": {
    title: "Gmail Account Sell",
    badge: "জিমেইল বিক্রয় মার্কেটপ্লেস",
    icon: "fa-solid fa-envelope",
    color: "text-red-600 bg-red-100 border-red-200",
    accent_bg: "from-red-500/10 via-rose-50/50 to-white",
    rate_est: "৳৮ – ৳২৫ প্রতি জিমেইল",
    desc: "ফ্রেশ ও পুরোনো Gmail অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে সাবমিট করে সরাসরি টাকা আয় করার সহজ প্ল্যাটফর্ম। কোনো থার্ড পার্টি ঝামেলা ছাড়াই নির্ভুল ও নিরাপদ ভেরিফিকেশন সিস্টেম চালু হচ্ছে।",
    features: [
      "বাল্ক (একসাথে একাধিক) জিমেইল সাবমিশন সুবিধা",
      "অটোমেটিক ক্রেডেনশিয়াল টেস্ট ও দ্রুত ভেরিফিকেশন",
      "অ্যাকাউন্ট নিশ্চিত হওয়ামাত্রই ওয়ালেটে সরাসরি টাকা যুক্ত",
    ],
  },
  "github-sell": {
    title: "GitHub Account Sell",
    badge: "গিটহাব অ্যাকাউন্ট সেল হাব",
    icon: "fa-brands fa-github",
    color: "text-slate-900 bg-slate-200 border-slate-300",
    accent_bg: "from-slate-600/10 via-slate-50/50 to-white",
    rate_est: "৳৫০ – ৳৩০০ প্রতি অ্যাকাউন্ট",
    desc: "আপনার পুরোনো বা অ্যাক্টিভ GitHub অ্যাকাউন্ট উচ্চ বাজারমূল্যে বিক্রি করার নিরাপদ সার্ভিস। অ্যাকাউন্টের বয়স ও কন্ট্রিবিউশন অনুযায়ী সেরা রেট প্রদান করা হবে।",
    features: [
      "অ্যাকাউন্টের অ্যাক্টিভিটি ও বয়স অনুপাতে সর্বোচ্চ রেট",
      "১০০% নিরাপদ অ্যাকাউন্ট ট্রান্সফার ও ডেডিকেটেড রিভিউ",
      "যেকোনো সময় bKash, Nagad ও Rocket-এ ০% ফিতে উইথড্র",
    ],
  },
};

async function getSettingValue(key: string, fallback: string): Promise<string> {
  try {
    const row = await db.select("site_settings", { filters: { key }, single: true });
    if (row && row.value !== undefined && row.value !== null && String(row.value).trim() !== "") {
      return String(row.value).trim();
    }
  } catch {}
  return fallback;
}

async function setSettingValue(key: string, value: string): Promise<void> {
  const existing = await db.select("site_settings", { filters: { key }, single: true });
  if (existing) await db.update("site_settings", { key }, { value });
  else await db.insert("site_settings", { key, value });
  if (key === "support_url" || key === "channel_url") {
    cachedSiteLinks = null;
  }
}

type PaymentGatewayKey = "bkash" | "nagad" | "rocket";

interface PaymentGatewayConfig {
  key: PaymentGatewayKey;
  label: string;
  bnLabel: string;
  enabled: boolean;
  account: string;
  accountLabel: string;
  placeholder: string;
  instruction: string;
  senderLabel: string;
  senderPlaceholder: string;
  trxLabel: string;
  trxPlaceholder: string;
  accentHex: string;
  badgeBg: string;
}

const PAYMENT_GATEWAY_DEFS: Omit<PaymentGatewayConfig, "enabled" | "account">[] = [
  {
    key: "bkash",
    label: "bKash",
    bnLabel: "বিকাশ (bKash)",
    accountLabel: "bKash Personal / Agent নম্বর",
    placeholder: "01XXXXXXXXX",
    instruction: "নিচের bKash নম্বরে নির্ধারিত টাকা Send Money করুন, তারপর আপনার নম্বর ও TrxID জমা দিন।",
    senderLabel: "যে bKash নম্বর থেকে পাঠিয়েছেন",
    senderPlaceholder: "01XXXXXXXXX",
    trxLabel: "bKash Transaction ID (TrxID)",
    trxPlaceholder: "যেমন: BKA8F3X92M",
    accentHex: "#0f172a",
    badgeBg: "bg-slate-100 text-slate-800 border-slate-200",
  },
  {
    key: "nagad",
    label: "Nagad",
    bnLabel: "নগদ (Nagad)",
    accountLabel: "Nagad Personal নম্বর",
    placeholder: "01XXXXXXXXX",
    instruction: "নিচের Nagad নম্বরে নির্ধারিত টাকা Send Money করুন, তারপর আপনার নম্বর ও TrxID জমা দিন।",
    senderLabel: "যে Nagad নম্বর থেকে পাঠিয়েছেন",
    senderPlaceholder: "01XXXXXXXXX",
    trxLabel: "Nagad Transaction ID (TrxID)",
    trxPlaceholder: "যেমন: 72K9M4XP",
    accentHex: "#ea580c",
    badgeBg: "bg-orange-50 text-orange-700 border-orange-200",
  },
  {
    key: "rocket",
    label: "Rocket",
    bnLabel: "রকেট (Rocket)",
    accountLabel: "Rocket অ্যাকাউন্ট নম্বর",
    placeholder: "01XXXXXXXXX",
    instruction: "নিচের Rocket নম্বরে নির্ধারিত টাকা Send Money করুন, তারপর আপনার নম্বর ও TrxID জমা দিন।",
    senderLabel: "যে Rocket নম্বর থেকে পাঠিয়েছেন",
    senderPlaceholder: "01XXXXXXXXX",
    trxLabel: "Rocket Transaction ID (TrxID)",
    trxPlaceholder: "যেমন: RC9281745",
    accentHex: "#7e22ce",
    badgeBg: "bg-purple-50 text-purple-700 border-purple-200",
  },
];

async function getPaymentGateways(): Promise<PaymentGatewayConfig[]> {
  const rows = await db.select("site_settings");
  const map: Record<string, string> = {};
  for (const r of rows) map[String(r.key)] = String(r.value ?? "");

  return PAYMENT_GATEWAY_DEFS.map((def) => {
    const enabledRaw = map[`pg_${def.key}_enabled`];
    const accountRaw = map[`pg_${def.key}_account`];
    const defaultEnabled = def.key === "bkash" ? "1" : "0";
    const defaultAccount = def.key === "bkash" ? "01618897806" : "";
    const enabled = (enabledRaw !== undefined ? enabledRaw : defaultEnabled) === "1";
    const account = (accountRaw !== undefined ? accountRaw : defaultAccount).trim();
    return {
      ...def,
      enabled,
      account,
    };
  });
}

// ---------------- HELPERS ----------------

const SESSION_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;
let cachedSharedSessionSecret: { value: string; fetchedAt: number } | null = null;
let sharedSessionSecretPromise: Promise<string | null> | null = null;

function getStaticFallbackSecrets(): string[] {
  const rawPrev = String(process.env.PREVIOUS_SECRET_KEYS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set([SECRET_KEY, ...rawPrev].map((s) => String(s || "").trim()).filter(Boolean)));
}

async function getSharedSessionSecret(): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return null;
  const now = Date.now();
  if (cachedSharedSessionSecret && now - cachedSharedSessionSecret.fetchedAt < 5 * 60_000) {
    return cachedSharedSessionSecret.value;
  }
  if (sharedSessionSecretPromise) return sharedSessionSecretPromise;

  sharedSessionSecretPromise = (async () => {
    try {
      const existing = await db.select("site_settings", {
        filters: { key: "session_signing_secret" },
        single: true,
      });
      const existingVal = String(existing?.value || "").trim();
      if (existingVal.length >= 16) {
        cachedSharedSessionSecret = { value: existingVal, fetchedAt: Date.now() };
        return existingVal;
      }

      const generated = crypto.randomBytes(32).toString("hex");
      try {
        await db.insert("site_settings", { key: "session_signing_secret", value: generated });
        cachedSharedSessionSecret = { value: generated, fetchedAt: Date.now() };
        return generated;
      } catch {
        const raced = await db.select("site_settings", {
          filters: { key: "session_signing_secret" },
          single: true,
        });
        const racedVal = String(raced?.value || "").trim();
        if (racedVal.length >= 16) {
          cachedSharedSessionSecret = { value: racedVal, fetchedAt: Date.now() };
          return racedVal;
        }
      }
    } catch {}
    return null;
  })().finally(() => {
    sharedSessionSecretPromise = null;
  });

  return sharedSessionSecretPromise;
}

async function getSessionSecrets(): Promise<{ primary: string; all: string[] }> {
  const shared = await getSharedSessionSecret();
  const fallbacks = getStaticFallbackSecrets();
  const primary = shared || fallbacks[0] || SECRET_KEY;
  const all = Array.from(new Set([primary, ...fallbacks]));
  return { primary, all };
}

function isRequestHttps(req: Request): boolean {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return req.secure || proto === "https";
}

function setAuthCookie(req: Request, res: Response, token: string): void {
  res.cookie("iw_auth", token, {
    httpOnly: true,
    secure: isRequestHttps(req),
    maxAge: SESSION_DURATION_MS,
    sameSite: "lax",
    path: "/",
  });
}

async function getCurrentUser(req: Request, res?: Response): Promise<Record<string, any> | null> {
  const token = req.cookies?.iw_auth;
  if (!token) return null;
  const { primary, all } = await getSessionSecrets();
  const decoded = decodeSessionTokenDetails(token, all);
  if (!decoded) return null;
  try {
    const user = await db.select("users", { filters: { id: decoded.uid }, single: true });
    if (!user) return null;
    const targetRes = res || req.res;
    const needsRefresh = !decoded.matchedPrimary || decoded.exp - Date.now() < SESSION_RENEW_THRESHOLD_MS;
    if (targetRes && !targetRes.headersSent && needsRefresh) {
      setAuthCookie(req, targetRes, createSessionToken(Number(user.id), primary));
    }
    return user;
  } catch {
    return null;
  }
}

function getBaseUrl(req: Request): string {
  const host = req.get("host") || `localhost:${PORT}`;
  return `${req.protocol}://${host}/`;
}

function baseCtx(req: Request, res: Response, user: Record<string, any> | null = null, activeNav = "") {
  return {
    user,
    active_nav: activeNav,
    flashes: popFlashes(req, res),
    channel_url: res.locals.channel_url || OFFICIAL_CHANNEL_URL,
    support_url: res.locals.support_url || SUPPORT_URL,
    baseUrl: getBaseUrl(req),
  };
}

function redirectWithFlash(req: Request, res: Response, url: string, message: string, category = "success") {
  setFlash(req, res, message, category);
  return res.redirect(303, url);
}

function getBdTodayStr(): string {
  const bdNow = new Date(Date.now() + 6 * 3600_000);
  return bdNow.toISOString().slice(0, 10);
}

function isoToBdDate(isoStr?: string | null): string {
  if (!isoStr) return "";
  try {
    const dt = new Date(isoStr);
    if (isNaN(dt.getTime())) return isoStr.slice(0, 10);
    const bd = new Date(dt.getTime() + 6 * 3600_000);
    return bd.toISOString().slice(0, 10);
  } catch {
    return String(isoStr).slice(0, 10);
  }
}

async function syncRunnerDailyLimit(user: Record<string, any>): Promise<{
  plays_used: number;
  plays_remaining: number;
  max_plays: number;
  active_claimed: boolean;
}> {
  const today = getBdTodayStr();
  if (user.game_play_date !== today) {
    await db.update("users", { id: user.id }, { game_play_date: today, game_plays_used: 0, game_active_claimed: false });
    user.game_play_date = today;
    user.game_plays_used = 0;
    user.game_active_claimed = false;
  }
  const used = Math.max(0, Math.min(DAILY_GAME_LIMIT_RUNS, Number(user.game_plays_used || 0)));
  return {
    plays_used: used,
    plays_remaining: Math.max(0, DAILY_GAME_LIMIT_RUNS - used),
    max_plays: DAILY_GAME_LIMIT_RUNS,
    active_claimed: Boolean(user.game_active_claimed),
  };
}

function getActiveProInfo(user: Record<string, any>) {
  const rawKey = String(user.pro_plan || "");
  const legacyMap: Record<string, string> = { starter: "gold", mid: "platinum", high: "diamond" };
  const planKey = PRO_PACKAGES[rawKey] ? rawKey : (legacyMap[rawKey] || "");
  const expStr = user.pro_expires_at;
  if (!planKey || !PRO_PACKAGES[planKey] || !expStr) return null;
  const expDt = new Date(expStr);
  if (!isNaN(expDt.getTime()) && expDt.getTime() > Date.now()) {
    const daysLeft = Math.max(1, Math.ceil((expDt.getTime() - Date.now()) / 86400_000));
    return { ...PRO_PACKAGES[planKey], expires_at: String(expStr).slice(0, 10), days_left: daysLeft };
  }
  return null;
}

function maskAccountNumber(acc: string): string {
  const s = (acc || "").trim();
  if (s.length <= 5) return s.length > 2 ? `${s[0]}•••${s[s.length - 1]}` : s;
  return `${s.slice(0, 3)}••••${s.slice(-4)}`;
}

async function getGlobalNotice(): Promise<string> {
  try {
    const row = await db.select("site_settings", { filters: { key: "global_notice" }, single: true });
    if (row?.value) return row.value;
  } catch {}
  try {
    const notices = await db.select("notices", { order: "is_pinned.desc,created_at.desc", limit: 1 });
    if (notices.length) return notices[0].content || notices[0].title;
  } catch {}
  return "নতুন কাজ ও ইভেন্ট লাইভ হয়েছে! নিয়মিত কাজ করে দ্রুত পেমেন্ট নিন।";
}

function getClientIp(req: Request): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff) return xff.split(",")[0].trim();
  return req.ip || "";
}

async function safeSelect(table: string, order = "id.asc") {
  try {
    return await db.select(table, { order });
  } catch {
    return [];
  }
}

async function safeCount(table: string, filters?: Record<string, any>) {
  try {
    return await db.count(table, filters);
  } catch {
    return 0;
  }
}

async function fetchLookupMapByIds(
  table: string,
  ids: Array<number | string | null | undefined>,
  columns = "*"
): Promise<Record<string, any>> {
  const uniqueIds = Array.from(
    new Set(
      ids
        .map((id) => (typeof id === "number" ? id : Number(id)))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  );
  if (!uniqueIds.length) return {};
  try {
    const rows = await db.select(table, { inFilters: { id: uniqueIds }, columns });
    return Object.fromEntries((rows || []).map((r: any) => [r.id, r]));
  } catch {
    return {};
  }
}

const actionLockQueues = new Map<string, Promise<void>>();
async function withActionLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = actionLockQueues.get(key) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current, () => current);
  actionLockQueues.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (actionLockQueues.get(key) === chained) {
      actionLockQueues.delete(key);
    }
  }
}

const runnerStartTimestamps = new Map<number, number>();
const signupIpHistory = new Map<string, number[]>();
const loginFailureMap = new Map<string, { count: number; firstAt: number; lockedUntil: number }>();

// ---------------- PUBLIC ROUTES ----------------

app.get("/", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  res.render("landing", baseCtx(req, res, user, "landing"));
});

app.get("/signup", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (user) return res.redirect(303, "/home");
  const ref = String(req.query.ref || "");
  const { primary } = await getSessionSecrets();
  res.render("signup", { ...baseCtx(req, res, null, "signup"), ref_code: ref, form_token: createSignupFormToken(Date.now(), primary) });
});

app.post("/signup", async (req: Request, res: Response) => {
  const {
    name = "",
    email = "",
    password = "",
    referral_code = "",
    device_id = "",
    lock_token = "",
    form_token = "",
    website_url = "",
  } = req.body;
  const nameClean = String(name).trim();
  const emailClean = String(email).trim().toLowerCase();
  const pwClean = String(password);
  const refInput = String(referral_code || "").trim().toUpperCase();
  const hasReferralCode = refInput.length > 0;
  const clientIp = getClientIp(req);

  if (hasReferralCode) {
    if (String(website_url || "").trim() !== "") {
      return redirectWithFlash(req, res, "/signup", "অবৈধ অনুরোধ পাওয়া গেছে। আবার চেষ্টা করুন।", "error");
    }
    const { all } = await getSessionSecrets();
    if (!verifySignupFormToken(String(form_token || ""), 0, 24 * 60 * 60 * 1000, all)) {
      return redirectWithFlash(req, res, "/signup", "সিকিউরিটি যাচাই ব্যর্থ হয়েছে। অনুগ্রহ করে পেজটি রিলোড করে আবার চেষ্টা করুন।", "error");
    }
    if (isDisposableEmail(emailClean)) {
      return redirectWithFlash(req, res, "/signup", "অস্থায়ী বা টেম্পোরারি ইমেইল ব্যবহার করা যাবে না! আপনার আসল ইমেইল দিন।", "error");
    }
  }

  if (nameClean.length < 2) {
    return redirectWithFlash(req, res, "/signup", "অনুগ্রহ করে আপনার সঠিক নাম লিখুন।", "error");
  }
  if (!isValidEmailFormat(emailClean)) {
    return redirectWithFlash(req, res, "/signup", "সঠিক ইমেইল ঠিকানা লিখুন (যেমন: name@gmail.com)।", "error");
  }
  if (pwClean.length < 4) {
    return redirectWithFlash(req, res, "/signup", "পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।", "error");
  }

  let deviceClean = String(device_id).trim() || req.cookies?.iw_device || "";
  if (deviceClean.length < 8) {
    const ua = req.headers["user-agent"] || "";
    const lang = req.headers["accept-language"] || "";
    deviceClean = crypto.createHash("sha256").update(`${ua}|${lang}|${clientIp}`).digest("hex").slice(0, 32);
  }
  const lockTokenClean = String(lock_token || req.cookies?.iw_lock_token || "").trim();

  if (hasReferralCode && clientIp) {
    const nowMs = Date.now();
    const recentSignups = (signupIpHistory.get(clientIp) || []).filter((t) => nowMs - t < 15 * 60_000);
    if (recentSignups.length >= 10) {
      signupIpHistory.set(clientIp, recentSignups);
      return redirectWithFlash(req, res, "/signup", "অল্প সময়ের মধ্যে অনেকগুলো অ্যাকাউন্ট তৈরি করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর চেষ্টা করুন।", "error");
    }
  }

  const canonicalNew = canonicalizeEmail(emailClean);
  return withActionLock(`signup:${canonicalNew}`, async () => {
    const existingEmail = await db.select("users", { filters: { email: emailClean }, single: true });
    if (existingEmail) {
      return redirectWithFlash(req, res, "/signup", "এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট তৈরি করা হয়েছে।", "error");
    }

    const initialBalance = REFERRAL_NEW_USER_BONUS;
    let validReferrer: any = null;
    let blockedSelfReferral = false;

    if (hasReferralCode) {
      const allUsers = await db.select("users");
      const hasCanonicalDup = allUsers.some((u: any) => canonicalizeEmail(String(u.email || "")) === canonicalNew);
      if (hasCanonicalDup) {
        return redirectWithFlash(req, res, "/signup", "এই ইমেইল ঠিকানা দিয়ে ইতিমধ্যেই একটি অ্যাকাউন্ট খোলা আছে।", "error");
      }

      const sameDeviceMap = new Map<number, any>();
      for (const u of allUsers) {
        const matchDev = deviceClean && u.device_id && String(u.device_id) === deviceClean;
        const matchLock = lockTokenClean && u.lock_token && String(u.lock_token) === lockTokenClean;
        if (matchDev || matchLock) {
          sameDeviceMap.set(Number(u.id), u);
        }
      }
      const sameDeviceCount = sameDeviceMap.size;
      if (sameDeviceCount >= 5) {
        return redirectWithFlash(
          req,
          res,
          "/signup",
          "নিরাপত্তার স্বার্থে একটি ডিভাইস থেকে রেফার কোডসহ সর্বোচ্চ ৫টি অ্যাকাউন্ট খোলা যায়।",
          "error"
        );
      }

      validReferrer = await db.select("users", { filters: { referral_code: refInput }, single: true });
      if (!validReferrer) {
        return redirectWithFlash(req, res, "/signup", "ভুল রেফারেল কোড দেওয়া হয়েছে!", "error");
      }
      const isSameDeviceAsReferrer =
        (validReferrer.device_id && validReferrer.device_id === deviceClean) ||
        (lockTokenClean && validReferrer.lock_token && validReferrer.lock_token === lockTokenClean);

      if (isSameDeviceAsReferrer) {
        validReferrer = null;
        blockedSelfReferral = true;
      }
    }

    let newRefCode = generateReferralCode();
    for (let tries = 0; tries < 10; tries++) {
      const clash = await db.select("users", { filters: { referral_code: newRefCode }, single: true });
      if (!clash) break;
      newRefCode = generateReferralCode();
    }
    const newLockToken = lockTokenClean || crypto.randomBytes(16).toString("hex");
    const newUser = await db.insert("users", {
      name: nameClean,
      email: emailClean,
      password_hash: hashPassword(pwClean),
      referral_code: newRefCode,
      referred_by: validReferrer ? refInput : null,
      device_id: deviceClean,
      signup_ip: clientIp || null,
      lock_token: newLockToken,
      balance: initialBalance,
      total_earned: initialBalance,
      is_admin: emailClean === ADMIN_EMAIL,
      avatar_url: null,
    });

    if (hasReferralCode && clientIp) {
      const nowMs = Date.now();
      const recent = (signupIpHistory.get(clientIp) || []).filter((t) => nowMs - t < 15 * 60_000);
      recent.push(nowMs);
      signupIpHistory.set(clientIp, recent);
    }

    if (validReferrer) {
      const freshRef = (await db.select("users", { filters: { id: validReferrer.id }, single: true })) || validReferrer;
      await db.update(
        "users",
        { id: validReferrer.id },
        {
          balance: Math.round((Number(freshRef.balance || 0) + REFERRAL_OWNER_BONUS) * 100) / 100,
          total_earned: Math.round((Number(freshRef.total_earned || 0) + REFERRAL_OWNER_BONUS) * 100) / 100,
        }
      );
      await db.insert("work_logs", {
        user_id: validReferrer.id,
        work_type: "Referral Bonus",
        details: `রেফারেল বোনাস (${nameClean})`,
        reward: REFERRAL_OWNER_BONUS,
      });
    }

    if (initialBalance > 0) {
      await db.insert("work_logs", {
        user_id: newUser.id,
        work_type: validReferrer ? "Welcome Referral Bonus" : "Welcome Bonus",
        details: validReferrer ? `রেফার কোড ${refInput} ব্যবহারের বোনাস` : "নতুন অ্যাকাউন্ট ওয়েলকাম বোনাস",
        reward: initialBalance,
      });
    }

    const welcomeMsg = blockedSelfReferral
      ? `অ্যাকাউন্ট তৈরি হয়েছে এবং ${initialBalance.toFixed(0)}৳ ওয়েলকাম বোনাস যোগ হয়েছে! তবে একই ডিভাইসে রেফারার অ্যাকাউন্ট থাকায় রেফারেল বোনাস যুক্ত হয়নি।`
      : `অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে! ${initialBalance.toFixed(0)}৳ ওয়েলকাম বোনাস যোগ হয়েছে।`;
    setFlash(req, res, welcomeMsg, blockedSelfReferral ? "info" : "success");

    const { primary } = await getSessionSecrets();
    const token = createSessionToken(Number(newUser.id), primary);
    setAuthCookie(req, res, token);
    res.cookie("iw_device", deviceClean, { maxAge: 5 * 365 * 86400_000, sameSite: "lax", path: "/" });
    res.cookie("iw_lock_token", newLockToken, { maxAge: 5 * 365 * 86400_000, sameSite: "lax", path: "/" });
    return res.redirect(303, "/home");
  });
});

app.get("/login", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (user) return res.redirect(303, "/home");
  res.render("login", baseCtx(req, res, null, "login"));
});

app.post("/login", async (req: Request, res: Response) => {
  const emailClean = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const clientIp = getClientIp(req);
  const failKey = `${clientIp}:${emailClean}`;
  const nowMs = Date.now();
  const failRec = loginFailureMap.get(failKey);
  if (failRec && failRec.lockedUntil > nowMs) {
    const minsLeft = Math.max(1, Math.ceil((failRec.lockedUntil - nowMs) / 60_000));
    return redirectWithFlash(req, res, "/login", `অনেকবার ভুল পাসওয়ার্ড দেওয়া হয়েছে! নিরাপত্তার জন্য ${minsLeft} মিনিট পর চেষ্টা করুন।`, "error");
  }

  const user = await db.select("users", { filters: { email: emailClean }, single: true });
  if (!user || !verifyPassword(password, user.password_hash)) {
    const prev = failRec && nowMs - failRec.firstAt < 10 * 60_000 ? failRec : { count: 0, firstAt: nowMs, lockedUntil: 0 };
    const nextCount = prev.count + 1;
    loginFailureMap.set(failKey, {
      count: nextCount,
      firstAt: prev.firstAt,
      lockedUntil: nextCount >= 8 ? nowMs + 3 * 60_000 : 0,
    });
    return redirectWithFlash(req, res, "/login", "ইমেইল অথবা পাসওয়ার্ড সঠিক নয়!", "error");
  }

  loginFailureMap.delete(failKey);
  setFlash(req, res, `স্বাগতম, ${user.name}!`, "success");
  const { primary } = await getSessionSecrets();
  setAuthCookie(req, res, createSessionToken(Number(user.id), primary));
  if (user.device_id) res.cookie("iw_device", String(user.device_id), { maxAge: 5 * 365 * 86400_000, sameSite: "lax", path: "/" });
  if (user.lock_token) res.cookie("iw_lock_token", String(user.lock_token), { maxAge: 5 * 365 * 86400_000, sameSite: "lax", path: "/" });
  return res.redirect(303, "/home");
});

app.get("/logout", (req: Request, res: Response) => {
  setFlash(req, res, "সফলভাবে লগআউট সম্পন্ন হয়েছে।", "info");
  res.clearCookie("iw_auth", { path: "/", httpOnly: true, sameSite: "lax", secure: isRequestHttps(req) });
  return res.redirect(303, "/login");
});

app.get("/app", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  res.render("app_download", baseCtx(req, res, user, "app"));
});

app.get("/about", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  res.render("about", baseCtx(req, res, user, "about"));
});

app.get("/privacy", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  res.render("privacy", baseCtx(req, res, user, "privacy"));
});

app.get("/terms", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  res.render("terms", baseCtx(req, res, user, "terms"));
});

app.get("/contact", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  res.render("contact", baseCtx(req, res, user, "contact"));
});

app.post("/contact", async (req: Request, res: Response) => {
  const { name = "", contact_info = "", topic = "", message = "" } = req.body;
  try {
    await db.insert("contact_messages", {
      name: String(name).trim(),
      contact_info: String(contact_info).trim(),
      topic: String(topic).trim(),
      message: String(message).trim(),
    });
  } catch {}
  return redirectWithFlash(req, res, "/contact", "আপনার বার্তাটি সফলভাবে পাঠানো হয়েছে! আমাদের টিম শীঘ্রই যোগাযোগ করবে।", "success");
});

app.get("/notice", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  const notices = await safeSelect("notices", "is_pinned.desc,created_at.desc");
  res.render("notice", { ...baseCtx(req, res, user, "notice"), notices });
});

app.get("/review", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  const allReviews = await safeSelect("reviews", "display_date.desc,created_at.desc");
  const visible = allReviews.filter((r: any) => r.is_admin_post || (user && r.user_id === user.id));
  const avgRating = visible.length
    ? Number((visible.reduce((s: number, r: any) => s + Number(r.rating || 5), 0) / visible.length).toFixed(1))
    : 4.9;
  res.render("review", {
    ...baseCtx(req, res, user, "review"),
    reviews: visible,
    avg_rating: avgRating,
    total_reviews: 1567 + visible.length * 7,
    proof_count: visible.filter((r: any) => Boolean(r.proof_image)).length,
  });
});

app.post("/review/add", upload.single("proof_file"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "রিভিউ দেওয়ার জন্য অনুগ্রহ করে লগইন করুন।", "error");

  const cleanRating = Math.max(1, Math.min(5, Number(req.body.rating || 5)));
  let proofUrl: string | null = null;
  if (req.file?.buffer?.length) {
    const [uploaded, isDummy, apiError] = await uploadWithLoadBalancer(req.file.buffer);
    if (uploaded && !isDummy && !apiError) proofUrl = uploaded;
  }

  await db.insert("reviews", {
    user_id: user.id,
    reviewer_name: user.name,
    reviewer_avatar: user.avatar_url || null,
    rating: cleanRating,
    comment: String(req.body.comment || "").trim(),
    proof_image: proofUrl,
    display_date: getBdTodayStr(),
    is_admin_post: false,
  });
  return redirectWithFlash(req, res, "/review", "আপনার মূল্যবান রিভিউয়ের জন্য ধন্যবাদ!", "success");
});

app.get("/leaderboard", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  const allUsers = await safeSelect("users", "total_earned.desc,id.asc");

  const refCounts: Record<string, number> = {};
  for (const u of allUsers) {
    if (u.referred_by) {
      const code = String(u.referred_by).trim().toUpperCase();
      refCounts[code] = (refCounts[code] || 0) + 1;
    }
  }

  const nonAdminUsers = allUsers.filter((u: any) => {
    const isAdm =
      u.is_admin === true ||
      u.is_admin === 1 ||
      String(u.is_admin || "").trim().toLowerCase() === "true" ||
      String(u.email || "").trim().toLowerCase() === ADMIN_EMAIL;
    return !isAdm;
  });

  const enrichedUsers = nonAdminUsers.map((u: any, idx: number) => {
    const code = String(u.referral_code || "").trim().toUpperCase();
    return {
      id: u.id,
      name: u.name || "User",
      avatar_url: u.avatar_url,
      amount: Number(u.total_earned || 0),
      balance: Number(u.balance || 0),
      ref_count: refCounts[code] || 0,
      referral_code: u.referral_code,
      pro: getActiveProInfo(u),
      joined_date: String(u.created_at || "").slice(0, 10),
      is_me: Boolean(user && Number(u.id) === Number(user.id)),
      lifetime_rank: idx + 1,
    };
  });

  let myRank: number | null = null;
  let nextRankGap = 0;
  if (user && !user.is_admin) {
    const myIdx = enrichedUsers.findIndex((u) => u.is_me);
    if (myIdx >= 0) {
      myRank = myIdx + 1;
      if (myIdx > 0) {
        const ahead = enrichedUsers[myIdx - 1];
        nextRankGap = Math.max(1, Math.round(ahead.amount - (Number(user.total_earned || 0)) + 1));
      }
    }
  }

  const leaders = enrichedUsers.slice(0, 10).map((u, i) => ({ ...u, rank: i + 1 }));
  const top3 = leaders.slice(0, 3);

  const topReferrers = [...enrichedUsers]
    .sort((a, b) => b.ref_count - a.ref_count || b.amount - a.amount)
    .slice(0, 10)
    .map((u, i) => ({ ...u, rank: i + 1 }));

  const totalDistributed = nonAdminUsers.reduce((acc, u) => acc + Number(u.total_earned || 0), 0);
  const totalEarnersCount = nonAdminUsers.filter((u) => Number(u.total_earned || 0) > 0).length;
  const peakEarnerAmount = top3[0] ? top3[0].amount : 0;

  res.render("leaderboard", {
    ...baseCtx(req, res, user, "leaderboard"),
    top3,
    leaders,
    top_referrers: topReferrers,
    my_rank: myRank,
    my_earned: user ? Number(user.total_earned || 0) : 0.0,
    next_rank_gap: nextRankGap,
    stats: {
      total_distributed: totalDistributed,
      total_earners_count: totalEarnersCount,
      peak_earner_amount: peakEarnerAmount,
      total_members: allUsers.length,
    },
  });
});

app.get("/event", (_req: Request, res: Response) => {
  return res.redirect(301, "/refer");
});

// ---------------- AUTHENTICATED APP ROUTES ----------------

app.get("/i", (_req: Request, res: Response) => {
  return res.redirect(301, "/home");
});

app.get("/home", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [recentLogs, referrals, globalNotice] = await Promise.all([
    db.select("work_logs", { filters: { user_id: user.id }, order: "created_at.desc", limit: 5 }),
    db.select("users", { filters: { referred_by: user.referral_code } }),
    getGlobalNotice(),
  ]);

  res.render("home", {
    ...baseCtx(req, res, user, "home"),
    recent_logs: recentLogs,
    referral_count: referrals.length,
    global_notice: globalNotice,
  });
});

app.get("/api/me/sync", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return res.status(401).json({ ok: false, error: "unauthorized" });
  return res.json({
    ok: true,
    id: user.id,
    balance: Math.round(Number(user.balance || 0) * 100) / 100,
    total_earned: Math.round(Number(user.total_earned || 0) * 100) / 100,
  });
});

app.get("/work", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  res.render("work", baseCtx(req, res, user, "work"));
});

app.get("/task", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [allTasks, submissions] = await Promise.all([
    db.select("tasks", { filters: { is_active: "true" }, order: "created_at.desc" }),
    db.select("task_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);
  const blocked = new Set<number>();
  const submittedIds: Record<number, string> = {};
  for (const s of submissions) {
    const tid = Number(s.task_id);
    const st = String(s.status || "").toLowerCase();
    if (!submittedIds[tid]) submittedIds[tid] = st;
    if (["pending", "approved", "completed"].includes(st)) {
      blocked.add(tid);
      submittedIds[tid] = st;
    }
  }
  const tasks = allTasks.filter((t: any) => !blocked.has(Number(t.id)));

  res.render("tasks", { ...baseCtx(req, res, user, "work"), tasks, submitted_ids: submittedIds });
});

app.get("/task/:taskId", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);
  const task = await db.select("tasks", { filters: { id: taskId }, single: true });
  if (!task || !task.is_active) return redirectWithFlash(req, res, "/task", "টাস্কটি পাওয়া যায়নি!", "error");

  const userSubs = await db.select("task_submissions", { filters: { user_id: user.id } });
  const alreadySubmitted = userSubs.some(
    (s: any) => Number(s.task_id) === taskId && ["pending", "approved", "completed"].includes(String(s.status || "").toLowerCase())
  );
  if (alreadySubmitted) {
    return redirectWithFlash(req, res, "/task", "আপনি এই টাস্কটি ইতিমধ্যেই জমা দিয়েছেন!", "info");
  }
  res.render("task_detail", { ...baseCtx(req, res, user, "work"), task });
});

app.post("/task/:taskId/submit", upload.single("proof_image"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);

  return withActionLock(`task:${user.id}:${taskId}`, async () => {
    const task = await db.select("tasks", { filters: { id: taskId }, single: true });
    if (!task || !task.is_active) return redirectWithFlash(req, res, "/task", "টাস্কটি পাওয়া যায়নি!", "error");

    const userSubs = await db.select("task_submissions", { filters: { user_id: user.id } });
    const alreadySubmitted = userSubs.some(
      (s: any) => Number(s.task_id) === taskId && ["pending", "approved", "completed"].includes(String(s.status || "").toLowerCase())
    );
    if (alreadySubmitted) {
      return redirectWithFlash(req, res, "/task", "আপনি এই টাস্কটি ইতিমধ্যেই জমা দিয়েছেন! ডাবল সাবমিট অনুমোদিত নয়।", "info");
    }

    const [uploadedUrl, rawIsDummy, apiError] = await uploadWithLoadBalancer(req.file?.buffer);
    const isDummy = Boolean(rawIsDummy || apiError || !uploadedUrl);
    const imgUrl = !isDummy ? uploadedUrl : null;
    await db.insert("task_submissions", {
      user_id: user.id,
      task_id: taskId,
      proof_note: String(req.body.proof_note || "").trim(),
      proof_image_url: imgUrl,
      is_dummy: isDummy,
      status: "pending",
      reward: task.rate,
    });
    return redirectWithFlash(req, res, "/task", "আপনার কাজ সফলভাবে জমা হয়েছে! আপনার টাস্ক ৩০ মিনিট থেকে ২ ঘণ্টার মধ্যে অ্যাপ্রুভ করা হবে।", "success");
  });
});

app.get(["/work/ai-image", "/work/ai-image/:taskId", "/work/survey", "/work/survey/:surveyId", "/work/tiktok-sell"], (_req: Request, res: Response) => {
  return res.redirect(301, "/work");
});

app.get(["/work/fb-sell"], (_req: Request, res: Response) => res.redirect(301, "/work/fbfarm"));
app.get(["/work/ig-sell", "/work/ig"], (_req: Request, res: Response) => res.redirect(301, "/work/igfarm"));

app.get("/work/fbfarm", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [rateRaw, submissions] = await Promise.all([
    getSettingValue("fb_rate", "30"),
    db.select("fb_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);
  const fbRate = Math.max(1, Number(rateRaw) || 30);

  res.render("work_fbfarm", {
    ...baseCtx(req, res, user, "work"),
    fb_rate: fbRate,
    submissions,
  });
});

app.post("/work/fbfarm/submit", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const uid = String(req.body.uid || "").trim();
  const password = String(req.body.password || "").trim();
  const twoFaKey = String(req.body.two_fa_key || "").trim();
  const email = String(req.body.email || "").trim();

  if (!uid || !password || !twoFaKey || !email) {
    return redirectWithFlash(req, res, "/work/fbfarm", "অনুগ্রহ করে UID, Pass, 2FA Key এবং Email সবগুলো ঘর পূরণ করুন!", "error");
  }

  const uidLower = uid.toLowerCase();
  return withActionLock(`fbfarm:${uidLower}`, async () => {
    const existingAll = await db.select("fb_submissions", { filters: { uid } });
    const hasDup = existingAll.some(
      (s: any) => String(s.uid || "").trim().toLowerCase() === uidLower && ["pending", "approved"].includes(String(s.status || "").toLowerCase())
    );
    if (hasDup) {
      return redirectWithFlash(req, res, "/work/fbfarm", "এই Facebook UID ইতিমধ্যেই জমা দেওয়া হয়েছে!", "info");
    }

    const fbRate = Math.max(1, Number(await getSettingValue("fb_rate", "30")) || 30);
    await db.insert("fb_submissions", {
      user_id: user.id,
      uid,
      password,
      two_fa_key: twoFaKey,
      email,
      status: "pending",
      reward: fbRate,
    });

    return redirectWithFlash(req, res, "/work/fbfarm", "আপনার Facebook অ্যাকাউন্ট তথ্য সফলভাবে জমা হয়েছে! আপনার টাস্ক ৩০ মিনিট থেকে ২ ঘণ্টার মধ্যে অ্যাপ্রুভ করা হবে।", "success");
  });
});

app.get("/work/igfarm", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [rateRaw, submissions] = await Promise.all([
    getSettingValue("ig_rate", "25"),
    db.select("ig_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);
  const igRate = Math.max(1, Number(rateRaw) || 25);

  res.render("work_igfarm", {
    ...baseCtx(req, res, user, "work"),
    ig_rate: igRate,
    submissions,
  });
});

app.post("/work/igfarm/submit", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const uid = String(req.body.uid || "").trim();
  const password = String(req.body.password || "").trim();
  const twoFaKey = String(req.body.two_fa_key || "").trim();
  const email = String(req.body.email || "").trim();

  if (!uid || !password || !twoFaKey || !email) {
    return redirectWithFlash(req, res, "/work/igfarm", "অনুগ্রহ করে Username/UID, Pass, 2FA Key এবং Email সবগুলো ঘর পূরণ করুন!", "error");
  }

  const uidLower = uid.toLowerCase();
  return withActionLock(`igfarm:${uidLower}`, async () => {
    const existingAll = await db.select("ig_submissions", { filters: { uid } });
    const hasDup = existingAll.some(
      (s: any) => String(s.uid || "").trim().toLowerCase() === uidLower && ["pending", "approved"].includes(String(s.status || "").toLowerCase())
    );
    if (hasDup) {
      return redirectWithFlash(req, res, "/work/igfarm", "এই Instagram Username/UID ইতিমধ্যেই জমা দেওয়া হয়েছে!", "info");
    }

    const igRate = Math.max(1, Number(await getSettingValue("ig_rate", "25")) || 25);
    await db.insert("ig_submissions", {
      user_id: user.id,
      uid,
      password,
      two_fa_key: twoFaKey,
      email,
      status: "pending",
      reward: igRate,
    });

    return redirectWithFlash(req, res, "/work/igfarm", "আপনার Instagram অ্যাকাউন্ট তথ্য সফলভাবে জমা হয়েছে! আপনার টাস্ক ৩০ মিনিট থেকে ২ ঘণ্টার মধ্যে অ্যাপ্রুভ করা হবে।", "success");
  });
});

app.get("/work/job", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [allJobs, userSubs] = await Promise.all([
    db.select("job_posts", { filters: { is_active: "true" }, order: "id.desc" }),
    db.select("job_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);

  const statusMap: Record<number, string> = {};
  for (const s of userSubs) {
    if (!["pending", "approved"].includes(statusMap[s.job_id])) statusMap[s.job_id] = s.status;
  }

  res.render("work_job", {
    ...baseCtx(req, res, user, "work"),
    jobs: allJobs,
    submitted_ids: statusMap,
  });
});

app.get("/work/job/:jobId", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const jobId = Number(req.params.jobId);
  const job = await db.select("job_posts", { filters: { id: jobId }, single: true });
  if (!job || !job.is_active) return redirectWithFlash(req, res, "/work/job", "জব পোস্টার টাস্কটি পাওয়া যায়নি!", "error");

  const userSubs = await db.select("job_submissions", { filters: { user_id: user.id } });
  const existingSub = userSubs.find((s: any) => s.job_id === jobId && ["pending", "approved"].includes(s.status));

  res.render("work_job_detail", {
    ...baseCtx(req, res, user, "work"),
    job,
    existing_sub: existingSub || null,
    existing_status: existingSub ? existingSub.status : null,
  });
});

app.get("/work/job/:jobId/download-image", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return res.status(401).send("Unauthorized");

  const jobId = Number(req.params.jobId);
  const job = await db.select("job_posts", { filters: { id: jobId }, single: true });
  if (!job || !job.image_url) return res.status(404).send("Image not found");

  const url = String(job.image_url);
  if (url.startsWith("data:")) {
    const match = url.match(/^data:([^;]+);(.*)$/);
    if (!match) return res.status(400).send("Invalid image");
    const mime = match[1] || "image/png";
    const rawData = match[2] || "";
    const isBase64 = rawData.startsWith("base64,");
    const buf = isBase64
      ? Buffer.from(rawData.slice(7), "base64")
      : Buffer.from(decodeURIComponent(rawData.replace(/^utf8,/, "")), "utf-8");
    const ext = mime.includes("svg") ? "svg" : mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Disposition", `attachment; filename="everwork-job-${jobId}.${ext}"`);
    return res.send(buf);
  }

  try {
    const upstream = await fetch(url);
    if (!upstream.ok) return res.redirect(url);
    const ct = upstream.headers.get("content-type") || "image/jpeg";
    const ext = ct.includes("png") ? "png" : ct.includes("webp") ? "webp" : ct.includes("svg") ? "svg" : "jpg";
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", ct);
    res.setHeader("Content-Disposition", `attachment; filename="everwork-job-${jobId}.${ext}"`);
    return res.send(buf);
  } catch {
    return res.redirect(url);
  }
});

app.post("/work/job/:jobId/submit", upload.single("screenshot"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const jobId = Number(req.params.jobId);
  return withActionLock(`job:${user.id}:${jobId}`, async () => {
    const job = await db.select("job_posts", { filters: { id: jobId }, single: true });
    if (!job || !job.is_active) return redirectWithFlash(req, res, "/work/job", "জব পোস্টার টাস্কটি পাওয়া যায়নি!", "error");

    const userSubs = await db.select("job_submissions", { filters: { user_id: user.id } });
    if (userSubs.some((s: any) => Number(s.job_id) === jobId && ["pending", "approved"].includes(String(s.status || "").toLowerCase()))) {
      return redirectWithFlash(req, res, "/work/job", "এই জব পোস্টটি ইতিমধ্যেই জমা দেওয়া হয়েছে!", "info");
    }

    if (!req.file?.buffer?.length) {
      return redirectWithFlash(req, res, `/work/job/${jobId}`, "অনুগ্রহ করে ফেসবুকে পোস্ট করার স্ক্রিনশট আপলোড করুন!", "error");
    }

    const [uploadedUrl, rawIsDummy, apiError] = await uploadWithLoadBalancer(req.file.buffer);
    const isDummy = Boolean(rawIsDummy || apiError || !uploadedUrl);
    const imgUrl = !isDummy ? uploadedUrl : null;
    await db.insert("job_submissions", {
      user_id: user.id,
      job_id: jobId,
      screenshot_url: imgUrl,
      is_dummy: isDummy,
      status: "pending",
      reward: Number(job.reward || 15),
    });

    return redirectWithFlash(req, res, "/work/job", `${job.title} সফলভাবে জমা হয়েছে! আপনার টাস্ক ৩০ মিনিট থেকে ২ ঘণ্টার মধ্যে অ্যাপ্রুভ করা হবে।`, "success");
  });
});

app.get("/work/typing", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [allTasks, userSubs] = await Promise.all([
    db.select("typing_tasks", { filters: { is_active: "true" }, order: "id.desc" }),
    db.select("typing_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);
  const blocked = new Set(
    userSubs
      .filter((s: any) => ["pending", "approved"].includes(String(s.status || "").toLowerCase()))
      .map((s: any) => Number(s.typing_task_id))
  );
  const rejected = new Set(
    userSubs
      .filter((s: any) => String(s.status || "").toLowerCase() === "rejected")
      .map((s: any) => Number(s.typing_task_id))
  );

  const tasks = allTasks
    .filter((t: any) => !blocked.has(Number(t.id)))
    .map((t: any) => ({ ...t, was_rejected: rejected.has(Number(t.id)) }));

  res.render("work_typing", { ...baseCtx(req, res, user, "work"), tasks });
});

app.get("/work/typing/:taskId", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);
  const task = await db.select("typing_tasks", { filters: { id: taskId }, single: true });
  if (!task || !task.is_active) return redirectWithFlash(req, res, "/work/typing", "টাইপিং টাস্কটি পাওয়া যায়নি!", "error");

  const userSubs = await db.select("typing_submissions", { filters: { user_id: user.id } });
  if (userSubs.some((s: any) => Number(s.typing_task_id) === taskId && ["pending", "approved"].includes(String(s.status || "").toLowerCase()))) {
    return redirectWithFlash(req, res, "/work/typing", "এই টাইপিং কাজটি ইতিমধ্যেই জমা দেওয়া হয়েছে!", "info");
  }
  res.render("work_typing_detail", { ...baseCtx(req, res, user, "work"), task });
});

app.post("/work/typing/:taskId/submit", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);

  return withActionLock(`typing:${user.id}:${taskId}`, async () => {
    const task = await db.select("typing_tasks", { filters: { id: taskId }, single: true });
    if (!task || !task.is_active) return redirectWithFlash(req, res, "/work/typing", "টাইপিং টাস্কটি পাওয়া যায়নি!", "error");

    const userSubs = await db.select("typing_submissions", { filters: { user_id: user.id } });
    if (userSubs.some((s: any) => Number(s.typing_task_id) === taskId && ["pending", "approved"].includes(String(s.status || "").toLowerCase()))) {
      return redirectWithFlash(req, res, "/work/typing", "এই টাইপিং কাজটি ইতিমধ্যেই জমা দেওয়া হয়েছে!", "info");
    }

    const typedText = String(req.body.typed_text || "").trim();
    if (!typedText) return redirectWithFlash(req, res, `/work/typing/${taskId}`, "অনুগ্রহ করে ছবি দেখে টেক্সট টাইপ করুন।", "error");

    await db.insert("typing_submissions", {
      user_id: user.id,
      typing_task_id: taskId,
      typed_text: typedText,
      status: "pending",
      reward: task.reward,
    });
    return redirectWithFlash(req, res, "/work/typing", `${task.title} সফলভাবে জমা হয়েছে! আপনার টাস্ক ৩০ মিনিট থেকে ২ ঘণ্টার মধ্যে অ্যাপ্রুভ করা হবে।`, "success");
  });
});

app.get("/work/cube-game", (_req: Request, res: Response) => {
  return res.redirect(301, "/work/runner-game");
});

app.get("/work/runner-game", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const status = await syncRunnerDailyLimit(user);
  res.render("work_runner", { ...baseCtx(req, res, user, "work"), ...status });
});

app.post("/work/runner-game/start", upload.none(), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return res.status(401).json({ ok: false, message: "লগইন প্রয়োজন" });

  return withActionLock(`game:${user.id}`, async () => {
    const freshUser = await db.select("users", { filters: { id: user.id }, single: true });
    if (!freshUser) return res.status(401).json({ ok: false, message: "লগইন প্রয়োজন" });

    const status = await syncRunnerDailyLimit(freshUser);
    if (status.plays_remaining <= 0) {
      return res.status(403).json({
        ok: false,
        plays_used: status.plays_used,
        plays_remaining: 0,
        message: "আজকের ৭ বার খেলার সীমা শেষ হয়েছে! আগামীকাল আবার ৭ বার খেলতে পারবেন।",
      });
    }

    const today = getBdTodayStr();
    const nextUsed = status.plays_used + 1;
    await db.update("users", { id: freshUser.id }, {
      game_play_date: today,
      game_plays_used: nextUsed,
      game_active_claimed: false,
    });
    runnerStartTimestamps.set(freshUser.id, Date.now());

    return res.json({
      ok: true,
      plays_used: nextUsed,
      plays_remaining: Math.max(0, DAILY_GAME_LIMIT_RUNS - nextUsed),
      run_number: nextUsed,
    });
  });
});

app.post("/work/runner-game/claim", upload.none(), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return res.status(401).json({ ok: false, message: "লগইন প্রয়োজন" });

  return withActionLock(`game:${user.id}`, async () => {
    const freshUser = await db.select("users", { filters: { id: user.id }, single: true });
    if (!freshUser) return res.status(401).json({ ok: false, message: "লগইন প্রয়োজন" });

    const status = await syncRunnerDailyLimit(freshUser);
    if (status.plays_used <= 0) {
      return res.status(400).json({ ok: false, message: "প্রথমে একটি রান শুরু করে খেলুন!" });
    }
    if (status.active_claimed) {
      return res.status(400).json({ ok: false, message: "এই রানের রিওয়ার্ড ইতিমধ্যেই ক্লেইম করা হয়েছে!" });
    }

    const rawScore = Number(req.body.score || 0);
    if (!Number.isFinite(rawScore) || rawScore < 50) {
      return res.status(400).json({ ok: false, message: "রিওয়ার্ড পেতে কমপক্ষে ৫০ স্কোর করতে হবে!" });
    }

    const startedAt = runnerStartTimestamps.get(freshUser.id);
    if (startedAt) {
      const elapsedMs = Math.max(0, Date.now() - startedAt);
      if (elapsedMs < 2000) {
        return res.status(400).json({ ok: false, message: "সঠিক সময় ধরে গেম খেলে স্কোর ক্লেইম করুন!" });
      }
      const maxRealisticScore = Math.max(60, Math.floor((elapsedMs / 1000) * 70 + 40));
      if (rawScore > maxRealisticScore * 2) {
        return res.status(400).json({ ok: false, message: "অস্বাভাবিক স্কোর পাওয়া গেছে! আবার সঠিকভাবে খেলুন।" });
      }
    }

    const score = Math.min(400, Math.max(50, Math.floor(rawScore)));
    const reward = Math.min(8.0, Math.round((score / 50) * 100) / 100);
    const newBalance = Math.round((Number(freshUser.balance || 0) + reward) * 100) / 100;
    const newTotalEarned = Math.round((Number(freshUser.total_earned || 0) + reward) * 100) / 100;

    await db.update(
      "users",
      { id: freshUser.id },
      { balance: newBalance, total_earned: newTotalEarned, game_active_claimed: true }
    );
    runnerStartTimestamps.delete(freshUser.id);

    await db.insert("work_logs", {
      user_id: freshUser.id,
      work_type: "Coin Sprint Game",
      details: `Score: ${score} (Run ${status.plays_used}/${DAILY_GAME_LIMIT_RUNS})`,
      reward,
      status: "completed",
    });

    return res.json({
      ok: true,
      reward,
      new_balance: newBalance,
      plays_used: status.plays_used,
      plays_remaining: status.plays_remaining,
      message: `দারুণ! ৳${reward.toFixed(2)} আপনার ব্যালেন্সে যোগ হয়েছে।`,
    });
  });
});



app.get(["/premium", "/work/premium"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  res.render("premium", {
    ...baseCtx(req, res, user, "work"),
    premium_tasks: PREMIUM_TASKS_CATALOG,
    active_pro: getActiveProInfo(user),
  });
});

app.get("/work/:slug", async (req: Request, res: Response) => {
  const slug = String(req.params.slug || "");
  if (!COMING_SOON_TASKS[slug]) return redirectWithFlash(req, res, "/work", "কাজটি পাওয়া যায়নি!", "error");
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  res.render("coming_soon", { ...baseCtx(req, res, user, "work"), task_info: COMING_SOON_TASKS[slug] });
});

app.get("/pro", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [myOrders, allGateways] = await Promise.all([
    db.select("pro_orders", { filters: { user_id: user.id }, order: "created_at.desc" }),
    getPaymentGateways(),
  ]);
  const enabledGateways = allGateways.filter((g) => g.enabled && g.account);
  const today = getBdTodayStr();
  res.render("pro", {
    ...baseCtx(req, res, user, "pro"),
    active_pro: getActiveProInfo(user),
    my_orders: myOrders,
    claimed_today: user.pro_last_claim_date === today,
    payment_gateways: enabledGateways,
    bkash_number: (allGateways.find((g) => g.key === "bkash")?.account) || "01618897806",
  });
});

app.post("/pro/checkout", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const pkg = PRO_PACKAGES[String(req.body.package_key || "")];
  if (!pkg) return redirectWithFlash(req, res, "/pro", "সঠিক প্যাকেজ নির্বাচন করুন!", "error");

  const gatewayKey = String(req.body.payment_method || "").trim().toLowerCase();
  const allGateways = await getPaymentGateways();
  const selectedGw = allGateways.find((g) => g.key === gatewayKey && g.enabled && g.account);
  if (!selectedGw) {
    return redirectWithFlash(req, res, "/pro", "নির্বাচিত পেমেন্ট গেটওয়েটি বর্তমানে সক্রিয় নেই! সক্রিয় মাধ্যম বেছে নিন।", "error");
  }

  const cleanSender = String(req.body.sender_number || "").trim();
  if (cleanSender.length < 4) {
    return redirectWithFlash(req, res, "/pro", `অনুগ্রহ করে আপনার সঠিক ${selectedGw.label} নম্বর বা Pay ID দিন!`, "error");
  }

  const cleanTrx = String(req.body.trx_id || "").trim().toUpperCase();
  if (cleanTrx.length < 4) {
    return redirectWithFlash(req, res, "/pro", `অনুগ্রহ করে সঠিক ${selectedGw.label} Transaction ID (TrxID) দিন!`, "error");
  }

  const dup = await db.select("pro_orders", { filters: { trx_id: cleanTrx }, single: true });
  if (dup) return redirectWithFlash(req, res, "/pro", "এই Transaction ID (TrxID) ইতিমধ্যেই ব্যবহার করা হয়েছে!", "error");

  try {
    await db.insert("pro_orders", {
      user_id: user.id,
      package_key: pkg.key,
      package_name: pkg.name,
      amount: pkg.price,
      duration_days: pkg.days,
      payment_gateway: selectedGw.key,
      payment_method: selectedGw.label,
      receiving_account: selectedGw.account,
      sender_number: cleanSender,
      trx_id: cleanTrx,
      status: "pending",
    });
  } catch {
    await db.insert("pro_orders", {
      user_id: user.id,
      package_key: pkg.key,
      package_name: pkg.name,
      amount: pkg.price,
      duration_days: pkg.days,
      trx_id: `${selectedGw.label}:${cleanTrx} (${cleanSender})`,
      status: "pending",
    });
  }
  return redirectWithFlash(req, res, "/pro", `${pkg.name} (${selectedGw.label}) পেমেন্ট রিকুয়েস্ট (TrxID: ${cleanTrx}) জমা হয়েছে!`, "success");
});

app.post("/pro/daily-claim", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে লগইন করুন।", "error");

  return withActionLock(`proclaim:${user.id}`, async () => {
    const freshUser = await db.select("users", { filters: { id: user.id }, single: true });
    if (!freshUser) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে লগইন করুন।", "error");

    const activePro = getActiveProInfo(freshUser);
    if (!activePro) return redirectWithFlash(req, res, "/pro", "ডেইলি ক্লেইম করতে অ্যাক্টিভ Pro প্যাকেজ থাকতে হবে!", "error");

    const today = getBdTodayStr();
    if (freshUser.pro_last_claim_date === today) {
      return redirectWithFlash(req, res, "/pro", "আপনি আজকের ডেইলি ফ্রি ক্লেইম ইতিমধ্যেই নিয়ে নিয়েছেন!", "info");
    }

    const bonus = Number(activePro.daily_claim);
    await db.update(
      "users",
      { id: freshUser.id },
      {
        balance: Math.round((Number(freshUser.balance || 0) + bonus) * 100) / 100,
        total_earned: Math.round((Number(freshUser.total_earned || 0) + bonus) * 100) / 100,
        pro_last_claim_date: today,
      }
    );
    await db.insert("work_logs", {
      user_id: freshUser.id,
      work_type: "Pro Daily Claim",
      details: `${activePro.name} ডেইলি ফ্রি ক্লেইম`,
      reward: bonus,
    });
    return redirectWithFlash(req, res, "/pro", `অভিনন্দন! আজকের Pro ডেইলি বোনাস ৳${bonus.toFixed(0)} ব্যালেন্সে যোগ হয়েছে।`, "success");
  });
});

app.get("/payout", (_req: Request, res: Response) => {
  return res.redirect(301, "/withdraw");
});

app.get("/withdraw", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  let wdSuccess: any = null;
  if (req.cookies?.ew_wd_success) {
    try {
      wdSuccess = JSON.parse(String(req.cookies.ew_wd_success));
    } catch {}
    res.clearCookie("ew_wd_success");
  }
  const [payouts, referrals] = await Promise.all([
    db.select("payouts", { filters: { user_id: user.id }, order: "created_at.desc" }),
    db.select("users", { filters: { referred_by: user.referral_code } }),
  ]);
  const activePro = getActiveProInfo(user);
  res.render("payout", {
    ...baseCtx(req, res, user, "payout"),
    payouts,
    referral_count: referrals.length,
    min_withdraw: activePro ? activePro.min_withdraw : 300,
    active_pro: activePro,
    wd_success: wdSuccess,
  });
});

app.post(["/withdraw", "/payout"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const method = String(req.body.method || "");
  const accountNumber = String(req.body.account_number || "").trim();
  const rawAmount = Number(req.body.amount || 0);
  const amount = Math.round(rawAmount * 100) / 100;
  if (!["bKash", "Nagad", "Rocket"].includes(method)) {
    return redirectWithFlash(req, res, "/withdraw", "সঠিক পেমেন্ট মেথড নির্বাচন করুন!", "error");
  }
  if (accountNumber.length < 6) {
    return redirectWithFlash(req, res, "/withdraw", "অনুগ্রহ করে সঠিক পেমেন্ট অ্যাকাউন্ট নম্বর লিখুন!", "error");
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return redirectWithFlash(req, res, "/withdraw", "সঠিক টাকার পরিমাণ লিখুন!", "error");
  }

  return withActionLock(`withdraw:${user.id}`, async () => {
    const freshUser = await db.select("users", { filters: { id: user.id }, single: true });
    if (!freshUser) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

    const activePro = getActiveProInfo(freshUser);
    if (!freshUser.is_admin && !activePro) {
      const referrals = await db.select("users", { filters: { referred_by: freshUser.referral_code } });
      if (referrals.length < 4) {
        return redirectWithFlash(req, res, "/withdraw", "উইথড্র করার জন্য কমপক্ষে ৪টি সফল রেফার প্রয়োজন!", "error");
      }
    }

    const minWd = activePro ? Number(activePro.min_withdraw || 300) : 300;
    const currentBal = Number(freshUser.balance || 0);
    if (amount < minWd) return redirectWithFlash(req, res, "/withdraw", `সর্বনিম্ন উইথড্র ${minWd}৳!`, "error");
    if (amount > currentBal) return redirectWithFlash(req, res, "/withdraw", "আপনার অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই!", "error");

    await db.update("users", { id: freshUser.id }, { balance: Math.round((currentBal - amount) * 100) / 100 });
    const createdPayout = await db.insert("payouts", {
      user_id: freshUser.id,
      method,
      account_number: accountNumber,
      amount,
      status: "pending",
    });
    res.cookie(
      "ew_wd_success",
      JSON.stringify({
        id: createdPayout.id,
        method,
        account_number: accountNumber,
        amount: Number(amount).toFixed(2),
      }),
      { maxAge: 60_000, sameSite: "lax" }
    );
    return redirectWithFlash(req, res, "/withdraw", "উইথড্র রিকুয়েস্ট সফলভাবে পাঠানো হয়েছে!", "success");
  });
});

app.get("/sp", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const existing = await db.select("special_withdrawals", { filters: { user_id: user.id }, single: true });
  res.render("special_withdraw", { ...baseCtx(req, res, user, "payout"), existing_sp: existing });
});

app.post("/sp", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const method = String(req.body.method || "");
  const accountNumber = String(req.body.account_number || "").trim();
  const amount = Math.round(Number(req.body.amount || 0) * 100) / 100;
  if (!["bKash", "Nagad", "Rocket"].includes(method)) {
    return redirectWithFlash(req, res, "/sp", "সঠিক পেমেন্ট মেথড নির্বাচন করুন!", "error");
  }
  if (!Number.isFinite(amount) || amount < 1) return redirectWithFlash(req, res, "/sp", "সঠিক টাকার পরিমাণ লিখুন!", "error");
  if (accountNumber.length < 6) return redirectWithFlash(req, res, "/sp", "অনুগ্রহ করে আপনার সঠিক অ্যাকাউন্ট নম্বর দিন।", "error");

  return withActionLock(`sp:${user.id}`, async () => {
    const existing = await db.select("special_withdrawals", { filters: { user_id: user.id }, single: true });
    if (existing) {
      return redirectWithFlash(req, res, "/sp", "আপনি ইতিমধ্যেই এই স্পেশাল উইথড্র ফর্মটি একবার ব্যবহার করেছেন!", "error");
    }

    await db.insert("special_withdrawals", { user_id: user.id, method, account_number: accountNumber, amount, status: "pending" });
    await db.insert("payouts", { user_id: user.id, method, account_number: accountNumber, amount, status: "pending" });

    return redirectWithFlash(
      req,
      res,
      "/sp",
      "আপনার স্পেশাল উইথড্র রিকুয়েস্ট সফলভাবে গৃহীত হয়েছে! আমাদের টিম যথাসময়ে পেমেন্ট পৌঁছে দেবে।",
      "success"
    );
  });
});

app.get("/history", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [submissions, allTasks, jobSubs, allJobs, igSubs, fbSubs, typingSubs, typingTasks, workLogs] = await Promise.all([
    db.select("task_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
    safeSelect("tasks"),
    db.select("job_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
    safeSelect("job_posts"),
    db.select("ig_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
    db.select("fb_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
    db.select("typing_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
    safeSelect("typing_tasks"),
    db.select("work_logs", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);

  const taskMap = Object.fromEntries(allTasks.map((t: any) => [t.id, t]));
  const jobMap = Object.fromEntries(allJobs.map((t: any) => [t.id, t]));
  const typingMap = Object.fromEntries(typingTasks.map((t: any) => [t.id, t]));

  const iconMap: Record<string, [string, string]> = {
    "Typing Task": ["fa-solid fa-keyboard text-sky-600 bg-sky-100", "Typing Task"],
    "IG Farm": ["fa-brands fa-instagram text-pink-600 bg-pink-100", "IG Farm অ্যাকাউন্ট"],
    "FB Farm": ["fa-brands fa-facebook text-blue-600 bg-blue-100", "FB Farm অ্যাকাউন্ট"],
    "Job Poster": ["fa-solid fa-bullhorn text-rose-600 bg-rose-100", "Job Poster"],
    "Coin Sprint Game": ["fa-solid fa-person-running text-amber-600 bg-amber-100", "গেম খেলে আয় (কয়েন স্প্রিন্ট)"],
    "2,4,8 Cube Game": ["fa-solid fa-person-running text-amber-600 bg-amber-100", "গেম খেলে আয় (কয়েন স্প্রিন্ট)"],
    "Referral Bonus": ["fa-solid fa-users text-rose-700 bg-rose-100", "রেফারেল বোনাস"],
    "Welcome Referral Bonus": ["fa-solid fa-gift text-amber-600 bg-amber-100", "ওয়েলকাম রেফার বোনাস"],
    "Admin Adjustment": ["fa-solid fa-shield-halved text-rose-700 bg-rose-100", "অ্যাডমিন বোনাস / সমন্বয়"],
  };

  const combined: any[] = [];
  const norm = (raw: string, approveAlsoCompleted = false) =>
    raw === "approved" || (approveAlsoCompleted && raw === "completed")
      ? "approved"
      : raw === "rejected"
      ? "rejected"
      : "pending";
  const labelMap: Record<string, string> = { approved: "Approved", pending: "Pending", rejected: "Rejected" };

  const approvedJobCounts = new Map<string, number>();
  const approvedIgCounts = new Map<string, number>();
  const approvedFbCounts = new Map<string, number>();

  for (const sub of submissions) {
    const ns = norm(String(sub.status || "pending").toLowerCase(), true);
    combined.push({
      icon_cls: "fa-solid fa-list-check text-rose-600 bg-rose-100",
      title: taskMap[sub.task_id]?.title || `Task #${sub.task_id}`,
      subtitle: `Task • ${sub.proof_note || "স্ক্রিনশট জমা দেওয়া হয়েছে"}`,
      amount: Number(sub.reward || 0),
      norm_status: ns,
      status_label: labelMap[ns],
      created_at: sub.created_at || "",
      date: String(sub.created_at || "").slice(0, 16).replace("T", " "),
    });
  }

  for (const sub of jobSubs) {
    const ns = norm(String(sub.status || "pending").toLowerCase());
    if (ns === "approved") {
      const k = String(sub.job_id);
      approvedJobCounts.set(k, (approvedJobCounts.get(k) || 0) + 1);
    }
    combined.push({
      icon_cls: "fa-solid fa-share-nodes text-rose-600 bg-rose-100",
      title: jobMap[sub.job_id]?.title || `Job Poster #${sub.job_id}`,
      subtitle: "Job Poster · Facebook Post",
      amount: Number(sub.reward || 0),
      norm_status: ns,
      status_label: labelMap[ns],
      created_at: sub.created_at || "",
      date: String(sub.created_at || "").slice(0, 16).replace("T", " "),
    });
  }

  for (const sub of igSubs) {
    const ns = norm(String(sub.status || "pending").toLowerCase());
    if (ns === "approved") {
      const k = String(sub.uid || "").trim();
      approvedIgCounts.set(k, (approvedIgCounts.get(k) || 0) + 1);
    }
    combined.push({
      icon_cls: "fa-brands fa-instagram text-pink-600 bg-pink-100",
      title: `IG Farm (${sub.uid})`,
      subtitle: sub.email || "Instagram Account",
      amount: Number(sub.reward || 0),
      norm_status: ns,
      status_label: labelMap[ns],
      created_at: sub.created_at || "",
      date: String(sub.created_at || "").slice(0, 16).replace("T", " "),
    });
  }

  for (const sub of fbSubs) {
    const ns = norm(String(sub.status || "pending").toLowerCase());
    if (ns === "approved") {
      const k = String(sub.uid || "").trim();
      approvedFbCounts.set(k, (approvedFbCounts.get(k) || 0) + 1);
    }
    combined.push({
      icon_cls: "fa-brands fa-facebook text-blue-600 bg-blue-100",
      title: `FB Farm (${sub.uid})`,
      subtitle: sub.email || "Facebook Account",
      amount: Number(sub.reward || 0),
      norm_status: ns,
      status_label: labelMap[ns],
      created_at: sub.created_at || "",
      date: String(sub.created_at || "").slice(0, 16).replace("T", " "),
    });
  }

  for (const sub of typingSubs) {
    const ns = norm(String(sub.status || "pending").toLowerCase());
    combined.push({
      icon_cls: "fa-solid fa-keyboard text-sky-600 bg-sky-100",
      title: typingMap[sub.typing_task_id]?.title || `Typing #${sub.typing_task_id}`,
      subtitle: "Image Typing Task",
      amount: Number(sub.reward || 0),
      norm_status: ns,
      status_label: labelMap[ns],
      created_at: sub.created_at || "",
      date: String(sub.created_at || "").slice(0, 16).replace("T", " "),
    });
  }

  for (const log of workLogs) {
    const wtype = log.work_type || "Work";
    const detailsStr = String(log.details || "").trim();
    if (wtype === "Job Poster") {
      const m = /^Job #(\d+) Approved$/i.exec(detailsStr);
      if (m && (approvedJobCounts.get(m[1]) || 0) > 0) {
        approvedJobCounts.set(m[1], approvedJobCounts.get(m[1])! - 1);
        continue;
      }
    } else if (wtype === "IG Farm") {
      const m = /^IG \((.+)\) Approved$/i.exec(detailsStr);
      const uidKey = m ? m[1].trim() : "";
      if (uidKey && (approvedIgCounts.get(uidKey) || 0) > 0) {
        approvedIgCounts.set(uidKey, approvedIgCounts.get(uidKey)! - 1);
        continue;
      }
    } else if (wtype === "FB Farm") {
      const m = /^FB \((.+)\) Approved$/i.exec(detailsStr);
      const uidKey = m ? m[1].trim() : "";
      if (uidKey && (approvedFbCounts.get(uidKey) || 0) > 0) {
        approvedFbCounts.set(uidKey, approvedFbCounts.get(uidKey)! - 1);
        continue;
      }
    }

    const [iconCls, displayTitle] = iconMap[wtype] || ["fa-solid fa-briefcase text-rose-600 bg-rose-100", wtype];
    const ns = norm(String(log.status || "completed").toLowerCase(), true);
    combined.push({
      icon_cls: iconCls,
      title: displayTitle,
      subtitle: log.details || wtype,
      amount: Number(log.reward || 0),
      norm_status: ns,
      status_label: labelMap[ns],
      created_at: log.created_at || "",
      date: String(log.created_at || "").slice(0, 16).replace("T", " "),
    });
  }

  combined.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  const counts = {
    all: combined.length,
    approved: combined.filter((x) => x.norm_status === "approved").length,
    pending: combined.filter((x) => x.norm_status === "pending").length,
    rejected: combined.filter((x) => x.norm_status === "rejected").length,
  };
  const rawApprovedAmt = combined.filter((x) => x.norm_status === "approved").reduce((s, x) => s + Number(x.amount || 0), 0);
  const rawPendingAmt = combined.filter((x) => x.norm_status === "pending").reduce((s, x) => s + Number(x.amount || 0), 0);
  const summary = {
    approved_amt: Math.round(rawApprovedAmt * 100) / 100,
    pending_amt: Math.round(rawPendingAmt * 100) / 100,
  };
  const statusReq = String(req.query.status || "all");
  const statusFilter = ["all", "approved", "pending", "rejected"].includes(statusReq) ? statusReq : "all";
  const items = statusFilter === "all" ? combined : combined.filter((x) => x.norm_status === statusFilter);

  res.render("history", { ...baseCtx(req, res, user, "history"), items, counts, summary, status_filter: statusFilter });
});

app.get("/history/v2", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const payouts = await db.select("payouts", { filters: { user_id: user.id }, order: "created_at.desc" });
  for (const p of payouts) {
    p.masked_account = maskAccountNumber(p.account_number || "");
    p.formatted_date = String(p.created_at || "").slice(0, 16).replace("T", " ");
  }
  res.render("history_v2", { ...baseCtx(req, res, user, "history"), payouts });
});

app.get("/profile", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const referrals = await db.select("users", { filters: { referred_by: user.referral_code } });
  const totalEarned = Number(user.total_earned || 0);
  res.render("profile", {
    ...baseCtx(req, res, user, "profile"),
    referrals,
    total_earned: totalEarned,
  });
});

app.post("/profile/avatar", upload.single("avatar"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  if (!req.file?.buffer?.length) {
    return redirectWithFlash(req, res, "/profile", "অনুগ্রহ করে একটি সঠিক ছবি নির্বাচন করুন।", "error");
  }
  const [imgUrl, isDummy] = await uploadWithLoadBalancer(req.file.buffer);
  if (imgUrl && !isDummy) {
    await db.update("users", { id: user.id }, { avatar_url: imgUrl });
    return redirectWithFlash(req, res, "/profile", "প্রোফাইল ছবি সফলভাবে আপডেট হয়েছে!", "success");
  }
  return redirectWithFlash(req, res, "/profile", "ছবি আপলোড করা যায়নি (Error 304)। অনুগ্রহ করে পরে আবার চেষ্টা করুন।", "error");
});

app.post("/profile/update", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const name = String(req.body.name || "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60) {
    return redirectWithFlash(req, res, "/profile", "নাম কমপক্ষে ২ থেকে ৬০ অক্ষরের মধ্যে হতে হবে।", "error");
  }
  return withActionLock(`profile_update:${user.id}`, async () => {
    await db.update("users", { id: user.id }, { name });
    return redirectWithFlash(req, res, "/profile", "প্রোফাইলের নাম সফলভাবে আপডেট হয়েছে!", "success");
  });
});

app.post("/profile/password", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const currentPw = String(req.body.current_password || "");
  const newPw = String(req.body.new_password || "");
  const confirmPw = String(req.body.confirm_password || "");

  if (!verifyPassword(currentPw, user.password_hash)) {
    return redirectWithFlash(req, res, "/profile", "বর্তমান পাসওয়ার্ডটি সঠিক নয়!", "error");
  }
  if (newPw.length < 4) {
    return redirectWithFlash(req, res, "/profile", "নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।", "error");
  }
  if (newPw !== confirmPw) {
    return redirectWithFlash(req, res, "/profile", "নতুন পাসওয়ার্ড দুটি একরকম হয়নি!", "error");
  }

  return withActionLock(`pw_change:${user.id}`, async () => {
    await db.update("users", { id: user.id }, { password_hash: hashPassword(newPw) });
    return redirectWithFlash(req, res, "/profile", "আপনার অ্যাকাউন্টের পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে!", "success");
  });
});

app.get(["/refer", "/reffer"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const [referrals, refLogs] = await Promise.all([
    db.select("users", { filters: { referred_by: user.referral_code }, order: "created_at.desc" }),
    db.select("work_logs", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);
  const loggedRefTotal = refLogs
    .filter((l: any) => l.work_type === "Referral Bonus" || l.work_type === "Referral Withdraw Bonus")
    .reduce((sum: number, l: any) => sum + Number(l.reward || 0), 0);
  const withdrawBonusTotal = refLogs
    .filter((l: any) => l.work_type === "Referral Withdraw Bonus")
    .reduce((sum: number, l: any) => sum + Number(l.reward || 0), 0);
  const totalRefEarned = loggedRefTotal > 0 ? loggedRefTotal : referrals.length * REFERRAL_OWNER_BONUS;
  res.render("refer", {
    ...baseCtx(req, res, user, "refer"),
    referrals,
    referral_count: referrals.length,
    total_ref_earned: totalRefEarned,
    withdraw_bonus_earned: withdrawBonusTotal,
    owner_bonus: REFERRAL_OWNER_BONUS,
    friend_bonus: REFERRAL_NEW_USER_BONUS,
    withdraw_bonus_pct: Math.round(REFERRAL_WITHDRAW_BONUS_RATE * 100),
  });
});

app.get("/menu", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  res.render("menu", {
    ...baseCtx(req, res, user, "menu"),
  });
});

// ---------------- ADMIN ROUTES ----------------

app.get("/admin", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const [usersCount, pendingSubs, pendingIg, pendingFb, pendingJobs, pendingPayouts, pendingPro, activeImgbb, globalNotice, contacts] = await Promise.all([
    safeCount("users"),
    safeCount("task_submissions", { status: "pending" }),
    safeCount("ig_submissions", { status: "pending" }),
    safeCount("fb_submissions", { status: "pending" }),
    safeCount("job_submissions", { status: "pending" }),
    safeCount("payouts", { status: "pending" }),
    safeCount("pro_orders", { status: "pending" }),
    safeCount("imgbb_keys", { is_active: "true" }),
    getGlobalNotice(),
    db.select("contact_messages", { order: "created_at.desc", limit: 10 }),
  ]);

  res.render("admin", {
    ...baseCtx(req, res, user, "admin"),
    contacts,
    global_notice: globalNotice,
    stats: {
      users_count: usersCount,
      pending_subs: pendingSubs,
      pending_ig: pendingIg,
      pending_fb: pendingFb,
      pending_jobs: pendingJobs,
      pending_payouts: pendingPayouts,
      pending_pro: pendingPro,
      active_imgbb: activeImgbb,
    },
  });
});

app.post("/admin/global-notice", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const text = String(req.body.global_notice || "").trim();
  const existing = await db.select("site_settings", { filters: { key: "global_notice" }, single: true });
  if (existing) await db.update("site_settings", { key: "global_notice" }, { value: text });
  else await db.insert("site_settings", { key: "global_notice", value: text });
  return redirectWithFlash(req, res, "/admin", "Global Welcome Notice সফলভাবে আপডেট হয়েছে!", "success");
});

app.get(["/admin/settings", "/admin/setting"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const [globalNotice, paymentGateways] = await Promise.all([getGlobalNotice(), getPaymentGateways()]);
  res.render("admin_settings", {
    ...baseCtx(req, res, user, "admin"),
    global_notice: globalNotice,
    payment_gateways: paymentGateways,
  });
});

app.post(["/admin/settings", "/admin/setting"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const supportUrl = String(req.body.support_url || "").trim();
  const channelUrl = String(req.body.channel_url || "").trim();
  const globalNotice = String(req.body.global_notice || "").trim();

  const isSafeUrl = (u: string) => /^https?:\/\//i.test(u) || u.startsWith("/");
  if (!isSafeUrl(supportUrl) || !isSafeUrl(channelUrl)) {
    return redirectWithFlash(req, res, "/admin/settings", "অনুগ্রহ করে সঠিক https:// সাপোর্ট ও চ্যানেল লিংক দিন!", "error");
  }

  await setSettingValue("support_url", supportUrl);
  await setSettingValue("channel_url", channelUrl);
  if (globalNotice) await setSettingValue("global_notice", globalNotice);

  return redirectWithFlash(req, res, "/admin/settings", "সাপোর্ট লিংক, চ্যানেল লিংক ও সেটিংস সফলভাবে আপডেট হয়েছে!", "success");
});

app.post("/admin/payment-gateways", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const returnTo = String(req.body.redirect_to || "/admin/settings").startsWith("/admin/") ? String(req.body.redirect_to) : "/admin/settings";

  for (const def of PAYMENT_GATEWAY_DEFS) {
    const enabled = req.body[`pg_${def.key}_enabled`] === "1" || req.body[`pg_${def.key}_enabled`] === "on";
    const account = String(req.body[`pg_${def.key}_account`] || "").trim();
    if (enabled && account.length < 4) {
      return redirectWithFlash(req, res, returnTo, `${def.label} চালু করতে চাইলে সঠিক অ্যাকাউন্ট নম্বর বা Pay ID দিন!`, "error");
    }
  }

  for (const def of PAYMENT_GATEWAY_DEFS) {
    const enabled = req.body[`pg_${def.key}_enabled`] === "1" || req.body[`pg_${def.key}_enabled`] === "on";
    const account = String(req.body[`pg_${def.key}_account`] || "").trim();
    await setSettingValue(`pg_${def.key}_enabled`, enabled ? "1" : "0");
    await setSettingValue(`pg_${def.key}_account`, account);
  }

  return redirectWithFlash(req, res, returnTo, "পেমেন্ট গেটওয়ে (bKash, Nagad, Rocket) সফলভাবে আপডেট হয়েছে!", "success");
});

app.get("/admin/user", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const page = Number(req.query.page || 1);
  const q = String(req.query.q || "");
  const allUsers = await db.select("users", { order: "id.desc" });
  const refCounts: Record<string, number> = {};
  for (const u of allUsers) {
    if (u.referred_by) refCounts[u.referred_by] = (refCounts[u.referred_by] || 0) + 1;
  }

  const query = q.trim().toLowerCase();
  const filtered = query
    ? allUsers.filter(
        (u: any) =>
          (u.email || "").toLowerCase().includes(query) ||
          (u.name || "").toLowerCase().includes(query) ||
          (u.referral_code || "").toLowerCase().includes(query)
      )
    : allUsers;

  const perPage = 20;
  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const currentPage = Math.max(1, Math.min(page, totalPages));
  const pagedUsers = filtered.slice((currentPage - 1) * perPage, currentPage * perPage).map((u: any) => ({
    ...u,
    ref_count: refCounts[u.referral_code] || 0,
  }));

  res.render("admin_users", {
    ...baseCtx(req, res, user, "admin"),
    users_list: pagedUsers,
    current_page: currentPage,
    total_pages: totalPages,
    total_users: allUsers.length,
    total_filtered: filtered.length,
    query: q.trim(),
  });
});

app.post("/admin/user/:targetId/update", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const targetId = Number(req.params.targetId);
  const addBalance = Number(req.body.add_balance || 0);
  const totalIncome = Number(req.body.total_income || 0);
  const page = Number(req.body.page || 1);

  const target = await db.select("users", { filters: { id: targetId }, single: true });
  if (!target) return redirectWithFlash(req, res, `/admin/user?page=${page}`, "ইউজার পাওয়া যায়নি!", "error");

  const newBalance = Math.max(0, Number(target.balance || 0) + addBalance);
  const newTotalEarned = Math.max(0, totalIncome);
  await db.update("users", { id: targetId }, { balance: newBalance, total_earned: newTotalEarned });

  if (addBalance !== 0) {
    await db.insert("work_logs", {
      user_id: targetId,
      work_type: "Admin Adjustment",
      details: `অ্যাডমিন ব্যালেন্স আপডেট (${addBalance > 0 ? "+" : ""}${addBalance.toFixed(2)}৳)`,
      reward: addBalance > 0 ? addBalance : 0,
    });
  }

  return redirectWithFlash(
    req,
    res,
    `/admin/user?page=${page}`,
    `${target.name}-এর ব্যালেন্স (৳${newBalance.toFixed(2)}) ও মোট আয় (৳${newTotalEarned.toFixed(2)}) আপডেট হয়েছে!`,
    "success"
  );
});

app.post("/admin/user/:targetId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const targetId = Number(req.params.targetId);
  const page = Number(req.body.page || 1);
  if (targetId === user.id) {
    return redirectWithFlash(req, res, `/admin/user?page=${page}`, "আপনার নিজের অ্যাডমিন অ্যাকাউন্ট ডিলিট করা যাবে না!", "error");
  }
  await db.delete("users", { id: targetId });
  return redirectWithFlash(req, res, `/admin/user?page=${page}`, `User #${targetId} ডিলিট করা হয়েছে।`, "info");
});

app.get("/admin/status", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const bdNow = new Date(Date.now() + 6 * 3600_000);
  const todayStr = bdNow.toISOString().slice(0, 10);
  const yesterdayStr = new Date(bdNow.getTime() - 86400_000).toISOString().slice(0, 10);

  const [allUsers, microSubs, igSubs, fbSubs, jobSubs, typingSubs, workLogs, payouts, imgbbKeys, microTasks, notices, reviews, contacts] =
    await Promise.all([
      safeSelect("users"),
      safeSelect("task_submissions"),
      safeSelect("ig_submissions"),
      safeSelect("fb_submissions"),
      safeSelect("job_submissions"),
      safeSelect("typing_submissions"),
      safeSelect("work_logs"),
      safeSelect("payouts"),
      safeSelect("imgbb_keys"),
      safeSelect("tasks"),
      safeSelect("notices"),
      safeSelect("reviews"),
      safeSelect("contact_messages"),
    ]);

  const calcStats = (rows: any[]) => {
    let tCnt = 0, tAmt = 0, yCnt = 0, yAmt = 0, pendCnt = 0, totAmt = 0;
    for (const r of rows) {
      const d = isoToBdDate(r.created_at);
      const amt = Number(r.reward || 0);
      totAmt += amt;
      if (r.status === "pending") pendCnt++;
      if (d === todayStr) { tCnt++; tAmt += amt; }
      else if (d === yesterdayStr) { yCnt++; yAmt += amt; }
    }
    return { total: rows.length, total_amt: totAmt, today_cnt: tCnt, today_amt: tAmt, yest_cnt: yCnt, yest_amt: yAmt, pending: pendCnt };
  };

  const stMicro = calcStats(microSubs);
  const stIg = calcStats(igSubs);
  const stFb = calcStats(fbSubs);
  const stJob = calcStats(jobSubs);
  const stTyping = calcStats(typingSubs);
  const stLogs = calcStats(workLogs);

  res.render("admin_status", {
    ...baseCtx(req, res, user, "admin"),
    today_str: todayStr,
    yesterday_str: yesterdayStr,
    users_stats: {
      total: allUsers.length,
      today: allUsers.filter((u: any) => isoToBdDate(u.created_at) === todayStr).length,
      yesterday: allUsers.filter((u: any) => isoToBdDate(u.created_at) === yesterdayStr).length,
      referrals: allUsers.filter((u: any) => u.referred_by).length,
      balance_held: allUsers.reduce((s: number, u: any) => s + Number(u.balance || 0), 0),
      total_earned: allUsers.reduce((s: number, u: any) => s + Number(u.total_earned || 0), 0),
    },
    tasks_summary: {
      today_cnt: stMicro.today_cnt + stIg.today_cnt + stFb.today_cnt + stJob.today_cnt + stTyping.today_cnt + stLogs.today_cnt,
      today_amt: stMicro.today_amt + stIg.today_amt + stFb.today_amt + stJob.today_amt + stTyping.today_amt + stLogs.today_amt,
      yest_cnt: stMicro.yest_cnt + stIg.yest_cnt + stFb.yest_cnt + stJob.yest_cnt + stTyping.yest_cnt + stLogs.yest_cnt,
      yest_amt: stMicro.yest_amt + stIg.yest_amt + stFb.yest_amt + stJob.yest_amt + stTyping.yest_amt + stLogs.yest_amt,
      total_cnt: stMicro.total + stIg.total + stFb.total + stJob.total + stTyping.total + stLogs.total,
      total_amt: stMicro.total_amt + stIg.total_amt + stFb.total_amt + stJob.total_amt + stTyping.total_amt + stLogs.total_amt,
    },
    breakdown: [
      { name: "Micro Tasks", icon: "fa-list-check", data: stMicro },
      { name: "Job Poster", icon: "fa-share-nodes", data: stJob },
      { name: "FB Farm", icon: "fa-facebook", data: stFb },
      { name: "IG Farm", icon: "fa-instagram", data: stIg },
      { name: "Typing Tasks", icon: "fa-keyboard", data: stTyping },
      { name: "Coin Sprint & Logs", icon: "fa-person-running", data: stLogs },
    ],
    payout_stats: {
      today_amt: payouts.filter((p: any) => isoToBdDate(p.created_at) === todayStr).reduce((s: number, p: any) => s + Number(p.amount || 0), 0),
      paid_amt: payouts.filter((p: any) => p.status === "paid").reduce((s: number, p: any) => s + Number(p.amount || 0), 0),
      pending_amt: payouts.filter((p: any) => p.status === "pending").reduce((s: number, p: any) => s + Number(p.amount || 0), 0),
      pending_cnt: payouts.filter((p: any) => p.status === "pending").length,
      total_cnt: payouts.length,
    },
    system_stats: {
      active_micro_tasks: microTasks.filter((t: any) => t.is_active).length,
      imgbb_active: imgbbKeys.filter((k: any) => k.is_active).length,
      imgbb_uploads: imgbbKeys.reduce((s: number, k: any) => s + Number(k.usage_count || 0), 0),
      notices: notices.length,
      reviews: reviews.length,
      contacts: contacts.length,
    },
  });
});

app.get(["/admin/withdrew", "/admin/withdraw"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const perPage = 50;
  const requestedPage = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  const [pendingCount, pendingAmountRows] = await Promise.all([
    safeCount("payouts", { status: "pending" }),
    db.select("payouts", { filters: { status: "pending" }, columns: "amount" }),
  ]);
  const totalPages = Math.max(1, Math.ceil(pendingCount / perPage));
  const currentPage = Math.min(requestedPage, totalPages);

  const pendingPayoutsRaw = await db.select("payouts", {
    filters: { status: "pending" },
    order: "created_at.desc,id.desc",
    limit: perPage,
    offset: (currentPage - 1) * perPage,
  });
  const pendingOnly = pendingPayoutsRaw.filter((p: any) => String(p.status || "").toLowerCase() === "pending");
  const userMap = await fetchLookupMapByIds("users", pendingOnly.map((p: any) => p.user_id), "id,name,email");
  const pendingPayouts = pendingOnly.map((p: any) => {
    const u = userMap[p.user_id] || {};
    return {
      ...p,
      status: "pending",
      user_name: u.name || `User #${p.user_id}`,
      user_email: u.email || "",
      formatted_date: String(p.created_at || "").slice(0, 16).replace("T", " "),
    };
  });

  const pendingTotalAmt = pendingAmountRows.reduce((s: number, p: any) => s + Number(p.amount || 0), 0);

  res.render("admin_withdraw", {
    ...baseCtx(req, res, user, "admin"),
    payouts: pendingPayouts,
    counts: {
      pending: pendingCount,
    },
    pending_total_amt: pendingTotalAmt,
    pagination: {
      page: currentPage,
      per_page: perPage,
      total: pendingCount,
      total_pages: totalPages,
    },
  });
});

async function creditReferrerWithdrawBonus(payout: any) {
  try {
    const target = await db.select("users", { filters: { id: payout.user_id }, single: true });
    if (!target || !target.referred_by) return;
    const referrer = await db.select("users", { filters: { referral_code: target.referred_by }, single: true });
    if (!referrer || referrer.id === target.id) return;
    const commission = Number((Number(payout.amount || 0) * REFERRAL_WITHDRAW_BONUS_RATE).toFixed(2));
    if (commission <= 0) return;

    await db.update(
      "users",
      { id: referrer.id },
      {
        balance: Number(referrer.balance || 0) + commission,
        total_earned: Number(referrer.total_earned || 0) + commission,
      }
    );
    await db.insert("work_logs", {
      user_id: referrer.id,
      work_type: "Referral Withdraw Bonus",
      details: `রেফার উইথড্র ১০% বোনাস (${target.name} · ৳${Number(payout.amount || 0).toFixed(0)})`,
      reward: commission,
    });
  } catch {}
}

async function extractWithdrawProofUrl(req: Request): Promise<{ url: string | null; apiError: boolean }> {
  let uploadFailed = false;
  if (req.file?.buffer?.length) {
    const [uploaded, isDummy, apiError] = await uploadWithLoadBalancer(req.file.buffer);
    if (uploaded && !isDummy && !apiError) return { url: uploaded, apiError: false };
    uploadFailed = true;
  }
  const fallback = String(req.body?.proof_url || "").trim();
  if (fallback && (fallback.startsWith("http://") || fallback.startsWith("https://"))) {
    return { url: fallback, apiError: false };
  }
  return { url: null, apiError: uploadFailed };
}

async function safeUpdatePayoutPaid(payoutId: number, proofUrl: string | null) {
  const payload: Record<string, any> = { status: "paid" };
  if (proofUrl) payload.proof_image_url = proofUrl;
  try {
    await db.update("payouts", { id: payoutId }, payload);
  } catch {
    await db.update("payouts", { id: payoutId }, { status: "paid" });
  }
}

app.post("/admin/withdrew/:payoutId/proof", upload.single("proof_image"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const payoutId = Number(req.params.payoutId);
  const p = await db.select("payouts", { filters: { id: payoutId }, single: true });
  if (!p) return redirectWithFlash(req, res, "/admin/withdrew", "উইথড্র রিকুয়েস্ট পাওয়া যায়নি।", "error");

  const { url, apiError } = await extractWithdrawProofUrl(req);
  if (apiError) {
    return redirectWithFlash(req, res, "/admin/withdrew", "পেমেন্ট প্রুফ আপলোড করা যায়নি (Error 304)। অনুগ্রহ করে আবার চেষ্টা করুন।", "error");
  }
  if (!url) {
    return redirectWithFlash(req, res, "/admin/withdrew", "অনুগ্রহ করে প্রুফ ছবি অথবা ইমেজ লিংক দিন!", "error");
  }
  try {
    await db.update("payouts", { id: payoutId }, { proof_image_url: url });
  } catch {
    return redirectWithFlash(req, res, "/admin/withdrew", "পেমেন্ট প্রুফ সংরক্ষণ করা যায়নি।", "error");
  }
  return redirectWithFlash(req, res, "/admin/withdrew", `#EW-PAY-${payoutId} এর পেমেন্ট প্রুফ যুক্ত হয়েছে!`, "success");
});

app.post("/admin/withdrew/:payoutId/:action", upload.single("proof_image"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const payoutId = Number(req.params.payoutId);

  return withActionLock(`admin_payout:${payoutId}`, async () => {
    const p = await db.select("payouts", { filters: { id: payoutId }, single: true });
    if (!p || String(p.status || "").trim().toLowerCase() !== "pending") return redirectWithFlash(req, res, "/admin/withdrew", "রিকুয়েস্টটি আগেই প্রসেস করা আছে।", "info");

    if (req.params.action === "paid") {
      const { url: proofUrl, apiError } = await extractWithdrawProofUrl(req);
      if (apiError) {
        return redirectWithFlash(req, res, "/admin/withdrew", "পেমেন্ট প্রুফ আপলোড করা যায়নি (Error 304)। অনুগ্রহ করে আবার চেষ্টা করুন।", "error");
      }
      await safeUpdatePayoutPaid(payoutId, proofUrl);
      await creditReferrerWithdrawBonus(p);
      return redirectWithFlash(
        req,
        res,
        "/admin/withdrew",
        proofUrl ? `#EW-PAY-${payoutId} প্রুফসহ Paid হিসেবে মার্ক করা হয়েছে!` : `#EW-PAY-${payoutId} Paid হিসেবে মার্ক করা হয়েছে!`,
        "success"
      );
    }
    await db.update("payouts", { id: payoutId }, { status: "rejected" });
    const target = await db.select("users", { filters: { id: p.user_id }, single: true });
    if (target) await db.update("users", { id: target.id }, { balance: Math.round((Number(target.balance) + Number(p.amount)) * 100) / 100 });
    return redirectWithFlash(req, res, "/admin/withdrew", `#EW-PAY-${payoutId} Reject করা হয়েছে ও ব্যালেন্স ফেরত দেওয়া হয়েছে।`, "info");
  });
});

app.post("/admin/payout/:payoutId/:action", upload.single("proof_image"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const payoutId = Number(req.params.payoutId);

  return withActionLock(`admin_payout:${payoutId}`, async () => {
    const p = await db.select("payouts", { filters: { id: payoutId }, single: true });
    if (!p || String(p.status || "").trim().toLowerCase() !== "pending") return redirectWithFlash(req, res, "/admin", "পেইমেন্ট আগেই আপডেট হয়েছে।", "info");

    if (req.params.action === "paid") {
      const { url: proofUrl, apiError } = await extractWithdrawProofUrl(req);
      if (apiError) {
        return redirectWithFlash(req, res, "/admin/withdrew", "পেমেন্ট প্রুফ আপলোড করা যায়নি (Error 304)।", "error");
      }
      await safeUpdatePayoutPaid(payoutId, proofUrl);
      await creditReferrerWithdrawBonus(p);
      return redirectWithFlash(req, res, "/admin", "পেইমেন্ট Paid হিসেবে মার্ক করা হয়েছে!", "success");
    }
    await db.update("payouts", { id: payoutId }, { status: "rejected" });
    const target = await db.select("users", { filters: { id: p.user_id }, single: true });
    if (target) await db.update("users", { id: target.id }, { balance: Math.round((Number(target.balance) + Number(p.amount)) * 100) / 100 });
    return redirectWithFlash(req, res, "/admin", "উইথড্র বাতিল করে ব্যালেন্স ফেরত দেওয়া হয়েছে।", "info");
  });
});

app.get(["/admin/ck", "/admin/check"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const emailClean = String(req.query.email || "").trim().toLowerCase();
  let targetUser: any = null;
  const historyItems: any[] = [];
  let payouts: any[] = [];
  let referrals: any[] = [];
  let activeRefCount = 0;

  if (emailClean) {
    targetUser = await db.select("users", { filters: { email: emailClean }, single: true });
    if (targetUser) {
      const tid = targetUser.id;
      const [submissions, allTasks, igSubs, fbSubs, jobSubs, allJobs, typingSubs, typingTasks, workLogs, pOut, rOut] = await Promise.all([
        db.select("task_submissions", { filters: { user_id: tid }, order: "created_at.desc" }),
        safeSelect("tasks"),
        db.select("ig_submissions", { filters: { user_id: tid }, order: "created_at.desc" }),
        db.select("fb_submissions", { filters: { user_id: tid }, order: "created_at.desc" }),
        db.select("job_submissions", { filters: { user_id: tid }, order: "created_at.desc" }),
        safeSelect("job_posts"),
        db.select("typing_submissions", { filters: { user_id: tid }, order: "created_at.desc" }),
        safeSelect("typing_tasks"),
        db.select("work_logs", { filters: { user_id: tid }, order: "created_at.desc" }),
        db.select("payouts", { filters: { user_id: tid }, order: "created_at.desc" }),
        db.select("users", { filters: { referred_by: targetUser.referral_code }, order: "created_at.desc" }),
      ]);
      payouts = pOut;
      referrals = rOut;
      const taskMap = Object.fromEntries(allTasks.map((t: any) => [t.id, t]));
      const jobMap = Object.fromEntries(allJobs.map((t: any) => [t.id, t]));
      const typingMap = Object.fromEntries(typingTasks.map((t: any) => [t.id, t]));

      const ckApprovedJobCounts = new Map<string, number>();
      const ckApprovedIgCounts = new Map<string, number>();
      const ckApprovedFbCounts = new Map<string, number>();

      for (const s of submissions) historyItems.push({ type: "Task", title: taskMap[s.task_id]?.title || `Task #${s.task_id}`, status: String(s.status || "pending").toUpperCase(), amount: Number(s.reward || 0), created_at: s.created_at || "" });
      for (const s of jobSubs) {
        const st = String(s.status || "pending").toLowerCase();
        if (st === "approved") ckApprovedJobCounts.set(String(s.job_id), (ckApprovedJobCounts.get(String(s.job_id)) || 0) + 1);
        historyItems.push({ type: "Job Poster", title: jobMap[s.job_id]?.title || `Job #${s.job_id}`, status: st.toUpperCase(), amount: Number(s.reward || 0), created_at: s.created_at || "" });
      }
      for (const s of igSubs) {
        const st = String(s.status || "pending").toLowerCase();
        if (st === "approved") {
          const uk = String(s.uid || "").trim();
          ckApprovedIgCounts.set(uk, (ckApprovedIgCounts.get(uk) || 0) + 1);
        }
        historyItems.push({ type: "IG Farm", title: `IG (${s.uid})`, status: st.toUpperCase(), amount: Number(s.reward || 0), created_at: s.created_at || "" });
      }
      for (const s of fbSubs) {
        const st = String(s.status || "pending").toLowerCase();
        if (st === "approved") {
          const uk = String(s.uid || "").trim();
          ckApprovedFbCounts.set(uk, (ckApprovedFbCounts.get(uk) || 0) + 1);
        }
        historyItems.push({ type: "FB Farm", title: `FB (${s.uid})`, status: st.toUpperCase(), amount: Number(s.reward || 0), created_at: s.created_at || "" });
      }
      for (const s of typingSubs) historyItems.push({ type: "Image Typing", title: typingMap[s.typing_task_id]?.title || `Typing #${s.typing_task_id}`, status: String(s.status || "pending").toUpperCase(), amount: Number(s.reward || 0), created_at: s.created_at || "" });
      for (const l of workLogs) {
        const wt = l.work_type || "Work";
        const det = String(l.details || "").trim();
        if (wt === "Job Poster") {
          const m = /^Job #(\d+) Approved$/i.exec(det);
          if (m && (ckApprovedJobCounts.get(m[1]) || 0) > 0) {
            ckApprovedJobCounts.set(m[1], ckApprovedJobCounts.get(m[1])! - 1);
            continue;
          }
        } else if (wt === "IG Farm") {
          const m = /^IG \((.+)\) Approved$/i.exec(det);
          const uk = m ? m[1].trim() : "";
          if (uk && (ckApprovedIgCounts.get(uk) || 0) > 0) {
            ckApprovedIgCounts.set(uk, ckApprovedIgCounts.get(uk)! - 1);
            continue;
          }
        } else if (wt === "FB Farm") {
          const m = /^FB \((.+)\) Approved$/i.exec(det);
          const uk = m ? m[1].trim() : "";
          if (uk && (ckApprovedFbCounts.get(uk) || 0) > 0) {
            ckApprovedFbCounts.set(uk, ckApprovedFbCounts.get(uk)! - 1);
            continue;
          }
        }
        historyItems.push({ type: wt, title: l.details || l.work_type || "Activity", status: String(l.status || "completed").toUpperCase(), amount: Number(l.reward || 0), created_at: l.created_at || "" });
      }

      historyItems.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      activeRefCount = referrals.filter((r: any) => Number(r.total_earned || 0) > REFERRAL_NEW_USER_BONUS).length;
    }
  }

  const bdNowStr = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  res.render("admin_check", {
    ...baseCtx(req, res, user, "admin"),
    search_email: String(req.query.email || "").trim(),
    target_user: targetUser,
    history_items: historyItems,
    payouts,
    referrals,
    active_ref_count: activeRefCount,
    report_time: bdNowStr,
  });
});

async function safeUserRows(table: string, filters: Record<string, any>, order = "created_at.desc") {
  try {
    return await db.select(table, { filters, order });
  } catch {
    return [];
  }
}

app.get("/admin/audit", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const rawQ = String(req.query.q || req.query.email || req.query.ref || "").trim();
  const explicitUserId = Number(req.query.user_id || 0);
  const allUsers = await safeSelect("users", "id.desc");
  const recentUsers = allUsers.slice(0, 12).map((u: any) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    referral_code: u.referral_code,
    balance: u.balance,
    total_earned: u.total_earned,
    pro_plan: u.pro_plan,
    is_admin: u.is_admin,
    avatar_url: u.avatar_url,
    created_at: u.created_at,
  }));

  let targetUser: any = null;
  let matchedUsers: any[] = [];

  if (explicitUserId > 0) {
    targetUser = allUsers.find((u: any) => Number(u.id) === explicitUserId) || null;
  } else if (rawQ) {
    const cleanLower = rawQ.toLowerCase();
    const numericIdMatch = rawQ.replace(/^#/, "");
    if (/^\d+$/.test(numericIdMatch)) {
      const idMatch = allUsers.find((u: any) => Number(u.id) === Number(numericIdMatch));
      if (idMatch) targetUser = idMatch;
    }
    if (!targetUser) {
      targetUser = allUsers.find((u: any) => String(u.email || "").trim().toLowerCase() === cleanLower) || null;
    }
    if (!targetUser) {
      targetUser = allUsers.find((u: any) => String(u.referral_code || "").trim().toUpperCase() === rawQ.toUpperCase()) || null;
    }
    if (!targetUser) {
      matchedUsers = allUsers.filter((u: any) =>
        String(u.name || "").toLowerCase().includes(cleanLower) ||
        String(u.email || "").toLowerCase().includes(cleanLower) ||
        String(u.referral_code || "").toLowerCase().includes(cleanLower) ||
        String(u.id) === numericIdMatch
      );
      if (matchedUsers.length === 1) {
        targetUser = matchedUsers[0];
        matchedUsers = [];
      }
    }
  }

  let auditData: Record<string, any> | null = null;

  if (targetUser) {
    const tid = targetUser.id;
    const [
      proOrders,
      payouts,
      specialWithdrawals,
      workLogs,
      taskSubs,
      allTasks,
      jobSubs,
      allJobs,
      fbSubs,
      igSubs,
      typingSubs,
      allTypingTasks,
      aiSubs,
      allAiTasks,
      surveySubs,
      userReviews,
    ] = await Promise.all([
      safeUserRows("pro_orders", { user_id: tid }),
      safeUserRows("payouts", { user_id: tid }),
      safeUserRows("special_withdrawals", { user_id: tid }),
      safeUserRows("work_logs", { user_id: tid }),
      safeUserRows("task_submissions", { user_id: tid }),
      safeSelect("tasks"),
      safeUserRows("job_submissions", { user_id: tid }),
      safeSelect("job_posts"),
      safeUserRows("fb_submissions", { user_id: tid }),
      safeUserRows("ig_submissions", { user_id: tid }),
      safeUserRows("typing_submissions", { user_id: tid }),
      safeSelect("typing_tasks"),
      safeUserRows("ai_image_submissions", { user_id: tid }),
      safeSelect("ai_image_tasks"),
      safeUserRows("survey_submissions", { user_id: tid }),
      safeUserRows("reviews", { user_id: tid }),
    ]);

    const taskMap = Object.fromEntries(allTasks.map((t: any) => [t.id, t]));
    const jobMap = Object.fromEntries(allJobs.map((j: any) => [j.id, j]));
    const typingMap = Object.fromEntries(allTypingTasks.map((t: any) => [t.id, t]));
    const aiMap = Object.fromEntries(allAiTasks.map((t: any) => [t.id, t]));

    const enrichedTaskSubs = taskSubs.map((s: any) => ({
      ...s,
      task_title: taskMap[s.task_id]?.title || `Micro Task #${s.task_id}`,
      task_category: taskMap[s.task_id]?.category || "Micro Task",
    }));

    const enrichedJobSubs = jobSubs.map((s: any) => ({
      ...s,
      job_title: jobMap[s.job_id]?.title || `Job Post #${s.job_id}`,
    }));

    const enrichedTypingSubs = typingSubs.map((s: any) => ({
      ...s,
      task_title: typingMap[s.typing_task_id]?.title || `Typing Task #${s.typing_task_id}`,
    }));

    const enrichedAiSubs = aiSubs.map((s: any) => ({
      ...s,
      task_title: aiMap[s.ai_task_id]?.title || `AI Image Task #${s.ai_task_id}`,
      task_prompt: aiMap[s.ai_task_id]?.prompt || "",
    }));

    const refCodeUpper = String(targetUser.referral_code || "").toUpperCase();
    const referredByUpper = String(targetUser.referred_by || "").toUpperCase();

    const referrer = referredByUpper
      ? allUsers.find((u: any) => String(u.referral_code || "").toUpperCase() === referredByUpper) || null
      : null;

    const referrals = refCodeUpper
      ? allUsers.filter((u: any) => String(u.referred_by || "").toUpperCase() === refCodeUpper)
      : [];

    const sameDeviceUsers = targetUser.device_id
      ? allUsers.filter((u: any) => Number(u.id) !== Number(tid) && String(u.device_id || "") === String(targetUser.device_id || ""))
      : [];

    const sameIpUsers = targetUser.signup_ip
      ? allUsers.filter((u: any) => Number(u.id) !== Number(tid) && String(u.signup_ip || "") === String(targetUser.signup_ip || ""))
      : [];

    const unifiedTimeline: any[] = [];

    for (const s of enrichedTaskSubs) {
      unifiedTimeline.push({
        source_tab: "tasks",
        category: "Micro Task",
        title: s.task_title,
        detail: s.proof_note || `Submission #${s.id}`,
        proof_url: s.proof_image_url || "",
        status: String(s.status || "pending").toUpperCase(),
        amount: Number(s.reward || 0),
        direction: "credit",
        created_at: s.created_at || "",
      });
    }
    for (const s of enrichedJobSubs) {
      unifiedTimeline.push({
        source_tab: "tasks",
        category: "Job Poster",
        title: s.job_title,
        detail: `Job Submission #${s.id}`,
        proof_url: s.screenshot_url || "",
        status: String(s.status || "pending").toUpperCase(),
        amount: Number(s.reward || 0),
        direction: "credit",
        created_at: s.created_at || "",
      });
    }
    for (const s of fbSubs) {
      unifiedTimeline.push({
        source_tab: "social",
        category: "FB Farm",
        title: `FB UID: ${s.uid}`,
        detail: `${s.email ? `Email: ${s.email} · ` : ""}2FA: ${s.two_fa_key || "N/A"}`,
        proof_url: "",
        status: String(s.status || "pending").toUpperCase(),
        amount: Number(s.reward || 0),
        direction: "credit",
        created_at: s.created_at || "",
      });
    }
    for (const s of igSubs) {
      unifiedTimeline.push({
        source_tab: "social",
        category: "IG Farm",
        title: `IG UID: ${s.uid}`,
        detail: `${s.email ? `Email: ${s.email} · ` : ""}2FA: ${s.two_fa_key || "N/A"}`,
        proof_url: "",
        status: String(s.status || "pending").toUpperCase(),
        amount: Number(s.reward || 0),
        direction: "credit",
        created_at: s.created_at || "",
      });
    }
    for (const s of enrichedTypingSubs) {
      unifiedTimeline.push({
        source_tab: "creative",
        category: "Image Typing",
        title: s.task_title,
        detail: String(s.typed_text || "").slice(0, 140),
        proof_url: "",
        status: String(s.status || "pending").toUpperCase(),
        amount: Number(s.reward || 0),
        direction: "credit",
        created_at: s.created_at || "",
      });
    }
    for (const s of enrichedAiSubs) {
      unifiedTimeline.push({
        source_tab: "creative",
        category: "AI Image",
        title: s.task_title,
        detail: s.task_prompt ? String(s.task_prompt).slice(0, 120) : `Submission #${s.id}`,
        proof_url: s.image_url || "",
        status: String(s.status || "pending").toUpperCase(),
        amount: Number(s.reward || 0),
        direction: "credit",
        created_at: s.created_at || "",
      });
    }
    for (const s of surveySubs) {
      unifiedTimeline.push({
        source_tab: "creative",
        category: "Survey",
        title: s.survey_title || `Survey #${s.survey_id}`,
        detail: typeof s.answers === "object" ? JSON.stringify(s.answers) : String(s.answers || ""),
        proof_url: "",
        status: String(s.status || "pending").toUpperCase(),
        amount: Number(s.reward || 0),
        direction: "credit",
        created_at: s.created_at || "",
      });
    }
    for (const l of workLogs) {
      unifiedTimeline.push({
        source_tab: "logs",
        category: l.work_type || "Work Log",
        title: l.work_type || "Activity",
        detail: l.details || "System activity",
        proof_url: "",
        status: String(l.status || "completed").toUpperCase(),
        amount: Number(l.reward || 0),
        direction: Number(l.reward || 0) < 0 ? "debit" : "credit",
        created_at: l.created_at || "",
      });
    }
    for (const p of payouts) {
      unifiedTimeline.push({
        source_tab: "finance",
        category: "Withdraw",
        title: `${p.method} · ${p.account_number}`,
        detail: `Payout #EW-PAY-${p.id}`,
        proof_url: "",
        status: String(p.status || "pending").toUpperCase(),
        amount: Number(p.amount || 0),
        direction: "debit",
        created_at: p.created_at || "",
      });
    }
    for (const sw of specialWithdrawals) {
      unifiedTimeline.push({
        source_tab: "finance",
        category: "Special Withdraw",
        title: `${sw.method} · ${sw.account_number}`,
        detail: `Special Withdrawal #${sw.id}`,
        proof_url: "",
        status: String(sw.status || "pending").toUpperCase(),
        amount: Number(sw.amount || 0),
        direction: "debit",
        created_at: sw.created_at || "",
      });
    }
    for (const o of proOrders) {
      unifiedTimeline.push({
        source_tab: "finance",
        category: "Pro Order",
        title: `${o.package_name} (${o.payment_method || o.payment_gateway || "bKash"})`,
        detail: `TrxID: ${o.trx_id || "N/A"}${o.sender_number ? ` · Sender: ${o.sender_number}` : ""}`,
        proof_url: "",
        status: String(o.status || "pending").toUpperCase(),
        amount: Number(o.amount || 0),
        direction: "info",
        created_at: o.created_at || "",
      });
    }
    for (const r of userReviews) {
      unifiedTimeline.push({
        source_tab: "logs",
        category: "Review",
        title: `${r.rating}★ Review`,
        detail: r.comment || "",
        proof_url: r.proof_image || "",
        status: "PUBLISHED",
        amount: 0,
        direction: "info",
        created_at: r.created_at || "",
      });
    }

    unifiedTimeline.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

    const totalWithdrawnPaid = payouts
      .filter((p: any) => p.status === "paid")
      .reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0);
    const totalWithdrawnPending = payouts
      .filter((p: any) => p.status === "pending")
      .reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0);
    const totalWithdrawnRejected = payouts
      .filter((p: any) => p.status === "rejected")
      .reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0);
    const totalProSpent = proOrders
      .filter((o: any) => o.status === "approved")
      .reduce((acc: number, o: any) => acc + Number(o.amount || 0), 0);
    const totalReferralEarnings = workLogs
      .filter((l: any) => String(l.work_type || "").toLowerCase().includes("refer"))
      .reduce((acc: number, l: any) => acc + Number(l.reward || 0), 0);
    const activeRefCount = referrals.filter((r: any) => Number(r.total_earned || 0) > REFERRAL_NEW_USER_BONUS).length;

    const { password_hash: _omitted, ...safeProfileRecord } = targetUser;

    auditData = {
      active_pro: getActiveProInfo(targetUser),
      referrer,
      referrals,
      same_device_users: sameDeviceUsers,
      same_ip_users: sameIpUsers,
      pro_orders: proOrders,
      payouts,
      special_withdrawals: specialWithdrawals,
      work_logs: workLogs,
      task_submissions: enrichedTaskSubs,
      job_submissions: enrichedJobSubs,
      fb_submissions: fbSubs,
      ig_submissions: igSubs,
      typing_submissions: enrichedTypingSubs,
      ai_image_submissions: enrichedAiSubs,
      survey_submissions: surveySubs,
      user_reviews: userReviews,
      unified_timeline: unifiedTimeline,
      safe_profile_record: safeProfileRecord,
      summary: {
        total_withdrawn_paid: totalWithdrawnPaid,
        total_withdrawn_pending: totalWithdrawnPending,
        total_withdrawn_rejected: totalWithdrawnRejected,
        total_pro_spent: totalProSpent,
        total_referral_earnings: totalReferralEarnings,
        active_ref_count: activeRefCount,
        total_records_count: unifiedTimeline.length,
        total_submissions_count:
          enrichedTaskSubs.length +
          enrichedJobSubs.length +
          fbSubs.length +
          igSubs.length +
          enrichedTypingSubs.length +
          enrichedAiSubs.length +
          surveySubs.length,
      },
    };
  }

  const bdNowStr = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  res.render("admin_audit", {
    ...baseCtx(req, res, user, "admin"),
    search_query: rawQ,
    target_user: targetUser,
    matched_users: matchedUsers,
    recent_users: recentUsers,
    audit: auditData,
    report_time: bdNowStr,
  });
});

app.get(["/admin/submiton", "/admin/submissions"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const perPage = 50;
  const requestedPage = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  const pendingCount = await safeCount("task_submissions", { status: "pending" });
  const totalPages = Math.max(1, Math.ceil(pendingCount / perPage));
  const currentPage = Math.min(requestedPage, totalPages);

  const pendingSubs = await db.select("task_submissions", {
    filters: { status: "pending" },
    order: "created_at.desc,id.desc",
    limit: perPage,
    offset: (currentPage - 1) * perPage,
  });

  const [taskMap, userMap] = await Promise.all([
    fetchLookupMapByIds("tasks", pendingSubs.map((s: any) => s.task_id), "id,title,category"),
    fetchLookupMapByIds("users", pendingSubs.map((s: any) => s.user_id), "id,name"),
  ]);

  const filtered = pendingSubs.map((s: any) => ({
    ...s,
    task_title: taskMap[s.task_id]?.title || `Task #${s.task_id}`,
    task_category: taskMap[s.task_id]?.category || "Micro Task",
    user_name: userMap[s.user_id]?.name || `User #${s.user_id}`,
  }));

  res.render("admin_submissions", {
    ...baseCtx(req, res, user, "admin"),
    submissions: filtered,
    counts: {
      pending: pendingCount,
    },
    pagination: {
      page: currentPage,
      per_page: perPage,
      total: pendingCount,
      total_pages: totalPages,
    },
  });
});

app.post("/admin/submiton/bulk", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  return withActionLock("admin_submiton_bulk", async () => {
    const rawSelected = req.body.selected_ids;
    const selectedIds = Array.isArray(rawSelected)
      ? rawSelected.map(Number).filter((n) => Number.isFinite(n) && n > 0)
      : rawSelected
      ? [Number(rawSelected)].filter((n) => Number.isFinite(n) && n > 0)
      : [];
    const batchLimit = Math.max(1, Math.min(Number(req.body.batch_limit || 50), 500));
    const randomReject = Math.max(0, Number(req.body.random_reject ?? 5));
    const mode = String(req.body.mode || "smart_bulk");

    const pendingSubs = selectedIds.length
      ? await db.select("task_submissions", {
          filters: { status: "pending" },
          inFilters: { id: selectedIds },
          columns: "id,user_id,reward,status",
        })
      : await db.select("task_submissions", {
          filters: { status: "pending" },
          columns: "id,user_id,reward,status",
          order: "created_at.asc,id.asc",
          limit: batchLimit,
        });

    if (!pendingSubs.length) return redirectWithFlash(req, res, "/admin/submiton", "প্রসেস করার মতো কোনো Pending সাবমিশন নেই।", "info");

    const targetSubs = selectedIds.length ? pendingSubs : pendingSubs.slice(0, batchLimit);

    let approveSubs: any[] = [];
    let rejectSubs: any[] = [];
    if (mode === "reject_selected") rejectSubs = targetSubs;
    else if (mode === "approve_selected") approveSubs = targetSubs;
    else if (randomReject > 0 && targetSubs.length > 1) {
      const shuffled = [...targetSubs].sort(() => Math.random() - 0.5);
      const actualRj = targetSubs.length <= randomReject ? targetSubs.length - 1 : randomReject;
      rejectSubs = shuffled.slice(0, actualRj);
      const rjSet = new Set(rejectSubs.map((s) => s.id));
      approveSubs = targetSubs.filter((s) => !rjSet.has(s.id));
    } else {
      approveSubs = targetSubs;
    }

    const approveIds = approveSubs.map((s) => s.id);
    const rejectIds = rejectSubs.map((s) => s.id);
    if (approveIds.length) await db.updateWhereIn("task_submissions", "id", approveIds, { status: "approved" });
    if (rejectIds.length) await db.updateWhereIn("task_submissions", "id", rejectIds, { status: "rejected" });

    const userRewardTotals = new Map<number, number>();
    for (const s of approveSubs) {
      const uid = Number(s.user_id);
      const rew = Number(s.reward || 0);
      if (uid > 0 && rew > 0) {
        userRewardTotals.set(uid, Math.round(((userRewardTotals.get(uid) || 0) + rew) * 100) / 100);
      }
    }

    const targetUids = Array.from(userRewardTotals.keys());
    const userMap = await fetchLookupMapByIds("users", targetUids, "id,balance,total_earned");
    const entries = Array.from(userRewardTotals.entries());
    for (let i = 0; i < entries.length; i += 15) {
      await Promise.all(
        entries.slice(i, i + 15).map(async ([uid, addReward]) => {
          const u = userMap[uid];
          if (u) {
            const nextBalance = Math.round((Number(u.balance || 0) + addReward) * 100) / 100;
            const nextTotalEarned = Math.round((Number(u.total_earned || 0) + addReward) * 100) / 100;
            await db.update("users", { id: uid }, { balance: nextBalance, total_earned: nextTotalEarned });
          }
        })
      );
    }

    return redirectWithFlash(
      req,
      res,
      "/admin/submiton",
      `Bulk সম্পন্ন! ${approveIds.length}টি Approved ও ${rejectIds.length}টি Random Rejected হয়েছে।`,
      "success"
    );
  });
});

app.post(["/admin/submiton/:subId/:action", "/admin/submission/:subId/:action"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const subId = Number(req.params.subId);
  const backUrl = req.path.includes("submiton") ? "/admin/submiton" : "/admin";

  return withActionLock(`admin_task_sub:${subId}`, async () => {
    const sub = await db.select("task_submissions", { filters: { id: subId }, single: true });
    if (!sub || sub.status !== "pending") return redirectWithFlash(req, res, backUrl, "সাবমিশনটি আগেই প্রসেস করা আছে।", "info");

    if (req.params.action === "approve") {
      await db.update("task_submissions", { id: subId }, { status: "approved" });
      const target = await db.select("users", { filters: { id: sub.user_id }, single: true });
      if (target) {
        const reward = Number(sub.reward || 0);
        await db.update("users", { id: target.id }, {
          balance: Math.round((Number(target.balance || 0) + reward) * 100) / 100,
          total_earned: Math.round((Number(target.total_earned || 0) + reward) * 100) / 100,
        });
      }
      return redirectWithFlash(req, res, backUrl, "সাবমিশন Approved হয়েছে ও টাকা যোগ হয়েছে!", "success");
    }
    await db.update("task_submissions", { id: subId }, { status: "rejected" });
    return redirectWithFlash(req, res, backUrl, "সাবমিশন Rejected করা হয়েছে।", "info");
  });
});

app.get("/admin/reset", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const q = String(req.query.q || "");
  const query = q.trim().toLowerCase();
  const allUsers = await db.select("users", { order: "id.desc" });
  const matched = query
    ? allUsers.filter((u: any) => (u.email || "").toLowerCase().includes(query) || (u.name || "").toLowerCase().includes(query))
    : allUsers.slice(0, 10);

  res.render("admin_reset", { ...baseCtx(req, res, user, "admin"), matched_users: matched, query: q.trim(), total_users: allUsers.length });
});

app.post("/admin/reset", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const userId = Number(req.body.user_id);
  const cleanPw = String(req.body.new_password || "").trim();
  if (cleanPw.length < 6) return redirectWithFlash(req, res, "/admin/reset", "নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে!", "error");

  const target = await db.select("users", { filters: { id: userId }, single: true });
  if (!target) return redirectWithFlash(req, res, "/admin/reset", "ইউজার পাওয়া যায়নি!", "error");

  await db.update("users", { id: userId }, { password_hash: hashPassword(cleanPw) });
  return redirectWithFlash(req, res, `/admin/reset?q=${encodeURIComponent(target.email)}`, `${target.email}-এর পাসওয়ার্ড সফলভাবে রিসেট করা হয়েছে!`, "success");
});

app.get("/admin/pay", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const bdTimeStr = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  res.render("admin_pay", { ...baseCtx(req, res, user, "admin"), bd_time_str: bdTimeStr });
});

app.get("/admin/t", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const perPage = 50;
  const taskPerPage = 50;
  const requestedPage = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  const requestedTaskPage = Math.max(1, Math.floor(Number(req.query.task_page || 1)) || 1);

  const [pendingCount, totalTasksCount] = await Promise.all([
    safeCount("typing_submissions", { status: "pending" }),
    safeCount("typing_tasks"),
  ]);

  const counts = { pending: pendingCount };
  const totalPages = Math.max(1, Math.ceil(pendingCount / perPage));
  const currentPage = Math.min(requestedPage, totalPages);
  const totalTaskPages = Math.max(1, Math.ceil(totalTasksCount / taskPerPage));
  const currentTaskPage = Math.min(requestedTaskPage, totalTaskPages);

  const [subsPage, tasksPage, latestTaskRows] = await Promise.all([
    db.select("typing_submissions", {
      filters: { status: "pending" },
      order: "created_at.asc,id.asc",
      limit: perPage,
      offset: (currentPage - 1) * perPage,
    }),
    db.select("typing_tasks", {
      order: "id.desc",
      limit: taskPerPage,
      offset: (currentTaskPage - 1) * taskPerPage,
    }),
    currentTaskPage === 1
      ? Promise.resolve(null)
      : db.select("typing_tasks", { columns: "id", order: "id.desc", limit: 1 }).catch(() => []),
  ]);

  const taskMap: Record<string, any> = Object.fromEntries(tasksPage.map((t: any) => [t.id, t]));
  const missingTaskIds = subsPage
    .map((s: any) => s.typing_task_id)
    .filter((tid: any) => tid && !taskMap[tid]);

  const [extraTaskMap, userMap] = await Promise.all([
    fetchLookupMapByIds("typing_tasks", missingTaskIds, "id,title,image_url"),
    fetchLookupMapByIds("users", subsPage.map((s: any) => s.user_id), "id,name"),
  ]);
  Object.assign(taskMap, extraTaskMap);

  const filtered = subsPage.map((s: any) => ({
    ...s,
    task_title: taskMap[s.typing_task_id]?.title || `Typing #${s.typing_task_id}`,
    task_image: taskMap[s.typing_task_id]?.image_url,
    user_name: userMap[s.user_id]?.name || `User #${s.user_id}`,
  }));

  const latestSource = latestTaskRows ?? tasksPage;
  const latestId = latestSource.length ? Number(latestSource[0].id || 0) : 0;
  res.render("admin_typing", {
    ...baseCtx(req, res, user, "admin"),
    tasks: tasksPage,
    total_tasks_count: totalTasksCount,
    submissions: filtered,
    pending_count: pendingCount,
    counts,
    pagination: {
      page: currentPage,
      per_page: perPage,
      total: pendingCount,
      total_pages: totalPages,
    },
    task_pagination: {
      page: currentTaskPage,
      per_page: taskPerPage,
      total: totalTasksCount,
      total_pages: totalTaskPages,
    },
    next_auto_title: `Typing #${latestId + 1}`,
  });
});

app.post("/admin/t/task/add", upload.single("typing_image"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  let imgUrl: string | null = null;
  let uploadApiError = false;
  if (req.file?.buffer?.length) {
    const [uploaded, isDummy, apiError] = await uploadWithLoadBalancer(req.file.buffer);
    if (uploaded && !isDummy && !apiError) imgUrl = uploaded;
    else uploadApiError = true;
  }
  if (!imgUrl && String(req.body.fallback_image_url || "").trim()) {
    imgUrl = String(req.body.fallback_image_url).trim();
  }
  if (!imgUrl) {
    return redirectWithFlash(
      req,
      res,
      "/admin/t",
      uploadApiError ? "ছবি আপলোড করা যায়নি (Error 304)। সরাসরি ইমেজ লিংক দিন!" : "ছবি আপলোড করুন অথবা ইমেজ লিংক দিন!",
      "error"
    );
  }

  let finalTitle = String(req.body.title || "").trim();
  if (!finalTitle) {
    const existing = await db.select("typing_tasks", { order: "id.desc", limit: 1 });
    finalTitle = `Typing #${existing.length ? existing[0].id + 1 : 1}`;
  }
  await db.insert("typing_tasks", { title: finalTitle, image_url: imgUrl, reward: Number(req.body.reward || 10), is_active: true });
  return redirectWithFlash(req, res, "/admin/t", `'${finalTitle}' সফলভাবে পাবলিশ হয়েছে!`, "success");
});

app.post("/admin/t/task/:taskId/edit", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const taskId = Number(req.params.taskId);
  const title = String(req.body.title || "").trim();
  const reward = Number(req.body.reward || 10);
  const imageUrl = String(req.body.image_url || "").trim();
  if (!title || !imageUrl) return redirectWithFlash(req, res, "/admin/t", "সব তথ্য সঠিকভাবে দিন!", "error");
  await db.update("typing_tasks", { id: taskId }, { title, reward, image_url: imageUrl });
  return redirectWithFlash(req, res, "/admin/t", `'${title}' আপডেট হয়েছে!`, "success");
});

app.post("/admin/t/task/:taskId/toggle", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const taskId = Number(req.params.taskId);
  const row = await db.select("typing_tasks", { filters: { id: taskId }, single: true });
  if (row) await db.update("typing_tasks", { id: taskId }, { is_active: !Boolean(row.is_active) });
  return redirectWithFlash(req, res, "/admin/t", "টাইপিং টাস্ক স্ট্যাটাস পরিবর্তন হয়েছে।", "info");
});

app.post("/admin/t/task/:taskId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  await db.delete("typing_tasks", { id: Number(req.params.taskId) });
  return redirectWithFlash(req, res, "/admin/t", "টাইপিং টাস্ক ডিলিট করা হয়েছে।", "info");
});

app.post("/admin/t/bulk", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  return withActionLock("admin_typing_bulk", async () => {
    const batchLimit = Math.max(1, Math.min(Number(req.body.batch_limit || 15) || 15, 200));
    const pendingSubs = await db.select("typing_submissions", {
      filters: { status: "pending" },
      columns: "id,user_id,typed_text,reward,status",
      order: "created_at.asc,id.asc",
      limit: batchLimit,
    });

    if (!pendingSubs.length) {
      return redirectWithFlash(req, res, "/admin/t", "প্রসেস করার মতো কোনো Pending টাইপিং সাবমিশন নেই।", "info");
    }

    const approveSubs: any[] = [];
    const rejectSubs: any[] = [];
    for (const s of pendingSubs) {
      const text = String(s.typed_text || "");
      const trimmedLen = text.trim().length;
      const hasForbiddenTokens = text.includes("**") || text.includes("##");
      if (trimmedLen < 300 || hasForbiddenTokens) {
        rejectSubs.push(s);
      } else {
        approveSubs.push(s);
      }
    }

    const approveIds = approveSubs.map((s) => s.id);
    const rejectIds = rejectSubs.map((s) => s.id);
    if (approveIds.length) await db.updateWhereIn("typing_submissions", "id", approveIds, { status: "approved" });
    if (rejectIds.length) await db.updateWhereIn("typing_submissions", "id", rejectIds, { status: "rejected" });

    const userRewardTotals = new Map<number, number>();
    for (const s of approveSubs) {
      const uid = Number(s.user_id);
      const rew = Number(s.reward || 0);
      if (uid > 0 && rew > 0) {
        userRewardTotals.set(uid, Math.round(((userRewardTotals.get(uid) || 0) + rew) * 100) / 100);
      }
    }

    const targetUids = Array.from(userRewardTotals.keys());
    const userMap = await fetchLookupMapByIds("users", targetUids, "id,balance,total_earned");
    const entries = Array.from(userRewardTotals.entries());
    for (let i = 0; i < entries.length; i += 15) {
      await Promise.all(
        entries.slice(i, i + 15).map(async ([uid, addReward]) => {
          const u = userMap[uid];
          if (u) {
            const nextBalance = Math.round((Number(u.balance || 0) + addReward) * 100) / 100;
            const nextTotalEarned = Math.round((Number(u.total_earned || 0) + addReward) * 100) / 100;
            await db.update("users", { id: uid }, { balance: nextBalance, total_earned: nextTotalEarned });
          }
        })
      );
    }

    return redirectWithFlash(
      req,
      res,
      "/admin/t",
      `Typing Bulk সম্পন্ন (${pendingSubs.length}টি)! ${approveIds.length}টি Approved ও ${rejectIds.length}টি Auto-Rejected (<300 অক্ষর বা ** / ##)।`,
      "success"
    );
  });
});

app.post("/admin/t/submission/:subId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const subId = Number(req.params.subId);

  return withActionLock(`admin_typing_sub:${subId}`, async () => {
    const sub = await db.select("typing_submissions", { filters: { id: subId }, single: true });
    if (!sub || sub.status !== "pending") return redirectWithFlash(req, res, "/admin/t", "সাবমিশনটি আগেই প্রসেস করা আছে।", "info");

    if (req.params.action === "approve") {
      await db.update("typing_submissions", { id: subId }, { status: "approved" });
      const target = await db.select("users", { filters: { id: sub.user_id }, single: true });
      if (target) {
        const reward = Number(sub.reward || 0);
        await db.update("users", { id: target.id }, {
          balance: Math.round((Number(target.balance || 0) + reward) * 100) / 100,
          total_earned: Math.round((Number(target.total_earned || 0) + reward) * 100) / 100,
        });
      }
      return redirectWithFlash(req, res, "/admin/t", "টাইপিং অ্যাপ্রুভ হয়েছে ও ইউজারের ব্যালেন্সে টাকা যোগ হয়েছে!", "success");
    }
    await db.update("typing_submissions", { id: subId }, { status: "rejected" });
    return redirectWithFlash(req, res, "/admin/t", "রিজেক্ট করা হয়েছে — ইউজার আবার টাইপ করতে পারবে।", "info");
  });
});

app.get(["/admin/c", "/admin/s"], (_req: Request, res: Response) => {
  return res.redirect(301, "/admin");
});

// ---------------- ADMIN IG FARM (/admin/ig) ----------------

app.get("/admin/ig", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const perPage = 50;
  const requestedPage = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  const [igRateRaw, pendingCount] = await Promise.all([
    getSettingValue("ig_rate", "25"),
    safeCount("ig_submissions", { status: "pending" }),
  ]);
  const totalPages = Math.max(1, Math.ceil(pendingCount / perPage));
  const currentPage = Math.min(requestedPage, totalPages);

  const pendingSubs = await db.select("ig_submissions", {
    filters: { status: "pending" },
    order: "created_at.desc,id.desc",
    limit: perPage,
    offset: (currentPage - 1) * perPage,
  });
  const igRate = Math.max(1, Number(igRateRaw) || 25);
  const userMap = await fetchLookupMapByIds("users", pendingSubs.map((s: any) => s.user_id), "id,name,email");

  const filtered = pendingSubs.map((s: any) => ({
    ...s,
    user_name: userMap[s.user_id]?.name || `User #${s.user_id}`,
    user_email: userMap[s.user_id]?.email || "",
  }));

  res.render("admin_ig", {
    ...baseCtx(req, res, user, "admin"),
    ig_rate: igRate,
    submissions: filtered,
    counts: {
      pending: pendingCount,
    },
    pagination: {
      page: currentPage,
      per_page: perPage,
      total: pendingCount,
      total_pages: totalPages,
    },
  });
});

app.post("/admin/ig/rate", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const rate = Number(req.body.rate || 0);
  if (!Number.isFinite(rate) || rate <= 0) {
    return redirectWithFlash(req, res, "/admin/ig", "সঠিক পজিটিভ রেট দিন!", "error");
  }
  await setSettingValue("ig_rate", String(rate));
  return redirectWithFlash(req, res, "/admin/ig", `IG Farm রেট সফলভাবে ৳${rate} সেট করা হয়েছে!`, "success");
});

app.post("/admin/ig/:subId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const subId = Number(req.params.subId);
  return withActionLock(`admin_ig_sub:${subId}`, async () => {
    const sub = await db.select("ig_submissions", { filters: { id: subId }, single: true });
    if (!sub || sub.status !== "pending") return redirectWithFlash(req, res, "/admin/ig", "সাবমিশনটি আগেই প্রসেস করা আছে।", "info");

    if (req.params.action === "approve") {
      const customRate = Number(req.body.reward);
      const reward = Number.isFinite(customRate) && customRate > 0 ? customRate : Number(sub.reward || 25);
      await db.update("ig_submissions", { id: subId }, { status: "approved", reward });
      const target = await db.select("users", { filters: { id: sub.user_id }, single: true });
      if (target) {
        await db.update("users", { id: target.id }, {
          balance: Math.round((Number(target.balance || 0) + reward) * 100) / 100,
          total_earned: Math.round((Number(target.total_earned || 0) + reward) * 100) / 100,
        });
        await db.insert("work_logs", { user_id: target.id, work_type: "IG Farm", details: `IG (${sub.uid}) Approved`, reward, status: "completed" });
      }
      return redirectWithFlash(req, res, "/admin/ig", `IG অ্যাকাউন্ট অ্যাপ্রুভ হয়েছে ও ৳${reward} যোগ হয়েছে!`, "success");
    }

    await db.update("ig_submissions", { id: subId }, { status: "rejected" });
    return redirectWithFlash(req, res, "/admin/ig", "IG অ্যাকাউন্ট রিজেক্ট করা হয়েছে।", "info");
  });
});

// ---------------- ADMIN FB FARM (/admin/fb) ----------------

app.get("/admin/fb", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const perPage = 50;
  const requestedPage = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  const [fbRateRaw, pendingCount] = await Promise.all([
    getSettingValue("fb_rate", "30"),
    safeCount("fb_submissions", { status: "pending" }),
  ]);
  const totalPages = Math.max(1, Math.ceil(pendingCount / perPage));
  const currentPage = Math.min(requestedPage, totalPages);

  const pendingSubs = await db.select("fb_submissions", {
    filters: { status: "pending" },
    order: "created_at.desc,id.desc",
    limit: perPage,
    offset: (currentPage - 1) * perPage,
  });
  const fbRate = Math.max(1, Number(fbRateRaw) || 30);
  const userMap = await fetchLookupMapByIds("users", pendingSubs.map((s: any) => s.user_id), "id,name,email");

  const filtered = pendingSubs.map((s: any) => ({
    ...s,
    user_name: userMap[s.user_id]?.name || `User #${s.user_id}`,
    user_email: userMap[s.user_id]?.email || "",
  }));

  res.render("admin_fb", {
    ...baseCtx(req, res, user, "admin"),
    fb_rate: fbRate,
    submissions: filtered,
    counts: {
      pending: pendingCount,
    },
    pagination: {
      page: currentPage,
      per_page: perPage,
      total: pendingCount,
      total_pages: totalPages,
    },
  });
});

app.post("/admin/fb/rate", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const rate = Number(req.body.rate || 0);
  if (!Number.isFinite(rate) || rate <= 0) {
    return redirectWithFlash(req, res, "/admin/fb", "সঠিক পজিটিভ রেট দিন!", "error");
  }
  await setSettingValue("fb_rate", String(rate));
  return redirectWithFlash(req, res, "/admin/fb", `FB Farm রেট সফলভাবে ৳${rate} সেট করা হয়েছে!`, "success");
});

app.post("/admin/fb/reject-all", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  return withActionLock("admin_fb_reject_all", async () => {
    const updated = await db.update("fb_submissions", { status: "pending" }, { status: "rejected" });
    if (!updated.length) {
      return redirectWithFlash(req, res, "/admin/fb", "রিজেক্ট করার মতো কোনো Pending FB সাবমিশন নেই।", "info");
    }
    return redirectWithFlash(req, res, "/admin/fb", `সব (${updated.length}টি) Pending FB সাবমিশন একসাথে Reject করা হয়েছে!`, "success");
  });
});

app.post("/admin/fb/:subId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const subId = Number(req.params.subId);
  return withActionLock(`admin_fb_sub:${subId}`, async () => {
    const sub = await db.select("fb_submissions", { filters: { id: subId }, single: true });
    if (!sub || sub.status !== "pending") return redirectWithFlash(req, res, "/admin/fb", "সাবমিশনটি আগেই প্রসেস করা আছে।", "info");

    if (req.params.action === "approve") {
      const customRate = Number(req.body.reward);
      const reward = Number.isFinite(customRate) && customRate > 0 ? customRate : Number(sub.reward || 30);
      await db.update("fb_submissions", { id: subId }, { status: "approved", reward });
      const target = await db.select("users", { filters: { id: sub.user_id }, single: true });
      if (target) {
        await db.update("users", { id: target.id }, {
          balance: Math.round((Number(target.balance || 0) + reward) * 100) / 100,
          total_earned: Math.round((Number(target.total_earned || 0) + reward) * 100) / 100,
        });
        await db.insert("work_logs", { user_id: target.id, work_type: "FB Farm", details: `FB (${sub.uid}) Approved`, reward, status: "completed" });
      }
      return redirectWithFlash(req, res, "/admin/fb", `FB অ্যাকাউন্ট অ্যাপ্রুভ হয়েছে ও ৳${reward} যোগ হয়েছে!`, "success");
    }

    await db.update("fb_submissions", { id: subId }, { status: "rejected" });
    return redirectWithFlash(req, res, "/admin/fb", "FB অ্যাকাউন্ট রিজেক্ট করা হয়েছে।", "info");
  });
});

// ---------------- ADMIN JOB POSTER (/admin/job) ----------------

app.get("/admin/job", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const perPage = 50;
  const jobPerPage = 50;
  const requestedPage = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  const requestedJobPage = Math.max(1, Math.floor(Number(req.query.job_page || 1)) || 1);

  const [pendingCount, totalJobsCount] = await Promise.all([
    safeCount("job_submissions", { status: "pending" }),
    safeCount("job_posts"),
  ]);

  const totalPages = Math.max(1, Math.ceil(pendingCount / perPage));
  const currentPage = Math.min(requestedPage, totalPages);
  const totalJobPages = Math.max(1, Math.ceil(totalJobsCount / jobPerPage));
  const currentJobPage = Math.min(requestedJobPage, totalJobPages);

  const [subsPage, jobsPage] = await Promise.all([
    db.select("job_submissions", {
      filters: { status: "pending" },
      order: "created_at.desc,id.desc",
      limit: perPage,
      offset: (currentPage - 1) * perPage,
    }),
    db.select("job_posts", {
      order: "id.desc",
      limit: jobPerPage,
      offset: (currentJobPage - 1) * jobPerPage,
    }),
  ]);

  const jobMap: Record<string, any> = Object.fromEntries(jobsPage.map((j: any) => [j.id, j]));
  const missingJobIds = subsPage
    .map((s: any) => s.job_id)
    .filter((jid: any) => jid && !jobMap[jid]);

  const [extraJobMap, userMap] = await Promise.all([
    fetchLookupMapByIds("job_posts", missingJobIds, "id,title"),
    fetchLookupMapByIds("users", subsPage.map((s: any) => s.user_id), "id,name,email"),
  ]);
  Object.assign(jobMap, extraJobMap);

  const filtered = subsPage.map((s: any) => ({
    ...s,
    job_title: jobMap[s.job_id]?.title || `Job #${s.job_id}`,
    user_name: userMap[s.user_id]?.name || `User #${s.user_id}`,
    user_email: userMap[s.user_id]?.email || "",
  }));

  res.render("admin_job", {
    ...baseCtx(req, res, user, "admin"),
    jobs: jobsPage,
    total_jobs_count: totalJobsCount,
    submissions: filtered,
    counts: {
      pending: pendingCount,
    },
    pagination: {
      page: currentPage,
      per_page: perPage,
      total: pendingCount,
      total_pages: totalPages,
    },
    job_pagination: {
      page: currentJobPage,
      per_page: jobPerPage,
      total: totalJobsCount,
      total_pages: totalJobPages,
    },
  });
});

app.post("/admin/job/add", upload.single("post_image"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const title = String(req.body.title || "").trim();
  const description = String(req.body.description || "").trim();
  const caption = String(req.body.caption || "").trim();
  const reward = Number(req.body.reward || 15);

  if (!title || !description || !caption) {
    return redirectWithFlash(req, res, "/admin/job", "Title, Description এবং Caption সবগুলো দিন!", "error");
  }

  let imgUrl: string | null = null;
  let uploadApiError = false;
  if (req.file?.buffer?.length) {
    const [uploaded, isDummy, apiError] = await uploadWithLoadBalancer(req.file.buffer);
    if (uploaded && !isDummy && !apiError) imgUrl = uploaded;
    else uploadApiError = true;
  }
  if (!imgUrl && String(req.body.image_url || "").trim()) {
    imgUrl = String(req.body.image_url).trim();
  }
  if (!imgUrl) {
    return redirectWithFlash(
      req,
      res,
      "/admin/job",
      uploadApiError ? "ছবি আপলোড করা যায়নি (Error 304)!" : "অনুগ্রহ করে Post Image আপলোড করুন অথবা Image URL দিন!",
      "error"
    );
  }

  await db.insert("job_posts", {
    title,
    description,
    caption,
    image_url: imgUrl,
    reward: Number.isFinite(reward) && reward > 0 ? reward : 15,
    is_active: true,
  });

  return redirectWithFlash(req, res, "/admin/job", `'${title}' সফলভাবে পাবলিশ হয়েছে!`, "success");
});

app.post("/admin/job/:jobId/toggle", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const jobId = Number(req.params.jobId);
  const row = await db.select("job_posts", { filters: { id: jobId }, single: true });
  if (row) await db.update("job_posts", { id: jobId }, { is_active: !Boolean(row.is_active) });
  return redirectWithFlash(req, res, "/admin/job", "জব পোস্ট স্ট্যাটাস পরিবর্তন হয়েছে।", "info");
});

app.post("/admin/job/:jobId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  await db.delete("job_posts", { id: Number(req.params.jobId) });
  return redirectWithFlash(req, res, "/admin/job", "জব পোস্টটি ডিলিট করা হয়েছে।", "info");
});

app.post("/admin/job/submission/:subId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const subId = Number(req.params.subId);

  return withActionLock(`admin_job_sub:${subId}`, async () => {
    const sub = await db.select("job_submissions", { filters: { id: subId }, single: true });
    if (!sub || sub.status !== "pending") return redirectWithFlash(req, res, "/admin/job", "সাবমিশনটি আগেই প্রসেস করা আছে।", "info");

    if (req.params.action === "approve") {
      await db.update("job_submissions", { id: subId }, { status: "approved" });
      const target = await db.select("users", { filters: { id: sub.user_id }, single: true });
      if (target) {
        const reward = Number(sub.reward || 0);
        await db.update("users", { id: target.id }, {
          balance: Math.round((Number(target.balance || 0) + reward) * 100) / 100,
          total_earned: Math.round((Number(target.total_earned || 0) + reward) * 100) / 100,
        });
        await db.insert("work_logs", { user_id: target.id, work_type: "Job Poster", details: `Job #${sub.job_id} Approved`, reward, status: "completed" });
      }
      return redirectWithFlash(req, res, "/admin/job", `Job Poster অ্যাপ্রুভ হয়েছে ও ৳${sub.reward} যোগ হয়েছে!`, "success");
    }

    await db.update("job_submissions", { id: subId }, { status: "rejected" });
    return redirectWithFlash(req, res, "/admin/job", "Job Poster সাবমিশন রিজেক্ট করা হয়েছে — ইউজার আবার জমা দিতে পারবে।", "info");
  });
});

app.get("/admin/n", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const notices = await safeSelect("notices", "is_pinned.desc,created_at.desc");
  res.render("admin_notice", { ...baseCtx(req, res, user, "admin"), notices });
});

app.post("/admin/n/add", upload.array("images"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const uploadedUrls: string[] = [];
  const files = (req.files as Express.Multer.File[]) || [];
  let uploadApiError = false;
  for (const img of files) {
    if (img.buffer?.length) {
      const [imgUrl, isDummy, apiError] = await uploadWithLoadBalancer(img.buffer);
      if (imgUrl && !isDummy && !apiError) uploadedUrls.push(imgUrl);
      else uploadApiError = true;
    }
  }
  if (uploadApiError && uploadedUrls.length === 0) {
    return redirectWithFlash(req, res, "/admin/n", "ছবি আপলোড করা যায়নি (Error 304)। অনুগ্রহ করে পরে আবার চেষ্টা করুন।", "error");
  }
  const extraUrls = String(req.body.extra_image_urls || "").trim();
  if (extraUrls) {
    for (const raw of extraUrls.replace(/,/g, "\n").split("\n")) {
      const u = raw.trim();
      if (u.startsWith("http")) uploadedUrls.push(u);
    }
  }

  await db.insert("notices", {
    title: String(req.body.title || "").trim(),
    category: String(req.body.category || "সাধারণ").trim(),
    content: String(req.body.content || "").trim(),
    image_urls: uploadedUrls,
    is_pinned: req.body.is_pinned === "on",
  });
  return redirectWithFlash(req, res, "/admin/n", "নতুন নোটিশ সফলভাবে পাবলিশ হয়েছে!", "success");
});

app.post("/admin/n/:noticeId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  await db.delete("notices", { id: Number(req.params.noticeId) });
  return redirectWithFlash(req, res, "/admin/n", "নোটিশটি ডিলিট করা হয়েছে।", "info");
});

app.get("/admin/r", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const reviews = await safeSelect("reviews", "display_date.desc,created_at.desc");
  res.render("admin_review", { ...baseCtx(req, res, user, "admin"), reviews, today_str: getBdTodayStr() });
});

app.post("/admin/r/add", upload.fields([{ name: "avatar_file" }, { name: "proof_file" }]), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");

  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  let uploadApiError = false;
  let finalAvatar: string | null = String(req.body.avatar_url_input || "").trim() || null;
  if (files?.avatar_file?.[0]?.buffer?.length) {
    const [up, isDummy, apiError] = await uploadWithLoadBalancer(files.avatar_file[0].buffer);
    if (up && !isDummy && !apiError) finalAvatar = up;
    else uploadApiError = true;
  }

  let finalProof: string | null = String(req.body.proof_url_input || "").trim() || null;
  if (files?.proof_file?.[0]?.buffer?.length) {
    const [up, isDummy, apiError] = await uploadWithLoadBalancer(files.proof_file[0].buffer);
    if (up && !isDummy && !apiError) finalProof = up;
    else uploadApiError = true;
  }
  if (uploadApiError) {
    return redirectWithFlash(req, res, "/admin/r", "ছবি আপলোড করা যায়নি (Error 304)। অনুগ্রহ করে পরে আবার চেষ্টা করুন।", "error");
  }

  await db.insert("reviews", {
    user_id: user.id,
    reviewer_name: String(req.body.reviewer_name || "").trim(),
    reviewer_avatar: finalAvatar,
    rating: Math.max(1, Math.min(5, Number(req.body.rating || 5))),
    comment: String(req.body.comment || "").trim(),
    proof_image: finalProof,
    display_date: String(req.body.display_date || "").trim() || getBdTodayStr(),
    is_admin_post: true,
  });
  return redirectWithFlash(req, res, "/admin/r", "কাস্টম রিভিউ সফলভাবে পাবলিশ হয়েছে!", "success");
});

app.post("/admin/r/:reviewId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  await db.delete("reviews", { id: Number(req.params.reviewId) });
  return redirectWithFlash(req, res, "/admin/r", "রিভিউটি ডিলিট করা হয়েছে।", "info");
});

app.get("/admin/task", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const perPage = 50;
  const requestedPage = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  const [totalCount, activeCount] = await Promise.all([
    safeCount("tasks"),
    safeCount("tasks", { is_active: "true" }),
  ]);
  const totalPages = Math.max(1, Math.ceil(totalCount / perPage));
  const currentPage = Math.min(requestedPage, totalPages);

  const tasks = await db.select("tasks", {
    order: "id.desc",
    limit: perPage,
    offset: (currentPage - 1) * perPage,
  });

  res.render("admin_tasks", {
    ...baseCtx(req, res, user, "admin"),
    tasks,
    total_tasks_count: totalCount,
    active_count: activeCount,
    pagination: {
      page: currentPage,
      per_page: perPage,
      total: totalCount,
      total_pages: totalPages,
    },
  });
});

app.post("/admin/task/add", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  await db.insert("tasks", {
    title: String(req.body.title || "").trim(),
    category: String(req.body.category || "").trim(),
    description: String(req.body.description || "").trim(),
    rate: Number(req.body.rate || 10),
    task_link: String(req.body.task_link || "").trim(),
    is_active: true,
  });
  return redirectWithFlash(req, res, "/admin/task", "নতুন মাইক্রো টাস্ক যুক্ত হয়েছে!", "success");
});

app.post("/admin/task/:taskId/edit", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  await db.update(
    "tasks",
    { id: Number(req.params.taskId) },
    {
      title: String(req.body.title || "").trim(),
      category: String(req.body.category || "").trim(),
      description: String(req.body.description || "").trim(),
      rate: Number(req.body.rate || 10),
      task_link: String(req.body.task_link || "").trim(),
    }
  );
  return redirectWithFlash(req, res, "/admin/task", "টাস্ক সফলভাবে আপডেট করা হয়েছে!", "success");
});

app.post("/admin/task/:taskId/toggle", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const taskId = Number(req.params.taskId);
  const row = await db.select("tasks", { filters: { id: taskId }, single: true });
  if (row) await db.update("tasks", { id: taskId }, { is_active: !Boolean(row.is_active) });
  return redirectWithFlash(req, res, "/admin/task", "টাস্ক স্ট্যাটাস পরিবর্তন হয়েছে।", "info");
});

app.post("/admin/task/:taskId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  await db.delete("tasks", { id: Number(req.params.taskId) });
  return redirectWithFlash(req, res, "/admin/task", "টাস্ক মুছে ফেলা হয়েছে।", "info");
});

app.get("/admin/imgbb", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const perPage = 50;
  const requestedPage = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  const totalCount = await safeCount("imgbb_keys");
  const totalPages = Math.max(1, Math.ceil(totalCount / perPage));
  const currentPage = Math.min(requestedPage, totalPages);

  const [keys, summaryRows] = await Promise.all([
    db.select("imgbb_keys", {
      order: "id.asc",
      limit: perPage,
      offset: (currentPage - 1) * perPage,
    }),
    totalCount <= perPage && currentPage === 1
      ? Promise.resolve(null)
      : db.select("imgbb_keys", { columns: "is_active,usage_count,fail_count" }),
  ]);
  const statSource = summaryRows ?? keys;

  res.render("admin_imgbb", {
    ...baseCtx(req, res, user, "admin"),
    imgbb_keys: keys,
    total_keys_count: totalCount,
    active_count: statSource.filter((k: any) => k.is_active).length,
    total_uploads: statSource.reduce((s: number, k: any) => s + Number(k.usage_count || 0), 0),
    total_fails: statSource.reduce((s: number, k: any) => s + Number(k.fail_count || 0), 0),
    pagination: {
      page: currentPage,
      per_page: perPage,
      total: totalCount,
      total_pages: totalPages,
    },
  });
});

app.post("/admin/imgbb/add", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  await db.insert("imgbb_keys", {
    label: String(req.body.label || "").trim(),
    api_key: String(req.body.api_key || "").trim(),
    is_active: true,
    usage_count: 0,
    fail_count: 0,
  });
  return redirectWithFlash(req, res, "/admin/imgbb", "নতুন ImgBB API Key লোড ব্যালেন্সারে যুক্ত হয়েছে!", "success");
});

app.post("/admin/imgbb/:keyId/toggle", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const keyId = Number(req.params.keyId);
  const row = await db.select("imgbb_keys", { filters: { id: keyId }, single: true });
  if (row) await db.update("imgbb_keys", { id: keyId }, { is_active: !Boolean(row.is_active) });
  return redirectWithFlash(req, res, "/admin/imgbb", "API Key স্ট্যাটাস পরিবর্তন হয়েছে।", "info");
});

app.post("/admin/imgbb/:keyId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  await db.delete("imgbb_keys", { id: Number(req.params.keyId) });
  return redirectWithFlash(req, res, "/admin/imgbb", "API Key ডিলিট হয়েছে।", "info");
});

app.get("/admin/pro", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const perPage = 50;
  const requestedPage = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  const [pendingCount, paymentGateways] = await Promise.all([
    safeCount("pro_orders", { status: "pending" }),
    getPaymentGateways(),
  ]);
  const totalPages = Math.max(1, Math.ceil(pendingCount / perPage));
  const currentPage = Math.min(requestedPage, totalPages);

  const orders = await db.select("pro_orders", {
    filters: { status: "pending" },
    order: "id.desc",
    limit: perPage,
    offset: (currentPage - 1) * perPage,
  });
  const userMap = await fetchLookupMapByIds("users", orders.map((o: any) => o.user_id), "id,name,email");

  const enrichedOrders = orders.map((o: any) => ({
    ...o,
    user_name: userMap[o.user_id]?.name || "Unknown",
    user_email: userMap[o.user_id]?.email || "-",
  }));

  res.render("admin_pro", {
    ...baseCtx(req, res, user, "admin"),
    orders: enrichedOrders,
    counts: {
      pending: pendingCount,
    },
    pagination: {
      page: currentPage,
      per_page: perPage,
      total: pendingCount,
      total_pages: totalPages,
    },
    payment_gateways: paymentGateways,
  });
});

app.post("/admin/pro/:orderId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/home", "অনুমোদিত নয়!", "error");
  const orderId = Number(req.params.orderId);

  return withActionLock(`admin_pro:${orderId}`, async () => {
    const order = await db.select("pro_orders", { filters: { id: orderId }, single: true });
    if (!order || order.status !== "pending") return redirectWithFlash(req, res, "/admin/pro", "অর্ডারটি আগেই প্রসেস করা আছে।", "info");

    if (req.params.action === "approve") {
      await db.update("pro_orders", { id: orderId }, { status: "approved" });
      const expDt = new Date(Date.now() + Number(order.duration_days || 7) * 86400_000);
      await db.update("users", { id: order.user_id }, { pro_plan: order.package_key, pro_expires_at: expDt.toISOString() });
      return redirectWithFlash(req, res, "/admin/pro", `${order.package_name} অ্যাপ্রুভ ও অ্যাক্টিভ হয়েছে!`, "success");
    }
    await db.update("pro_orders", { id: orderId }, { status: "rejected" });
    return redirectWithFlash(req, res, "/admin/pro", "Pro অর্ডার রিজেক্ট করা হয়েছে।", "info");
  });
});

// ---------------- PWA ROUTES ----------------

const pwaIconCache = new Map<number, Buffer>();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(tag: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tagBuf = Buffer.from(tag, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([tagBuf, data])), 0);
  return Buffer.concat([len, tagBuf, data, crcBuf]);
}

function generateEverWorkPng(size: number): Buffer {
  const cached = pwaIconCache.get(size);
  if (cached) return cached;

  const scale = size >= 512 ? 4 : 2;
  const base = Math.floor(size / scale);

  const rawRows: Buffer[] = [];
  for (let y = 0; y < base; y++) {
    const tGrad = y / Math.max(1, base - 1);
    const bgR = Math.floor(244 * (1 - tGrad) + 190 * tGrad);
    const bgG = Math.floor(63 * (1 - tGrad) + 18 * tGrad);
    const bgB = Math.floor(94 * (1 - tGrad) + 60 * tGrad);
    const row = Buffer.alloc(1 + size * 4);
    row[0] = 0;
    const ny = y / Math.max(1, base);

    for (let x = 0; x < base; x++) {
      const nx = x / Math.max(1, base);
      const inSpine = nx >= 0.25 && nx <= 0.37 && ny >= 0.22 && ny <= 0.78;
      const inTop = nx >= 0.25 && nx <= 0.74 && ny >= 0.22 && ny <= 0.34;
      const inMid = nx >= 0.25 && nx <= 0.62 && ny >= 0.44 && ny <= 0.56;
      const inBot = nx >= 0.25 && nx <= 0.74 && ny >= 0.66 && ny <= 0.78;
      const inSpark = Math.abs(nx - 0.72) + Math.abs(ny - 0.5) <= 0.085;
      const isWhite = inSpine || inTop || inMid || inBot;

      let r = bgR;
      let g = bgG;
      let b = bgB;
      if (isWhite) {
        r = 255;
        g = 255;
        b = 255;
      } else if (inSpark) {
        r = 254;
        g = 240;
        b = 138;
      }

      for (let sx = 0; sx < scale; sx++) {
        const off = 1 + (x * scale + sx) * 4;
        row[off] = r;
        row[off + 1] = g;
        row[off + 2] = b;
        row[off + 3] = 255;
      }
    }
    for (let sy = 0; sy < scale; sy++) rawRows.push(row);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", zlib.deflateSync(Buffer.concat(rawRows), { level: 6 })),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
  pwaIconCache.set(size, png);
  return png;
}

app.get("/pwa-icon.svg", (_req: Request, res: Response) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fb7185"/><stop offset="55%" stop-color="#e11d48"/><stop offset="100%" stop-color="#be123c"/></linearGradient></defs>
  <rect width="128" height="128" rx="32" fill="url(#g)"/>
  <path d="M36 32h54M36 64h40M36 96h54M36 32v64" fill="none" stroke="#ffffff" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M92 54l10 10-10 10-10-10z" fill="#fef08a"/>
</svg>`;
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.type("image/svg+xml").send(svg);
});

app.get("/pwa-icon/:size.png", (req: Request, res: Response) => {
  const size = Number(req.params.size) >= 512 ? 512 : 192;
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.type("image/png").send(generateEverWorkPng(size));
});

app.get("/favicon.ico", (_req: Request, res: Response) => {
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.type("image/png").send(generateEverWorkPng(192));
});

app.get("/launch", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  res.render("launch", { target_url: user ? "/home" : "/login" });
});

app.get("/manifest.json", (_req: Request, res: Response) => {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.type("application/manifest+json").json({
    id: "/launch?pwa=1",
    name: "EverWork",
    short_name: "EverWork",
    description: "কাজ করুন, আয় করুন - Trusted Online Income Platform",
    start_url: "/launch?pwa=1",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait",
    theme_color: "#e11d48",
    background_color: "#fff7f7",
    prefer_related_applications: false,
    icons: [
      { src: "/pwa-icon/192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/pwa-icon/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  });
});

app.get("/sw.js", (_req: Request, res: Response) => {
  const swCode = `const CACHE_NAME = "everwork-pwa-v5";
const CORE_ASSETS = ["/manifest.json", "/pwa-icon.svg", "/pwa-icon/192.png", "/pwa-icon/512.png", "/static/js/app.js?v=5"];
const OFFLINE_HTML = '<!DOCTYPE html><html lang="bn"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EverWork - Offline</title><style>body{font-family:system-ui,sans-serif;background:#fff7f7;color:#4c0519;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}.card{background:#fff;border:1px solid #fecdd3;border-radius:24px;padding:28px;max-width:340px;box-shadow:0 12px 30px rgba(190,18,60,.12)}h1{font-size:20px;margin:0 0 8px}p{font-size:13px;color:#881337;margin:0 0 18px}button{background:#e11d48;color:#fff;border:0;padding:12px 22px;border-radius:12px;font-weight:700;cursor:pointer}</style></head><body><div class="card"><h1>ইন্টারনেট সংযোগ নেই</h1><p>EverWork ব্যবহার করতে অনুগ্রহ করে ইন্টারনেট চালু করে পুনরায় চেষ্টা করুন।</p><button onclick="location.reload()">পুনরায় চেষ্টা করুন</button></div></body></html>';

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request, { cache: "no-store" })
        .then((res) => res)
        .catch(async () => {
          const cached = await caches.match(event.request);
          return cached || new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
        })
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok && (url.pathname.startsWith("/static/") || url.pathname.startsWith("/pwa-icon"))) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, clone));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        return cached || Response.error();
      })
  );
});`;
  res.setHeader("Service-Worker-Allowed", "/");
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.type("application/javascript").send(swCode);
});

if (!process.env.VERCEL) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`EverWork server running on http://0.0.0.0:${PORT}`);
  });
}

export { app };
export default app;
