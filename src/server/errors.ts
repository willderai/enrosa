// Error type carrying an HTTP status and stable code, and the JSON error response every route returns.
/** An expected failure with an HTTP status, a stable machine code and a user-facing message. */
export class AppError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** Maps AppError to its status, zod-style validation errors to 400, and anything else to a generic 500. */
export function errorResponse(error: unknown): Response {
  if (error instanceof AppError) {
    return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
  }
  if (error && typeof error === "object" && "issues" in error) {
    return Response.json(
      { error: { code: "invalid_input", message: "Check the mission fields and try again." } }, { status: 400 });
  }
  console.error("request failed", error instanceof Error ? error.message : "unknown error");
  return Response.json(
    { error: {
      code: "internal_error",
      message: "The operation could not complete. Retry using the same idempotency key." } },
    { status: 500 });
}

/** Runs a route body and turns any thrown error into the matching error response. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try { return await fn(); } catch (error) { return errorResponse(error); }
}
