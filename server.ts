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
  OFFICIAL_CHANNEL_URL,
  SUPPORT_URL,
} from "./src/config.js";
import { db } from "./src/db.js";
import { uploadWithLoadBalancer } from "./src/imgbb.js";
import {
  hashPassword,
  verifyPassword,
  generateReferralCode,
  createSessionToken,
  decodeSessionToken,
  setFlash,
  popFlashes,
} from "./src/security.js";

const app = express();
app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.set("views", VIEWS_DIR);

app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use("/static", express.static(STATIC_DIR));

const upload = multer({ storage: multer.memoryStorage() });

const DAILY_GAME_LIMIT_RUNS = 7;

async function getDynamicSiteLinks(): Promise<{ support_url: string; channel_url: string }> {
  let supportUrl = SUPPORT_URL;
  let channelUrl = OFFICIAL_CHANNEL_URL;
  try {
    const rows = await db.select("site_settings");
    for (const r of rows) {
      if (r.key === "support_url" && r.value) supportUrl = String(r.value);
      if (r.key === "channel_url" && r.value) channelUrl = String(r.value);
    }
  } catch {}
  return { support_url: supportUrl, channel_url: channelUrl };
}

app.use(async (_req: Request, res: Response, next) => {
  const links = await getDynamicSiteLinks();
  res.locals.support_url = links.support_url;
  res.locals.channel_url = links.channel_url;
  next();
});

const LEVEL_TIERS = [
  { key: "beginner", name: "Beginner", min: 0, next: 100, icon: "fa-seedling" },
  { key: "starter", name: "Starter", min: 100, next: 500, icon: "fa-rocket" },
  { key: "legend", name: "Legend", min: 500, next: 1500, icon: "fa-crown" },
  { key: "pro", name: "Pro Earner", min: 1500, next: 5000, icon: "fa-gem" },
  { key: "hero", name: "EverWork Hero", min: 5000, next: null, icon: "fa-fire" },
];

const PRO_PACKAGES: Record<string, any> = {
  starter: { key: "starter", name: "Starter Pro", price: 170.0, days: 7, daily_claim: 20.0, min_withdraw: 300.0 },
  mid: { key: "mid", name: "Mid Pro", price: 300.0, days: 7, daily_claim: 35.0, min_withdraw: 50.0 },
  high: { key: "high", name: "High Pro", price: 600.0, days: 14, daily_claim: 45.0, min_withdraw: 50.0 },
};

const PREMIUM_TASKS_CATALOG = [
  { title: "International Android App UX & Speed Test", category: "App Testing", rate: 85.0, time: "৫-৭ মিনিট", icon: "fa-mobile-screen-button" },
  { title: "E-Commerce Product Description Quality Check", category: "Data Audit", rate: 65.0, time: "৪ মিনিট", icon: "fa-cart-shopping" },
  { title: "YouTube Long Video Watch & Retention Audit", category: "Video Audit", rate: 55.0, time: "৬ মিনিট", icon: "fa-youtube" },
  { title: "AI Prompt Output Accuracy & Clarity Rating", category: "AI Rating", rate: 75.0, time: "৫ মিনিট", icon: "fa-robot" },
  { title: "Google Business Listing Info Verification", category: "Verification", rate: 95.0, time: "৮ মিনিট", icon: "fa-map-location-dot" },
  { title: "English-to-Bengali Short Audio Proofreading", category: "Content Check", rate: 110.0, time: "১০ মিনিট", icon: "fa-headphones" },
  { title: "Brand Logo & Packaging Feedback Poll", category: "Brand Review", rate: 50.0, time: "৩ মিনিট", icon: "fa-palette" },
  { title: "Website Broken Link & Mobile Layout Report", category: "Web QA", rate: 120.0, time: "১০ মিনিট", icon: "fa-globe" },
];

const SURVEY_META: Record<number, { id: number; title: string; sponsor: string; reward: number }> = {
  1: { id: 1, title: "Survey #1: EverWork User Experience", sponsor: "EverWork", reward: 10.0 },
  2: { id: 2, title: "Survey #2: LankaCare Hospital Healthcare", sponsor: "LankaCare Health (Sri Lanka)", reward: 10.0 },
};

const COMING_SOON_TASKS: Record<string, { title: string; icon: string; color: string; desc: string }> = {
  "gmail-sell": {
    title: "Gmail Account Sell",
    icon: "fa-solid fa-envelope",
    color: "text-red-600 bg-red-100",
    desc: "নতুন ও পুরোনো Gmail অ্যাকাউন্ট নিরাপদে বিক্রি করে সরাসরি টাকা আয় করুন।",
  },
  "fb-sell": {
    title: "Facebook Account Sell",
    icon: "fa-brands fa-facebook",
    color: "text-blue-600 bg-blue-100",
    desc: "ভেরিফায়েড ও পুরোনো Facebook অ্যাকাউন্ট উচ্চ মূল্যে বিক্রি করার সুবিধা আসছে।",
  },
  "ig-sell": {
    title: "Instagram Account Sell",
    icon: "fa-brands fa-instagram",
    color: "text-pink-600 bg-pink-100",
    desc: "আপনার Instagram অ্যাকাউন্ট ন্যায্য দামে আমাদের প্ল্যাটফর্মে বিক্রি করতে পারবেন।",
  },
  "tiktok-sell": {
    title: "TikTok Account Sell",
    icon: "fa-brands fa-tiktok",
    color: "text-rose-600 bg-rose-100",
    desc: "ফলোয়ারযুক্ত বা পুরোনো TikTok অ্যাকাউন্ট নিরাপদ ডিলের মাধ্যমে বিক্রি করুন।",
  },
};

// ---------------- HELPERS ----------------

async function getCurrentUser(req: Request): Promise<Record<string, any> | null> {
  const token = req.cookies?.iw_auth;
  if (!token) return null;
  const uid = decodeSessionToken(token);
  if (!uid) return null;
  try {
    return await db.select("users", { filters: { id: uid }, single: true });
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

function getEarningLevel(totalEarned: number) {
  let current = LEVEL_TIERS[0];
  for (const tier of LEVEL_TIERS) {
    if (totalEarned >= tier.min) current = tier;
  }
  let prog = 100;
  let need = 0;
  if (current.next) {
    const span = current.next - current.min;
    prog = Math.max(0, Math.min(100, Math.round(((totalEarned - current.min) / span) * 100)));
    need = Math.max(0, current.next - totalEarned);
  }
  return { ...current, progress: prog, need_more: need };
}

function getActiveProInfo(user: Record<string, any>) {
  const planKey = user.pro_plan;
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

// ---------------- PUBLIC ROUTES ----------------

app.get("/", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  res.render("landing", baseCtx(req, res, user, "landing"));
});

app.get("/signup", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (user) return res.redirect(303, "/i");
  const ref = String(req.query.ref || "");
  res.render("signup", { ...baseCtx(req, res, null, "signup"), ref_code: ref });
});

app.post("/signup", async (req: Request, res: Response) => {
  const { name = "", email = "", password = "", referral_code = "", device_id = "", lock_token = "" } = req.body;
  const emailClean = String(email).trim().toLowerCase();
  const clientIp = getClientIp(req);
  const lockClean = String(lock_token).trim() || req.cookies?.iw_lock_token || "";

  let deviceClean = String(device_id).trim() || req.cookies?.iw_device || "";
  if (deviceClean.length < 8) {
    const ua = req.headers["user-agent"] || "";
    const lang = req.headers["accept-language"] || "";
    deviceClean = crypto.createHash("sha256").update(`${ua}|${lang}|${clientIp}`).digest("hex").slice(0, 32);
  }

  if (req.cookies?.iw_registered === "1" || lockClean) {
    return redirectWithFlash(req, res, "/signup", "এই ডিভাইস থেকে ইতিমধ্যেই একটি অ্যাকাউন্ট খোলা হয়েছে!", "error");
  }

  const existingEmail = await db.select("users", { filters: { email: emailClean }, single: true });
  if (existingEmail) {
    return redirectWithFlash(req, res, "/signup", "এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট তৈরি করা হয়েছে।", "error");
  }

  const refInput = String(referral_code).trim().toUpperCase();
  let initialBalance = 0.0;
  let validReferrer: any = null;
  if (refInput) {
    validReferrer = await db.select("users", { filters: { referral_code: refInput }, single: true });
    if (!validReferrer) {
      return redirectWithFlash(req, res, "/signup", "ভুল রেফারেল কোড দেওয়া হয়েছে!", "error");
    }
    initialBalance = REFERRAL_NEW_USER_BONUS;
  }

  const newRefCode = generateReferralCode(name);
  const newLockToken = crypto.randomBytes(16).toString("hex");
  const newUser = await db.insert("users", {
    name: String(name).trim(),
    email: emailClean,
    password_hash: hashPassword(String(password)),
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

  if (validReferrer) {
    await db.update(
      "users",
      { id: validReferrer.id },
      {
        balance: Number(validReferrer.balance || 0) + REFERRAL_OWNER_BONUS,
        total_earned: Number(validReferrer.total_earned || 0) + REFERRAL_OWNER_BONUS,
      }
    );
    await db.insert("work_logs", {
      user_id: validReferrer.id,
      work_type: "Referral Bonus",
      details: `রেফারেল বোনাস (${String(name).trim()})`,
      reward: REFERRAL_OWNER_BONUS,
    });
  }

  if (initialBalance > 0) {
    await db.insert("work_logs", {
      user_id: newUser.id,
      work_type: "Welcome Referral Bonus",
      details: `রেফার কোড ${refInput} ব্যবহারের বোনাস`,
      reward: initialBalance,
    });
  }

  setFlash(
    req,
    res,
    `অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে! ${initialBalance > 0 ? "১০৳ রেফারেল বোনাস যোগ হয়েছে।" : "স্বাগতম!"}`,
    "success"
  );
  const token = createSessionToken(newUser.id);
  res.cookie("iw_auth", token, { httpOnly: true, maxAge: 14 * 86400_000, sameSite: "lax" });
  res.cookie("iw_device", deviceClean, { maxAge: 5 * 365 * 86400_000, sameSite: "lax" });
  res.cookie("iw_registered", "1", { maxAge: 5 * 365 * 86400_000, sameSite: "lax" });
  res.cookie("iw_lock_token", newLockToken, { maxAge: 5 * 365 * 86400_000, sameSite: "lax" });
  return res.redirect(303, "/i");
});

app.get("/login", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (user) return res.redirect(303, "/i");
  res.render("login", baseCtx(req, res, null, "login"));
});

app.post("/login", async (req: Request, res: Response) => {
  const emailClean = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = await db.select("users", { filters: { email: emailClean }, single: true });
  if (!user || !verifyPassword(password, user.password_hash)) {
    return redirectWithFlash(req, res, "/login", "ইমেইল অথবা পাসওয়ার্ড সঠিক নয়!", "error");
  }

  setFlash(req, res, `স্বাগতম, ${user.name}!`, "success");
  res.cookie("iw_auth", createSessionToken(user.id), { httpOnly: true, maxAge: 14 * 86400_000, sameSite: "lax" });
  res.cookie("iw_registered", "1", { maxAge: 5 * 365 * 86400_000, sameSite: "lax" });
  if (user.lock_token) {
    res.cookie("iw_lock_token", user.lock_token, { maxAge: 5 * 365 * 86400_000, sameSite: "lax" });
  }
  return res.redirect(303, "/i");
});

app.get("/logout", (req: Request, res: Response) => {
  setFlash(req, res, "সফলভাবে লগআউট সম্পন্ন হয়েছে।", "info");
  res.clearCookie("iw_auth");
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
    total_reviews: 1234 + visible.length,
  });
});

app.post("/review/add", upload.single("proof_file"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "রিভিউ দেওয়ার জন্য অনুগ্রহ করে লগইন করুন।", "error");

  const cleanRating = Math.max(1, Math.min(5, Number(req.body.rating || 5)));
  let proofUrl: string | null = null;
  if (req.file?.buffer) {
    const [uploaded, isDummy] = await uploadWithLoadBalancer(req.file.buffer);
    if (uploaded && !isDummy) proofUrl = uploaded;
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
  const allUsers = await db.select("users", { order: "total_earned.desc,id.asc" });
  const leaders: any[] = [];
  let myRank: number | null = null;

  allUsers.forEach((u: any, idx: number) => {
    const rank = idx + 1;
    const earned = Number(u.total_earned || 0);
    const isMe = Boolean(user && u.id === user.id);
    if (isMe) myRank = rank;
    if (rank <= 10) {
      leaders.push({
        rank,
        name: u.name || "User",
        avatar_url: u.avatar_url,
        amount: earned,
        level: getEarningLevel(earned),
        is_me: isMe,
      });
    }
  });

  res.render("leaderboard", {
    ...baseCtx(req, res, user, "leaderboard"),
    top3: leaders.slice(0, 3),
    leaders,
    my_rank: myRank,
    my_earned: user ? Number(user.total_earned || 0) : 0.0,
  });
});

app.get("/event", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  const allUsers = await db.select("users");
  const refCounts: Record<string, number> = {};
  const activeRefCounts: Record<string, number> = {};

  for (const u of allUsers) {
    const rb = u.referred_by;
    if (rb) {
      refCounts[rb] = (refCounts[rb] || 0) + 1;
      if (Number(u.total_earned || 0) > REFERRAL_NEW_USER_BONUS) {
        activeRefCounts[rb] = (activeRefCounts[rb] || 0) + 1;
      }
    }
  }

  const leaderboard = allUsers
    .map((u: any) => {
      const code = u.referral_code;
      const total = refCounts[code] || 0;
      const active = activeRefCounts[code] || 0;
      return total > 0 ? { name: u.name || "User", total, active, is_me: Boolean(user && u.id === user.id) } : null;
    })
    .filter(Boolean)
    .sort((a: any, b: any) => b.active - a.active || b.total - a.total);

  res.render("event", {
    ...baseCtx(req, res, user, "refer"),
    leaderboard: leaderboard.slice(0, 5),
    my_total_refs: user ? refCounts[user.referral_code] || 0 : 0,
    my_active_refs: user ? activeRefCounts[user.referral_code] || 0 : 0,
  });
});

// ---------------- AUTHENTICATED APP ROUTES ----------------

app.get("/i", async (req: Request, res: Response) => {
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
    level: getEarningLevel(Number(user.total_earned || 0)),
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

  const [tasks, submissions] = await Promise.all([
    db.select("tasks", { filters: { is_active: "true" }, order: "created_at.desc" }),
    db.select("task_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);
  const submittedIds: Record<number, string> = {};
  for (const s of submissions) submittedIds[s.task_id] = s.status;

  res.render("tasks", { ...baseCtx(req, res, user, "work"), tasks, submitted_ids: submittedIds });
});

app.get("/task/:taskId", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);
  const task = await db.select("tasks", { filters: { id: taskId }, single: true });
  if (!task) return redirectWithFlash(req, res, "/task", "টাস্কটি পাওয়া যায়নি!", "error");
  res.render("task_detail", { ...baseCtx(req, res, user, "work"), task });
});

app.post("/task/:taskId/submit", upload.single("proof_image"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);
  const task = await db.select("tasks", { filters: { id: taskId }, single: true });
  if (!task) return redirectWithFlash(req, res, "/task", "টাস্কটি পাওয়া যায়নি!", "error");

  const [imgUrl, isDummy] = await uploadWithLoadBalancer(req.file?.buffer);
  await db.insert("task_submissions", {
    user_id: user.id,
    task_id: taskId,
    proof_note: String(req.body.proof_note || "").trim(),
    proof_image_url: imgUrl,
    is_dummy: isDummy,
    status: "pending",
    reward: task.rate,
  });
  return redirectWithFlash(req, res, "/task", "আপনার কাজ সফলভাবে জমা হয়েছে! ভেরিফিকেশনের পর পেমেন্ট যুক্ত হবে।", "success");
});

app.get("/work/ai-image", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [allTasks, userSubs] = await Promise.all([
    db.select("ai_image_tasks", { filters: { is_active: "true" }, order: "id.desc" }),
    db.select("ai_image_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);
  const blocked = new Set(userSubs.filter((s: any) => ["pending", "approved"].includes(s.status)).map((s: any) => s.ai_task_id));
  const rejected = new Set(userSubs.filter((s: any) => s.status === "rejected").map((s: any) => s.ai_task_id));

  const tasks = allTasks
    .filter((t: any) => !blocked.has(t.id))
    .map((t: any) => ({ ...t, was_rejected: rejected.has(t.id) }));

  res.render("work_ai_image", { ...baseCtx(req, res, user, "work"), tasks });
});

app.get("/work/ai-image/:taskId", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);
  const task = await db.select("ai_image_tasks", { filters: { id: taskId }, single: true });
  if (!task || !task.is_active) return redirectWithFlash(req, res, "/work/ai-image", "কাজটি পাওয়া যায়নি!", "error");

  const userSubs = await db.select("ai_image_submissions", { filters: { user_id: user.id } });
  if (userSubs.some((s: any) => s.ai_task_id === taskId && ["pending", "approved"].includes(s.status))) {
    return redirectWithFlash(req, res, "/work/ai-image", "এই কাজটি ইতিমধ্যেই জমা দেওয়া হয়েছে!", "info");
  }
  res.render("work_ai_detail", { ...baseCtx(req, res, user, "work"), task });
});

app.post("/work/ai-image/:taskId/submit", upload.single("ai_image"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);
  const task = await db.select("ai_image_tasks", { filters: { id: taskId }, single: true });
  if (!task) return redirectWithFlash(req, res, "/work/ai-image", "কাজটি পাওয়া যায়নি!", "error");

  if (!req.file?.buffer?.length) {
    return redirectWithFlash(req, res, `/work/ai-image/${taskId}`, "অনুগ্রহ করে তৈরি করা ছবিটি আপলোড করুন।", "error");
  }
  const [imgUrl, isDummy] = await uploadWithLoadBalancer(req.file.buffer);
  await db.insert("ai_image_submissions", {
    user_id: user.id,
    ai_task_id: taskId,
    image_url: imgUrl,
    is_dummy: isDummy,
    status: "pending",
    reward: task.reward,
  });
  return redirectWithFlash(req, res, "/work/ai-image", `${task.title} সফলভাবে জমা হয়েছে! ভেরিফিকেশনের পর টাকা যোগ হবে।`, "success");
});

app.get("/work/typing", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [allTasks, userSubs] = await Promise.all([
    db.select("typing_tasks", { filters: { is_active: "true" }, order: "id.desc" }),
    db.select("typing_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);
  const blocked = new Set(userSubs.filter((s: any) => ["pending", "approved"].includes(s.status)).map((s: any) => s.typing_task_id));
  const rejected = new Set(userSubs.filter((s: any) => s.status === "rejected").map((s: any) => s.typing_task_id));

  const tasks = allTasks
    .filter((t: any) => !blocked.has(t.id))
    .map((t: any) => ({ ...t, was_rejected: rejected.has(t.id) }));

  res.render("work_typing", { ...baseCtx(req, res, user, "work"), tasks });
});

app.get("/work/typing/:taskId", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);
  const task = await db.select("typing_tasks", { filters: { id: taskId }, single: true });
  if (!task || !task.is_active) return redirectWithFlash(req, res, "/work/typing", "টাইপিং টাস্কটি পাওয়া যায়নি!", "error");

  const userSubs = await db.select("typing_submissions", { filters: { user_id: user.id } });
  if (userSubs.some((s: any) => s.typing_task_id === taskId && ["pending", "approved"].includes(s.status))) {
    return redirectWithFlash(req, res, "/work/typing", "এই টাইপিং কাজটি ইতিমধ্যেই জমা দেওয়া হয়েছে!", "info");
  }
  res.render("work_typing_detail", { ...baseCtx(req, res, user, "work"), task });
});

app.post("/work/typing/:taskId/submit", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const taskId = Number(req.params.taskId);
  const task = await db.select("typing_tasks", { filters: { id: taskId }, single: true });
  if (!task) return redirectWithFlash(req, res, "/work/typing", "টাইপিং টাস্কটি পাওয়া যায়নি!", "error");

  const typedText = String(req.body.typed_text || "").trim();
  if (!typedText) return redirectWithFlash(req, res, `/work/typing/${taskId}`, "অনুগ্রহ করে ছবি দেখে টেক্সট টাইপ করুন।", "error");

  await db.insert("typing_submissions", {
    user_id: user.id,
    typing_task_id: taskId,
    typed_text: typedText,
    status: "pending",
    reward: task.reward,
  });
  return redirectWithFlash(req, res, "/work/typing", `${task.title} সফলভাবে জমা হয়েছে! অ্যাপ্রুভ হলে টাকা যোগ হবে।`, "success");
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

  const status = await syncRunnerDailyLimit(user);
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
  await db.update("users", { id: user.id }, {
    game_play_date: today,
    game_plays_used: nextUsed,
    game_active_claimed: false,
  });

  return res.json({
    ok: true,
    plays_used: nextUsed,
    plays_remaining: Math.max(0, DAILY_GAME_LIMIT_RUNS - nextUsed),
    run_number: nextUsed,
  });
});

app.post("/work/runner-game/claim", upload.none(), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return res.status(401).json({ ok: false, message: "লগইন প্রয়োজন" });

  const status = await syncRunnerDailyLimit(user);
  if (status.plays_used <= 0) {
    return res.status(400).json({ ok: false, message: "প্রথমে একটি রান শুরু করে খেলুন!" });
  }
  if (status.active_claimed) {
    return res.status(400).json({ ok: false, message: "এই রানের রিওয়ার্ড ইতিমধ্যেই ক্লেইম করা হয়েছে!" });
  }

  const score = Math.max(0, Math.floor(Number(req.body.score || 0)));
  if (score < 50) {
    return res.status(400).json({ ok: false, message: "রিওয়ার্ড পেতে কমপক্ষে ৫০ স্কোর করতে হবে!" });
  }

  const reward = Math.min(8.0, Math.round((score / 50) * 100) / 100);
  const newBalance = Number(user.balance || 0) + reward;
  const newTotalEarned = Number(user.total_earned || 0) + reward;

  await db.update(
    "users",
    { id: user.id },
    { balance: newBalance, total_earned: newTotalEarned, game_active_claimed: true }
  );
  await db.insert("work_logs", {
    user_id: user.id,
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

app.get("/work/survey", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const subs = await db.select("survey_submissions", { filters: { user_id: user.id } });
  const statusMap: Record<number, string> = {};
  for (const s of subs) {
    if (!["pending", "approved"].includes(statusMap[s.survey_id])) statusMap[s.survey_id] = s.status;
  }

  const surveys = Object.values(SURVEY_META)
    .filter((m) => !["pending", "approved"].includes(statusMap[m.id]))
    .map((m) => ({ ...m, was_rejected: statusMap[m.id] === "rejected" }));

  res.render("work_survey", { ...baseCtx(req, res, user, "work"), surveys });
});

app.get("/work/survey/:surveyId", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const surveyId = Number(req.params.surveyId);
  if (!SURVEY_META[surveyId]) return redirectWithFlash(req, res, "/work/survey", "সার্ভেটি পাওয়া যায়নি!", "error");

  const subs = await db.select("survey_submissions", { filters: { user_id: user.id } });
  if (subs.some((s: any) => s.survey_id === surveyId && ["pending", "approved"].includes(s.status))) {
    return redirectWithFlash(req, res, "/work/survey", "আপনি এই সার্ভেটি ইতিমধ্যেই জমা দিয়েছেন!", "info");
  }
  const tpl = surveyId === 1 ? "work_survey_1" : "work_survey_2";
  res.render(tpl, { ...baseCtx(req, res, user, "work"), survey: SURVEY_META[surveyId] });
});

app.post("/work/survey/:surveyId/submit", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const surveyId = Number(req.params.surveyId);
  const meta = SURVEY_META[surveyId];
  if (!meta) return redirectWithFlash(req, res, "/work/survey", "সার্ভেটি পাওয়া যায়নি!", "error");

  const answers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.body || {})) {
    const val = Array.isArray(v) ? v.map(String).join(", ") : String(v || "").trim();
    if (val) answers[k] = val;
  }

  await db.insert("survey_submissions", {
    user_id: user.id,
    survey_id: surveyId,
    survey_title: meta.title,
    answers,
    status: "pending",
    reward: meta.reward,
  });
  return redirectWithFlash(
    req,
    res,
    "/work/survey",
    `${meta.title} জমা হয়েছে! অ্যাডমিন অ্যাপ্রুভ করলে ৳${meta.reward.toFixed(0)} ব্যালেন্সে যোগ হবে।`,
    "success"
  );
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

  const myOrders = await db.select("pro_orders", { filters: { user_id: user.id }, order: "created_at.desc" });
  const today = getBdTodayStr();
  res.render("pro", {
    ...baseCtx(req, res, user, "pro"),
    active_pro: getActiveProInfo(user),
    my_orders: myOrders,
    claimed_today: user.pro_last_claim_date === today,
    bkash_number: "01618897806",
  });
});

app.post("/pro/checkout", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const pkg = PRO_PACKAGES[String(req.body.package_key || "")];
  if (!pkg) return redirectWithFlash(req, res, "/pro", "সঠিক প্যাকেজ নির্বাচন করুন!", "error");

  const cleanTrx = String(req.body.trx_id || "").trim().toUpperCase();
  if (cleanTrx.length < 5) return redirectWithFlash(req, res, "/pro", "অনুগ্রহ করে সঠিক bKash TrxID দিন!", "error");

  const dup = await db.select("pro_orders", { filters: { trx_id: cleanTrx }, single: true });
  if (dup) return redirectWithFlash(req, res, "/pro", "এই bKash TrxID ইতিমধ্যেই ব্যবহার করা হয়েছে!", "error");

  await db.insert("pro_orders", {
    user_id: user.id,
    package_key: pkg.key,
    package_name: pkg.name,
    amount: pkg.price,
    duration_days: pkg.days,
    trx_id: cleanTrx,
    status: "pending",
  });
  return redirectWithFlash(req, res, "/pro", `${pkg.name} পেমেন্ট রিকুয়েস্ট (TrxID: ${cleanTrx}) জমা হয়েছে!`, "success");
});

app.post("/pro/daily-claim", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে লগইন করুন।", "error");
  const activePro = getActiveProInfo(user);
  if (!activePro) return redirectWithFlash(req, res, "/pro", "ডেইলি ক্লেইম করতে অ্যাক্টিভ Pro প্যাকেজ থাকতে হবে!", "error");

  const today = getBdTodayStr();
  if (user.pro_last_claim_date === today) {
    return redirectWithFlash(req, res, "/pro", "আপনি আজকের ডেইলি ফ্রি ক্লেইম ইতিমধ্যেই নিয়ে নিয়েছেন!", "info");
  }

  const bonus = Number(activePro.daily_claim);
  await db.update(
    "users",
    { id: user.id },
    { balance: Number(user.balance) + bonus, total_earned: Number(user.total_earned) + bonus, pro_last_claim_date: today }
  );
  await db.insert("work_logs", {
    user_id: user.id,
    work_type: "Pro Daily Claim",
    details: `${activePro.name} ডেইলি ফ্রি ক্লেইম`,
    reward: bonus,
  });
  return redirectWithFlash(req, res, "/pro", `অভিনন্দন! আজকের Pro ডেইলি বোনাস ৳${bonus.toFixed(0)} ব্যালেন্সে যোগ হয়েছে।`, "success");
});

app.get("/payout", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const [payouts, referrals] = await Promise.all([
    db.select("payouts", { filters: { user_id: user.id }, order: "created_at.desc" }),
    db.select("users", { filters: { referred_by: user.referral_code } }),
  ]);
  const activePro = getActiveProInfo(user);
  res.render("payout", {
    ...baseCtx(req, res, user, "payout"),
    payouts,
    referral_count: referrals.length,
    min_withdraw: activePro ? activePro.min_withdraw : 400,
  });
});

app.post("/payout", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const method = String(req.body.method || "");
  const accountNumber = String(req.body.account_number || "").trim();
  const amount = Number(req.body.amount || 0);
  if (!["bKash", "Nagad", "Rocket", "Binance"].includes(method)) {
    return redirectWithFlash(req, res, "/payout", "সঠিক পেমেন্ট মেথড নির্বাচন করুন!", "error");
  }

  const currentBal = Number(user.balance || 0);
  if (amount < 400) return redirectWithFlash(req, res, "/payout", "সর্বনিম্ন উইথড্র 400৳!", "error");
  if (amount > currentBal) return redirectWithFlash(req, res, "/payout", "আপনার অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই!", "error");

  await db.update("users", { id: user.id }, { balance: currentBal - amount });
  await db.insert("payouts", {
    user_id: user.id,
    method,
    account_number: accountNumber,
    amount,
    status: "pending",
  });
  return redirectWithFlash(req, res, "/payout", "উইথড্র রিকুয়েস্ট সফলভাবে পাঠানো হয়েছে!", "success");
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
  const amount = Number(req.body.amount || 0);
  if (!["bKash", "Nagad", "Rocket", "Binance"].includes(method)) {
    return redirectWithFlash(req, res, "/sp", "সঠিক পেমেন্ট মেথড নির্বাচন করুন!", "error");
  }
  if (amount < 1) return redirectWithFlash(req, res, "/sp", "সঠিক টাকার পরিমাণ লিখুন!", "error");

  const existing = await db.select("special_withdrawals", { filters: { user_id: user.id }, single: true });
  if (existing) {
    return redirectWithFlash(req, res, "/sp", "আপনি ইতিমধ্যেই এই স্পেশাল উইথড্র ফর্মটি একবার ব্যবহার করেছেন!", "error");
  }
  if (!accountNumber) return redirectWithFlash(req, res, "/sp", "অনুগ্রহ করে আপনার অ্যাকাউন্ট নম্বর দিন।", "error");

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

app.get("/history", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");

  const [submissions, allTasks, aiSubs, aiTasks, typingSubs, typingTasks, workLogs] = await Promise.all([
    db.select("task_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
    safeSelect("tasks"),
    db.select("ai_image_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
    safeSelect("ai_image_tasks"),
    db.select("typing_submissions", { filters: { user_id: user.id }, order: "created_at.desc" }),
    safeSelect("typing_tasks"),
    db.select("work_logs", { filters: { user_id: user.id }, order: "created_at.desc" }),
  ]);

  const taskMap = Object.fromEntries(allTasks.map((t: any) => [t.id, t]));
  const aiMap = Object.fromEntries(aiTasks.map((t: any) => [t.id, t]));
  const typingMap = Object.fromEntries(typingTasks.map((t: any) => [t.id, t]));

  const iconMap: Record<string, [string, string]> = {
    "Typing Task": ["fa-solid fa-keyboard text-sky-600 bg-sky-100", "Typing Task"],
    Survey: ["fa-solid fa-square-poll-vertical text-red-600 bg-red-100", "Survey করে আয়"],
    "ChatGPT Image Gen": ["fa-solid fa-wand-magic-sparkles text-purple-600 bg-purple-100", "ChatGPT Image Generate"],
    "Coin Sprint Game": ["fa-solid fa-person-running text-amber-600 bg-amber-100", "গেম খেলে আয় (কয়েন স্প্রিন্ট)"],
    "2,4,8 Cube Game": ["fa-solid fa-person-running text-amber-600 bg-amber-100", "গেম খেলে আয় (কয়েন স্প্রিন্ট)"],
    "TikTok Account Sell": ["fa-brands fa-tiktok text-rose-600 bg-rose-100", "TikTok Account Sell"],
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

  for (const sub of submissions) {
    const ns = norm(String(sub.status || "pending").toLowerCase(), true);
    combined.push({
      icon_cls: "fa-solid fa-list-check text-rose-600 bg-rose-100",
      title: taskMap[sub.task_id]?.title || `Micro Task #${sub.task_id}`,
      subtitle: `Micro Task • ${sub.proof_note || "স্ক্রিনশট জমা দেওয়া হয়েছে"}`,
      amount: Number(sub.reward || 0),
      norm_status: ns,
      status_label: labelMap[ns],
      created_at: sub.created_at || "",
      date: String(sub.created_at || "").slice(0, 16).replace("T", " "),
    });
  }

  for (const sub of aiSubs) {
    const ns = norm(String(sub.status || "pending").toLowerCase());
    combined.push({
      icon_cls: "fa-solid fa-wand-magic-sparkles text-purple-600 bg-purple-100",
      title: aiMap[sub.ai_task_id]?.title || `Chatgpt Img #${sub.ai_task_id}`,
      subtitle: "ChatGPT Image Generation",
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
  const statusReq = String(req.query.status || "all");
  const statusFilter = ["all", "approved", "pending", "rejected"].includes(statusReq) ? statusReq : "all";
  const items = statusFilter === "all" ? combined : combined.filter((x) => x.norm_status === statusFilter);

  res.render("history", { ...baseCtx(req, res, user, "history"), items, counts, status_filter: statusFilter });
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
    level: getEarningLevel(totalEarned),
    all_levels: LEVEL_TIERS,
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
  return redirectWithFlash(req, res, "/profile", "ছবি আপলোডের জন্য ImgBB API Key সক্রিয় নেই।", "info");
});

app.get(["/refer", "/reffer"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  const referrals = await db.select("users", { filters: { referred_by: user.referral_code }, order: "created_at.desc" });
  res.render("refer", {
    ...baseCtx(req, res, user, "refer"),
    referrals,
    referral_count: referrals.length,
    total_ref_earned: referrals.length * REFERRAL_OWNER_BONUS,
    owner_bonus: REFERRAL_OWNER_BONUS,
    friend_bonus: REFERRAL_NEW_USER_BONUS,
  });
});

app.get("/menu", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user) return redirectWithFlash(req, res, "/login", "অনুগ্রহ করে প্রথমে লগইন করুন।", "error");
  res.render("menu", {
    ...baseCtx(req, res, user, "menu"),
    level: getEarningLevel(Number(user.total_earned || 0)),
  });
});

// ---------------- ADMIN ROUTES ----------------

app.get("/admin", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const [usersCount, pendingSubs, pendingPayouts, activeImgbb, globalNotice, contacts] = await Promise.all([
    safeCount("users"),
    safeCount("task_submissions", { status: "pending" }),
    safeCount("payouts", { status: "pending" }),
    safeCount("imgbb_keys", { is_active: "true" }),
    getGlobalNotice(),
    db.select("contact_messages", { order: "created_at.desc", limit: 10 }),
  ]);

  res.render("admin", {
    ...baseCtx(req, res, user, "admin"),
    contacts,
    global_notice: globalNotice,
    stats: { users_count: usersCount, pending_subs: pendingSubs, pending_payouts: pendingPayouts, active_imgbb: activeImgbb },
  });
});

app.post("/admin/global-notice", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const text = String(req.body.global_notice || "").trim();
  const existing = await db.select("site_settings", { filters: { key: "global_notice" }, single: true });
  if (existing) await db.update("site_settings", { key: "global_notice" }, { value: text });
  else await db.insert("site_settings", { key: "global_notice", value: text });
  return redirectWithFlash(req, res, "/admin", "Global Welcome Notice সফলভাবে আপডেট হয়েছে!", "success");
});

app.get(["/admin/settings", "/admin/setting"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const globalNotice = await getGlobalNotice();
  res.render("admin_settings", { ...baseCtx(req, res, user, "admin"), global_notice: globalNotice });
});

app.post(["/admin/settings", "/admin/setting"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");

  const supportUrl = String(req.body.support_url || "").trim();
  const channelUrl = String(req.body.channel_url || "").trim();
  const globalNotice = String(req.body.global_notice || "").trim();

  const isSafeUrl = (u: string) => /^https?:\/\//i.test(u) || u.startsWith("/");
  if (!isSafeUrl(supportUrl) || !isSafeUrl(channelUrl)) {
    return redirectWithFlash(req, res, "/admin/settings", "অনুগ্রহ করে সঠিক https:// সাপোর্ট ও চ্যানেল লিংক দিন!", "error");
  }

  const upsertSetting = async (key: string, value: string) => {
    const existing = await db.select("site_settings", { filters: { key }, single: true });
    if (existing) await db.update("site_settings", { key }, { value });
    else await db.insert("site_settings", { key, value });
  };

  await upsertSetting("support_url", supportUrl);
  await upsertSetting("channel_url", channelUrl);
  if (globalNotice) await upsertSetting("global_notice", globalNotice);

  return redirectWithFlash(req, res, "/admin/settings", "সাপোর্ট লিংক, চ্যানেল লিংক ও সেটিংস সফলভাবে আপডেট হয়েছে!", "success");
});

app.get("/admin/user", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");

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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const bdNow = new Date(Date.now() + 6 * 3600_000);
  const todayStr = bdNow.toISOString().slice(0, 10);
  const yesterdayStr = new Date(bdNow.getTime() - 86400_000).toISOString().slice(0, 10);

  const [allUsers, microSubs, aiSubs, typingSubs, workLogs, payouts, imgbbKeys, microTasks, notices, reviews, contacts] =
    await Promise.all([
      safeSelect("users"),
      safeSelect("task_submissions"),
      safeSelect("ai_image_submissions"),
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
  const stAi = calcStats(aiSubs);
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
      today_cnt: stMicro.today_cnt + stAi.today_cnt + stTyping.today_cnt + stLogs.today_cnt,
      today_amt: stMicro.today_amt + stAi.today_amt + stTyping.today_amt + stLogs.today_amt,
      yest_cnt: stMicro.yest_cnt + stAi.yest_cnt + stTyping.yest_cnt + stLogs.yest_cnt,
      yest_amt: stMicro.yest_amt + stAi.yest_amt + stTyping.yest_amt + stLogs.yest_amt,
      total_cnt: stMicro.total + stAi.total + stTyping.total + stLogs.total,
      total_amt: stMicro.total_amt + stAi.total_amt + stTyping.total_amt + stLogs.total_amt,
    },
    breakdown: [
      { name: "Micro Tasks", icon: "fa-list-check", data: stMicro },
      { name: "ChatGPT Image", icon: "fa-wand-magic-sparkles", data: stAi },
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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const [allPayouts, allUsers] = await Promise.all([db.select("payouts", { order: "created_at.desc" }), safeSelect("users")]);
  const userMap = Object.fromEntries(allUsers.map((u: any) => [u.id, u]));
  const activePayouts = allPayouts.filter((p: any) => String(p.status || "").toLowerCase() !== "rejected");
  const statusReq = String(req.query.status || "pending");
  const statusFilter = ["pending", "paid", "all"].includes(statusReq) ? statusReq : "pending";
  const filtered = (statusFilter === "all" ? activePayouts : activePayouts.filter((p: any) => p.status === statusFilter)).map((p: any) => {
    const u = userMap[p.user_id] || {};
    return {
      ...p,
      user_name: u.name || `User #${p.user_id}`,
      user_email: u.email || "",
      formatted_date: String(p.created_at || "").slice(0, 16).replace("T", " "),
    };
  });

  res.render("admin_withdraw", {
    ...baseCtx(req, res, user, "admin"),
    payouts: filtered,
    counts: {
      all: activePayouts.length,
      pending: activePayouts.filter((p: any) => p.status === "pending").length,
      paid: activePayouts.filter((p: any) => p.status === "paid").length,
    },
    status_filter: statusFilter,
    pending_total_amt: activePayouts.filter((p: any) => p.status === "pending").reduce((s: number, p: any) => s + Number(p.amount || 0), 0),
    paid_total_amt: activePayouts.filter((p: any) => p.status === "paid").reduce((s: number, p: any) => s + Number(p.amount || 0), 0),
  });
});

app.post("/admin/withdrew/:payoutId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const payoutId = Number(req.params.payoutId);
  const p = await db.select("payouts", { filters: { id: payoutId }, single: true });
  if (!p || p.status !== "pending") return redirectWithFlash(req, res, "/admin/withdrew", "রিকুয়েস্টটি আগেই প্রসেস করা আছে।", "info");

  if (req.params.action === "paid") {
    await db.update("payouts", { id: payoutId }, { status: "paid" });
    return redirectWithFlash(req, res, "/admin/withdrew", `#EW-PAY-${payoutId} Paid হিসেবে মার্ক করা হয়েছে!`, "success");
  }
  await db.update("payouts", { id: payoutId }, { status: "rejected" });
  const target = await db.select("users", { filters: { id: p.user_id }, single: true });
  if (target) await db.update("users", { id: target.id }, { balance: Number(target.balance) + Number(p.amount) });
  return redirectWithFlash(req, res, "/admin/withdrew", `#EW-PAY-${payoutId} Reject করা হয়েছে ও ব্যালেন্স ফেরত দেওয়া হয়েছে।`, "info");
});

app.post("/admin/payout/:payoutId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const payoutId = Number(req.params.payoutId);
  const p = await db.select("payouts", { filters: { id: payoutId }, single: true });
  if (!p || p.status !== "pending") return redirectWithFlash(req, res, "/admin", "পেইমেন্ট আগেই আপডেট হয়েছে।", "info");

  if (req.params.action === "paid") {
    await db.update("payouts", { id: payoutId }, { status: "paid" });
    return redirectWithFlash(req, res, "/admin", "পেইমেন্ট Paid হিসেবে মার্ক করা হয়েছে!", "success");
  }
  await db.update("payouts", { id: payoutId }, { status: "rejected" });
  const target = await db.select("users", { filters: { id: p.user_id }, single: true });
  if (target) await db.update("users", { id: target.id }, { balance: Number(target.balance) + Number(p.amount) });
  return redirectWithFlash(req, res, "/admin", "উইথড্র বাতিল করে ব্যালেন্স ফেরত দেওয়া হয়েছে।", "info");
});

app.get(["/admin/ck", "/admin/check"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const emailClean = String(req.query.email || "").trim().toLowerCase();
  let targetUser: any = null;
  const historyItems: any[] = [];
  let payouts: any[] = [];
  let referrals: any[] = [];
  let levelInfo: any = null;
  let activeRefCount = 0;

  if (emailClean) {
    targetUser = await db.select("users", { filters: { email: emailClean }, single: true });
    if (targetUser) {
      const tid = targetUser.id;
      const [submissions, allTasks, aiSubs, aiTasks, typingSubs, typingTasks, workLogs, pOut, rOut] = await Promise.all([
        db.select("task_submissions", { filters: { user_id: tid }, order: "created_at.desc" }),
        safeSelect("tasks"),
        db.select("ai_image_submissions", { filters: { user_id: tid }, order: "created_at.desc" }),
        safeSelect("ai_image_tasks"),
        db.select("typing_submissions", { filters: { user_id: tid }, order: "created_at.desc" }),
        safeSelect("typing_tasks"),
        db.select("work_logs", { filters: { user_id: tid }, order: "created_at.desc" }),
        db.select("payouts", { filters: { user_id: tid }, order: "created_at.desc" }),
        db.select("users", { filters: { referred_by: targetUser.referral_code }, order: "created_at.desc" }),
      ]);
      payouts = pOut;
      referrals = rOut;
      const taskMap = Object.fromEntries(allTasks.map((t: any) => [t.id, t]));
      const aiMap = Object.fromEntries(aiTasks.map((t: any) => [t.id, t]));
      const typingMap = Object.fromEntries(typingTasks.map((t: any) => [t.id, t]));

      for (const s of submissions) historyItems.push({ type: "Micro Task", title: taskMap[s.task_id]?.title || `Task #${s.task_id}`, status: String(s.status || "pending").toUpperCase(), amount: Number(s.reward || 0), created_at: s.created_at || "" });
      for (const s of aiSubs) historyItems.push({ type: "ChatGPT Image", title: aiMap[s.ai_task_id]?.title || `Chatgpt Img #${s.ai_task_id}`, status: String(s.status || "pending").toUpperCase(), amount: Number(s.reward || 0), created_at: s.created_at || "" });
      for (const s of typingSubs) historyItems.push({ type: "Image Typing", title: typingMap[s.typing_task_id]?.title || `Typing #${s.typing_task_id}`, status: String(s.status || "pending").toUpperCase(), amount: Number(s.reward || 0), created_at: s.created_at || "" });
      for (const l of workLogs) historyItems.push({ type: l.work_type || "Work", title: l.details || l.work_type || "Activity", status: String(l.status || "completed").toUpperCase(), amount: Number(l.reward || 0), created_at: l.created_at || "" });

      historyItems.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      levelInfo = getEarningLevel(Number(targetUser.total_earned || 0));
      activeRefCount = referrals.filter((r: any) => Number(r.total_earned || 0) > REFERRAL_NEW_USER_BONUS).length;
    }
  }

  const bdNowStr = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  res.render("admin_check", {
    ...baseCtx(req, res, user, "admin"),
    search_email: String(req.query.email || "").trim(),
    target_user: targetUser,
    level: levelInfo,
    history_items: historyItems,
    payouts,
    referrals,
    active_ref_count: activeRefCount,
    report_time: bdNowStr,
  });
});

app.get(["/admin/submiton", "/admin/submissions"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const [allSubs, allTasks, allUsers] = await Promise.all([
    db.select("task_submissions", { order: "created_at.desc", limit: 300 }),
    safeSelect("tasks"),
    safeSelect("users"),
  ]);
  const taskMap = Object.fromEntries(allTasks.map((t: any) => [t.id, t]));
  const userMap = Object.fromEntries(allUsers.map((u: any) => [u.id, u]));

  const statusReq = String(req.query.status || "pending");
  const statusFilter = ["pending", "approved", "rejected", "all"].includes(statusReq) ? statusReq : "pending";
  const filtered = (statusFilter === "all" ? allSubs : allSubs.filter((s: any) => s.status === statusFilter)).map((s: any) => ({
    ...s,
    task_title: taskMap[s.task_id]?.title || `Task #${s.task_id}`,
    task_category: taskMap[s.task_id]?.category || "Micro Task",
    user_name: userMap[s.user_id]?.name || `User #${s.user_id}`,
  }));

  res.render("admin_submissions", {
    ...baseCtx(req, res, user, "admin"),
    submissions: filtered,
    counts: {
      all: allSubs.length,
      pending: allSubs.filter((s: any) => s.status === "pending").length,
      approved: allSubs.filter((s: any) => s.status === "approved").length,
      rejected: allSubs.filter((s: any) => s.status === "rejected").length,
    },
    status_filter: statusFilter,
  });
});

app.post("/admin/submiton/bulk", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");

  const pendingSubs = await db.select("task_submissions", { filters: { status: "pending" }, order: "created_at.asc", limit: 500 });
  if (!pendingSubs.length) return redirectWithFlash(req, res, "/admin/submiton", "প্রসেস করার মতো কোনো Pending সাবমিশন নেই।", "info");

  const rawSelected = req.body.selected_ids;
  const selectedIds = Array.isArray(rawSelected) ? rawSelected.map(Number) : rawSelected ? [Number(rawSelected)] : [];
  const batchLimit = Math.max(1, Math.min(Number(req.body.batch_limit || 60), 500));
  const randomReject = Math.max(0, Number(req.body.random_reject ?? 5));
  const mode = String(req.body.mode || "smart_bulk");

  const pendingMap = Object.fromEntries(pendingSubs.map((s: any) => [s.id, s]));
  const targetSubs = selectedIds.length ? selectedIds.map((id) => pendingMap[id]).filter(Boolean) : pendingSubs.slice(0, batchLimit);
  if (!targetSubs.length) return redirectWithFlash(req, res, "/admin/submiton", "কোনো বৈধ Pending সাবমিশন সিলেক্ট করা হয়নি।", "error");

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

  for (const s of approveSubs) {
    const u = await db.select("users", { filters: { id: s.user_id }, single: true });
    if (u) {
      const reward = Number(s.reward || 0);
      await db.update("users", { id: u.id }, { balance: Number(u.balance || 0) + reward, total_earned: Number(u.total_earned || 0) + reward });
    }
  }

  return redirectWithFlash(
    req,
    res,
    "/admin/submiton",
    `Bulk সম্পন্ন! ${approveIds.length}টি Approved ও ${rejectIds.length}টি Random Rejected হয়েছে।`,
    "success"
  );
});

app.post(["/admin/submiton/:subId/:action", "/admin/submission/:subId/:action"], async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const subId = Number(req.params.subId);
  const backUrl = req.path.includes("submiton") ? "/admin/submiton" : "/admin";
  const sub = await db.select("task_submissions", { filters: { id: subId }, single: true });
  if (!sub || sub.status !== "pending") return redirectWithFlash(req, res, backUrl, "সাবমিশনটি আগেই প্রসেস করা আছে।", "info");

  if (req.params.action === "approve") {
    await db.update("task_submissions", { id: subId }, { status: "approved" });
    const target = await db.select("users", { filters: { id: sub.user_id }, single: true });
    if (target) {
      const reward = Number(sub.reward || 0);
      await db.update("users", { id: target.id }, { balance: Number(target.balance) + reward, total_earned: Number(target.total_earned) + reward });
    }
    return redirectWithFlash(req, res, backUrl, "সাবমিশন Approved হয়েছে ও টাকা যোগ হয়েছে!", "success");
  }
  await db.update("task_submissions", { id: subId }, { status: "rejected" });
  return redirectWithFlash(req, res, backUrl, "সাবমিশন Rejected করা হয়েছে।", "info");
});

app.get("/admin/reset", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const bdTimeStr = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  res.render("admin_pay", { ...baseCtx(req, res, user, "admin"), bd_time_str: bdTimeStr });
});

app.get("/admin/t", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const [tasks, allSubs, allUsers] = await Promise.all([
    db.select("typing_tasks", { order: "id.desc" }),
    db.select("typing_submissions", { order: "created_at.asc,id.asc", limit: 200 }),
    safeSelect("users"),
  ]);
  const taskMap = Object.fromEntries(tasks.map((t: any) => [t.id, t]));
  const userMap = Object.fromEntries(allUsers.map((u: any) => [u.id, u]));

  const statusReq = String(req.query.status || "pending");
  const statusFilter = ["pending", "approved", "rejected", "all"].includes(statusReq) ? statusReq : "pending";
  const filtered = (statusFilter === "all" ? allSubs : allSubs.filter((s: any) => s.status === statusFilter)).map((s: any) => ({
    ...s,
    task_title: taskMap[s.typing_task_id]?.title || `Typing #${s.typing_task_id}`,
    task_image: taskMap[s.typing_task_id]?.image_url,
    user_name: userMap[s.user_id]?.name || `User #${s.user_id}`,
  }));

  const nextNum = tasks.reduce((m: number, t: any) => Math.max(m, t.id), 0) + 1;
  res.render("admin_typing", {
    ...baseCtx(req, res, user, "admin"),
    tasks,
    submissions: filtered,
    pending_count: allSubs.filter((s: any) => s.status === "pending").length,
    counts: {
      pending: allSubs.filter((s: any) => s.status === "pending").length,
      approved: allSubs.filter((s: any) => s.status === "approved").length,
      rejected: allSubs.filter((s: any) => s.status === "rejected").length,
      all: allSubs.length,
    },
    status_filter: statusFilter,
    next_auto_title: `Typing #${nextNum}`,
  });
});

app.post("/admin/t/task/add", upload.single("typing_image"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");

  let imgUrl: string | null = null;
  if (req.file?.buffer) {
    const [uploaded, isDummy] = await uploadWithLoadBalancer(req.file.buffer);
    if (uploaded && !isDummy) imgUrl = uploaded;
  }
  if (!imgUrl && String(req.body.fallback_image_url || "").trim()) {
    imgUrl = String(req.body.fallback_image_url).trim();
  }
  if (!imgUrl) return redirectWithFlash(req, res, "/admin/t", "ImgBB API Key সক্রিয় করুন অথবা ইমেজ লিংক দিন!", "error");

  let finalTitle = String(req.body.title || "").trim();
  if (!finalTitle) {
    const existing = await db.select("typing_tasks", { order: "id.desc", limit: 1 });
    finalTitle = `Typing #${existing.length ? existing[0].id + 1 : 1}`;
  }
  await db.insert("typing_tasks", { title: finalTitle, image_url: imgUrl, reward: Number(req.body.reward || 10), is_active: true });
  return redirectWithFlash(req, res, "/admin/t", `'${finalTitle}' সফলভাবে পাবলিশ হয়েছে!`, "success");
});

app.post("/admin/t/task/:taskId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  await db.delete("typing_tasks", { id: Number(req.params.taskId) });
  return redirectWithFlash(req, res, "/admin/t", "টাইপিং টাস্ক ডিলিট করা হয়েছে।", "info");
});

app.post("/admin/t/submission/:subId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const subId = Number(req.params.subId);
  const sub = await db.select("typing_submissions", { filters: { id: subId }, single: true });
  if (!sub || sub.status !== "pending") return redirectWithFlash(req, res, "/admin/t", "সাবমিশনটি আগেই প্রসেস করা আছে।", "info");

  if (req.params.action === "approve") {
    await db.update("typing_submissions", { id: subId }, { status: "approved" });
    const target = await db.select("users", { filters: { id: sub.user_id }, single: true });
    if (target) {
      const reward = Number(sub.reward || 0);
      await db.update("users", { id: target.id }, { balance: Number(target.balance) + reward, total_earned: Number(target.total_earned) + reward });
    }
    return redirectWithFlash(req, res, "/admin/t", "টাইপিং অ্যাপ্রুভ হয়েছে ও ইউজারের ব্যালেন্সে টাকা যোগ হয়েছে!", "success");
  }
  await db.update("typing_submissions", { id: subId }, { status: "rejected" });
  return redirectWithFlash(req, res, "/admin/t", "রিজেক্ট করা হয়েছে — ইউজার আবার টাইপ করতে পারবে।", "info");
});

app.get("/admin/c", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const [tasks, pendingSubs, allUsers] = await Promise.all([
    db.select("ai_image_tasks", { order: "id.desc" }),
    db.select("ai_image_submissions", { filters: { status: "pending" }, order: "created_at.desc", limit: 200 }),
    safeSelect("users"),
  ]);
  const taskMap = Object.fromEntries(tasks.map((t: any) => [t.id, t]));
  const userMap = Object.fromEntries(allUsers.map((u: any) => [u.id, u]));
  for (const s of pendingSubs) {
    s.task_title = taskMap[s.ai_task_id]?.title || `Chatgpt Img #${s.ai_task_id}`;
    s.user_name = userMap[s.user_id]?.name || `User #${s.user_id}`;
  }
  const nextNum = tasks.reduce((m: number, t: any) => Math.max(m, t.id), 0) + 1;
  res.render("admin_ai", {
    ...baseCtx(req, res, user, "admin"),
    tasks,
    submissions: pendingSubs,
    pending_count: pendingSubs.length,
    next_auto_title: `Chatgpt Img #${nextNum}`,
  });
});

app.post("/admin/c/bulk", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");

  const pendingSubs = await db.select("ai_image_submissions", { filters: { status: "pending" }, order: "created_at.asc", limit: 500 });
  if (!pendingSubs.length) return redirectWithFlash(req, res, "/admin/c", "প্রসেস করার মতো কোনো Pending ইমেজ সাবমিশন নেই।", "info");

  const rawSelected = req.body.selected_ids;
  const selectedIds = Array.isArray(rawSelected) ? rawSelected.map(Number) : rawSelected ? [Number(rawSelected)] : [];
  const batchLimit = Math.max(1, Math.min(Number(req.body.batch_limit || 30), 500));
  const rejectPercent = Math.max(0, Math.min(100, Number(req.body.reject_percent ?? 1.0)));
  const mode = String(req.body.mode || "smart_bulk");

  const pendingMap = Object.fromEntries(pendingSubs.map((s: any) => [s.id, s]));
  const targetSubs = selectedIds.length ? selectedIds.map((id) => pendingMap[id]).filter(Boolean) : pendingSubs.slice(0, batchLimit);
  if (!targetSubs.length) return redirectWithFlash(req, res, "/admin/c", "কোনো বৈধ Pending সাবমিশন সিলেক্ট করা হয়নি।", "error");

  let approveSubs: any[] = [];
  let rejectSubs: any[] = [];
  if (mode === "reject_selected") rejectSubs = targetSubs;
  else if (mode === "approve_selected") approveSubs = targetSubs;
  else {
    for (const s of targetSubs) {
      if (rejectPercent > 0 && Math.random() * 100 < rejectPercent) rejectSubs.push(s);
      else approveSubs.push(s);
    }
  }

  const approveIds = approveSubs.map((s) => s.id);
  const rejectIds = rejectSubs.map((s) => s.id);
  if (approveIds.length) await db.updateWhereIn("ai_image_submissions", "id", approveIds, { status: "approved" });
  if (rejectIds.length) await db.updateWhereIn("ai_image_submissions", "id", rejectIds, { status: "rejected" });

  for (const s of approveSubs) {
    const u = await db.select("users", { filters: { id: s.user_id }, single: true });
    if (u) {
      const reward = Number(s.reward || 0);
      await db.update("users", { id: u.id }, { balance: Number(u.balance || 0) + reward, total_earned: Number(u.total_earned || 0) + reward });
    }
  }
  return redirectWithFlash(req, res, "/admin/c", `Bulk সম্পন্ন! ${approveIds.length}টি Approved ও ${rejectIds.length}টি Random Rejected হয়েছে।`, "success");
});

app.post("/admin/c/task/add", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");

  let finalTitle = String(req.body.title || "").trim();
  if (!finalTitle) {
    const existing = await db.select("ai_image_tasks", { order: "id.desc", limit: 1 });
    finalTitle = `Chatgpt Img #${existing.length ? existing[0].id + 1 : 1}`;
  }
  await db.insert("ai_image_tasks", {
    title: finalTitle,
    prompt: String(req.body.prompt || "").trim(),
    description: String(req.body.description || "").trim(),
    reward: Number(req.body.reward || 20),
    is_active: true,
  });
  return redirectWithFlash(req, res, "/admin/c", `'${finalTitle}' সফলভাবে পাবলিশ হয়েছে!`, "success");
});

app.post("/admin/c/task/:taskId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  await db.delete("ai_image_tasks", { id: Number(req.params.taskId) });
  return redirectWithFlash(req, res, "/admin/c", "ChatGPT টাস্ক ডিলিট করা হয়েছে।", "info");
});

app.post("/admin/c/submission/:subId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const subId = Number(req.params.subId);
  const sub = await db.select("ai_image_submissions", { filters: { id: subId }, single: true });
  if (!sub || sub.status !== "pending") return redirectWithFlash(req, res, "/admin/c", "সাবমিশনটি আগেই প্রসেস করা আছে।", "info");

  if (req.params.action === "approve") {
    await db.update("ai_image_submissions", { id: subId }, { status: "approved" });
    const target = await db.select("users", { filters: { id: sub.user_id }, single: true });
    if (target) {
      const reward = Number(sub.reward || 0);
      await db.update("users", { id: target.id }, { balance: Number(target.balance) + reward, total_earned: Number(target.total_earned) + reward });
    }
    return redirectWithFlash(req, res, "/admin/c", "ইমেজ অ্যাপ্রুভ হয়েছে ও ইউজারের ব্যালেন্সে টাকা যোগ হয়েছে!", "success");
  }
  await db.update("ai_image_submissions", { id: subId }, { status: "rejected" });
  return redirectWithFlash(req, res, "/admin/c", "রিজেক্ট করা হয়েছে — ইউজার কাজটি আবার করতে পারবে।", "info");
});

app.get("/admin/s", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");

  const [pendingSubs, allUsers] = await Promise.all([
    db.select("survey_submissions", { filters: { status: "pending" }, order: "created_at.asc,id.asc", limit: 200 }),
    safeSelect("users"),
  ]);
  const userMap = Object.fromEntries(allUsers.map((u: any) => [u.id, u]));
  for (const s of pendingSubs) {
    const u = userMap[s.user_id] || {};
    s.user_name = u.name || `User #${s.user_id}`;
    s.user_email = u.email || "";
  }
  res.render("admin_survey", { ...baseCtx(req, res, user, "admin"), submissions: pendingSubs });
});

app.post("/admin/s/:subId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const subId = Number(req.params.subId);
  const sub = await db.select("survey_submissions", { filters: { id: subId }, single: true });
  if (!sub || sub.status !== "pending") return redirectWithFlash(req, res, "/admin/s", "সাবমিশনটি আগেই প্রসেস করা আছে।", "info");

  if (req.params.action === "approve") {
    await db.update("survey_submissions", { id: subId }, { status: "approved" });
    const target = await db.select("users", { filters: { id: sub.user_id }, single: true });
    if (target) {
      const reward = Number(sub.reward || 0);
      await db.update("users", { id: target.id }, { balance: Number(target.balance) + reward, total_earned: Number(target.total_earned) + reward });
    }
    return redirectWithFlash(req, res, "/admin/s", `সার্ভে অ্যাপ্রুভ হয়েছে ও ৳${sub.reward} যোগ হয়েছে!`, "success");
  }
  await db.update("survey_submissions", { id: subId }, { status: "rejected" });
  return redirectWithFlash(req, res, "/admin/s", "সার্ভে রিজেক্ট করা হয়েছে।", "info");
});

app.get("/admin/n", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const notices = await safeSelect("notices", "is_pinned.desc,created_at.desc");
  res.render("admin_notice", { ...baseCtx(req, res, user, "admin"), notices });
});

app.post("/admin/n/add", upload.array("images"), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");

  const uploadedUrls: string[] = [];
  const files = (req.files as Express.Multer.File[]) || [];
  for (const img of files) {
    if (img.buffer?.length) {
      const [imgUrl, isDummy] = await uploadWithLoadBalancer(img.buffer);
      if (imgUrl && !isDummy) uploadedUrls.push(imgUrl);
    }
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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  await db.delete("notices", { id: Number(req.params.noticeId) });
  return redirectWithFlash(req, res, "/admin/n", "নোটিশটি ডিলিট করা হয়েছে।", "info");
});

app.get("/admin/r", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const reviews = await safeSelect("reviews", "display_date.desc,created_at.desc");
  res.render("admin_review", { ...baseCtx(req, res, user, "admin"), reviews, today_str: getBdTodayStr() });
});

app.post("/admin/r/add", upload.fields([{ name: "avatar_file" }, { name: "proof_file" }]), async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");

  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  let finalAvatar: string | null = String(req.body.avatar_url_input || "").trim() || null;
  if (files?.avatar_file?.[0]?.buffer) {
    const [up, isDummy] = await uploadWithLoadBalancer(files.avatar_file[0].buffer);
    if (up && !isDummy) finalAvatar = up;
  }

  let finalProof: string | null = String(req.body.proof_url_input || "").trim() || null;
  if (files?.proof_file?.[0]?.buffer) {
    const [up, isDummy] = await uploadWithLoadBalancer(files.proof_file[0].buffer);
    if (up && !isDummy) finalProof = up;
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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  await db.delete("reviews", { id: Number(req.params.reviewId) });
  return redirectWithFlash(req, res, "/admin/r", "রিভিউটি ডিলিট করা হয়েছে।", "info");
});

app.get("/admin/task", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const tasks = await db.select("tasks", { order: "id.desc" });
  res.render("admin_tasks", {
    ...baseCtx(req, res, user, "admin"),
    tasks,
    active_count: tasks.filter((t: any) => t.is_active).length,
  });
});

app.post("/admin/task/add", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const taskId = Number(req.params.taskId);
  const row = await db.select("tasks", { filters: { id: taskId }, single: true });
  if (row) await db.update("tasks", { id: taskId }, { is_active: !Boolean(row.is_active) });
  return redirectWithFlash(req, res, "/admin/task", "টাস্ক স্ট্যাটাস পরিবর্তন হয়েছে।", "info");
});

app.post("/admin/task/:taskId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  await db.delete("tasks", { id: Number(req.params.taskId) });
  return redirectWithFlash(req, res, "/admin/task", "টাস্ক মুছে ফেলা হয়েছে।", "info");
});

app.get("/admin/imgbb", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অ্যাডমিন অ্যাক্সেস অনুমোদিত নয়!", "error");
  const keys = await db.select("imgbb_keys", { order: "id.asc" });
  res.render("admin_imgbb", {
    ...baseCtx(req, res, user, "admin"),
    imgbb_keys: keys,
    active_count: keys.filter((k: any) => k.is_active).length,
    total_uploads: keys.reduce((s: number, k: any) => s + Number(k.usage_count || 0), 0),
    total_fails: keys.reduce((s: number, k: any) => s + Number(k.fail_count || 0), 0),
  });
});

app.post("/admin/imgbb/add", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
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
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const keyId = Number(req.params.keyId);
  const row = await db.select("imgbb_keys", { filters: { id: keyId }, single: true });
  if (row) await db.update("imgbb_keys", { id: keyId }, { is_active: !Boolean(row.is_active) });
  return redirectWithFlash(req, res, "/admin/imgbb", "API Key স্ট্যাটাস পরিবর্তন হয়েছে।", "info");
});

app.post("/admin/imgbb/:keyId/delete", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  await db.delete("imgbb_keys", { id: Number(req.params.keyId) });
  return redirectWithFlash(req, res, "/admin/imgbb", "API Key ডিলিট হয়েছে।", "info");
});

app.get("/admin/pro", (_req: Request, res: Response) => {
  return res.status(501).json({ error: "Not yet migrated" });
});

app.post("/admin/pro/:orderId/:action", async (req: Request, res: Response) => {
  const user = await getCurrentUser(req);
  if (!user || !user.is_admin) return redirectWithFlash(req, res, "/i", "অনুমোদিত নয়!", "error");
  const orderId = Number(req.params.orderId);
  const order = await db.select("pro_orders", { filters: { id: orderId }, single: true });
  if (!order || order.status !== "pending") return redirectWithFlash(req, res, "/pro", "অর্ডারটি আগেই প্রসেস করা আছে।", "info");

  if (req.params.action === "approve") {
    await db.update("pro_orders", { id: orderId }, { status: "approved" });
    const expDt = new Date(Date.now() + Number(order.duration_days || 7) * 86400_000);
    await db.update("users", { id: order.user_id }, { pro_plan: order.package_key, pro_expires_at: expDt.toISOString() });
    return redirectWithFlash(req, res, "/pro", `${order.package_name} অ্যাপ্রুভ ও অ্যাক্টিভ হয়েছে!`, "success");
  }
  await db.update("pro_orders", { id: orderId }, { status: "rejected" });
  return redirectWithFlash(req, res, "/pro", "Pro অর্ডার রিজেক্ট করা হয়েছে।", "info");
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
  res.render("launch", { target_url: user ? "/i" : "/login" });
});

app.get("/manifest.json", (_req: Request, res: Response) => {
  res.type("application/manifest+json").json({
    id: "/launch",
    name: "EverWork",
    short_name: "EverWork",
    description: "কাজ করুন, আয় করুন - Trusted Online Income Platform",
    start_url: "/launch",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    theme_color: "#fff1f2",
    background_color: "#fff1f2",
    icons: [
      { src: "/pwa-icon/192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  });
});

app.get("/sw.js", (_req: Request, res: Response) => {
  const swCode = `const CACHE_NAME = "everwork-pwa-v1";
const CORE_ASSETS = ["/launch", "/manifest.json", "/pwa-icon/192.png", "/pwa-icon/512.png", "/static/js/app.js"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok && (event.request.url.includes("/static/") || event.request.url.includes("/pwa-icon/"))) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});`;
  res.setHeader("Service-Worker-Allowed", "/");
  res.type("application/javascript").send(swCode);
});

if (!process.env.VERCEL) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`EverWork server running on http://0.0.0.0:${PORT}`);
  });
}

export { app };
export default app;
