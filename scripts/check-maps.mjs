import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { base, fixtures } from "../tests/e2e/fixtures.mjs";

// Explicit opt-in: this live provider check can consume Google Maps/Routes allowance.
if (process.env.LIVE_MAPS_TEST !== "true")
  throw new Error(
    "Set LIVE_MAPS_TEST=true to authorize the live Google provider check",
  );
const fixture = await fixtures();
const browser = await chromium.launch();
try {
  const account = await fixture.account("customer");
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  let scriptErrors = 0;
  page.on("pageerror", () => {
    scriptErrors++;
  });
  await page.goto(base + "/login");
  await page.getByLabel("Email address", { exact: true }).fill(account.email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL("**/passenger");
  await page.goto(base + "/passenger/book");
  await page.getByText(/Google route preview/).waitFor({ timeout: 30000 });
  const label = await page.locator(".map-simulation-label").innerText();
  assert.match(label, /km.*min/);
  assert.equal(await page.locator(".google-map-error").count(), 0);
  await page
    .getByRole("button", { name: "Choose pickup on map", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Enter coordinates manually", { exact: true }).click();
  await dialog.getByLabel("Latitude", { exact: true }).fill("28.6315");
  await dialog.getByLabel("Longitude", { exact: true }).fill("77.2167");
  await dialog
    .getByRole("button", { name: "Use this location", exact: true })
    .click();
  await page.getByText(/Google route preview/).waitFor({ timeout: 30000 });
  await mkdir(".local/verification", { recursive: true });
  await page.screenshot({
    path: ".local/verification/google-route-desktop.png",
    fullPage: true,
  });
  assert.equal(
    scriptErrors,
    0,
    "Live map and manual coordinates must not cause JavaScript errors",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800); // Allow Google's canvas resize and tile rendering before the evidence image.
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.screenshot({
    path: ".local/verification/google-route-mobile.png",
    fullPage: true,
  });
  console.log(
    "PASS: live Google route preview, map rendering and responsive layout; no ride booked",
  );
} finally {
  await browser.close();
  await fixture.cleanup();
}
