import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const domain = process.argv[2];
if (!domain || !/^(?=.{1,253}$)[a-z0-9]+(?:[.-][a-z0-9]+)+$/i.test(domain)) {
  throw new Error('Usage: node infrastructure/deploy/create-env.mjs your.domain.example');
}
const password = randomBytes(32).toString('hex');
const values = {
  APP_DOMAIN: domain,
  POSTGRES_PASSWORD: password,
  DATABASE_URL: `postgres://uber:${password}@postgres:5432/uber_clone`,
  JWT_SECRET: randomBytes(48).toString('hex'),
  INTERNAL_SERVICE_TOKEN: randomBytes(48).toString('hex'),
  GOOGLE_REDIRECT_URI: `https://${domain}/api/auth/google/callback`,
};
const template = readFileSync(new URL('./server.env.example', import.meta.url), 'utf8');
const output = template.replace(/^([A-Z_]+)=.*$/gm, (line, key) =>
  Object.hasOwn(values, key) ? `${key}=${values[key]}` : line);
writeFileSync('.env.server', output, { flag: 'wx', mode: 0o600 });
console.log('Created ignored .env.server with fresh server credentials. Add provider settings locally before deployment.');
