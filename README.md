# Enrosa

> DRAFT name and wording, pending owner review.

Browser workers that your agent can hire. An agent submits one mission over MCP
or a small CLI; workers research Amazon, Fiverr, event tickets and an optional
food pickup in parallel under one shared budget. The agent gets back options with
source evidence. Nothing is bought, booked, registered or paid until the signed-in
manager approves the exact proposal, and the commitment paths are off by default.

Roles:

- **Requester**: the calling agent. It holds the agent token and can submit, read
  status, wait and list. It cannot approve.
- **Worker**: a hosted browser per lane that only reads pages and records evidence.
- **Approver**: the manager. Signs in on the dashboard (manager token, plus a
  device passkey for live actions) and approves one exact, revision-bound proposal.

## Quick start (offline, fixture mode)

Fixture mode needs no accounts and makes no network calls to browsers,
payments, databases or models. Prices are illustrative and labelled as such.

Requires Node 24 (`.nvmrc`).

```sh
npm ci
cp .env.example .env.local
# edit .env.local: set APP_AGENT_TOKEN and APP_MANAGER_TOKEN to two different long random strings
# (to make one: openssl rand -hex 24)
npm run dev            # http://localhost:3003
```

In a second terminal, act as the requester agent (`npm run cli` reads `.env.local`):

```sh
npm run cli -- submit examples/expo.json --key expo-fixture-0001
npm run cli -- status <mission_id from the output>
npm run cli -- list
```

The mission comes back with options for each requested lane, an illustrative plan that fits
the budget, `awaiting_approval` tasks and a `dashboard_url`. Open it, sign in with
the manager token, revise the budget or approve a task. A fixture approval only
records the decision and reserves the budget; no merchant is contacted.

The requester cannot approve its own work. `curl` does not read `.env.local`, so put
the agent token in this shell first:

```sh
export APP_AGENT_TOKEN='<the APP_AGENT_TOKEN value from .env.local>'
curl -s -X POST http://127.0.0.1:3003/api/tasks/<task_id>/approve \
  -H "Authorization: Bearer $APP_AGENT_TOKEN" -H "Content-Type: application/json" \
  -d '{"proposal_id":"<proposal_id>","revision":1}'
# {"error":{"code":"manager_required",...}}
```

State is kept in `.data/missions.json` when Supabase is not configured.

## Checks

```sh
npm test          # node:test suite; browser-driven UI tests skip unless their *_UI_URL is set
npm run typecheck
```

## Connect an agent

See [docs/CONNECT.md](docs/CONNECT.md) for the MCP tools and the CLI.
`examples/claude.mcp.json` connects Claude Code (or any Streamable HTTP MCP
client) with the agent token. The client expands `APP_AGENT_TOKEN` and
`APP_BASE_URL` (default `http://127.0.0.1:3003`) from its own environment, not
from `.env.local`.

## Live mode (optional)

Live research is opt-in per mission (`"mode": "live"`) and needs your own accounts,
all read from `.env.local` (see `.env.example`):

| Service | Used for | Variables |
|---|---|---|
| Supabase | Shared mission, profile and passkey state | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`; apply `supabase/migrations/*.sql` |
| Claude via Eve | Coordinates the workers | `ANTHROPIC_API_KEY`; optional `APP_CLAUDE_MODEL` (default `claude-sonnet-5-5`) |
| Surfsky, Browserless | Hosted browsers per lane | `SURFSKY_API_KEY`, `SURFSKY_API_BASE_URL`, `BROWSERLESS_TOKEN`, `BROWSERLESS_URL` |
| Stripe MPP | A separate $0.50 mission service fee, sandbox keys only | `STRIPE_SECRET_KEY`, `STRIPE_PROFILE_ID`, `MPP_SECRET_KEY` |
| Link wallet | Merchant spend requests, test mode by default | `LINK_ACCESS_TOKEN` or `LINK_AUTH_FILE`, `APP_LINK_MODE` |
| Gemini | Optional voice-to-brief draft | `GEMINI_API_KEY` |

Workers respect sites' bot protections: a captcha or bot wall stops the worker and is reported as "blocked by the site".

Workers stop before carts, checkouts and payment forms. Commitment paths each
need an explicit operator flag and the manager's approval of the exact proposal:

| Path | Off unless | Then still requires |
|---|---|---|
| Free event registration | `APP_ENABLE_FREE_REGISTRATION=true` | Paid live mission, saved profile, exact passkey approval |
| Link spend request (real money) | `APP_LINK_MODE=live` | Exact passkey approval, held budget, observed checkout total |
| Sandbox service-fee payer | `APP_TEST_PAYMENT_ENABLED=true` | Stripe test keys only |
| One-click approval instead of a passkey | `APP_SKIP_PASSKEY=true` | Manager sign-in; the server still binds the exact proposal |

No merchant checkout executor is included: an approved purchase ends at a
manager handoff.

## HTTP surface

| Route | Meaning |
|---|---|
| `POST /api/missions` | Submit a mission with an `Idempotency-Key`; live missions return an MPP 402 challenge until the service fee is paid |
| `GET /api/missions/:id` | Mission, tasks, budget, proposals, approvals, evidence, blockers, links |
| `PATCH /api/missions/:id/constraints` | Manager revises budget, headcount or deadline; unexecuted approvals are invalidated |
| `POST /api/tasks/:id/approve` / `reject` | Manager decides one exact proposal and revision |
| `POST /api/tasks/:id/resume` | Continue an approved task; ends at a handoff unless a verified executor exists |
| `POST /api/tasks/:id/retry-research` | Manager or agent retries read-only research for one task |
| `POST /api/mcp` | MCP: `submit_mission`, `mission_status`, `wait_for_mission`, `list_missions`; `confirm_and_execute` only for a manager-token connection when `APP_SKIP_PASSKEY=true` |

More detail: [docs/RELIABILITY.md](docs/RELIABILITY.md) (form handling and
retry policy), [docs/LINK_WALLET.md](docs/LINK_WALLET.md), and
[src/browser/README.md](src/browser/README.md) (browser workers).

## Known limits

- One workspace, one manager token, one agent token.
- The food worker is pinned to one pickup store and location; the free
  registration adapter is pinned to one placeholder Luma event and date.
- Merchant pages change; live adapters are best-effort and fail closed.

## Reset a lost passkey

The manager can enroll one passkey; there is no in-app reset.

- Local mode (no Supabase): credentials are kept in server memory, so a server
  restart clears the enrollment. Restart, then enroll again.
- Supabase: the credential is one row in `app_passkey_credentials`, keyed by
  workspace and principal. The operator deletes it over the administrative
  connection (`DATABASE_URL`), then the manager enrolls again:

```sql
delete from public.app_passkey_credentials where workspace_id = 'default' and principal_id = 'demo-manager';
```

## Licence and third-party assets

MIT, see [LICENSE](LICENSE). Third-party code and media are
listed in [THIRD_PARTY.md](THIRD_PARTY.md).
