import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import { loadConfig } from "./config.js";

const COOKIE_NAME = "ag_admin_session";
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function deriveToken(password: string, expiresAt: number): string {
  const payload = `admin:${expiresAt}`;
  const sig = crypto
    .createHmac("sha256", `aigenerate-salt:${password}`)
    .update(payload)
    .digest("hex");
  return `${expiresAt}.${sig}`;
}

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function verifyAdminPassword(candidate: string): boolean {
  const expected = loadConfig().adminPassword || "aipro666";
  const a = Buffer.from(candidate.trim(), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function setAdminSessionCookie(res: Response, password: string): void {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const token = deriveToken(password, expiresAt);
  const maxAgeSec = Math.floor(TOKEN_TTL_MS / 1000);
  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`,
  );
}

export function clearAdminSessionCookie(res: Response): void {
  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
  );
}

export function isAdminAuthenticated(req: Request): boolean {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  if (!token) return false;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return false;
  const expStr = token.slice(0, dotIdx);
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= Date.now()) return false;

  const expectedToken = deriveToken(loadConfig().adminPassword || "aipro666", exp);
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(expectedToken, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isAdminAuthenticated(req)) {
    res.status(401).json({ error: "请先登录管理后台" });
    return;
  }
  next();
}
