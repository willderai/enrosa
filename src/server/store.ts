// Mission persistence: a locked local JSON file (default, never on Vercel) or the Supabase app_missions
// table, plus the per-lane browser leases that keep one browser per account lane.
import { createClient } from "@supabase/supabase-js";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { AppError } from "./errors";
import type { MissionRecord } from "./model";

const filePath = () => process.env.APP_STATE_PATH || join(process.cwd(), ".data", "missions.json");
/** "supabase" when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set, otherwise "local". */
export const storageMode = () =>
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? "supabase" as const : "local" as const;
const supabase = () => createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false } });
type LocalState = { missions: MissionRecord[]; leases?: Record<string, { owner: string; expires_at: number }> };

async function localTransaction<T>(fn: (state: LocalState) => T, write = false): Promise<T> {
  if (process.env.VERCEL)
    throw new AppError(503, "storage_not_configured",
      "Connect Supabase (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY) before using hosted missions. "
        + "Local development storage is disabled on Vercel.");
  const path = filePath();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  let lock;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      lock = await open(`${path}.lock`, "wx", 0o600);
      break;
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }
  if (!lock) throw new AppError(503, "storage_busy", "Storage is busy. Retry with the same request key.");
  try {
    let state: LocalState = { missions: [] };
    // Runtime-only local fallback; never trace private development state into a deployment.
    try { state = JSON.parse(await readFile(/*turbopackIgnore: true*/ path, "utf8")); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    const result = fn(state);
    if (write) {
      const tmp = `${path}.${process.pid}.tmp`;
      const file = await open(tmp, "w", 0o600);
      try {
        await file.writeFile(JSON.stringify(state));
        await file.sync();
      } finally { await file.close(); }
      await rename(tmp, path);
    }
    return structuredClone(result);
  } finally {
    await lock.close();
    await unlink(`${path}.lock`);
  }
}

/** 404 messages that name the CLI command listing valid ids. */
export const MISSION_NOT_FOUND =
  "Mission not found. Check the mission id; `npm run cli -- list` shows recent missions.";
export const TASK_NOT_FOUND =
  "Task not found. Check the task id; `npm run cli -- status <mission-id>` lists its tasks.";

function dbError(message: string): never {
  // Detail stays in the server log; callers get a generic message and a short code.
  console.error(`[storage] Supabase operation failed: ${message}`);
  throw new AppError(503, "storage_unavailable",
    "Storage is unavailable (code E_STORAGE). Check the server log, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, "
    + "and that supabase/migrations/*.sql are applied.");
}

/**
 * Saves a new mission once per workspace and idempotency key. A repeat of the same request returns the stored
 * record with created false; the same key with different input throws 409 idempotency_conflict.
 */
export async function createRecord(record: MissionRecord): Promise<{ record: MissionRecord; created: boolean }> {
  if (storageMode() === "local") return localTransaction(state => {
    const found = state.missions.find(x =>
      x.workspace_id === record.workspace_id && x.idempotency_key === record.idempotency_key);
    if (found) {
      if (found.request_hash !== record.request_hash)
        throw new AppError(409, "idempotency_conflict", "This request key belongs to different mission input.");
      return { record: found, created: false };
    }
    state.missions.push(record);
    return { record, created: true };
  }, true);
  const db = supabase();
  const inserted = await db.from("app_missions").insert({
    id: record.id, workspace_id: record.workspace_id, idempotency_key: record.idempotency_key,
    request_hash: record.request_hash, version: record.version, payload: record }).select("payload").maybeSingle();
  if (!inserted.error) return { record: inserted.data!.payload as MissionRecord, created: true };
  if (inserted.error.code !== "23505") dbError(inserted.error.message);
  const existing = await db.from("app_missions").select("payload")
    .eq("workspace_id", record.workspace_id).eq("idempotency_key", record.idempotency_key).single();
  if (existing.error) dbError(existing.error.message);
  const found = existing.data.payload as MissionRecord;
  if (found.request_hash !== record.request_hash)
    throw new AppError(409, "idempotency_conflict", "This request key belongs to different mission input.");
  return { record: found, created: false };
}

/** Loads one mission in the workspace, or throws 404 mission_not_found. */
export async function getRecord(id: string, workspace: string): Promise<MissionRecord> {
  let record: MissionRecord | undefined;
  if (storageMode() === "local")
    record = await localTransaction(state => state.missions.find(x => x.id === id && x.workspace_id === workspace));
  else {
    const result = await supabase().from("app_missions").select("payload")
      .eq("id", id).eq("workspace_id", workspace).maybeSingle();
    if (result.error) dbError(result.error.message);
    record = result.data?.payload as MissionRecord | undefined;
  }
  if (!record) throw new AppError(404, "mission_not_found", MISSION_NOT_FOUND);
  return record;
}

/** The workspace's 20 most recently created missions, newest first. */
export async function listRecords(workspace: string): Promise<MissionRecord[]> {
  if (storageMode() === "local") return localTransaction(state => state.missions
    .filter(x => x.workspace_id === workspace)
    .sort((a, b) => b.view.created_at.localeCompare(a.view.created_at))
    .slice(0, 20));
  const result = await supabase().from("app_missions").select("payload")
    .eq("workspace_id", workspace).order("created_at", { ascending: false }).limit(20);
  if (result.error) dbError(result.error.message);
  return result.data.map(x => x.payload as MissionRecord);
}

/** Loads the mission that owns a task id (`<mission id>:<suffix>`) in the workspace, or throws 404. */
export async function findTask(taskId: string, workspace: string): Promise<MissionRecord> {
  // Task IDs carry their owning mission ID; still enforce workspace in the fetch.
  const separator = taskId.lastIndexOf(":");
  if (separator < 1) throw new AppError(404, "task_not_found", TASK_NOT_FOUND);
  const record = await getRecord(taskId.slice(0, separator), workspace);
  if (!record.view.tasks.some(x => x.id === taskId)) throw new AppError(404, "task_not_found", TASK_NOT_FOUND);
  return record;
}

/**
 * Applies `mutate`, bumps the version and saves: under the file lock locally, or as a version compare-and-swap
 * on Supabase retried up to 12 times before 409 concurrent_update.
 * Mutators must be synchronous and side-effect free: a CAS conflict may rerun them.
 */
export async function mutateRecord(id: string, workspace: string,
    mutate: (record: MissionRecord) => void): Promise<MissionRecord> {
  if (storageMode() === "local") return localTransaction(state => {
    const record = state.missions.find(x => x.id === id && x.workspace_id === workspace);
    if (!record) throw new AppError(404, "mission_not_found", MISSION_NOT_FOUND);
    mutate(record);
    record.version++;
    record.view.updated_at = new Date().toISOString();
    return record;
  }, true);
  for (let attempt = 0; attempt < 12; attempt++) {
    const record = await getRecord(id, workspace);
    const version = record.version;
    mutate(record);
    record.version++;
    record.view.updated_at = new Date().toISOString();
    const result = await supabase().from("app_missions")
      .update({ payload: record, version: record.version, updated_at: record.view.updated_at })
      .eq("id", id).eq("workspace_id", workspace).eq("version", version)
      .select("payload").maybeSingle();
    if (result.error) dbError(result.error.message);
    if (result.data) return result.data.payload as MissionRecord;
  }
  throw new AppError(409, "concurrent_update", "The mission changed while saving. Reload and try again.");
}

/**
 * Takes the workspace's browser lease for a lane unless another owner holds an unexpired one (local leases
 * last 3 minutes; Supabase uses the app_acquire_lane function). Returns whether `owner` holds it.
 */
export async function acquireLane(workspace: string, lane: string, owner: string): Promise<boolean> {
  if (storageMode() === "local") return localTransaction(state => {
    state.leases ||= {};
    const key = `${workspace}:${lane}`, lease = state.leases[key];
    if (lease && lease.expires_at > Date.now() && lease.owner !== owner) return false;
    state.leases[key] = { owner, expires_at: Date.now() + 180000 };
    return true;
  }, true);
  const result = await supabase().rpc("app_acquire_lane", { p_workspace: workspace, p_lane: lane, p_owner: owner });
  if (result.error) dbError(result.error.message);
  return result.data === true;
}

/** Releases the lane lease, but only if `owner` still holds it. */
export async function releaseLane(workspace: string, lane: string, owner: string): Promise<void> {
  if (storageMode() === "local") {
    await localTransaction(state => {
      const key = `${workspace}:${lane}`;
      if (state.leases?.[key]?.owner === owner) delete state.leases[key];
    }, true);
    return;
  }
  const result = await supabase().from("app_browser_leases").delete()
    .eq("workspace_id", workspace).eq("lane", lane).eq("owner", owner);
  if (result.error) dbError(result.error.message);
}
