import { hashPassword } from "./security.js";
import { SUPABASE_URL, SUPABASE_SERVICE_KEY } from "./config.js";

export type Row = Record<string, any>;

export interface SelectOptions {
  filters?: Record<string, any>;
  inFilters?: Record<string, any[]>;
  columns?: string;
  order?: string;
  limit?: number;
  offset?: number;
  single?: boolean;
}

function nowIso(daysAgo = 0): string {
  return new Date(Date.now() - daysAgo * 86400_000).toISOString();
}

function todayBdStr(): string {
  const bdNow = new Date(Date.now() + 6 * 3600_000);
  return bdNow.toISOString().slice(0, 10);
}

class InMemoryDB {
  private tables = new Map<string, Row[]>();
  private seq = new Map<string, number>();

  constructor() {
    this.seed();
  }

  private nextId(table: string): number {
    const cur = (this.seq.get(table) || 0) + 1;
    this.seq.set(table, cur);
    return cur;
  }

  private initTable(table: string, rows: Row[]): void {
    const cloned = rows.map((r) => ({ ...r }));
    this.tables.set(table, cloned);
    let maxId = cloned.reduce((m, r) => (typeof r.id === "number" && r.id > m ? r.id : m), 0);
    if (table === "payouts" && maxId < 917286) maxId = 917286;
    this.seq.set(table, maxId);
  }

  private seed(): void {
    const demoPass = hashPassword("123456");
    const adminPass = hashPassword("admin123");

    this.initTable("users", [
      {
        id: 1,
        name: "EverWork Admin",
        email: "admin@infinitywork.com",
        password_hash: adminPass,
        referral_code: "990101",
        referred_by: null,
        device_id: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
        signup_ip: "127.0.0.1",
        lock_token: "adminlocktoken001",
        balance: 1250.0,
        total_earned: 2500.0,
        is_admin: true,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: "royal",
        pro_expires_at: nowIso(-10),
        pro_last_claim_date: null,
        created_at: nowIso(30),
      },
      {
        id: 2,
        name: "Arif Hasan",
        email: "user@infinitywork.com",
        password_hash: demoPass,
        referral_code: "529184",
        referred_by: "990101",
        device_id: "b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5",
        signup_ip: "103.112.54.12",
        lock_token: "userlocktoken002",
        balance: 485.5,
        total_earned: 9840.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: null,
        pro_expires_at: null,
        pro_last_claim_date: null,
        created_at: nowIso(14),
      },
      {
        id: 3,
        name: "Sadia Islam",
        email: "sadia@example.com",
        password_hash: demoPass,
        referral_code: "472915",
        referred_by: "529184",
        device_id: "c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6",
        signup_ip: "103.112.54.18",
        lock_token: "userlocktoken003",
        balance: 980.0,
        total_earned: 24610.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: "gold",
        pro_expires_at: nowIso(-8),
        pro_last_claim_date: null,
        created_at: nowIso(22),
      },
      {
        id: 4,
        name: "Tanvir Ahmed",
        email: "tanvir@example.com",
        password_hash: demoPass,
        referral_code: "194726",
        referred_by: "529184",
        device_id: "d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1",
        signup_ip: "103.112.54.22",
        lock_token: "userlocktoken004",
        balance: 540.0,
        total_earned: 15820.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: "silver",
        pro_expires_at: nowIso(-5),
        pro_last_claim_date: null,
        created_at: nowIso(18),
      },
      {
        id: 5,
        name: "Nusrat Jahan",
        email: "nusrat@example.com",
        password_hash: demoPass,
        referral_code: "731942",
        referred_by: "472915",
        device_id: "e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
        signup_ip: "103.112.54.30",
        lock_token: "userlocktoken005",
        balance: 1890.0,
        total_earned: 39420.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: "diamond",
        pro_expires_at: nowIso(-15),
        pro_last_claim_date: null,
        created_at: nowIso(27),
      },
      {
        id: 6,
        name: "Rashedul Karim",
        email: "rashedul@example.com",
        password_hash: demoPass,
        referral_code: "849201",
        referred_by: null,
        device_id: "f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3",
        signup_ip: "103.112.54.35",
        lock_token: "userlocktoken006",
        balance: 2450.0,
        total_earned: 48782.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: "royal",
        pro_expires_at: nowIso(-20),
        pro_last_claim_date: null,
        created_at: nowIso(40),
      },
      {
        id: 7,
        name: "Mehedi Hasan",
        email: "mehedi@example.com",
        password_hash: demoPass,
        referral_code: "619483",
        referred_by: "849201",
        device_id: "a2b3c4d5e6f1a2b3c4d5e6f1a2b3c4d5",
        signup_ip: "103.112.54.41",
        lock_token: "userlocktoken007",
        balance: 1520.0,
        total_earned: 34185.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: "platinum",
        pro_expires_at: nowIso(-10),
        pro_last_claim_date: null,
        created_at: nowIso(32),
      },
      {
        id: 8,
        name: "Farhana Akter",
        email: "farhana@example.com",
        password_hash: demoPass,
        referral_code: "592847",
        referred_by: "731942",
        device_id: "b3c4d5e6f1a2b3c4d5e6f1a2b3c4d5e6",
        signup_ip: "103.112.54.44",
        lock_token: "userlocktoken008",
        balance: 1210.0,
        total_earned: 28940.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: "platinum",
        pro_expires_at: nowIso(-9),
        pro_last_claim_date: null,
        created_at: nowIso(26),
      },
      {
        id: 9,
        name: "Tariqul Islam",
        email: "tariqul@example.com",
        password_hash: demoPass,
        referral_code: "384920",
        referred_by: "619483",
        device_id: "c4d5e6f1a2b3c4d5e6f1a2b3c4d5e6f1",
        signup_ip: "103.112.54.49",
        lock_token: "userlocktoken009",
        balance: 840.0,
        total_earned: 21350.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: "gold",
        pro_expires_at: nowIso(-6),
        pro_last_claim_date: null,
        created_at: nowIso(20),
      },
      {
        id: 10,
        name: "Mim Chowdhury",
        email: "mim@example.com",
        password_hash: demoPass,
        referral_code: "295841",
        referred_by: "592847",
        device_id: "d5e6f1a2b3c4d5e6f1a2b3c4d5e6f1a2",
        signup_ip: "103.112.54.52",
        lock_token: "userlocktoken010",
        balance: 710.0,
        total_earned: 18490.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: "silver",
        pro_expires_at: nowIso(-4),
        pro_last_claim_date: null,
        created_at: nowIso(16),
      },
      {
        id: 11,
        name: "Sabbir Hossain",
        email: "sabbir@example.com",
        password_hash: demoPass,
        referral_code: "683914",
        referred_by: "384920",
        device_id: "e6f1a2b3c4d5e6f1a2b3c4d5e6f1a2b3",
        signup_ip: "103.112.54.58",
        lock_token: "userlocktoken011",
        balance: 495.0,
        total_earned: 12460.0,
        is_admin: false,
        avatar_url: null,
        cube_play_date: todayBdStr(),
        cube_seconds_used: 0,
        game_play_date: todayBdStr(),
        game_plays_used: 0,
        game_active_claimed: false,
        pro_plan: null,
        pro_expires_at: null,
        pro_last_claim_date: null,
        created_at: nowIso(12),
      },
    ]);

    this.initTable("tasks", [
      {
        id: 1,
        title: "Official Telegram Channel Join & Screenshot",
        category: "Telegram Join",
        description: "আমাদের অফিশিয়াল টেলিগ্রাম চ্যানেলে জয়েন করুন এবং জয়েন করার পর একটি স্ক্রিনশট আপলোড করুন।",
        rate: 12.0,
        task_link: "https://t.me/EverWork_Official",
        is_active: true,
        created_at: nowIso(5),
      },
      {
        id: 2,
        title: "Facebook Page Follow & Like",
        category: "Social Follow",
        description: "ফেসবুক পেইজ ফলো দিয়ে সর্বশেষ ২টি পোস্টে লাইক করুন এবং স্ক্রিনশট জমা দিন।",
        rate: 10.0,
        task_link: "https://facebook.com",
        is_active: true,
        created_at: nowIso(3),
      },
      {
        id: 3,
        title: "YouTube Video Watch (2 Min) & Subscribe",
        category: "Video Watch",
        description: "ভিডিওটি কমপক্ষে ২ মিনিট দেখুন, চ্যানেল সাবস্ক্রাইব করে স্ক্রিনশট আপলোড করুন।",
        rate: 15.0,
        task_link: "https://youtube.com",
        is_active: true,
        created_at: nowIso(1),
      },
    ]);

    this.initTable("task_submissions", [
      {
        id: 1,
        user_id: 2,
        task_id: 1,
        proof_note: "Joined channel @arifhasan",
        proof_image_url: null,
        is_dummy: true,
        status: "approved",
        reward: 12.0,
        created_at: nowIso(2),
      },
    ]);

    this.initTable("ai_image_tasks", [
      {
        id: 1,
        title: "Chatgpt Img #1",
        prompt: "A futuristic eco-friendly green city in Bangladesh with solar panels, clean river, and glowing emerald sky, 4k digital illustration",
        description: "ChatGPT / DALL-E ব্যবহার করে উপরের প্রম্পট দিয়ে একটি সুন্দর ছবি তৈরি করে আপলোড করুন।",
        reward: 20.0,
        is_active: true,
        created_at: nowIso(4),
      },
      {
        id: 2,
        title: "Chatgpt Img #2",
        prompt: "Minimalist 3D isometric workspace with a laptop, coffee cup, and floating Taka coin, soft mint background",
        description: "উপরের প্রম্পটটি কপি করে AI ইমেজ জেনারেট করে এখানে জমা দিন।",
        reward: 25.0,
        is_active: true,
        created_at: nowIso(2),
      },
    ]);

    this.initTable("ai_image_submissions", []);

    const sampleSvgDataUri = (text: string) =>
      `data:image/svg+xml;utf8,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="120"><rect width="420" height="120" rx="14" fill="#ecfdf5"/><rect x="8" y="8" width="404" height="104" rx="10" fill="#ffffff" stroke="#a7f3d0" stroke-width="2"/><text x="210" y="68" text-anchor="middle" font-family="monospace" font-size="24" font-weight="bold" fill="#064e3b">${text}</text></svg>`
      )}`;

    this.initTable("typing_tasks", [
      {
        id: 1,
        title: "Typing #1",
        image_url: sampleSvgDataUri("INF-2026-WORK-884"),
        reward: 8.0,
        is_active: true,
        created_at: nowIso(3),
      },
      {
        id: 2,
        title: "Typing #2",
        image_url: sampleSvgDataUri("TRUST-PAY-ZERO-FEE"),
        reward: 10.0,
        is_active: true,
        created_at: nowIso(1),
      },
    ]);

    this.initTable("typing_submissions", []);
    this.initTable("survey_submissions", []);

    this.initTable("work_logs", [
      {
        id: 1,
        user_id: 2,
        work_type: "Coin Sprint Game",
        details: "Score: 200 (Run 1)",
        reward: 4.0,
        status: "completed",
        created_at: nowIso(2),
      },
      {
        id: 2,
        user_id: 2,
        work_type: "Referral Bonus",
        details: "রেফারেল বোনাস (Sadia Islam)",
        reward: 5.0,
        status: "completed",
        created_at: nowIso(1),
      },
    ]);

    this.initTable("payouts", [
      {
        id: 917287,
        user_id: 2,
        method: "bKash",
        account_number: "01712345678",
        amount: 400.0,
        status: "paid",
        proof_image_url: null,
        created_at: nowIso(3),
      },
    ]);

    this.initTable("special_withdrawals", []);
    this.initTable("pro_orders", []);

    this.initTable("notices", [
      {
        id: 1,
        title: "সকল ইউজারের জন্য ০% চার্জে ফ্রি উইথড্র চালু!",
        category: "গুরুত্বপূর্ণ",
        content: "এখন থেকে বিকাশ, নগদ, রকেট ও বাইন্যান্সে কোনো প্রকার ফি ছাড়াই সরাসরি পেমেন্ট নিতে পারবেন। নিয়মিত মাইক্রো টাস্ক, টাইপিং ও কয়েন স্প্রিন্ট গেম খেলে আয় করুন।",
        image_urls: [],
        is_pinned: true,
        created_at: nowIso(2),
      },
      {
        id: 2,
        title: "নতুন রেফার বোনাস: ২০৳ ওয়েলকাম ও ১০% উইথড্র বোনাস!",
        category: "রেফার আপডেট",
        content: "আপনার রেফার লিংক দিয়ে বন্ধু জয়েন করলে বন্ধু পাবে ২০৳ এবং আপনি পাবেন ৫৳ + বন্ধুর প্রতিটি উইথড্র অ্যামাউন্টের ১০% আজীবন বোনাস!",
        image_urls: [],
        is_pinned: false,
        created_at: nowIso(1),
      },
    ]);

    this.initTable("reviews", [
      {
        id: 1,
        user_id: 1,
        reviewer_name: "Mahmudul Hasan",
        reviewer_avatar: null,
        rating: 5,
        comment: "কোনো ডিপোজিট ছাড়াই আজ ৪৫০ টাকা বিকাশে পেমেন্ট পেলাম! একদম বিশ্বস্ত প্ল্যাটফর্ম।",
        proof_image: null,
        display_date: todayBdStr(),
        is_admin_post: true,
        created_at: nowIso(2),
      },
      {
        id: 2,
        user_id: 1,
        reviewer_name: "Sadia Afrin",
        reviewer_avatar: null,
        rating: 5,
        comment: "টাইপিং আর কয়েন স্প্রিন্ট গেম খেলে পড়াশোনার পাশাপাশি পকেট খরচ চালানো যাচ্ছে। ধন্যবাদ EverWork!",
        proof_image: null,
        display_date: todayBdStr(),
        is_admin_post: true,
        created_at: nowIso(1),
      },
    ]);

    this.initTable("ig_submissions", []);
    this.initTable("fb_submissions", []);
    this.initTable("job_posts", [
      {
        id: 1,
        title: "EverWork ফ্রি আয়ের ক্যাম্পেইন পোস্ট #1",
        description: "নিচের ক্যাপশনটি কপি করুন ও পোস্টের ছবিটি ডাউনলোড করে আপনার ফেসবুক টাইমলাইন বা ২টি সক্রিয় গ্রুপে পোস্ট করুন। পোস্ট করার পর স্ক্রিনশট নিয়ে নিচে আপলোড করুন।",
        caption: "কোনো ডিপোজিট ছাড়াই ঘরে বসে মোবাইল দিয়ে প্রতিদিন কাজ করে আয় করুন EverWork-এ! রেজিস্ট্রেশন একদম ফ্রি। #EverWork #OnlineWork",
        image_url: `data:image/svg+xml;utf8,${encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e11d48"/><stop offset="100%" stop-color="#881337"/></linearGradient></defs><rect width="640" height="400" rx="24" fill="url(#g)"/><text x="320" y="165" text-anchor="middle" fill="#fef08a" font-family="sans-serif" font-size="28" font-weight="800">EverWork - 100% Free Platform</text><text x="320" y="220" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="22" font-weight="700">Micro Task • Typing • Job Poster</text></svg>`
        )}`,
        reward: 15.0,
        is_active: true,
        created_at: nowIso(1),
      },
    ]);
    this.initTable("job_submissions", []);

    this.initTable("contact_messages", []);
    this.initTable("imgbb_keys", []);
    this.initTable("site_settings", [
      {
        key: "global_notice",
        value: "নতুন কাজ ও ইভেন্ট লাইভ হয়েছে! নিয়মিত কাজ করে দ্রুত পেমেন্ট নিন।",
      },
      {
        key: "support_url",
        value: "https://t.me/help_EverWork",
      },
      {
        key: "channel_url",
        value: "https://t.me/EverWork_Official",
      },
      {
        key: "ig_rate",
        value: "25",
      },
      {
        key: "fb_rate",
        value: "30",
      },
      {
        key: "pg_bkash_enabled",
        value: "1",
      },
      {
        key: "pg_bkash_account",
        value: "01618897806",
      },
      {
        key: "pg_nagad_enabled",
        value: "0",
      },
      {
        key: "pg_nagad_account",
        value: "",
      },
      {
        key: "pg_rocket_enabled",
        value: "0",
      },
      {
        key: "pg_rocket_account",
        value: "",
      },
      {
        key: "pg_binance_enabled",
        value: "0",
      },
      {
        key: "pg_binance_account",
        value: "",
      },
    ]);
  }

  private getTable(table: string): Row[] {
    if (!this.tables.has(table)) {
      this.tables.set(table, []);
      this.seq.set(table, 0);
    }
    return this.tables.get(table)!;
  }

  private matchesFilters(row: Row, filters?: Record<string, any>): boolean {
    if (!filters) return true;
    for (const [k, v] of Object.entries(filters)) {
      const rv = row[k];
      if (v === "true" && typeof rv === "boolean") {
        if (!rv) return false;
      } else if (v === "false" && typeof rv === "boolean") {
        if (rv) return false;
      } else if (rv !== v) {
        return false;
      }
    }
    return true;
  }

  private applyOrder(rows: Row[], order?: string): Row[] {
    if (!order) return rows;
    const clauses = order.split(",").map((c) => {
      const [col, dir] = c.trim().split(".");
      return { col, desc: dir === "desc" };
    });
    return [...rows].sort((a, b) => {
      for (const { col, desc } of clauses) {
        const av = a[col];
        const bv = b[col];
        if (av === bv) continue;
        if (av == null) return desc ? 1 : -1;
        if (bv == null) return desc ? -1 : 1;
        if (typeof av === "boolean" && typeof bv === "boolean") {
          const cmp = Number(av) - Number(bv);
          return desc ? -cmp : cmp;
        }
        if (typeof av === "number" && typeof bv === "number") {
          return desc ? bv - av : av - bv;
        }
        const cmp = String(av).localeCompare(String(bv));
        return desc ? -cmp : cmp;
      }
      return 0;
    });
  }

  async count(table: string, filters?: Record<string, any>): Promise<number> {
    const rows = this.getTable(table);
    return rows.filter((r) => this.matchesFilters(r, filters)).length;
  }

  private matchesInFilters(row: Row, inFilters?: Record<string, any[]>): boolean {
    if (!inFilters) return true;
    for (const [k, vals] of Object.entries(inFilters)) {
      if (!Array.isArray(vals) || vals.length === 0) return false;
      const rv = row[k];
      if (!vals.some((v) => v === rv || String(v) === String(rv))) return false;
    }
    return true;
  }

  async select(table: string, opts: SelectOptions = {}): Promise<any> {
    const rows = this.getTable(table).filter(
      (r) => this.matchesFilters(r, opts.filters) && this.matchesInFilters(r, opts.inFilters)
    );
    const ordered = this.applyOrder(rows, opts.order);
    if (opts.single) {
      return ordered.length > 0 ? { ...ordered[0] } : null;
    }
    const start = Math.max(0, Number(opts.offset || 0));
    const sliced = opts.limit != null ? ordered.slice(start, start + opts.limit) : ordered.slice(start);
    return sliced.map((r) => ({ ...r }));
  }

  async insert(table: string, payload: Row): Promise<Row> {
    const rows = this.getTable(table);
    const id = payload.id ?? this.nextId(table);
    const row: Row = {
      id,
      created_at: payload.created_at ?? new Date().toISOString(),
      ...payload,
    };
    rows.push(row);
    return { ...row };
  }

  async update(table: string, filters: Record<string, any>, payload: Row): Promise<Row[]> {
    const rows = this.getTable(table);
    const updated: Row[] = [];
    for (let i = 0; i < rows.length; i++) {
      if (this.matchesFilters(rows[i], filters)) {
        rows[i] = { ...rows[i], ...payload };
        updated.push({ ...rows[i] });
      }
    }
    return updated;
  }

  async updateWhereIn(table: string, col: string, ids: any[], payload: Row): Promise<Row[]> {
    const rows = this.getTable(table);
    const idSet = new Set(ids);
    const updated: Row[] = [];
    for (let i = 0; i < rows.length; i++) {
      if (idSet.has(rows[i][col])) {
        rows[i] = { ...rows[i], ...payload };
        updated.push({ ...rows[i] });
      }
    }
    return updated;
  }

  async delete(table: string, filters: Record<string, any>): Promise<void> {
    const rows = this.getTable(table);
    const kept = rows.filter((r) => !this.matchesFilters(r, filters));
    this.tables.set(table, kept);
  }
}

class SupabaseRestDB {
  constructor(private url: string, private key: string) {}

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const base: Record<string, string> = {
      apikey: this.key,
      "Content-Type": "application/json",
      "Cache-Control": "no-cache",
      ...extra,
    };
    if (this.key.startsWith("eyJ")) {
      base.Authorization = `Bearer ${this.key}`;
    }
    return base;
  }

  private async throwRestError(op: string, table: string, res: Response): Promise<never> {
    let body = "";
    try {
      body = await res.text();
    } catch {}
    throw new Error(`Supabase ${op} failed (${table}): ${res.status}${body ? ` - ${body}` : ""}`);
  }

  private buildFilterParams(filters?: Record<string, any>, inFilters?: Record<string, any[]>): URLSearchParams {
    const params = new URLSearchParams();
    if (filters) {
      for (const [k, v] of Object.entries(filters)) {
        if (v === null) params.append(k, "is.null");
        else params.append(k, `eq.${String(v)}`);
      }
    }
    if (inFilters) {
      for (const [k, vals] of Object.entries(inFilters)) {
        const formatted = (vals || []).map((v) => {
          const s = String(v);
          return /^[a-zA-Z0-9_-]+$/.test(s) ? s : `"${s.replace(/"/g, '\\"')}"`;
        });
        params.append(k, `in.(${formatted.join(",")})`);
      }
    }
    return params;
  }

  async count(table: string, filters?: Record<string, any>): Promise<number> {
    const params = this.buildFilterParams(filters);
    params.set("select", "id");
    params.set("limit", "1");
    const res = await fetch(`${this.url}/rest/v1/${table}?${params.toString()}`, {
      method: "GET",
      headers: this.headers({ Prefer: "count=exact" }),
      cache: "no-store",
    });
    if (!res.ok) await this.throwRestError("count", table, res);
    const range = res.headers.get("content-range") || "";
    const total = Number(range.split("/")[1]);
    return Number.isFinite(total) ? total : 0;
  }

  async select(table: string, opts: SelectOptions = {}): Promise<any> {
    if (opts.inFilters) {
      const entries = Object.entries(opts.inFilters);
      for (const [, vals] of entries) {
        if (!Array.isArray(vals) || vals.length === 0) {
          return opts.single ? null : [];
        }
      }
      if (entries.length === 1 && entries[0][1].length > 120 && !opts.single && opts.limit == null && !opts.offset) {
        const [col, vals] = entries[0];
        const chunks: any[][] = [];
        for (let i = 0; i < vals.length; i += 120) {
          chunks.push(vals.slice(i, i + 120));
        }
        const results = await Promise.all(
          chunks.map((chunk) =>
            this.select(table, {
              ...opts,
              inFilters: { [col]: chunk },
            })
          )
        );
        return results.flat();
      }
    }

    const params = this.buildFilterParams(opts.filters, opts.inFilters);
    params.set("select", opts.columns || "*");
    if (opts.order) params.set("order", opts.order);

    if (opts.single) {
      params.set("limit", "1");
      if (opts.offset) params.set("offset", String(opts.offset));
      const res = await fetch(`${this.url}/rest/v1/${table}?${params.toString()}`, {
        method: "GET",
        headers: this.headers(),
        cache: "no-store",
      });
      if (!res.ok) await this.throwRestError("select", table, res);
      const data = (await res.json()) as Row[];
      return data.length > 0 ? data[0] : null;
    }

    const startOffset = Math.max(0, Number(opts.offset || 0));
    const targetLimit = opts.limit != null ? Math.max(0, Number(opts.limit)) : null;
    if (targetLimit === 0) return [];

    const maxPageSize = 1000;
    const needsCountHeader = targetLimit == null || targetLimit > maxPageSize;
    const allRows: Row[] = [];
    for (let page = 0; page < 200; page++) {
      const remaining = targetLimit != null ? targetLimit - allRows.length : maxPageSize;
      if (remaining <= 0) break;
      const chunkSize = Math.min(maxPageSize, remaining);
      const from = startOffset + allRows.length;
      const to = from + chunkSize - 1;
      const reqHeaders: Record<string, string> = { Range: `${from}-${to}` };
      if (needsCountHeader) reqHeaders.Prefer = "count=exact";
      const res = await fetch(`${this.url}/rest/v1/${table}?${params.toString()}`, {
        method: "GET",
        headers: this.headers(reqHeaders),
        cache: "no-store",
      });
      if (!res.ok) await this.throwRestError("select", table, res);
      const batch = (await res.json()) as Row[];
      allRows.push(...batch);
      if (batch.length === 0) break;
      if (targetLimit != null && allRows.length >= targetLimit) break;

      const contentRange = res.headers.get("content-range") || "";
      const totalStr = contentRange.split("/")[1];
      const total = totalStr && totalStr !== "*" ? Number(totalStr) : NaN;
      if (Number.isFinite(total)) {
        if (startOffset + allRows.length >= total) break;
      } else if (batch.length < chunkSize) {
        break;
      }
    }
    return targetLimit != null ? allRows.slice(0, targetLimit) : allRows;
  }

  async insert(table: string, payload: Row): Promise<Row> {
    const res = await fetch(`${this.url}/rest/v1/${table}`, {
      method: "POST",
      headers: this.headers({ Prefer: "return=representation" }),
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    if (!res.ok) await this.throwRestError("insert", table, res);
    const data = (await res.json()) as Row[];
    return Array.isArray(data) && data.length > 0 ? data[0] : payload;
  }

  async update(table: string, filters: Record<string, any>, payload: Row): Promise<Row[]> {
    const params = this.buildFilterParams(filters);
    const res = await fetch(`${this.url}/rest/v1/${table}?${params.toString()}`, {
      method: "PATCH",
      headers: this.headers({ Prefer: "return=representation" }),
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    if (!res.ok) await this.throwRestError("update", table, res);
    return (await res.json()) as Row[];
  }

  async updateWhereIn(table: string, col: string, ids: any[], payload: Row): Promise<Row[]> {
    if (!ids.length) return [];
    const updated: Row[] = [];
    for (let i = 0; i < ids.length; i += 120) {
      const chunk = ids.slice(i, i + 120);
      const params = new URLSearchParams();
      params.set(col, `in.(${chunk.join(",")})`);
      const res = await fetch(`${this.url}/rest/v1/${table}?${params.toString()}`, {
        method: "PATCH",
        headers: this.headers({ Prefer: "return=representation" }),
        body: JSON.stringify(payload),
        cache: "no-store",
      });
      if (!res.ok) await this.throwRestError("updateWhereIn", table, res);
      const rows = (await res.json()) as Row[];
      updated.push(...rows);
    }
    return updated;
  }

  async delete(table: string, filters: Record<string, any>): Promise<void> {
    const params = this.buildFilterParams(filters);
    const res = await fetch(`${this.url}/rest/v1/${table}?${params.toString()}`, {
      method: "DELETE",
      headers: this.headers(),
      cache: "no-store",
    });
    if (!res.ok) await this.throwRestError("delete", table, res);
  }
}

export const db: InMemoryDB | SupabaseRestDB =
  SUPABASE_URL && SUPABASE_SERVICE_KEY
    ? new SupabaseRestDB(SUPABASE_URL, SUPABASE_SERVICE_KEY)
    : new InMemoryDB();

