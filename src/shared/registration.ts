// Contracts for the zero-dollar Luma event registration path between the server and its browser worker.
import type { Evidence } from "./contracts";

/** The only event the free registration path may register for. No general merchant mutation permission is granted. */
export const FREE_REGISTRATION_EVENT_URL = "https://luma.com/example-free-event";

/** What the worker observed on the event page: one $0 ticket that needs no host approval. */
export interface FreeRegistrationSnapshot {
  provider: "luma";
  source_url: string;
  event_api_id: string;
  ticket_type_api_id: string;
  event_title: string;
  event_start_at: string;
  ticket_name: string;
  quantity: 1;
  total_minor: 0;
  currency: "USD";
  requires_approval: false;
  observed_at: string;
}

/** The person to register. */
export interface RegistrationAttendee { name: string; email: string }

/** Asks the worker to observe the event and ticket before the manager approves. */
export interface PrepareRegistrationInput {
  task_id: string;
  source_url: string;
  attempt_key: string;
  expected_event_date: string;
  signal?: AbortSignal;
}

/** The observed snapshot or a blocker, the evidence, and the browser cleanup outcome. */
export interface PrepareRegistrationResult {
  snapshot?: FreeRegistrationSnapshot;
  evidence: Evidence[];
  blocker?: string;
  cleanup: "confirmed" | "not_started" | "unconfirmed";
}

/** Asks the worker to register, bound to the approved proposal, reservation, attempt and action hash. */
export interface ExecuteRegistrationInput extends PrepareRegistrationInput {
  snapshot: FreeRegistrationSnapshot;
  attendee: RegistrationAttendee;
  authorization: {
    approved: boolean;
    proposal_id: string;
    revision: number;
    reservation_id: string;
    attempt_key: string;
    action_hash: string;
    expires_at: string;
  };
}

/** Confirmed with a reference, or needs_human; `uncertain` means the registration may have been submitted. */
export interface ExecuteRegistrationResult {
  status: "confirmed" | "needs_human";
  evidence: Evidence[];
  confirmation_ref?: string;
  blocker?: string;
  uncertain: boolean;
  cleanup: "confirmed" | "not_started" | "unconfirmed";
}
