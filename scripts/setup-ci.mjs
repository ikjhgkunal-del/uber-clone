import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

if (process.env.CI !== "true")
  throw new Error("CI environment setup is only for disposable CI runners");
const secret = () => randomBytes(32).toString("hex");
const password = secret();
const values = {
  POSTGRES_PASSWORD: password,
  DATABASE_URL: `postgres://uber:${password}@postgres:5432/uber_clone`,
  JWT_SECRET: secret(),
  INTERNAL_SERVICE_TOKEN: secret(),
  GOOGLE_MAPS_BROWSER_KEY: "",
  GOOGLE_ROUTES_API_KEY: "",
  ROUTING_PROVIDER: "demo",
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  NOTIFICATION_EMAIL_ENABLED: "false",
};
let text = readFileSync(".env.example", "utf8");
for (const [key, value] of Object.entries(values))
  text = text.replace(new RegExp("^" + key + "=.*$", "m"), key + "=" + value);
// Refuse to overwrite an existing local configuration. Nothing prints these credentials.
writeFileSync(".env", text, { flag: "wx", mode: 0o600 });
console.log(
  "Prepared disposable CI configuration; real provider integrations are disabled",
);
