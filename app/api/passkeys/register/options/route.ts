// Passkey enrolment, step 1: issues WebAuthn creation options for the signed-in manager.
import { requireAuth } from "@/src/server/auth";
import { handle } from "@/src/server/errors";
import { assertPasskeyRequestOrigin, registrationOptions } from "@/src/server/passkeys";
import { z } from "zod";
export const runtime="nodejs";
/** Takes an empty JSON object and returns a challenge id with the creation options, uncached. */
export async function POST(request:Request){
  return handle(async()=>{
    assertPasskeyRequestOrigin(request);
    const principal=requireAuth(request,"manager");
    z.object({}).strict().parse(await request.json());
    return Response.json(await registrationOptions(principal),{headers:{"cache-control":"no-store"}});
  });
}
