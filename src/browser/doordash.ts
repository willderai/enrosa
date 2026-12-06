// Food-lane research worker for one pinned boba pickup (DoorDash menu or the store's order page). Only
// GET/HEAD/OPTIONS requests pass and WebSockets are closed. On the store page it types the pickup address
// and picks the store and drink options to read a price; it never adds to cart, checks out or pays.
import { createHash } from "node:crypto";
import type { Locator, Page } from "playwright-core";
import type { Evidence, Option } from "../shared/contracts";
import { browserlessConfigured, withBrowserlessPage } from "./browserless";
import { BrowserIssue, withSurfskyPage } from "./surfsky";
import type { ResearchTaskInput, ResearchTaskResult } from "./types";

const doorDashUrl = "https://www.doordash.com/store/example-tea-shop-123/?pickup=true";
const storeUrl = "https://example-tea-shop.square.site/";
const configuredItemMinor = 660;
const id = (...parts: string[]) => createHash("sha256").update(parts.join("\u001f")).digest("hex").slice(0, 24);
const money = /^\$(\d{1,3}(?:,\d{3})*\.\d{2})$/;
type Row = { title: string; price: string; context: string };

/** Turns scraped menu rows into at most three priced items, best query match first, cheapest on ties. */
export function parseDoorDashRows(rows: Row[], query: string) {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(token => token.length > 2);
  const parsed = rows.flatMap(row => {
    const match = row.price.match(money);
    if (!match || !row.title.trim() || /delivery fee|subtotal|dashpass|group order/i.test(row.title)) return [];
    const unit = Math.round(Number(match[1].replaceAll(",", "")) * 100);
    if (!Number.isSafeInteger(unit) || unit <= 0) return [];
    const haystack = `${row.title} ${row.context}`.toLowerCase();
    return [
      {
        title: row.title.trim().slice(0, 180),
        unit_minor: unit,
        context: row.context.replace(/\s+/g, " ").trim().slice(0, 400),
        score: tokens.filter(token => haystack.includes(token)).length
      }
    ];
  });
  const deduped = [...new Map(parsed.map(item => [`${item.title}:${item.unit_minor}`, item])).values()];
  const matched = deduped.some(item => item.score > 0) ? deduped.filter(item => item.score > 0) : deduped;
  return matched.sort((a, b) => b.score - a.score || a.unit_minor - b.unit_minor).slice(0, 3);
}

function evidence(input: ResearchTaskInput, source: string, title: string, detail: string): Evidence {
  const at = new Date().toISOString();
  return {
    id: id(input.task_id, input.attempt_key, title, at),
    task_id: input.task_id,
    source_url: source,
    observed_at: at,
    title,
    detail,
    mode: "live",
    kind: "observation"
  };
}
const signalFor = (input: ResearchTaskInput) =>
  AbortSignal.any([
    AbortSignal.timeout(Math.max(10_000, Math.min(input.timeout_ms ?? 60_000, 60_000))),
    ...(input.signal ? [input.signal] : [])
  ]);

/** This worker has no order-execution capability, even after a plan approval. */
export async function restrictFoodToReadOnly(page: Page) {
  await page.context().routeWebSocket("**/*", socket => socket.close());
  await page
    .context()
    .route("**/*", route =>
      ["GET", "HEAD", "OPTIONS"].includes(route.request().method().toUpperCase())
        ? route.continue()
        : route.abort("blockedbyclient")
    );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setBypassServiceWorker", { bypass: true });
  // Retain the session for the page lifetime and apply bypass after routing setup.
}

async function researchDoorDashMenu(input: ResearchTaskInput, started: number): Promise<ResearchTaskResult> {
  const requirement = input.requirements as Extract<ResearchTaskInput["requirements"], { query: string }>;
  const observations: Evidence[] = [];
  try {
    await input.onProgress?.({
      task_id: input.task_id,
      lane: "food",
      at: new Date().toISOString(),
      message: "Opening the Example Tea Shop DoorDash pickup menu in a hosted browser."
    });
    const run = await withBrowserlessPage(
      "food",
      input.attempt_key,
      signalFor(input),
      input.timeout_ms ?? 60_000,
      async page => {
        await restrictFoodToReadOnly(page);
        const response = await page.goto(doorDashUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
        await page.waitForTimeout(5_000);
        const readPageSignal = async () =>
          `${await page.title()} ${(
            await page
              .locator("body")
              .innerText()
              .catch(() => "")
          ).slice(0, 2_000)}`;
        const pageSignal = await readPageSignal();
        if (response && response.status() >= 400)
          throw new BrowserIssue(
            response.status() === 403 ? "challenge" : "provider_error",
            `DoorDash returned HTTP ${response.status()} before the Example Tea Shop menu was available.`
          );
        const current = new URL(page.url());
        if (
          !/^(?:www\.)?doordash\.com$/.test(current.hostname) ||
          !/^\/store\/example-tea-shop-123\//.test(current.pathname)
        )
          throw new BrowserIssue("merchant_changed", "DoorDash redirected away from the supported Example Tea Shop store.");
        if (/just a moment|verify you are human|captcha/i.test(pageSignal))
          throw new BrowserIssue(
            "challenge",
            "Blocked by the site: DoorDash showed a bot check. The worker stopped and did not try to get around it."
          );
        const pickup = page.getByText("Pickup", { exact: true }).first();
        if (!await pickup.isVisible().catch(() => false))
          throw new BrowserIssue(
            "merchant_changed",
            "DoorDash did not expose Pickup for the supported Example Tea Shop store."
          );
        const card = page.getByRole("button", { name: /Classic Black/i }).first();
        if (!await card.isVisible().catch(() => false))
          throw new BrowserIssue("merchant_changed", "DoorDash did not expose the observed Classic Black menu card.");
        const cardText = (await card.innerText()).replace(/\s+/g, " ").trim();
        const price = cardText.match(/\$\d{1,3}(?:,\d{3})*\.\d{2}/)?.[0];
        if (!price)
          throw new BrowserIssue("merchant_changed", "DoorDash did not expose a readable price for Classic Black.");
        const [candidate] = parseDoorDashRows(
          [{ title: "Classic Black", price, context: `${cardText} Example Tea Shop pickup boba milk tea` }],
          requirement.query
        );
        if (!candidate)
          throw new BrowserIssue(
            "merchant_changed",
            "The observed DoorDash menu card did not match the requested boba pickup."
          );
        const menuProof = evidence(
          input,
          doorDashUrl,
          "DoorDash Example Tea Shop pickup menu observed",
          `DoorDash returned HTTP 200 and exposed Pickup plus the visible Classic Black menu card at ${price}. The worker did not open modifiers, add an item to cart, checkout, or payment.`
        );
        observations.push(menuProof);
        const options: Option[] = [
          {
            id: id(input.task_id, doorDashUrl, candidate.title, String(candidate.unit_minor)),
            title: candidate.title,
            description: `DoorDash showed Classic Black from Example Tea Shop at ${price} on the pickup menu. Open the provider preview to choose exact size, milk, sweetness, ice and toppings. Cart, fees, pickup time and checkout total remain unverified.`,
            source_url: doorDashUrl,
            merchant: "DoorDash · Example Tea Shop",
            amount_minor: candidate.unit_minor,
            currency: "USD",
            quantity: requirement.quantity,
            recommended: true,
            reason: "Observed on the actual DoorDash pickup menu through a hosted browser; no cart or order exists.",
            evidence_ids: [menuProof.id],
          }
        ];
        return { options };
      }
    );
    const progress =
      "Found Classic Black on the real DoorDash pickup menu. Exact modifiers, cart and checkout still need manager review.";
    await input.onProgress?.({ task_id: input.task_id, lane: "food", at: new Date().toISOString(), message: progress });
    return {
      ...run.value,
      evidence: observations,
      progress,
      elapsed_ms: Date.now() - started,
      cleanup: run.cleanup,
      blocker:
        "DoorDash menu option prepared for review. Selecting modifiers and checkout require a manager; no food order was placed.",
      blocker_code: "checkout_handoff",
      ...(run.cleanup === "unconfirmed"
        ? {
            blocker: "Browser cleanup could not be confirmed. Reconcile the food worker before retrying.",
            blocker_code: "provider_error" as const
          }
        : {})
    };
  } catch (error) {
    const issue =
      error instanceof BrowserIssue
        ? error
        : new BrowserIssue(
            input.signal?.aborted ? "cancelled" : "provider_error",
            "DoorDash pickup research could not finish."
          );
    observations.push(
      evidence(
        input,
        doorDashUrl,
        "DoorDash pickup needs attention",
        `${issue.message} No modifier, cart, checkout, order or payment action was submitted.`
      )
    );
    return {
      options: [],
      evidence: observations,
      blocker: issue.message,
      blocker_code: issue.code,
      progress: issue.message,
      elapsed_ms: Date.now() - started,
      cleanup: issue.cleanup
    };
  }
}

/** Researches a one-drink boba pickup and returns options for manager review; it never places an order. */
export async function researchDoorDash(input: ResearchTaskInput): Promise<ResearchTaskResult> {
  const started = Date.now(),
    observations: Evidence[] = [];
  if (input.lane !== "food" || !("query" in input.requirements))
    return {
      options: [],
      evidence: [],
      blocker: "Food research requires a query, fulfillment mode, location and quantity.",
      blocker_code: "configuration",
      progress: "Food requirements are incomplete.",
      elapsed_ms: Date.now() - started,
      cleanup: "not_started"
    };
  const requirement = input.requirements;
  if (requirement.quantity !== 1)
    return {
      options: [],
      evidence: [],
      blocker: "This observed Example Tea Shop preparation supports exactly one drink.",
      blocker_code: "configuration",
      progress: "Choose quantity one for the current food worker.",
      elapsed_ms: Date.now() - started,
      cleanup: "not_started"
    };
  if (requirement.fulfillment !== "pickup" || !/(?:boba|bubble tea|milk tea)/i.test(requirement.query))
    return {
      options: [],
      evidence: [],
      blocker: "This bounded food worker currently supports boba pickup near the selected example venue.",
      blocker_code: "configuration",
      progress: "Choose boba pickup for the current food worker.",
      elapsed_ms: Date.now() - started,
      cleanup: "not_started"
    };
  if (!/\b123\s+example\s+(?:st(?:reet)?\.?)(?:,|\s).*springfield/i.test(requirement.location))
    return {
      options: [],
      evidence: [],
      blocker: "This observed pickup preparation is pinned to the supplied 123 Example Street, Springfield location.",
      blocker_code: "configuration",
      progress: "Use the verified pickup location for the current food worker.",
      elapsed_ms: Date.now() - started,
      cleanup: "not_started"
    };
  if (browserlessConfigured()) return researchDoorDashMenu(input, started);
  try {
    await input.onProgress?.({
      task_id: input.task_id,
      lane: "food",
      at: new Date().toISOString(),
      message: "Opening Example Tea Shop' official Order Ahead page in the persistent food browser."
    });
    const run = await withSurfskyPage("food", signalFor(input), async page => {
      await restrictFoodToReadOnly(page);
      const visible = async (locator: Locator) => {
        let fallback: Locator | undefined;
        for (const candidate of await locator.all()) {
          if (!await candidate.isVisible().catch(() => false)) continue;
          fallback ??= candidate;
          const onScreen = await candidate
            .evaluate(element => {
              const box = element.getBoundingClientRect();
              return box.width > 0 &&
                box.height > 0 &&
                box.right > 0 &&
                box.bottom > 0 &&
                box.left < innerWidth &&
                box.top < innerHeight;
            })
            .catch(() => false);
          if (onScreen) return candidate;
        }
        return fallback;
      };
      const waitVisible = async (locator: Locator, timeout = 8_000) => {
        const deadline = Date.now() + timeout;
        do {
          const candidate = await visible(locator);
          if (candidate) return candidate;
          await page.waitForTimeout(250);
        } while (Date.now() < deadline);
        return undefined;
      };
      const selectAndReadBack = async (label: RegExp) => {
        for (const select of await page.locator("select").all()) {
          if (!await select.isVisible().catch(() => false)) continue;
          const option = await select
            .locator("option")
            .evaluateAll(
              (options, source) =>
                options
                  .map(node => ({ label: (node as HTMLOptionElement).label, value: (node as HTMLOptionElement).value }))
                  .find(option => new RegExp(source, "i").test(option.label)),
              label.source
            );
          if (!option) continue;
          await select.selectOption({ value: option.value });
          if (await select.inputValue() !== option.value)
            throw new BrowserIssue("merchant_changed", `Square did not retain the observed ${label.source} selection.`);
          return;
        }
        const control = await visible(
          page.getByRole("checkbox", { name: label }).or(page.getByRole("radio", { name: label }))
        );
        if (control) {
          if (!await control.isChecked()) await control.check();
          if (!await control.isChecked())
            throw new BrowserIssue("merchant_changed", `Square did not retain the observed ${label.source} selection.`);
          return;
        }
        const text = await waitVisible(page.getByText(label));
        if (!text)
          throw new BrowserIssue(
            "merchant_changed",
            `The Classic Black form no longer exposes the observed ${label.source} choice.`
          );
        const semantic = text.locator(
          "xpath=ancestor-or-self::*[@role='radio' or @role='checkbox' or @aria-pressed][1]"
        );
        const field = text
          .locator("xpath=ancestor::label[.//input[@type='radio' or @type='checkbox']][1]")
          .locator("input[type='radio'],input[type='checkbox']")
          .first();
        if (await field.count()) {
          if (!await field.isChecked().catch(() => false)) await text.locator("xpath=ancestor::label[1]").click();
          if (!await field.isChecked().catch(() => false))
            throw new BrowserIssue("merchant_changed", `Square did not retain the observed ${label.source} selection.`);
          return;
        }
        if (await semantic.count()) {
          const selected = async () =>
            ["true", "checked"].includes(
              (
                await semantic.getAttribute("aria-checked") ||
                await semantic.getAttribute("aria-pressed") ||
                ""
              ).toLowerCase()
            );
          if (!await selected()) await semantic.click();
          if (!await selected())
            throw new BrowserIssue("merchant_changed", `Square did not retain the observed ${label.source} selection.`);
          return;
        }
        throw new BrowserIssue(
          "merchant_changed",
          `The observed ${label.source} choice has no readable selected state.`
        );
      };
      const response = await page.goto(storeUrl, { waitUntil: "domcontentloaded" });
      if (response && response.status() >= 400)
        throw new BrowserIssue(
          response.status() === 403 ? "challenge" : "provider_error",
          `Example Tea Shop' official Order Ahead page returned HTTP ${response.status()} before the menu was available.`
        );
      await page.waitForTimeout(3_000);
      if (new URL(page.url()).hostname !== "example-tea-shop.square.site")
        throw new BrowserIssue(
          "merchant_changed",
          "Example Tea Shop' official Order Ahead page redirected to an unsupported host."
        );
      const pickup = page.getByText("Pickup", { exact: true }).first();
      if (await pickup.isVisible().catch(() => false)) await pickup.click();
      const target = page
        .locator(
          'input[placeholder="Search by city, state, or ZIP"],input[placeholder*="address" i],input[aria-label*="address" i]'
        )
        .first();
      let finderOpen = false;
      if (await target.isVisible().catch(() => false)) {
        finderOpen = true;
        await target.fill(requirement.location);
        const addressSuggestion = await waitVisible(
          page.getByText("123 Example Street, Springfield, Example State, USA", { exact: true }),
          3_000
        );
        if (addressSuggestion) await addressSuggestion.click();
      }
      if (!finderOpen)
        throw new BrowserIssue(
          "merchant_changed",
          "The location picker must be open so the exact Main Street address and selected store can be verified."
        );
      const mainStreet = await waitVisible(page.getByText("Example Tea Shop Main Street", { exact: true }));
      if (!mainStreet)
        throw new BrowserIssue(
          "merchant_changed",
          "The location search did not expose the observed Example Tea Shop Main Street result."
        );
      if (finderOpen) {
        const tile = mainStreet.locator("xpath=ancestor::label");
        const radio = tile.locator('input[type="radio"]').first();
        if (!await radio.count() || !/456 Sample Ave[\s\S]*Springfield, EX 00000/.test(await tile.innerText()))
          throw new BrowserIssue(
            "merchant_changed",
            "The Main Street result did not match the observed store address and selection control."
          );
        if (!await radio.isChecked().catch(() => false)) await tile.click({ position: { x: 12, y: 12 } });
        if (!await radio.isChecked().catch(() => false))
          throw new BrowserIssue("merchant_changed", "Square did not retain Example Tea Shop Main Street as the selected store.");
        const confirm = await waitVisible(
          page.getByRole("button", { name: /^(?:Confirm location|Update changes)$/ }),
          3_000
        );
        if (!confirm)
          throw new BrowserIssue(
            "merchant_changed",
            "The location picker did not expose its observed confirmation control."
          );
        await confirm.click();
      }
      let item = await visible(page.getByText("Classic Black", { exact: true }));
      if (!item) {
        const category = await waitVisible(page.getByText("Build Your Drink", { exact: true }), 2_000);
        if (category) {
          await category.click();
          item = await waitVisible(page.getByText("Classic Black", { exact: true }), 8_000);
        }
      }
      if (!item)
        throw new BrowserIssue(
          "merchant_changed",
          "The official Main Street menu did not expose the observed Classic Black item."
        );
      await item.click();
      await page.waitForTimeout(1_000);
      for (const choice of [
        /16oz ICED/i,
        /^\s*Boba(?:\s|$)/i,
        /Organic Half \+ Half \(Clover\)/i,
        /50% \(recommended\)/i
      ]) {
        await selectAndReadBack(choice);
      }
      const add = await waitVisible(page.getByRole("button", { name: /Add to order\s+\$6\.60/i }), 3_000);
      if (!add)
        throw new BrowserIssue(
          "merchant_changed",
          "The configured item did not produce the observed $6.60 Add to order control."
        );
      const menuProof = evidence(
        input,
        storeUrl,
        "Official Example Tea Shop pickup controls observed",
        `The page exposed the exact Example Tea Shop Main Street address and selected radio state, then the Classic Black form. The worker read back selected states for the requested controls and observed “Add to order $6.60”, without activating it. No prepared cart or checkout is claimed.`
      );
      observations.push(menuProof);
      const proof = evidence(
        input,
        storeUrl,
        "Classic Black item estimate",
        `Selected-state readback passed for 16oz ICED, Boba, Organic Half + Half (Clover), and 50% sweetness (recommended). The Add to order control displayed $6.60. Tax, final total, pickup time and availability require review.`
      );
      observations.push(proof);
      const total = configuredItemMinor * requirement.quantity;
      const options: Option[] = [
        {
          id: id(input.task_id, storeUrl, "Classic Black", String(total)),
          title: "Classic Black",
          description: `Official Example Tea Shop pickup form showed a $6.60 item estimate. Suggested recipe: 16oz iced Classic Black with boba, Organic Half + Half (Clover), and 50% sweetness. Confirm the selected store, modifiers, tax, final total, availability and pickup time. This worker cannot place an order.`,
          source_url: storeUrl,
          merchant: "Example Tea Shop",
          amount_minor: total,
          currency: "USD",
          quantity: requirement.quantity,
          recommended: true,
          reason:
            "Observed selected store, recipe controls and item estimate; cart, taxes and final checkout remain unverified.",
          evidence_ids: [menuProof.id, proof.id]
        }
      ];
      return { options };
    });
    const message =
      "Observed Classic Black pickup controls and a $6.60 item estimate. Confirm the selected store and modifiers; no cart or checkout was prepared.";
    await input.onProgress?.({ task_id: input.task_id, lane: "food", at: new Date().toISOString(), message });
    return {
      ...run.value,
      evidence: observations,
      progress: message,
      elapsed_ms: Date.now() - started,
      cleanup: run.cleanup,
      blocker:
        "Drink options prepared for review. Final checkout needs manager verification. Automatic food ordering is not implemented.",
      blocker_code: "checkout_handoff",
      ...(run.cleanup === "unconfirmed"
        ? {
            blocker: "Browser cleanup could not be confirmed. Reconcile the food worker before retrying.",
            blocker_code: "provider_error" as const
          }
        : {})
    };
  } catch (error) {
    const issue =
      error instanceof BrowserIssue
        ? error
        : new BrowserIssue(
            input.signal?.aborted ? "cancelled" : "provider_error",
            "Example Tea Shop pickup preparation could not finish."
          );
    observations.push(
      evidence(
        input,
        storeUrl,
        "Example Tea Shop pickup needs attention",
        `${issue.message} No checkout, order or payment action was submitted. DoorDash fallback source: ${doorDashUrl}`
      )
    );
    return {
      options: [],
      evidence: observations,
      blocker: issue.message,
      blocker_code: issue.code,
      progress: issue.message,
      elapsed_ms: Date.now() - started,
      cleanup: issue.cleanup
    };
  }
}
