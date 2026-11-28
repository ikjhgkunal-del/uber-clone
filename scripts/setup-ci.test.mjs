import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  copyFileSync,
  readFileSync,
  unlinkSync,
  rmdirSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./setup-ci.mjs", import.meta.url));
test("CI configuration uses fresh test secrets and refuses existing files/non-CI use", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "uber-ci-setup-"));
  copyFileSync(
    fileURLToPath(new URL("../.env.example", import.meta.url)),
    path.join(folder, ".env.example"),
  );
  const run = (ci) =>
    spawnSync(process.execPath, [script], {
      cwd: folder,
      env: { ...process.env, CI: ci },
      encoding: "utf8",
    });
  try {
    assert.notEqual(run("false").status, 0);
    assert.equal(existsSync(path.join(folder, ".env")), false);
    assert.equal(run("true").status, 0);
    const text = readFileSync(path.join(folder, ".env"), "utf8");
    const value = (name) =>
      text.match(new RegExp("^" + name + "=(.*)$", "m"))[1];
    const secrets = [
      "POSTGRES_PASSWORD",
      "JWT_SECRET",
      "INTERNAL_SERVICE_TOKEN",
    ].map(value);
    assert.equal(new Set(secrets).size, 3);
    assert.ok(secrets.every((s) => /^[a-f0-9]{64}$/.test(s)));
    assert.equal(value("ROUTING_PROVIDER"), "demo");
    for (const name of [
      "GOOGLE_MAPS_BROWSER_KEY",
      "GOOGLE_ROUTES_API_KEY",
      "GOOGLE_CLIENT_SECRET",
      "SMTP_PASSWORD",
    ])
      assert.equal(value(name), "");
    assert.notEqual(run("true").status, 0);
    assert.equal(readFileSync(path.join(folder, ".env"), "utf8"), text);
  } finally {
    for (const file of [".env", ".env.example"])
      if (existsSync(path.join(folder, file)))
        unlinkSync(path.join(folder, file));
    rmdirSync(folder);
  }
});
