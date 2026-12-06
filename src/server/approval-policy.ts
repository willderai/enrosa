// Approval policy switch: whether a manager may confirm an exact action without a passkey.
/**
 * Optional shorter manager confirmation flow (APP_SKIP_PASSKEY=true). The
 * server still derives and verifies the exact action hash; it only skips the
 * browser's WebAuthn ceremony. Off by default.
 */
export function demoApprovalEnabled() {
  // Opt-in only. Fixture mode alone never removes the passkey ceremony.
  return process.env.APP_SKIP_PASSKEY === "true";
}

