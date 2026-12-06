// Proves the server product id (MCP serverInfo, auth realm, agent channel) and the CLI name in
// package.json stay one name, so a rename that changes only one side fails the default suite.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PRODUCT_ID } from "../src/shared/product";

test("PRODUCT_ID matches the package.json name and bin", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    name: string;
    bin?: Record<string, string>;
  };
  assert.equal(PRODUCT_ID, pkg.name);
  assert.ok(pkg.bin && PRODUCT_ID in pkg.bin, `package.json bin has no "${PRODUCT_ID}" entry`);
});
