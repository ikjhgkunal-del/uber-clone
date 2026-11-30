import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { fixtures, prepareDriver } from "../e2e/fixtures.mjs";

test("driver receives offers across pages, sound plays once, ignore and expiry are respected", async ({
  browser,
}, info) => {
  const fixture = await fixtures(),
    context = await browser.newContext(info.project.use);
  let feed = [],
    channel,
    declined = 0,
    accepted = 0;
  try {
    await context.route("**/api/rides/maps/config", (r) =>
      r.fulfill({ json: { browserKey: "", mapId: "DEMO_MAP_ID" } }),
    );
    await context.route("**/api/rides/offers", (r) =>
      r.fulfill({ json: { offers: feed } }),
    );
    await context.route("**/api/rides/offers/*/decline", (r) => {
      declined++;
      feed = [];
      return r.fulfill({ json: { declined: true } });
    });
    await context.route("**/api/rides/*/accept", (r) => {
      accepted++;
      return r.fulfill({ status: 409, json: { message: "Offer expired" } });
    });
    await context.routeWebSocket("**/ws", (socket) => {
      channel = socket;
      socket.onMessage((raw) => {
        if (JSON.parse(raw).type === "authenticate") {
          socket.send(JSON.stringify({ type: "ready" }));
          socket.send(
            JSON.stringify({
              type: "snapshot",
              trip: { ride: null },
              offers: { offers: feed },
            }),
          );
        }
      });
    });
    await context.addInitScript(() => {
      window.__requestCueStarts = 0;
      const Type = window.AudioContext || window.webkitAudioContext;
      if (!Type) return;
      const create = Type.prototype.createBufferSource;
      Type.prototype.createBufferSource = function (...args) {
        const source = create.apply(this, args),
          start = source.start;
        source.start = function (...values) {
          if (this.buffer?.duration > 0.5) window.__requestCueStarts++;
          return start.apply(this, values);
        };
        return source;
      };
    });
    const user = await fixture.account("driver"),
      page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Email address", { exact: true }).fill(user.email);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("Password", { exact: true }).fill(user.password);
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/auth/login") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    const loginResponse = await response;
    expect(loginResponse.status()).toBe(200);
    Object.assign(user, await loginResponse.json());
    await expect(page).toHaveURL(/\/driver$/);
    await page.goto("/driver/vehicles");
    await page
      .getByRole("button", { name: "Add vehicle", exact: true })
      .first()
      .click();
    let vehicleDialog = page.getByRole("dialog");
    await expect(vehicleDialog.getByLabel("Ride category")).toHaveValue("car");
    for (const [type, seats] of [
      ["bike", "1"],
      ["auto", "3"],
      ["sedan", "4"],
      ["xl", "6"],
    ]) {
      await vehicleDialog.getByLabel("Ride category").selectOption(type);
      await expect(
        vehicleDialog.getByLabel("Passenger seats", { exact: true }),
      ).toHaveValue(seats);
    }
    await vehicleDialog.getByLabel("Ride category").selectOption("auto");
    await vehicleDialog.getByLabel("Make", { exact: true }).fill("Bajaj");
    await vehicleDialog.getByLabel("Model", { exact: true }).fill("RE");
    await vehicleDialog.getByLabel("Color", { exact: true }).fill("Green");
    await vehicleDialog
      .getByLabel("License plate", { exact: true })
      .fill(randomUUID().replaceAll("-", "").slice(0, 12));
    await vehicleDialog
      .getByRole("button", { name: "Save vehicle", exact: true })
      .click();
    await expect(vehicleDialog).toBeHidden();
    await expect(page.locator(".vehicle-card")).toContainText("Auto");
    await page
      .getByRole("button", { name: "Edit Bajaj RE", exact: true })
      .click();
    vehicleDialog = page.getByRole("dialog");
    await expect(vehicleDialog.getByLabel("Ride category")).toHaveValue("auto");
    await vehicleDialog
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Remove Bajaj RE", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Remove vehicle", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await prepareDriver(user, { latitude: -75, longitude: 12 });
    await page.goto("/driver/vehicles");
    await expect(
      page.getByRole("heading", { name: "Your vehicles", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Enable request sound", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => window.__requestCueStarts))
      .toBe(1);
    const offer = {
      id: randomUUID(),
      offerId: randomUUID(),
      offerExpiresAt: new Date(Date.now() + 20000).toISOString(),
      fare: { total: 12345, durationMinutes: 12, distanceKm: 4.2 },
      pickup: { label: "Demo pickup", latitude: -75, longitude: 12 },
      destination: {
        label: "Demo dropoff",
        latitude: -74.99,
        longitude: 12.02,
      },
      passengers: 1,
      passengerName: "Demo rider",
      preferences: {},
    };
    const publish = () =>
      channel.send(
        JSON.stringify({
          type: "snapshot",
          trip: { ride: null },
          offers: { offers: feed },
        }),
      );
    feed = [offer];
    publish();
    await expect(
      page.getByRole("dialog", { name: "New ride request", exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/driver\/vehicles$/);
    await expect
      .poll(() => page.evaluate(() => window.__requestCueStarts))
      .toBe(2);
    publish();
    publish();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__requestCueStarts)).toBe(2);
    await page
      .getByRole("button", { name: "Mute request sound", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Enable request sound", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
    await page
      .getByRole("button", { name: "Ignore request", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(declined).toBe(1);
    await page.clock.install({ time: new Date() });
    feed = [
      {
        ...offer,
        id: randomUUID(),
        offerId: randomUUID(),
        offerExpiresAt: new Date(Date.now() + 4000).toISOString(),
      },
    ];
    publish();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.clock.fastForward(5000);
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(accepted).toBe(0);
    expect(declined).toBe(1);
    expect(await page.evaluate(() => window.__requestCueStarts)).toBe(2);
    await page.setViewportSize({ width: 320, height: 760 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  } finally {
    test.setTimeout(info.timeout + 30000);
    await context.close().catch(() => {});
    await fixture.cleanup();
  }
});
