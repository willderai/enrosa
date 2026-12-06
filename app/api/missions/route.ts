// Missions API: GET lists the workspace's recent missions; POST creates one idempotently, collects its
// service fee (or answers with the payment challenge) and starts research.
import { presentMission } from "@/src/server/presentation";
import { requireAuth } from "@/src/server/auth";
import { dispatchMission } from "@/src/server/dispatch";
import { handle } from "@/src/server/errors";
import { createMission } from "@/src/server/missions";
import { missionSchema } from "@/src/server/schema";
import { gateMissionServicePayment } from "@/src/server/service-payment-gate";
import { payMissionServiceFeeForTest } from "@/src/server/service-test-payment";
import { listRecords } from "@/src/server/store";

export const runtime = "nodejs";
export const maxDuration = 60;
/** Lists up to 20 recent missions, newest first, with `mission` set to the latest one or null. */
export async function GET(request: Request) {
  return handle(async () => {
    const principal = requireAuth(request);
    const missions = (await listRecords(principal.workspace_id))
      .map(x => presentMission(x.view, new URL(request.url).origin));
    return Response.json({ mission: missions[0] || null, missions }, { headers: { "cache-control": "no-store" } });
  });
}
/**
 * Creates a mission once per Idempotency-Key (202 when new, 200 on replay). A new fixture mission runs at once;
 * a live one must pay the service fee (the sandbox payer with x-test-payment: authorized) before dispatch.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const principal = requireAuth(request);
    const paymentRequest = request.clone();
    const parsed = missionSchema.parse(await request.json());
    const { mode = process.env.APP_FIXTURE_MODE === "true" ? "fixture" : "live", ...input } = parsed;
    const result = await createMission(input, principal, request.headers.get("Idempotency-Key") || "", mode);
    const origin = new URL(request.url).origin;
    if (mode === "fixture") {
      const view = result.created
        ? await dispatchMission(result.record.id, principal.workspace_id, origin)
        : result.record.view;
      return Response.json(presentMission(view, origin),
        { status: result.created ? 202 : 200, headers: { "cache-control": "no-store" } });
    }

    const payment = request.headers.get("x-test-payment") === "authorized"
      ? await payMissionServiceFeeForTest(paymentRequest, result.record.id, principal.workspace_id, origin)
      : await gateMissionServicePayment(paymentRequest, result.record.id, principal.workspace_id, origin);
    if (payment.kind === "challenge") return payment.response;
    if (payment.kind === "blocked" || payment.kind === "failed") {
      const presented = presentMission(payment.record.view, origin);
      return Response.json({
        error: { code: payment.code, message: payment.message },
        mission: presented,
      }, {
        status: payment.status,
        headers: {
          "cache-control": "no-store",
          "x-mission-id": payment.record.id,
          "x-result-url": presented.result_url!,
          "x-dashboard-url": presented.dashboard_url!,
        },
      });
    }
    const view = await dispatchMission(payment.record.id, principal.workspace_id, origin);
    const response = Response.json(presentMission(view, origin), {
      status: result.created ? 202 : 200,
      headers: { "cache-control": "no-store" },
    });
    return payment.withReceipt(response);
  });
}
