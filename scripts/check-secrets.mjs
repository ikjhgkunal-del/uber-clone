import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
const patterns = [
  /AIza[\w-]{30,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{50,}/,
  /\bAKIA[A-Z0-9]{16}\b/,
];
const configured = [
  "POSTGRES_PASSWORD",
  "JWT_SECRET",
  "INTERNAL_SERVICE_TOKEN",
  "SMTP_PASSWORD",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_MAPS_BROWSER_KEY",
  "GOOGLE_ROUTES_API_KEY",
]
  .map((name) => process.env[name])
  .filter((value) => value && value.length > 6);
const failures = [];
for (const file of files) {
  if (
    (/(^|\/)\.env(?:\.|$)/.test(file) && !file.endsWith(".env.example")) ||
    file.startsWith(".local/") ||
    /\.(pem|key|p12|pfx)$/.test(file)
  ) {
    failures.push(file);
    continue;
  }
  const text = readFileSync(file, "utf8");
  if (
    patterns.some((pattern) => pattern.test(text)) ||
    configured.some((value) => text.includes(value))
  )
    failures.push(file);
}
if (failures.length) {
  console.error(
    "Potential credentials or private local files are tracked: " +
      failures.join(", "),
  );
  process.exit(1);
}
console.log(
  "PASS: tracked files contain no detected provider keys, private keys or configured credentials",
);
