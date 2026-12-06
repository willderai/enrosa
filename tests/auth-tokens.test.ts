// Proves weak, placeholder or duplicate tokens are refused, login attempts are limited, and storage errors do not leak detail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { authenticate, login, resetLoginRateLimit, tokenConfigProblem } from "../src/server/auth";
import { AppError } from "../src/server/errors";
import { getRecord } from "../src/server/store";

const strongA = "a".repeat(16) + "b".repeat(16) + "c1";
const strongB = "d".repeat(16) + "e".repeat(16) + "f2";

function setEnv(t: { after: (fn: () => void) => void }, values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) {
    const previous = process.env[key];
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  resetLoginRateLimit();
  t.after(resetLoginRateLimit);
}
const bearer = (token: string) => new Request("https://app.test/api/missions", { headers: { authorization: `Bearer ${token}` } });

test("strong distinct tokens authenticate", t => {
  setEnv(t, { APP_MANAGER_TOKEN: strongA, APP_AGENT_TOKEN: strongB });
  assert.equal(tokenConfigProblem(), null);
  assert.equal(authenticate(bearer(strongA))?.role, "manager");
  assert.equal(authenticate(bearer(strongB))?.role, "agent");
});

test("a token under 32 characters is refused for every auth", t => {
  setEnv(t, { APP_MANAGER_TOKEN: strongA.slice(0, 31), APP_AGENT_TOKEN: strongB });
  assert.match(tokenConfigProblem() ?? "", /at least 32/);
  assert.equal(authenticate(bearer(strongA.slice(0, 31))), null);
  assert.equal(authenticate(bearer(strongB)), null);
  assert.throws(() => login(new Request("https://app.test/api/auth", { method: "POST" }), strongA.slice(0, 31)), /at least 32/);
  setEnv(t, { APP_MANAGER_TOKEN: strongA, APP_AGENT_TOKEN: "short-agent" });
  assert.equal(authenticate(bearer(strongA)), null);
});

test("a token with the .env.example placeholder text is refused", t => {
  const placeholder = "replace-with-a-different-output-of-openssl-rand-hex-32";
  setEnv(t, { APP_MANAGER_TOKEN: placeholder, APP_AGENT_TOKEN: strongB });
  assert.match(tokenConfigProblem() ?? "", /placeholder/);
  assert.equal(authenticate(bearer(placeholder)), null);
  setEnv(t, { APP_MANAGER_TOKEN: strongA, APP_AGENT_TOKEN: "REPLACE-WITH-" + strongB });
  assert.match(tokenConfigProblem() ?? "", /placeholder/);
  assert.equal(authenticate(bearer(strongA)), null);
});

test("equal agent and manager tokens are refused", t => {
  setEnv(t, { APP_MANAGER_TOKEN: strongA, APP_AGENT_TOKEN: strongA });
  assert.match(tokenConfigProblem() ?? "", /different/);
  assert.equal(authenticate(bearer(strongA)), null);
});

test("login is limited to 10 attempts per minute per process", t => {
  setEnv(t, { APP_MANAGER_TOKEN: strongA, APP_AGENT_TOKEN: strongB });
  const request = new Request("https://app.test/api/auth", { method: "POST" });
  for (let i = 0; i < 10; i++)
    assert.throws(() => login(request, "wrong-" + i), (e: unknown) => e instanceof AppError && e.status === 401);
  assert.throws(() => login(request, strongA), (e: unknown) => e instanceof AppError && e.status === 429);
  resetLoginRateLimit();
  assert.match(login(request, strongA), /^app_session=/);
});

test("storage errors return a generic message and code, with detail only in the server log", async t => {
  setEnv(t, { SUPABASE_URL: "https://synthetic.supabase.test", SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-role" });
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ message: "synthetic-table-app_missions-constraint-detail", code: "XX000" }, { status: 500 }));
  const logged: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => { logged.push(args.join(" ")); });
  await assert.rejects(getRecord("missing-id", "default"), (e: unknown) => {
    assert.ok(e instanceof AppError);
    assert.equal(e.status, 503);
    assert.equal(e.code, "storage_unavailable");
    assert.match(e.message, /E_STORAGE/);
    assert.doesNotMatch(e.message, /synthetic-table|constraint|app_missions/);
    return true;
  });
  assert.ok(logged.some(line => line.includes("synthetic-table-app_missions-constraint-detail")));
});
