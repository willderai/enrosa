// Shared types for the browser workers: research and approved-run inputs and results, progress events,
// and the blocker codes a worker reports when it stops short.

import type { Evidence, Lane, MissionInput, Option, Proposal } from "../shared/contracts";
import type { ComponentSnapshot } from "./components";

/** Machine-readable reason a worker stopped before producing a result. */
export type BrowserBlockerCode = "configuration" | "provider_auth" | "provider_capacity" | "provider_credit"
  | "profile_busy" | "profile_conflict" | "provider_error" | "timeout" | "cancelled" | "login_required" | "challenge"
  | "no_options" | "missing_event" | "unsupported_url" | "approval_invalid" | "merchant_changed"
  | "checkout_handoff";
/** One progress message a worker reports while it runs. */
export interface BrowserProgress { task_id: string; lane: Lane; at: string; message: string }
/** What a worker needs to research one task; timeout, cancellation and progress callback are optional. */
export interface ResearchTaskInput {
  task_id: string;
  lane: Lane;
  requirements: NonNullable<MissionInput["requirements"][Lane]>;
  deadline: string;
  budget_minor: number;
  attempt_key: string;
  /** Private server-side connection reference, never a caller-supplied URL. */
  connection_ref?: string;
  timeout_ms?: number;
  signal?: AbortSignal;
  onProgress?: (event: BrowserProgress) => void | Promise<void>;
}
/** Options and evidence a research run found, or the blocker that stopped it, plus browser cleanup state. */
export interface ResearchTaskResult {
  /** Read-only diagnostic metadata; snapshot tokens are valid only in their owning live page. */
  inspection?: ComponentSnapshot;
  options: Option[];
  evidence: Evidence[];
  blocker?: string;
  blocker_code?: BrowserBlockerCode;
  progress: string;
  elapsed_ms: number;
  cleanup: "confirmed" | "not_started" | "unconfirmed";
}
/** A research input plus the approved proposal and the authorization that must match it. */
export interface ExecuteApprovedTaskInput extends ResearchTaskInput {
  proposal: Proposal;
  authorization: {
    proposal_id: string; revision: number; approved: boolean;
    reservation_id: string; link_status: string; attempt_key: string;
  };
}
/** Outcome of an approved run; uncertain means a submission may have happened and must be reconciled. */
export interface ExecuteApprovedTaskResult {
  status: "confirmed" | "needs_human" | "failed";
  evidence: Evidence[];
  confirmation_ref?: string;
  blocker?: string;
  blocker_code?: BrowserBlockerCode;
  uncertain?: boolean;
}
/** One option a worker saw on a merchant page, with its price as shown and parsed to minor units. */
export interface ObservedCandidate {
  title: string; source_url: string; price_text: string; amount_minor: number;
  description: string; quantity: number; available?: boolean; delivery_date?: string;
}
