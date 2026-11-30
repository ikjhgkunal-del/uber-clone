import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Deliberately use dummy values; never print the resolved environment or local secrets.
const env = { ...process.env, APP_DOMAIN: 'deployment.example.com', SMTP_HOST: 'smtp.example.com',
  POSTGRES_PASSWORD: 'configuration-check-only', DATABASE_URL: 'postgres://uber:test@postgres:5432/uber_clone',
  JWT_SECRET: 'configuration-check-only-32-characters', INTERNAL_SERVICE_TOKEN: 'configuration-check-only' };
const args = ['compose', '--env-file', 'infrastructure/deploy/server.env.example',
  '-f', 'docker-compose.yml', '-f', 'docker-compose.production.yml', 'config', '--format', 'json'];
const result = spawnSync('docker', args, { env, encoding: 'utf8' });
assert.equal(result.status, 0, 'Production Compose configuration must resolve');
const config = JSON.parse(result.stdout);
const services = config.services;
for (const [name, service] of Object.entries(services)) {
  if (name !== 'https') assert.equal(service.ports?.length ?? 0, 0, `${name} must have no published ports`);
}
assert.deepEqual(services.https.ports.map(p => Number(p.published)).sort((a, b) => a - b), [80, 443]);
assert.equal(services['auth-service'].environment.COOKIE_SECURE, 'true');
assert.equal(services['auth-service'].environment.GOOGLE_REDIRECT_URI,
  'https://deployment.example.com/api/auth/google/callback');
for (const name of ['auth', 'user', 'driver', 'ride', 'payment', 'realtime', 'notification']) {
  assert.equal(services[`${name}-service`].environment.CORS_ORIGIN, 'https://deployment.example.com');
}
assert.equal(services.mailpit, undefined, 'Mailpit must be excluded from the default production stack');
assert.deepEqual(Object.keys(services.https.networks), ['edge']);
assert(!Object.hasOwn(services.postgres.networks, 'edge'));
const missingDomain = spawnSync('docker', args, { env: { ...env, APP_DOMAIN: '' }, encoding: 'utf8' });
assert.notEqual(missingDomain.status, 0, 'Missing deployment domain must fail closed');
console.log('Production configuration checks passed: HTTPS, private ports, origins, cookies and required domain.');
