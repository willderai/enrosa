// Readiness API: which external services are configured, plus the default mission mode and storage mode.
import { requireAuth } from "@/src/server/auth";
import { handle } from "@/src/server/errors";
import { storageMode } from "@/src/server/store";
import { servicePaymentReadiness } from "@/src/server/service-payments";
import { linkConfigured, linkTestMode } from "@/src/server/link-wallet";
import { browserlessConfigured, surfskyConfigured } from "@/src/browser";
import { claudeModelId } from "@/src/browser/rank";
import type { RuntimeReadiness } from "@/src/shared/contracts";

export const runtime = "nodejs";
/** Any authenticated caller; reports configuration only and makes no network calls to the services. */
export async function GET(request: Request) {
  return handle(async () => {
    requireAuth(request);
    const stripe = servicePaymentReadiness();
    const services: RuntimeReadiness[] = [
      { service: "Claude", ready: !!process.env.ANTHROPIC_API_KEY,
        detail: process.env.ANTHROPIC_API_KEY
          ? `API key configured; coordinator uses ${claudeModelId()}.`
          : "Add ANTHROPIC_API_KEY to enable planning." },
      { service: "Gemini voice", ready: !!process.env.GEMINI_API_KEY,
        detail: process.env.GEMINI_API_KEY
          ? "Key configured for short audio briefs. Voice produces an editable draft; it never submits or approves work."
          : "Add GEMINI_API_KEY to enable voice briefs. Typed briefs remain available." },
      { service: "Surfsky", ready: surfskyConfigured(),
        detail: surfskyConfigured()
          ? "Key configured. Each destination still needs an observed browser result."
          : "Add SURFSKY_API_KEY (or SURFSKY_API_TOKEN) and SURFSKY_API_BASE_URL to enable remote browsers." },
      { service: "Browserless", ready: browserlessConfigured(),
        detail: browserlessConfigured()
          ? "Hosted Browserless research is configured; exact checkout still requires manager review and approval."
          : "Add BROWSERLESS_TOKEN to enable the Amazon fallback browser." },
      { service: "Supabase", ready: storageMode() === "supabase",
        detail: storageMode() === "supabase"
          ? "Supabase persistence configured. Connection health is verified separately."
          : "Local development JSON storage. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for deployment." },
      { service: "Stripe MPP", ready: stripe.ready, detail: stripe.detail },
      { service: "Link Agent Wallet", ready: linkConfigured(),
        detail: linkConfigured()
          ? `Connection configured in ${linkTestMode() ? "test" : "live"} mode; wallet health is checked separately. Exact checkout and Link approval are required; merchant execution remains disabled.`
          : "Add LINK_ACCESS_TOKEN or LINK_AUTH_FILE to prepare exact merchant spend requests. "
            + "Merchant execution remains disabled." },
    ];
    return Response.json({
      services, mode: process.env.APP_FIXTURE_MODE === "true" ? "fixture" : "live", storage: storageMode() });
  });
}
