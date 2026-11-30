import { test, expect } from "@playwright/test";
import {
  fixtures,
  request,
  eventually,
  prepareDriver,
} from "../e2e/fixtures.mjs";

async function signIn(page, account) {
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: true }).fill(account.email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/auth/login") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  const loginResponse = await response;
  expect(
    loginResponse.status(),
    "Login must succeed before checking navigation",
  ).toBe(200);
  const session = await loginResponse.json();
  Object.assign(account, session);
  await expect(page).toHaveURL(/\/(passenger|driver)$/);
}
async function coordinates(page, kind, latitude, longitude) {
  await page
    .getByRole("button", { name: `Choose ${kind} on map`, exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Enter coordinates manually", { exact: true }).click();
  await dialog.getByLabel("Latitude", { exact: true }).fill(String(latitude));
  await dialog.getByLabel("Longitude", { exact: true }).fill(String(longitude));
  await dialog
    .getByRole("button", { name: "Use this location", exact: true })
    .click();
  await expect(dialog).toBeHidden();
}
async function fits(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}
test("passenger and driver complete a ride, reconnect, pay and view history", async ({
  browser,
}, info) => {
  const fixture = await fixtures();
  const passengerContext = await browser.newContext(info.project.use);
  const driverContext = await browser.newContext(info.project.use);
  const contexts = [passengerContext, driverContext];
  try {
    // Provider-independent browser tests exercise the manual fallback, never bill Maps or send real mail.
    for (const context of contexts)
      await context.route("**/api/rides/maps/config", (route) =>
        route.fulfill({ json: { browserKey: "", mapId: "DEMO_MAP_ID" } }),
      );
    const customer = await fixture.account("customer");
    const driver = await fixture.account("driver");
    const passengerPage = await passengerContext.newPage(),
      driverPage = await driverContext.newPage();
    const errors = [];
    for (const page of [passengerPage, driverPage])
      page.on("pageerror", (e) => errors.push(e.message));
    await signIn(passengerPage, customer);
    await signIn(driverPage, driver);
    await prepareDriver(driver, { latitude: -75, longitude: 1 });
    await passengerPage.goto("/driver/vehicles");
    await expect(passengerPage).toHaveURL(/\/passenger$/);
    await passengerPage.goto("/passenger/book");
    await coordinates(passengerPage, "pickup", -75, 1);
    await coordinates(passengerPage, "destination", -74.99, 1.02);
    await fits(passengerPage);
    await passengerPage
      .getByRole("button", { name: "Get fare estimate", exact: true })
      .click();
    await expect(
      passengerPage.getByRole("button", {
        name: "Request Uber Go",
        exact: true,
      }),
    ).toBeEnabled();
    await expect(passengerPage.getByRole("radio")).toHaveCount(5);
    await passengerPage.getByRole("radio", { name: /^Auto/ }).click();
    await expect(
      passengerPage.getByRole("button", { name: "Request Auto", exact: true }),
    ).toBeEnabled();
    await passengerPage.getByRole("radio", { name: /^Uber Go/ }).click();
    if (info.project.name === "desktop") {
      const before = await passengerPage.locator(".rider-map").boundingBox();
      await passengerPage.locator(".ride-selection-scroll").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      expect(
        await passengerPage
          .locator(".ride-selection-scroll")
          .evaluate((el) => el.scrollTop),
      ).toBeGreaterThan(0);
      expect(
        await passengerPage.evaluate(
          () => document.documentElement.scrollHeight <= innerHeight,
        ),
      ).toBe(true);
      expect((await passengerPage.locator(".rider-map").boundingBox()).y).toBe(
        before.y,
      );
    }
    // Editing an address must invalidate its old coordinates and quote.
    await passengerPage
      .getByRole("combobox", { name: "Pickup location", exact: true })
      .fill("Changed address");
    await expect(
      passengerPage.getByRole("button", {
        name: "Get fare estimate",
        exact: true,
      }),
    ).toBeDisabled();
    await expect(
      passengerPage.getByRole("button", {
        name: "Request Uber Go",
        exact: true,
      }),
    ).toHaveCount(0);
    await coordinates(passengerPage, "pickup", -75, 1);
    await passengerPage
      .getByRole("button", { name: "Get fare estimate", exact: true })
      .click();
    await driverPage.goto("/driver/requests");
    await driverPage
      .getByRole("button", { name: "Enable request sound", exact: true })
      .click();
    await expect(
      driverPage.getByRole("button", {
        name: "Mute request sound",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await passengerPage
      .getByRole("button", { name: "Request Uber Go", exact: true })
      .click();
    await expect(passengerPage).toHaveURL(/\/passenger\/rides\//);
    await expect(passengerPage.locator(".passenger-trip")).toBeVisible();
    if (info.project.name === "desktop") {
      expect(
        await passengerPage.evaluate(
          () => document.documentElement.scrollHeight <= innerHeight,
        ),
      ).toBe(true);
      const map = await passengerPage.locator(".trip-map").boundingBox();
      const panel = await passengerPage.locator(".trip-info").boundingBox();
      expect(map.x).toBeGreaterThan(panel.x + panel.width);
      expect(Math.abs(map.y - panel.y)).toBeLessThan(2);
    } else {
      await passengerPage.evaluate(() =>
        window.scrollTo(0, document.documentElement.scrollHeight),
      );
      expect((await passengerPage.locator(".app-header").boundingBox()).y).toBe(
        0,
      );
    }
    await driverPage
      .getByRole("button", { name: "Accept ride", exact: true })
      .click();
    await expect(
      passengerPage.getByRole("heading", {
        name: "Driver on the way",
        exact: true,
      }),
    ).toBeVisible();
    await passengerPage.reload();
    await expect(
      passengerPage.getByRole("heading", {
        name: "Driver on the way",
        exact: true,
      }),
    ).toBeVisible();
    await driverPage
      .getByRole("button", { name: "Arrived at pickup", exact: true })
      .click();
    await driverPage
      .getByRole("button", { name: "Start trip", exact: true })
      .click();
    await driverPage
      .getByRole("button", {
        name: "Move vehicle toward destination",
        exact: true,
      })
      .click();
    const id = new URL(driverPage.url()).pathname.split("/").at(-1);
    const { ride } = await request(driver, "/rides/" + id);
    for (let i = 0; i < 16; i++) {
      const { location } = await request(driver, `/rides/${id}/simulate`, {
        version: ride.version,
      });
      if (
        Math.abs(location.latitude + 74.99) < 0.0001 &&
        Math.abs(location.longitude - 1.02) < 0.0001
      )
        break;
    }
    await driverPage
      .getByRole("button", { name: "Complete trip", exact: true })
      .click();
    await expect(
      passengerPage.getByRole("heading", {
        name: "Trip completed",
        exact: true,
      }),
    ).toBeVisible();
    await passengerPage
      .getByRole("link", { name: "View receipt", exact: true })
      .click({ timeout: 20000 });
    await expect(
      passengerPage.getByRole("heading", {
        name: "Thanks for riding.",
        exact: true,
      }),
    ).toBeVisible();
    await fits(passengerPage);
    await eventually(
      () => request(customer, "/notifications/"),
      (r) => r.notifications.some((n) => n.type === "payment.succeeded"),
      "notification delivery",
    );
    await passengerPage.goto("/passenger/notifications");
    await expect(
      passengerPage.getByText("Payment successful", { exact: true }),
    ).toBeVisible();
    await fits(passengerPage);
    await passengerPage.goto("/passenger/history");
    await expect(
      passengerPage.getByText("Trip completed", { exact: true }),
    ).toBeVisible();
    await fits(passengerPage);
    await passengerPage
      .getByRole("button", { name: "Notifications", exact: true })
      .click();
    await expect(
      passengerPage.getByRole("dialog", { name: "Recent notifications" }),
    ).toBeVisible();
    await expect(passengerPage).toHaveURL(/\/passenger\/history$/);
    const preview = passengerPage.getByRole("dialog", {
      name: "Recent notifications",
    });
    const previewBox = await preview.boundingBox();
    expect(previewBox.x).toBeGreaterThanOrEqual(0);
    expect(previewBox.x + previewBox.width).toBeLessThanOrEqual(
      info.project.use.viewport.width,
    );
    await passengerPage.keyboard.press("Escape");
    await expect(preview).toBeHidden();
    await expect(
      passengerPage.getByRole("button", { name: "Notifications", exact: true }),
    ).toBeFocused();
    await passengerPage
      .getByRole("button", { name: "Notifications", exact: true })
      .click();
    await preview
      .getByRole("button", {
        name: "Mark all notifications as read",
        exact: true,
      })
      .click();
    await expect(preview.getByText("0 unread", { exact: true })).toBeVisible();
    await passengerPage
      .getByRole("link", { name: "Open notification centre", exact: true })
      .click();
    await expect(
      passengerPage.getByRole("heading", {
        name: "Notifications",
        exact: true,
      }),
    ).toBeVisible();
    await passengerPage
      .getByRole("button", { name: "Open account menu", exact: true })
      .click();
    await passengerPage
      .getByRole("menuitem", { name: "Manage account", exact: true })
      .click();
    await expect(
      passengerPage.getByRole("heading", {
        name: customer.user.name,
        exact: true,
      }),
    ).toBeVisible();
    await fits(passengerPage);
    const settingsNav = passengerPage.getByRole("navigation", {
      name: "Account settings",
      exact: true,
    });
    await settingsNav
      .getByRole("link", { name: "Personal info", exact: true })
      .click();
    await passengerPage.getByRole("button", { name: /^Name / }).click();
    await passengerPage
      .getByRole("dialog")
      .getByLabel("Full name", { exact: true })
      .fill("Updated UI passenger");
    await passengerPage
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(passengerPage.getByRole("dialog")).toBeHidden();
    await expect(
      passengerPage.getByRole("button", { name: /^Name Updated UI passenger/ }),
    ).toBeVisible();
    await settingsNav
      .getByRole("link", { name: "Security", exact: true })
      .click();
    await expect(
      passengerPage.getByRole("heading", { name: "Security", exact: true }),
    ).toBeVisible();
    await settingsNav
      .getByRole("link", { name: "Privacy & data", exact: true })
      .click();
    await expect(
      passengerPage.getByRole("heading", {
        name: "Privacy & data",
        exact: true,
      }),
    ).toBeVisible();
    await fits(passengerPage);
    expect(errors).toEqual([]);
  } finally {
    test.setTimeout(info.timeout + 30000);
    await Promise.allSettled(contexts.map((c) => c.close()));
    await fixture.cleanup();
  }
});
