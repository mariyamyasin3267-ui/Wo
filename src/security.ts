import crypto from "crypto";
import type { Request, Response } from "express";
import { SECRET_KEY } from "./config.js";

export interface FlashMessage {
  message: string;
  category: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const dk = crypto.pbkdf2Sync(password, salt, 100_000, 32, "sha256");
  return `${salt}$${dk.toString("hex")}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const idx = storedHash.indexOf("$");
    if (idx === -1) return false;
    const salt = storedHash.slice(0, idx);
    const expected = storedHash.slice(idx + 1);
    const dk = crypto.pbkdf2Sync(password, salt, 100_000, 32, "sha256");
    const actualBuf = Buffer.from(dk.toString("hex"), "utf8");
    const expectedBuf = Buffer.from(expected, "utf8");
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function generateReferralCode(_name = ""): string {
  return String(crypto.randomInt(100000, 1000000));
}

function signPayload(payloadB64: string, secret = SECRET_KEY): string {
  return crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

export const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

export function createSessionToken(userId: number, secret = SECRET_KEY): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + SESSION_DURATION_MS }),
    "utf8"
  ).toString("base64url");
  const sig = signPayload(payload, secret);
  return `${payload}.${sig}`;
}

export function decodeSessionTokenDetails(
  token: string,
  secrets: string[] = [SECRET_KEY]
): { uid: number; exp: number; matchedPrimary: boolean } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const sigBuf = Buffer.from(sig, "utf8");

    const uniqueSecrets = Array.from(new Set(secrets.map((s) => String(s || "").trim()).filter(Boolean)));
    if (!uniqueSecrets.length) uniqueSecrets.push(SECRET_KEY);

    let matchedIdx = -1;
    for (let i = 0; i < uniqueSecrets.length; i++) {
      const expectedSig = signPayload(payload, uniqueSecrets[i]);
      const expBuf = Buffer.from(expectedSig, "utf8");
      if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
        matchedIdx = i;
        break;
      }
    }
    if (matchedIdx === -1) return null;

    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const exp = Number(parsed?.exp || 0);
    if (!parsed || typeof parsed.uid !== "number" || Date.now() > exp) {
      return null;
    }
    return { uid: parsed.uid, exp, matchedPrimary: matchedIdx === 0 };
  } catch {
    return null;
  }
}

export function decodeSessionToken(token: string, secrets: string[] = [SECRET_KEY]): number | null {
  const decoded = decodeSessionTokenDetails(token, secrets);
  return decoded ? decoded.uid : null;
}

export function setFlash(req: Request, res: Response, message: string, category = "success"): void {
  const existing: FlashMessage[] = popFlashesFromReq(req);
  existing.push({ message, category });
  const encoded = Buffer.from(JSON.stringify(existing), "utf8").toString("base64url");
  res.cookie("iw_flash", encoded, {
    httpOnly: true,
    maxAge: 60 * 1000,
    sameSite: "lax",
    path: "/",
  });
}

function popFlashesFromReq(req: Request): FlashMessage[] {
  try {
    const raw = req.cookies?.iw_flash;
    if (!raw) return [];
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function popFlashes(req: Request, res: Response): FlashMessage[] {
  const items = popFlashesFromReq(req);
  if (req.cookies?.iw_flash) {
    res.clearCookie("iw_flash", { path: "/" });
  }
  return items;
}

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "10minutemail.com",
  "10minutemail.net",
  "tempmail.com",
  "temp-mail.org",
  "temp-mail.io",
  "guerrillamail.com",
  "guerrillamail.info",
  "mailinator.com",
  "yopmail.com",
  "yopmail.fr",
  "trashmail.com",
  "getnada.com",
  "dispostable.com",
  "fakeinbox.com",
  "mohmal.com",
  "maildrop.cc",
  "sharklasers.com",
  "throwawaymail.com",
]);

export function isValidEmailFormat(email: string): boolean {
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email.trim());
}

export function isDisposableEmail(email: string): boolean {
  const atIdx = email.lastIndexOf("@");
  if (atIdx === -1) return false;
  const domain = email.slice(atIdx + 1).trim().toLowerCase();
  return DISPOSABLE_EMAIL_DOMAINS.has(domain);
}

export function canonicalizeEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const atIdx = clean.lastIndexOf("@");
  if (atIdx === -1) return clean;
  let local = clean.slice(0, atIdx);
  let domain = clean.slice(atIdx + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") {
    const plusIdx = local.indexOf("+");
    if (plusIdx !== -1) local = local.slice(0, plusIdx);
    local = local.replace(/\./g, "");
  } else {
    const plusIdx = local.indexOf("+");
    if (plusIdx !== -1) local = local.slice(0, plusIdx);
  }
  return `${local}@${domain}`;
}

export function createSignupFormToken(issuedAt = Date.now(), secret = SECRET_KEY): string {
  const tsStr = String(issuedAt);
  const sig = crypto.createHmac("sha256", secret).update(`ew_signup:${tsStr}`).digest("base64url").slice(0, 22);
  return `${tsStr}.${sig}`;
}

export function verifySignupFormToken(
  token: string,
  minAgeMs = 800,
  maxAgeMs = 24 * 60 * 60 * 1000,
  secrets: string[] = [SECRET_KEY]
): boolean {
  try {
    const parts = String(token || "").trim().split(".");
    if (parts.length !== 2) return false;
    const [tsStr, sig] = parts;
    const issuedAt = Number(tsStr);
    if (!Number.isFinite(issuedAt) || issuedAt <= 0) return false;
    const a = Buffer.from(sig, "utf8");
    const uniqueSecrets = Array.from(new Set(secrets.map((s) => String(s || "").trim()).filter(Boolean)));
    if (!uniqueSecrets.length) uniqueSecrets.push(SECRET_KEY);

    let matched = false;
    for (const sec of uniqueSecrets) {
      const expectedSig = crypto
        .createHmac("sha256", sec)
        .update(`ew_signup:${tsStr}`)
        .digest("base64url")
        .slice(0, 22);
      const b = Buffer.from(expectedSig, "utf8");
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
    const age = Date.now() - issuedAt;
    return age >= minAgeMs && age <= maxAgeMs;
  } catch {
    return false;
  }
}
