// Manager session API: GET reports who is signed in, POST signs in with the manager token, DELETE signs out.
import { authenticate, login, logoutCookie } from "@/src/server/auth";
import { handle } from "@/src/server/errors";

export const runtime = "nodejs";
/** Reports whether the request is authenticated and as which role. */
export async function GET(request: Request) {
  const principal = authenticate(request);
  return Response.json({ authenticated: !!principal, role: principal?.role || null });
}
/** Exchanges the manager access token for a signed session cookie. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await request.json();
    const cookie = login(request, typeof body.token === "string" ? body.token : "");
    return Response.json({ authenticated: true, role: "manager" }, { headers: { "set-cookie": cookie } });
  });
}
/** Clears the manager session cookie. */
export async function DELETE() {
  return Response.json({ authenticated: false }, { headers: { "set-cookie": logoutCookie } });
}
