// Eve channel auth: accepts the same manager and agent credentials as the API and passes on the workspace.
import { eveChannel } from "eve/channels/eve";
import { authenticate } from "../../src/server/auth";
import { PRODUCT_ID } from "../../src/shared/product";

export default eveChannel({
  auth: async (request: Request) => {
    const principal = authenticate(request);
    if (!principal) return null;
    return {
      authenticator: PRODUCT_ID, principalType: principal.role === "manager" ? "user" : "service",
      principalId: principal.id, attributes: { workspace_id: principal.workspace_id, role: principal.role } };
  },
});
