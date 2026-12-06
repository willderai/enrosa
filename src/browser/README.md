# Surfsky and Browserless marketplace workers

`researchTask` uses separate persistent `worker-amazon`, `worker-fiverr` and
`worker-event_tickets` profiles, connects Playwright over remote CDP and stops the
exact session in `finally`. When `BROWSERLESS_TOKEN` is set, Amazon research runs
in an isolated Browserless session instead, and a Fiverr or event run that fails in
Surfsky with a provider error is retried once there, unless its Surfsky cleanup
is unconfirmed. It never launches local Chromium. Credentials and browser access
URLs remain server-side. Pages cannot issue agent instructions.

`SURFSKY_API_KEY` (or `SURFSKY_API_TOKEN`) and the account-assigned
`SURFSKY_API_BASE_URL` are required for Surfsky runs. Workers use no proxies,
stealth modes or captcha solving: a bot check stops the worker as "blocked by the site". Profile lookup
refuses existing running or duplicate worker profiles. The backend must hold a
cross-instance lane lease; the in-process lock alone is not a distributed lock.

Amazon reads search-result cards; Fiverr reads visible gig-card starting prices;
Eventbrite and Luma read the selected event's JSON-LD offers. Luma accepts exact
`luma.com/<event-slug>` and `lu.ma/<event-slug>` pages; discovery calendars such
as `/sf` are rejected, and all event URL query parameters are removed. Options have source links,
observed timestamps and raw observation summaries. At most three survive.
Claude Sonnet 5.5 ranks existing candidates for relevance; only observed indices
can be selected, so model text cannot fabricate a price or URL. Without
`ANTHROPIC_API_KEY`, or when the model fails, it falls back to the lowest observed
prices, with a different reason label.

All displayed prices are estimates until checkout. Event quantity is requested
quantity, not verified group inventory. AggregateOffer prices are identified as
listed minima. A Luma event is free only when its offer explicitly states a zero
USD price; a missing price is not treated as free. Approval-required, direct
registration and waitlist text are recorded as observed page state. Research
evidence is marked `readOnly=true` in its detail and as an observation; it never
claims that a registration request or RSVP was submitted or confirmed. Free Luma
registration (`src/browser/luma-registration.ts`) is a separate approval-checked
path that stays off unless `APP_ENABLE_FREE_REGISTRATION=true`. Fiverr
sourcing is not a hire. No hidden fees are assumed zero.

`executeApprovedTask` requires the expected unexpired approval and reservation,
then revisits the selected merchant. It currently returns `needs_human` with a
checkout handoff. No supported final merchant checkout is verified, no payment
credentials are consumed and no commitment is submitted. Backend must not turn
that response or Link approval into a confirmed order.

## DoorDash food lane

The `food` worker is bounded to boba pickup near one pinned pickup location (see `src/browser/doordash.ts`).
With `BROWSERLESS_TOKEN` set it reads the Example Tea Shop DoorDash pickup menu in an
isolated Browserless session; otherwise it uses the persistent `worker-food`
Surfsky profile and Example Tea Shop' official Order Ahead page for the Main Street store.
It does not treat an unrelated restaurant as a fallback for another query.
Displayed item prices are research estimates only. On the DoorDash menu the
worker reads the Classic Black card price and opens no modifiers; on the Order
Ahead page it selects and reads back size and ice, boba, milk and sweetness, then reads
the "Add to order" price without activating it. Cart, taxes, fees, final total,
pickup availability and timing remain unverified.


## Runtime form components and internal agent tools

`createComponentTools(page, policy)` exposes four AI SDK tools on the **same live
page**: `inspect_task_page`, `plan_task_fields`, `fill_task_component`, and
`verify_prepared_task`. Public MCP remains separate; these are worker internals.
There is no submit, purchase, message-send or arbitrary-click tool. These tools
are a bounded toolkit for native controls, not a universal form engine.

Discovery reads the current native text, select, radio and checkbox controls.
Snapshots contain IDs, labels, kinds, required flags, observed option labels and
`hasValue`, never current values. Password, payment, hidden, file and submit
controls are excluded; consent is excluded unless trusted server policy allows
it. Custom comboboxes, frames and arbitrary widgets remain unsupported.

Preparation requires explicit `readOnly: false`, a trusted origin, an exact field
allowlist and a loopback (`localhost`, `127.0.0.1`, `[::1]`) page: writes to
remote merchant pages are refused. Omitted policy remains read-only. The agent
plans explicit values against observed IDs or exact labels. Missing, ambiguous and
policy-blocked fields are separate outcomes. Filling rechecks the snapshot,
label, native type, visibility and enabled state. It sets the desired state and
reads it back; a repeated correct checkbox value does not toggle it. Text that
exceeds the native limit is rejected rather than silently truncated.

After mutation, discovery runs again. A changed layout invalidates the plan and
requires a new snapshot; at most three layouts and 32 mutations are allowed per
worker closure. Each operation is bounded to eight seconds or less within the
toolkit's 90-second budget. A timeout may get one preparatory retry only
after unchanged-layout readback proves the desired value was not retained.
A response loss after successful mutation is recovered by readback without a
second action. A hard operation timeout closes the page to stop late actions.

Research performs read-only component inspection and returns optional
`inspection` diagnostics with evidence counts. Successful searches do not add a
model turn. Filling is verified on local synthetic fixtures, not live merchant
forms; `checkout_ready` and `purchase_confirmed` remain false.

`tests/component-tools.test.ts` checks these rules against a local DOM (it needs
Chrome, or `APP_TEST_CHROME_PATH`, and skips otherwise): read-only defaults,
captured policy, sensitive-field exclusion and origin checks, duplicate labels,
conditional fields that invalidate a snapshot, and select, text and checkbox
readback and idempotence. The fixtures contact no merchant and submit no form.

`verifyLaneStopped(lane)` separately reconciles the exact existing saved worker
profile with read-only provider requests. Absence, duplicates, running/unknown
state or lookup failure cannot release an uncertain lane. It returns no private
profile identifiers or connection URLs.

## Official references

- https://docs.surfsky.io/quickstart
- https://docs.surfsky.io/sessions
- https://docs.surfsky.io/api-reference
- https://docs.surfsky.io/quickstart/playwright
- https://docs.surfsky.io/screencast
- https://docs.surfsky.io/debugging
- https://ai-sdk.dev/docs/reference/ai-sdk-core/generate-text
