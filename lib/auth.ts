import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  findTeacherById,
  findTeacherByUsername,
  normalizeUsername,
  teacherSessionValid,
  verifyTeacherAccount,
} from "./teacherAccounts";

export const SESSION_COOKIE = "atlas_teacher";
const SESSION_SECONDS = 60 * 60 * 8;

const globalStore = globalThis as unknown as {
  atlasDevSecret?: string;
  atlasLoginFails?: Map<string, { count: number; until: number }>;
};

function secret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET is required in production");
  }
  return (globalStore.atlasDevSecret ??= randomBytes(32).toString("hex"));
}

function sign(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Account roles, highest first:
 *  - superadmin: the server-configured admin login (ADMIN_USERNAME / ADMIN_PIN).
 *    Full control; the only role that creates faculty accounts, manages the
 *    chatbot knowledge base and grants or revokes Admin.
 *  - admin: a teacher account the Super Admin promoted. Keeps every teacher
 *    feature (room claims) and adds the Admin Dashboard, minus the above.
 *  - teacher: a faculty account; claims rooms, no admin features.
 */
export type Role = "superadmin" | "admin" | "teacher";

export interface Session {
  /** Display name shown in the UI and recorded on room claims. */
  name: string;
  /** Stable login id (lower-case username). */
  id: string;
  role: Role;
}

/** What each role may do; the server checks these on every request. */
export interface Permissions {
  /** Admin Dashboard: room usage, activity logs, map, schedules, departments. */
  adminDashboard: boolean;
  /** Teacher features: claim and release rooms, Teacher Dashboard. */
  claimRooms: boolean;
  /** Create, edit, deactivate and delete faculty accounts. */
  manageAccounts: boolean;
  /** Promote teachers to Admin and revoke it. */
  manageRoles: boolean;
  /** Chatbot FAQ & knowledge base. */
  manageKnowledge: boolean;
}

export function permissionsFor(role: Role | null | undefined): Permissions {
  const superAdmin = role === "superadmin";
  return {
    adminDashboard: superAdmin || role === "admin",
    claimRooms: role === "admin" || role === "teacher",
    manageAccounts: superAdmin,
    manageRoles: superAdmin,
    manageKnowledge: superAdmin,
  };
}

/** Teacher accounts configured through the TEACHER_ACCOUNTS env variable. */
function envAccounts(): Map<string, { display: string; pin: string }> {
  const map = new Map<string, { display: string; pin: string }>();
  (process.env.TEACHER_ACCOUNTS ?? "").split(";").forEach((entry) => {
    const i = entry.indexOf(":");
    if (i <= 0) return;
    const display = entry.slice(0, i).trim();
    map.set(normalizeUsername(display), { display, pin: entry.slice(i + 1).trim() });
  });
  map.delete(adminName());
  return map;
}

export function adminName(): string {
  return (process.env.ADMIN_USERNAME ?? "admin").trim().toLowerCase() || "admin";
}

/** Usernames that dashboard-managed teacher accounts may not take. */
export function reservedUsernames(): Set<string> {
  return new Set([adminName(), ...envAccounts().keys()]);
}

/** Read-only list of env-configured teacher logins, for the admin dashboard. */
export function listEnvTeacherNames(): string[] {
  return [...envAccounts().values()].map((account) => account.display);
}

function adminPinValue(): string | null {
  // Trimmed: a stray space or newline pasted into the hosting dashboard
  // would otherwise make the right password fail.
  const pin = process.env.ADMIN_PIN?.trim();
  if (pin) return pin;
  return process.env.NODE_ENV !== "production" ? "admin" : null;
}

/**
 * Setup problems that make logging in impossible, explained in plain words
 * (shown on the login page instead of a silent failure).
 */
export function loginConfigProblem(name: string): string | null {
  if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET) {
    return "Login is not set up on this server: the SESSION_SECRET environment variable is missing. Add it in the hosting settings and redeploy.";
  }
  if (normalizeUsername(name) === adminName() && !adminPinValue()) {
    return "Admin login is turned off on this server: the ADMIN_PIN environment variable is missing for this deployment. Add it and redeploy.";
  }
  return null;
}

/** @deprecated name-based check; use isAdminRequest / getSession().role. */
export function isAdmin(name: string | null): boolean {
  return name?.trim().toLowerCase() === adminName();
}

export type LoginResult =
  | {
      ok: true;
      session: Session;
      /** Present for dashboard-managed accounts. */
      account?: { id: string; version: number };
    }
  | { ok: false; error: string };

const WRONG = "Wrong name or password.";

export function verifyLogin(name: string, pin: string): LoginResult {
  const key = normalizeUsername(name);

  if (key === adminName()) {
    const expected = adminPinValue();
    const ok = safeEqual(pin, expected ?? randomBytes(8).toString("hex"));
    return expected && ok
      ? { ok: true, session: { name: adminName(), id: adminName(), role: "superadmin" } }
      : { ok: false, error: WRONG };
  }

  const managed = verifyTeacherAccount(key, pin);
  if (managed.status === "ok") {
    const { account } = managed;
    return {
      ok: true,
      session: {
        name: account.displayName,
        id: account.username,
        role: account.isAdmin === true ? "admin" : "teacher",
      },
      account: { id: account.id, version: account.sessionVersion },
    };
  }
  if (managed.status === "inactive") {
    return {
      ok: false,
      error: "This account has been deactivated. Please contact the administrator.",
    };
  }
  if (managed.status === "invalid") return { ok: false, error: WRONG };

  const env = envAccounts().get(key);
  const ok = safeEqual(pin, env?.pin ?? randomBytes(8).toString("hex"));
  return env && ok
    ? { ok: true, session: { name: env.display, id: key, role: "teacher" } }
    : { ok: false, error: WRONG };
}

export function attachSession(response: NextResponse, login: Extract<LoginResult, { ok: true }>): void {
  const payload = Buffer.from(
    JSON.stringify({
      t: login.session.name,
      i: login.session.id,
      // "admin" in the cookie means the Super Admin login (kept for existing
      // cookies). A teacher's Admin role is never stored here: it is read
      // from the account on every request, so changes apply immediately.
      r: login.session.role === "superadmin" ? "admin" : "teacher",
      ...(login.account ? { a: login.account.id, v: login.account.version } : {}),
      e: Date.now() + SESSION_SECONDS * 1000,
    }),
  ).toString("base64url");
  response.cookies.set(SESSION_COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

export function clearSession(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    path: "/",
    maxAge: 0,
  });
}

/** Verified session from the signed cookie, or null. */
export function getSession(request: NextRequest): Session | null {
  const raw = request.cookies.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const [payload, sig] = raw.split(".");
  if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (
      typeof data.t !== "string" ||
      typeof data.e !== "number" ||
      data.e < Date.now()
    )
      return null;
    const id = typeof data.i === "string" ? data.i : normalizeUsername(data.t);
    // Dashboard-managed accounts: reject sessions of deactivated, deleted or
    // reset accounts.
    let name: string = data.t;
    let promoted = false;
    if (typeof data.a === "string") {
      if (typeof data.v !== "number" || !teacherSessionValid(data.a, data.v)) return null;
      const account = findTeacherById(data.a);
      // Use the current display name in case an admin renamed the account.
      name = account?.displayName ?? name;
      // Admin privileges come from the account itself, so a promotion or a
      // revocation takes effect on the very next request.
      promoted = account?.isAdmin === true;
    } else if (data.r !== "admin" && findTeacherByUsername(id)) {
      // A legacy cookie must not stand in for a managed account.
      return null;
    }
    const superAdmin = data.r === "admin" || (data.r === undefined && id === adminName());
    // A Super Admin session is only valid for the configured admin login.
    if (superAdmin && id !== adminName()) return null;
    const role: Role = superAdmin ? "superadmin" : promoted ? "admin" : "teacher";
    return { name, id, role };
  } catch {
    return null;
  }
}

export function getTeacher(request: NextRequest): string | null {
  return getSession(request)?.name ?? null;
}

/** Signed in as an Admin or the Super Admin (Admin Dashboard access). */
export function isAdminRequest(request: NextRequest): boolean {
  return permissionsFor(getSession(request)?.role).adminDashboard;
}

export function isSuperAdminRequest(request: NextRequest): boolean {
  return getSession(request)?.role === "superadmin";
}

/** 403 unless the request comes from an Admin or the Super Admin. */
export function requireAdmin(request: NextRequest): NextResponse | null {
  return isAdminRequest(request)
    ? null
    : NextResponse.json({ error: "Admin access required." }, { status: 403 });
}

/**
 * 403 unless the request comes from the Super Admin. Guards faculty account
 * management, role changes and the chatbot knowledge base.
 */
export function requireSuperAdmin(request: NextRequest): NextResponse | null {
  return isSuperAdminRequest(request)
    ? null
    : NextResponse.json({ error: "Only the Super Admin can do this." }, { status: 403 });
}

export function getProfessorIdentity(
  request: NextRequest,
): { name: string; id: string } | null {
  const session = getSession(request);
  return session ? { name: session.name, id: session.id } : null;
}

const MAX_FAILS = 5;
const LOCK_MS = 10 * 60 * 1000;

export function loginLocked(ip: string): boolean {
  const rec = (globalStore.atlasLoginFails ??= new Map()).get(ip);
  return !!rec && rec.count >= MAX_FAILS && rec.until > Date.now();
}

export function recordLogin(ip: string, success: boolean): void {
  const map = (globalStore.atlasLoginFails ??= new Map());
  if (success) return void map.delete(ip);
  const rec = map.get(ip);
  const fresh = !rec || rec.until < Date.now();
  map.set(ip, {
    count: fresh ? 1 : rec.count + 1,
    until: Date.now() + LOCK_MS,
  });
}
