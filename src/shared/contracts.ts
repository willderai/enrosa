// Shared mission contracts: the shapes the server returns and the UI, CLI, MCP tools and agent read.
// Money is always integer minor units (US cents).
/** A work lane, each handled by its own browser worker. */
export type Lane = "amazon" | "fiverr" | "event_tickets" | "food";
/** Lifecycle of one lane's task, from queued research to a confirmed commitment or a human handoff. */
export type TaskStatus = "queued" | "researching" | "options_ready" | "prepared" | "awaiting_approval" | "executing"
  | "confirmed" | "needs_human" | "failed";
/** Overall mission status derived from its tasks. */
export type MissionStatus = "queued" | "running" | "awaiting_approval" | "completed" | "needs_attention" | "failed";
/** Provenance label on evidence and missions: live sites, provider test mode, fixture data or replay. */
export type EvidenceMode = "live" | "test" | "fixture" | "replay";

/** One recorded observation backing a task, with its source URL and time. */
export interface Evidence {
  id: string; task_id: string; source_url: string; observed_at: string;
  title: string; detail: string; mode: EvidenceMode;
  artifact_url?: string; confirmation_ref?: string;
  /** Set only by an adapter after observing the corresponding provider page. */
  kind?: "observation" | "checkout_preview" | "merchant_confirmation" | "merchant_receipt";
  proposal_id?: string; revision?: number;
}
/** A researched choice a worker found for a task; `recommended` marks the suggested one. */
export interface Option {
  id: string; title: string; description: string; source_url: string; merchant: string;
  amount_minor: number; currency: "USD"; quantity: number; delivery_date?: string;
  available?: boolean; recommended: boolean; reason: string; evidence_ids: string[];
}
/** The exact action offered for approval: one option with its itemised total, recipient and expiry. */
export interface Proposal {
  id: string; revision: number; task_id: string; option_id: string;
  merchant: string; title: string; source_url: string; quantity: number;
  recipient_ref: string; deadline: string; subtotal_minor: number; tax_minor: number;
  shipping_minor: number; fees_minor: number; total_minor: number;
  currency: "USD"; expires_at: string;
  /** Only the specialized zero-dollar registration path uses these fields. */
  action_type?: "free_registration";
  action_hash?: string;
}
/** The manager's decision on one proposal revision. */
export interface Approval {
  id: string; proposal_id: string; revision: number;
  state: "pending" | "approved" | "rejected" | "stale";
  approved_at?: string; link_state?: string; link_approval_url?: string;
}
/** Read-time links for a task: board review, provider preview, confirmation and receipt. */
export interface TaskLinks {
  review_url: string;
  preview_url: string | null;
  preview_kind: "provider_page" | "checkout_preview" | "unavailable";
  confirmation_url: string | null;
  receipt_url: string | null;
  receipt_state: "not_ready" | "available" | "not_captured" | "example";
}
/** One lane's work inside a mission: status, options, proposal, approval and evidence. */
export interface Task {
  id: string; lane: Lane; title: string; status: TaskStatus; progress: string;
  options: Option[]; proposal?: Proposal; approval?: Approval; evidence: Evidence[];
  blocker?: string; confirmation_ref?: string; started_at?: string; completed_at?: string;
  links?: TaskLinks;
}
/** Budget accounting: the limit, open proposals, and reserved, committed and uncertain holds. */
export interface Budget {
  limit_minor: number; proposed_minor: number; reserved_minor: number;
  committed_minor: number; uncertain_minor: number; available_minor: number;
}
/** Status of the per-mission service fee that unlocks live research. */
export interface ServicePayment {
  status: "not_configured" | "payment_required" | "pending" | "paid" | "waived_fixture";
  amount_minor: number; currency: "USD"; mode: "test" | "live" | "fixture";
  reference?: string; checkout_url?: string;
}
/** One entry in the mission's activity log. */
export interface Activity {
  id: string; at: string; lane?: Lane;
  kind: "info" | "decision" | "approval" | "warning" | "success"; text: string;
}
/** What a mission asks for: objective, budget, deadline, headcount and per-lane requirements. */
export interface MissionInput {
  objective: string; currency: "USD"; purchase_budget_minor: number;
  deadline: string; headcount: number;
  requirements: {
    amazon?: { category: string; delivery_ref: string };
    fiverr?: { category: string; brief: string; due_date: string };
    event_tickets?: { event_url: string; date: string; quantity: number; attendee_ref: string };
    food?: { query: string; fulfillment: "pickup" | "delivery"; location: string; quantity: number };
  };
}
/** The public view of a mission returned by every API, tool and CLI command. */
export interface MissionView {
  mission_id: string; revision: number; status: MissionStatus; objective: string;
  deadline: string; headcount: number; created_at: string; updated_at: string;
  mode: EvidenceMode; budget: Budget; service_payment: ServicePayment;
  tasks: Task[]; evidence: Evidence[]; blockers: string[]; next_actions: string[];
  activity: Activity[];
  dashboard_url?: string; result_url?: string;
}
/** Whether one external service the app depends on is configured, with a short detail. */
export interface RuntimeReadiness { service: string; ready: boolean; detail: string }
