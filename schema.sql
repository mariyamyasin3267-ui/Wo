-- =============================================================================
-- EverWork Full PostgreSQL / Supabase SQL Schema & Seed Data
-- Run this entire script in your Supabase SQL Editor or PostgreSQL database.
-- =============================================================================

-- 1. USERS
CREATE TABLE IF NOT EXISTS public.users (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  referral_code TEXT NOT NULL UNIQUE,
  referred_by TEXT,
  device_id TEXT,
  signup_ip TEXT,
  lock_token TEXT,
  balance DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_earned DOUBLE PRECISION NOT NULL DEFAULT 0,
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  avatar_url TEXT,
  cube_play_date TEXT,
  cube_seconds_used INTEGER NOT NULL DEFAULT 0,
  game_play_date TEXT,
  game_plays_used INTEGER NOT NULL DEFAULT 0,
  game_active_claimed BOOLEAN NOT NULL DEFAULT FALSE,
  pro_plan TEXT,
  pro_expires_at TIMESTAMPTZ,
  pro_last_claim_date TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_referral_code ON public.users (referral_code);
CREATE INDEX IF NOT EXISTS idx_users_referred_by ON public.users (referred_by);
CREATE INDEX IF NOT EXISTS idx_users_device_id ON public.users (device_id);
CREATE INDEX IF NOT EXISTS idx_users_lock_token ON public.users (lock_token);
CREATE INDEX IF NOT EXISTS idx_users_total_earned ON public.users (total_earned DESC);

-- 2. MICRO TASKS
CREATE TABLE IF NOT EXISTS public.tasks (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Micro Task',
  description TEXT NOT NULL DEFAULT '',
  rate DOUBLE PRECISION NOT NULL DEFAULT 10,
  task_link TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. MICRO TASK SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.task_submissions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  task_id BIGINT NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  proof_note TEXT DEFAULT '',
  proof_image_url TEXT,
  is_dummy BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending',
  reward DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_task_submissions_user ON public.task_submissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_submissions_status ON public.task_submissions (status, created_at ASC);

-- 4. AI IMAGE TASKS
CREATE TABLE IF NOT EXISTS public.ai_image_tasks (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  description TEXT DEFAULT '',
  reward DOUBLE PRECISION NOT NULL DEFAULT 20,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. AI IMAGE SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.ai_image_submissions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  ai_task_id BIGINT NOT NULL REFERENCES public.ai_image_tasks(id) ON DELETE CASCADE,
  image_url TEXT,
  is_dummy BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending',
  reward DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_subs_user ON public.ai_image_submissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_subs_status ON public.ai_image_submissions (status, created_at ASC);

-- 6. TYPING TASKS
CREATE TABLE IF NOT EXISTS public.typing_tasks (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  image_url TEXT NOT NULL,
  reward DOUBLE PRECISION NOT NULL DEFAULT 10,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. TYPING SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.typing_submissions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  typing_task_id BIGINT NOT NULL REFERENCES public.typing_tasks(id) ON DELETE CASCADE,
  typed_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reward DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_typing_subs_user ON public.typing_submissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_typing_subs_status ON public.typing_submissions (status, created_at ASC);

-- 8. SURVEY SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.survey_submissions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  survey_id INTEGER NOT NULL,
  survey_title TEXT NOT NULL,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  reward DOUBLE PRECISION NOT NULL DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_survey_subs_user ON public.survey_submissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_survey_subs_status ON public.survey_submissions (status, created_at ASC);

-- 9. WORK LOGS (Coin Sprint Runner Game, Referral Bonus, Pro Claim, Admin Adjustments)
CREATE TABLE IF NOT EXISTS public.work_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  work_type TEXT NOT NULL,
  details TEXT DEFAULT '',
  reward DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_work_logs_user ON public.work_logs (user_id, created_at DESC);

-- 10. PAYOUTS (Withdrawals)
CREATE TABLE IF NOT EXISTS public.payouts (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  account_number TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  proof_image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payouts ADD COLUMN IF NOT EXISTS proof_image_url TEXT;

SELECT setval(
  pg_get_serial_sequence('public.payouts', 'id'),
  GREATEST(COALESCE((SELECT MAX(id) FROM public.payouts), 0), 917286),
  true
);

CREATE INDEX IF NOT EXISTS idx_payouts_user ON public.payouts (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payouts_status ON public.payouts (status, created_at DESC);

-- 11. SPECIAL WITHDRAWALS
CREATE TABLE IF NOT EXISTS public.special_withdrawals (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  account_number TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. PRO MEMBERSHIP ORDERS
CREATE TABLE IF NOT EXISTS public.pro_orders (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  package_key TEXT NOT NULL,
  package_name TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  duration_days INTEGER NOT NULL,
  payment_gateway TEXT NOT NULL DEFAULT 'bkash',
  payment_method TEXT NOT NULL DEFAULT 'bKash',
  receiving_account TEXT DEFAULT '',
  sender_number TEXT DEFAULT '',
  trx_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe migration if pro_orders table already exists
ALTER TABLE public.pro_orders ADD COLUMN IF NOT EXISTS payment_gateway TEXT NOT NULL DEFAULT 'bkash';
ALTER TABLE public.pro_orders ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'bKash';
ALTER TABLE public.pro_orders ADD COLUMN IF NOT EXISTS receiving_account TEXT DEFAULT '';
ALTER TABLE public.pro_orders ADD COLUMN IF NOT EXISTS sender_number TEXT DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_pro_orders_user ON public.pro_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pro_orders_status ON public.pro_orders (status, created_at DESC);

-- 13. NOTICES
CREATE TABLE IF NOT EXISTS public.notices (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'সাধারণ',
  content TEXT NOT NULL,
  image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. REVIEWS
CREATE TABLE IF NOT EXISTS public.reviews (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  reviewer_name TEXT NOT NULL,
  reviewer_avatar TEXT,
  rating INTEGER NOT NULL DEFAULT 5,
  comment TEXT NOT NULL,
  proof_image TEXT,
  display_date TEXT,
  is_admin_post BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. CONTACT MESSAGES
CREATE TABLE IF NOT EXISTS public.contact_messages (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  contact_info TEXT DEFAULT '',
  topic TEXT DEFAULT '',
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. IMGBB API KEYS LOAD BALANCER
CREATE TABLE IF NOT EXISTS public.imgbb_keys (
  id BIGSERIAL PRIMARY KEY,
  label TEXT NOT NULL,
  api_key TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  usage_count INTEGER NOT NULL DEFAULT 0,
  fail_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. SITE SETTINGS (Dynamic Support URL, Channel URL, Global Notice)
CREATE TABLE IF NOT EXISTS public.site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. IG FARM SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.ig_submissions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  password TEXT NOT NULL,
  two_fa_key TEXT DEFAULT '',
  email TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reward DOUBLE PRECISION NOT NULL DEFAULT 25,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ig_subs_user ON public.ig_submissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ig_subs_status ON public.ig_submissions (status, created_at ASC);

-- 19. FB FARM SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.fb_submissions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  password TEXT NOT NULL,
  two_fa_key TEXT DEFAULT '',
  email TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reward DOUBLE PRECISION NOT NULL DEFAULT 30,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fb_subs_user ON public.fb_submissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fb_subs_status ON public.fb_submissions (status, created_at ASC);

-- 20. JOB POSTS (Job Poster Tasks)
CREATE TABLE IF NOT EXISTS public.job_posts (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  reward DOUBLE PRECISION NOT NULL DEFAULT 15,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. JOB POST SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.job_submissions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  job_id BIGINT NOT NULL REFERENCES public.job_posts(id) ON DELETE CASCADE,
  screenshot_url TEXT,
  is_dummy BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending',
  reward DOUBLE PRECISION NOT NULL DEFAULT 15,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_subs_user ON public.job_submissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_job_subs_status ON public.job_submissions (status, created_at ASC);

-- =============================================================================
-- PERMISSIONS & ROW LEVEL SECURITY (Fixes 403 permission denied errors)
-- =============================================================================
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, anon, authenticated, service_role;

ALTER TABLE public.users DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_submissions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_image_tasks DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_image_submissions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.typing_tasks DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.typing_submissions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_submissions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_logs DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_withdrawals DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.pro_orders DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.notices DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.imgbb_keys DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.ig_submissions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.fb_submissions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_posts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_submissions DISABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- SEED INITIAL DATA
-- Admin login: admin@infinitywork.com / admin123
-- Demo user:   user@infinitywork.com  / 123456
-- =============================================================================
INSERT INTO public.users (id, name, email, password_hash, referral_code, referred_by, balance, total_earned, is_admin, pro_plan, pro_expires_at)
VALUES
  (1, 'EverWork Admin', 'admin@infinitywork.com', 'a1b2c3d4e5f60708090a0b0c0d0e0f10$cb4c816557ccc245e2009d693919b0c9856e9910f61612d1b5c9f2d014e1aa07', 'ADMN9901', NULL, 1250.0, 2500.0, TRUE, 'royal', NOW() + INTERVAL '10 days'),
  (2, 'Arif Hasan', 'user@infinitywork.com', '101112131415161718191a1b1c1d1e1f$286b7ad4062b317b61279f3d798d9607087bb18db322998af8d5b11044f20848', 'ARIF1024', 'ADMN9901', 485.5, 620.5, FALSE, NULL, NULL)
ON CONFLICT (email) DO NOTHING;

INSERT INTO public.site_settings (key, value)
VALUES
  ('global_notice', 'নতুন কাজ ও ইভেন্ট লাইভ হয়েছে! নিয়মিত কাজ করে দ্রুত পেমেন্ট নিন।'),
  ('support_url', 'https://t.me/help_EverWork'),
  ('channel_url', 'https://t.me/EverWork_Official'),
  ('ig_rate', '25'),
  ('fb_rate', '30'),
  ('pg_bkash_enabled', '1'),
  ('pg_bkash_account', '01618897806'),
  ('pg_nagad_enabled', '0'),
  ('pg_nagad_account', ''),
  ('pg_rocket_enabled', '0'),
  ('pg_rocket_account', ''),
  ('pg_binance_enabled', '0'),
  ('pg_binance_account', '')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.tasks (id, title, category, description, rate, task_link, is_active)
VALUES
  (1, 'Official Telegram Channel Join & Screenshot', 'Telegram Join', 'আমাদের অফিশিয়াল টেলিগ্রাম চ্যানেলে জয়েন করুন এবং জয়েন করার পর একটি স্ক্রিনশট আপলোড করুন।', 12.0, 'https://t.me/EverWork_Official', TRUE),
  (2, 'Facebook Page Follow & Like', 'Social Follow', 'ফেসবুক পেইজ ফলো দিয়ে সর্বশেষ ২টি পোস্টে লাইক করুন এবং স্ক্রিনশট জমা দিন।', 10.0, 'https://facebook.com', TRUE),
  (3, 'YouTube Video Watch (2 Min) & Subscribe', 'Video Watch', 'ভিডিওটি কমপক্ষে ২ মিনিট দেখুন, চ্যানেল সাবস্ক্রাইব করে স্ক্রিনশট আপলোড করুন।', 15.0, 'https://youtube.com', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.job_posts (id, title, description, caption, image_url, reward, is_active)
VALUES
  (1, 'EverWork ফ্রি আয়ের ক্যাম্পেইন পোস্ট #1', 'নিচের ক্যাপশনটি কপি করুন ও পোস্টের ছবিটি ডাউনলোড করে আপনার ফেসবুক টাইমলাইন বা ২টি সক্রিয় গ্রুপে পোস্ট করুন। পোস্ট করার পর স্ক্রিনশট নিয়ে এখানে আপলোড করুন।', 'কোনো ডিপোজিট ছাড়াই ঘরে বসে মোবাইল দিয়ে প্রতিদিন কাজ করে আয় করুন EverWork-এ! রেজিস্ট্রেশন একদম ফ্রি। #EverWork #OnlineWork', 'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22640%22%20height%3D%22400%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%23e11d48%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%23881337%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Crect%20width%3D%22640%22%20height%3D%22400%22%20rx%3D%2224%22%20fill%3D%22url(%23g)%22%2F%3E%3Ctext%20x%3D%22320%22%20y%3D%22165%22%20text-anchor%3D%22middle%22%20fill%3D%22%23fef08a%22%20font-family%3D%22sans-serif%22%20font-size%3D%2228%22%20font-weight%3D%22800%22%3EEverWork%20-%20100%25%20Free%20Platform%3C%2Ftext%3E%3Ctext%20x%3D%22320%22%20y%3D%22220%22%20text-anchor%3D%22middle%22%20fill%3D%22%23ffffff%22%20font-family%3D%22sans-serif%22%20font-size%3D%2222%22%20font-weight%3D%22700%22%3EMicro%20Task%20%E2%80%A2%20Typing%20%E2%80%A2%20Job%20Poster%3C%2Ftext%3E%3C%2Fsvg%3E', 15.0, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.notices (id, title, category, content, is_pinned)
VALUES
  (1, 'সকল ইউজারের জন্য ০% চার্জে ফ্রি উইথড্র চালু!', 'গুরুত্বপূর্ণ', 'এখন থেকে বিকাশ, নগদ, রকেট ও বাইন্যান্সে কোনো প্রকার ফি ছাড়াই সরাসরি পেমেন্ট নিতে পারবেন। নিয়মিত মাইক্রো টাস্ক, টাইপিং ও কয়েন স্প্রিন্ট গেম খেলে আয় করুন।', TRUE),
  (2, 'নতুন রেফার বোনাস: ২০৳ ওয়েলকাম ও ১০% উইথড্র বোনাস!', 'রেফার আপডেট', 'আপনার রেফার লিংক দিয়ে বন্ধু জয়েন করলে বন্ধু পাবে ২০৳ এবং আপনি পাবেন ৫৳ + বন্ধুর প্রতিটি উইথড্র অ্যামাউন্টের ১০% আজীবন বোনাস!', FALSE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.reviews (id, user_id, reviewer_name, rating, comment, display_date, is_admin_post)
VALUES
  (1, 1, 'Mahmudul Hasan', 5, 'কোনো ডিপোজিট ছাড়াই আজ ৪৫০ টাকা বিকাশে পেমেন্ট পেলাম! একদম বিশ্বস্ত প্ল্যাটফর্ম।', TO_CHAR(NOW() AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD'), TRUE),
  (2, 1, 'Sadia Afrin', 5, 'টাইপিং আর কয়েন স্প্রিন্ট গেম খেলে পড়াশোনার পাশাপাশি পকেট খরচ চালানো যাচ্ছে। ধন্যবাদ EverWork!', TO_CHAR(NOW() AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD'), TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.typing_tasks (id, title, image_url, reward, is_active)
VALUES
  (1, 'Typing #1', 'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22420%22%20height%3D%22120%22%3E%3Crect%20width%3D%22420%22%20height%3D%22120%22%20rx%3D%2214%22%20fill%3D%22%23fff1f2%22%2F%3E%3Crect%20x%3D%228%22%20y%3D%228%22%20width%3D%22404%22%20height%3D%22104%22%20rx%3D%2210%22%20fill%3D%22%23ffffff%22%20stroke%3D%22%23fecdd3%22%20stroke-width%3D%222%22%2F%3E%3Ctext%20x%3D%22210%22%20y%3D%2268%22%20text-anchor%3D%22middle%22%20font-family%3D%22monospace%22%20font-size%3D%2224%22%20font-weight%3D%22bold%22%20fill%3D%22%23881337%22%3EEW-2026-WORK-884%3C%2Ftext%3E%3C%2Fsvg%3E', 8.0, TRUE),
  (2, 'Typing #2', 'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22420%22%20height%3D%22120%22%3E%3Crect%20width%3D%22420%22%20height%3D%22120%22%20rx%3D%2214%22%20fill%3D%22%23fff1f2%22%2F%3E%3Crect%20x%3D%228%22%20y%3D%228%22%20width%3D%22404%22%20height%3D%22104%22%20rx%3D%2210%22%20fill%3D%22%23ffffff%22%20stroke%3D%22%23fecdd3%22%20stroke-width%3D%222%22%2F%3E%3Ctext%20x%3D%22210%22%20y%3D%2268%22%20text-anchor%3D%22middle%22%20font-family%3D%22monospace%22%20font-size%3D%2224%22%20font-weight%3D%22bold%22%20fill%3D%22%23881337%22%3ETRUST-PAY-ZERO-FEE%3C%2Ftext%3E%3C%2Fsvg%3E', 10.0, TRUE)
ON CONFLICT (id) DO NOTHING;

-- Sync serial sequences after explicit ID inserts
SELECT setval(pg_get_serial_sequence('public.users', 'id'), COALESCE((SELECT MAX(id) FROM public.users), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.tasks', 'id'), COALESCE((SELECT MAX(id) FROM public.tasks), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.job_posts', 'id'), COALESCE((SELECT MAX(id) FROM public.job_posts), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.typing_tasks', 'id'), COALESCE((SELECT MAX(id) FROM public.typing_tasks), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.notices', 'id'), COALESCE((SELECT MAX(id) FROM public.notices), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.reviews', 'id'), COALESCE((SELECT MAX(id) FROM public.reviews), 1), TRUE);
