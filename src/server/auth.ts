// Request authentication: manager and agent bearer tokens, the signed manager session cookie,
// and the same-origin check for cookie-authenticated writes.
import { createHmac, timingSafeEqual } from "node:crypto";
import { AppError } from "./errors";

/** The authenticated caller: the manager or the agent, always in the single default workspace. */
export interface Principal { id: string; workspace_id: string; role: "manager" | "agent" }
const workspace = "default";
const cookieName = "app_session";
const equal = (a: string, b: string) =>
  a.length > 0 && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const MIN_TOKEN_LENGTH = 32;
const PLACEHOLDER = "replace-with";

/**
 * Returns why the configured tokens are unsafe, or null. Each token that is set must be at least
 * 32 characters, must not keep the .env.example placeholder text, and the two must differ.
 */
export function tokenConfigProblem(): string | null {
  const manager = process.env.APP_MANAGER_TOKEN;
  const agent = process.env.APP_AGENT_TOKEN;
  for (const [name, value] of [["APP_MANAGER_TOKEN", manager], ["APP_AGENT_TOKEN", agent]] as const) {
    if (!value) continue;
    if (value.length < MIN_TOKEN_LENGTH)
      return `${name} must be at least ${MIN_TOKEN_LENGTH} characters. Generate one with: openssl rand -hex 32`;
    if (value.toLowerCase().includes(PLACEHOLDER))
      return `${name} still has the .env.example placeholder. Generate one with: openssl rand -hex 32`;
  }
  if (manager && agent && manager === agent)
    return "APP_MANAGER_TOKEN and APP_AGENT_TOKEN must be different values.";
  return null;
}

const loginWindowMs = 60_000;
const loginLimit = 10;
let loginAttempts: number[] = [];

/** In-memory login attempt limit: 10 per minute per process. Throws 429 when exceeded. */
function checkLoginRate(now = Date.now()): void {
  loginAttempts = loginAttempts.filter(t => now - t < loginWindowMs);
  if (loginAttempts.length >= loginLimit)
    throw new AppError(429, "too_many_attempts", "Too many sign-in attempts. Wait a minute and try again.");
  loginAttempts.push(now);
}

/** Clears the login attempt counter (tests). */
export function resetLoginRateLimit(): void { loginAttempts = []; }

function cookiePrincipal(request: Request): Principal | null {
  const token = request.headers.get("cookie")
    ?.split(";")
    .map(x => x.trim())
    .find(x => x.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1);
  const key = process.env.APP_MANAGER_TOKEN;
  if (!token || !key || tokenConfigProblem()) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload
      || !signature
      || extra !== undefined
      || !equal(signature, createHmac("sha256", key).update(payload).digest("base64url"))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!Number.isSafeInteger(data.expires) || data.expires <= Date.now() || data.role !== "manager") return null;
    return { id: "demo-manager", workspace_id: workspace, role: "manager" };
  } catch { return null; }
}

/**
 * Resolves the caller from a manager or agent bearer token or, only when no Authorization header is
 * sent, from an unexpired signed manager cookie. Returns null when nothing valid is presented.
 */
export function authenticate(request: Request): Principal | null {
  if (tokenConfigProblem()) return null;
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (token && process.env.APP_MANAGER_TOKEN && equal(token, process.env.APP_MANAGER_TOKEN))
    return { id: "demo-manager", workspace_id: workspace, role: "manager" };
  if (token && process.env.APP_AGENT_TOKEN && equal(token, process.env.APP_AGENT_TOKEN))
    return { id: "demo-agent", workspace_id: workspace, role: "agent" };
  // An explicit invalid credential must never fall back to a manager cookie.
  // Otherwise a forged Authorization header could bypass the cookie-origin gate.
  return authorization !== null ? null : cookiePrincipal(request);
}

/**
 * Returns the caller or throws 401; throws 403 when the manager role is required but missing, or when a
 * cookie-authenticated write (not GET/HEAD) comes from another origin.
 */
export function requireAuth(request: Request, role?: "manager"): Principal {
  const principal = authenticate(request);
  if (!principal)
    throw new AppError(401, "unauthorized",
      "Sign in with your manager access token or send an agent bearer credential.");
  if (role && principal.role !== role)
    throw new AppError(403, "manager_required", "A manager must approve this action.");
  if (!["GET", "HEAD"].includes(request.method) && !request.headers.has("authorization")) {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin)
      throw new AppError(403, "invalid_origin", "This action must come from the mission board.");
  }
  return principal;
}

/** Checks the manager token and same origin, then returns a Set-Cookie value for a 12-hour signed session. */
export function login(request: Request, token: string): string {
  if (!process.env.APP_MANAGER_TOKEN)
    throw new AppError(503, "auth_not_configured", "Set APP_MANAGER_TOKEN before signing in.");
  const problem = tokenConfigProblem();
  if (problem) throw new AppError(503, "auth_not_configured", problem);
  checkLoginRate();
  if (!equal(token, process.env.APP_MANAGER_TOKEN))
    throw new AppError(401, "unauthorized", "The access token is not valid.");
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    throw new AppError(403, "invalid_origin", "Sign in from the mission board.");
  const payload = Buffer.from(JSON.stringify({ role: "manager", expires: Date.now() + 12 * 60 * 60 * 1000 }))
    .toString("base64url");
  const signature = createHmac("sha256", process.env.APP_MANAGER_TOKEN).update(payload).digest("base64url");
  return `${cookieName}=${payload}.${signature}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${
    new URL(request.url).protocol === "https:" ? "; Secure" : ""}`;
}

/** Set-Cookie value that clears the manager session. */
export const logoutCookie = `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
