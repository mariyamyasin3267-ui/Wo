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

export function generateReferralCode(name: string): string {
  const clean = (name || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const prefix = clean.slice(0, 4) || "INF";
  return `${prefix}${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function signPayload(payloadB64: string): string {
  return crypto.createHmac("sha256", SECRET_KEY).update(payloadB64).digest("base64url");
}

export function createSessionToken(userId: number): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + 14 * 24 * 60 * 60 * 1000 }),
    "utf8"
  ).toString("base64url");
  const sig = signPayload(payload);
  return `${payload}.${sig}`;
}

export function decodeSessionToken(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expectedSig = signPayload(payload);
    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.uid !== "number" || Date.now() > Number(parsed.exp || 0)) {
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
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
