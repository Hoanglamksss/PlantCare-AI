import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Isolated Compose fixture. Only the public/ directory is served to the backend.
const directory = process.argv[2];
if (!directory) throw new Error('Cần thư mục mới dành cho dữ liệu kiểm thử.');
await mkdir(directory, { mode: 0o700 });
const discovery = join(directory, 'public', 'auth', 'v1', '.well-known');
await mkdir(discovery, { recursive: true });

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const kid = randomUUID();
const jwk = { ...publicKey.export({ format: 'jwk' }), alg: 'ES256', use: 'sig', kid };
await writeFile(join(discovery, 'jwks.json'), JSON.stringify({ keys: [jwk] }));

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const header = encode({ alg: 'ES256', typ: 'JWT', kid });
const issuedAt = Math.floor(Date.now() / 1000);
const variables = [];
for (const account of ['owner', 'visitor', 'outsider', 'admin']) {
  const sub = randomUUID();
  const claims = encode({
    iss: 'http://127.0.0.1:54321/auth/v1', aud: 'authenticated', sub,
    iat: issuedAt, exp: issuedAt + 3600, email: `${sub}@example.test`, email_verified: true,
    app_metadata: { role: account === 'admin' ? 'admin' : 'user' },
    user_metadata: { display_name: `Fixture ${account}` },
  });
  const payload = `${header}.${claims}`;
  const signature = sign('sha256', Buffer.from(payload), {
    key: privateKey, dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  variables.push(`SUPABASE_TEST_${account.toUpperCase()}_ACCESS_TOKEN=${payload}.${signature}`);
}
await writeFile(join(directory, 'tokens.env'), variables.join('\n') + '\n', { mode: 0o600 });
