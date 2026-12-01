import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import express from 'express';
import { Binary } from 'mongodb';
import { MemoryStore } from 'express-rate-limit';
import { createApp } from '../src/app.js';
import { createServerlessHandler } from '../src/serverless.js';
import { corsOrigins, validateSecurityConfig } from '../src/Security/config.js';
import { multerUpload } from '../src/Middleware/multer.middleware.js';
import { serveProfileImage } from '../src/Storage/profileImages.js';
import { uploadProfilePicture } from '../src/Module/Users/Users.service.js';
import students from '../src/Module/Students/Students.repository.js';
import { db } from '../src/DB/db.connection.js';

const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2d840000000049454e44ae426082', 'hex');
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.JWT_REFRESH_SECRET = randomBytes(32).toString('hex');

async function serve(t, app) {
  const server = createServer(app).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

function setEnv(t, key, value) {
  const previous = process.env[key];
  process.env[key] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
}

test('Vercel entry and routes load without filesystem writes', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    fs.mkdirSync = fs.mkdir = () => { throw Object.assign(new Error('read-only filesystem'), { code: 'EROFS' }); };
    const entry = await import('./api/index.js');
    const { createApp } = await import('./src/app.js');
    const { MemoryStore } = await import('express-rate-limit');
    createApp({ storeFactory: () => new MemoryStore() });
    if (typeof entry.default !== 'function') throw new Error('Missing Vercel handler');
  `], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, VERCEL: '1', NODE_ENV: 'production', CORS_ORIGINS: 'https://alma-academy.tech' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
});

test('serverless cold-start requests share initialization and recover after an outage', async (t) => {
  let attempts = 0;
  t.mock.method(console, 'error', () => {});
  const handler = createServerlessHandler({
    createApplication: () => createApp({ storeFactory: () => new MemoryStore() }),
    connectDatabase: async () => {
      attempts++;
      await new Promise(resolve => setTimeout(resolve, 15));
      if (attempts === 1) throw new Error('mongodb://private-credentials');
    },
  });
  const url = await serve(t, handler);
  const failed = await Promise.all([fetch(`${url}/api/v1/health`), fetch(`${url}/api/v1/health`)]);
  assert.equal(attempts, 1);
  for (const response of failed) {
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, 'API_UNAVAILABLE');
    assert.ok(body.request_id);
    assert.doesNotMatch(JSON.stringify(body), /private-credentials/);
  }
  const recovered = await fetch(`${url}/api/v1/health`);
  assert.equal(recovered.status, 200);
  assert.deepEqual(await recovered.json(), { status: 'healthy' });
  await fetch(`${url}/api/v1/health`);
  assert.equal(attempts, 2);
});

test('production CORS accepts trimmed HTTPS origins and rejects localhost and malformed values', (t) => {
  setEnv(t, 'NODE_ENV', 'production');
  setEnv(t, 'CORS_ORIGINS', ' https://alma-academy.tech , https://www.alma-academy.tech , ');
  assert.doesNotThrow(validateSecurityConfig);
  assert.deepEqual(corsOrigins(), ['https://alma-academy.tech', 'https://www.alma-academy.tech']);
  for (const value of ['http://localhost:3000', 'https://alma-academy.tech/path', 'invalid', ', ,']) {
    process.env.CORS_ORIGINS = value;
    assert.throws(validateSecurityConfig, /HTTPS CORS_ORIGINS/);
  }
});

test('invalid production configuration returns a handled error before database connection', async (t) => {
  setEnv(t, 'NODE_ENV', 'production');
  setEnv(t, 'CORS_ORIGINS', 'http://localhost:3000');
  t.mock.method(console, 'error', () => {});
  const handler = createServerlessHandler({ connectDatabase: async () => assert.fail('Invalid config must not connect') });
  const url = await serve(t, handler);
  const response = await fetch(`${url}/api/v1/health`);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, 'API_UNAVAILABLE');
});

test('Vercel profile images persist in MongoDB and can be read by a different app instance', async (t) => {
  setEnv(t, 'VERCEL', '1');
  const images = new Map();
  t.mock.method(db, 'collection', name => {
    assert.equal(name, 'profile_images');
    return {
      async insertOne(image) { images.set(image._id, { ...image, data: new Binary(image.data) }); },
      async findOne({ _id }) { return images.get(_id); },
      async deleteOne({ _id }) { images.delete(_id); },
    };
  });
  t.mock.method(students, 'updateDocumentById', async (id, data) => ({ _id: id, ...data }));
  const first = express();
  first.post('/upload', multerUpload().single('profile'), async (req, res, next) => {
    try { res.json(await uploadProfilePicture(req.file, { _id: 'account', role: 'student' })); }
    catch (error) { next(error); }
  });
  first.use((error, req, res, next) => res.status(error.statusCode || 500).json({ code: error.code }));
  const uploadUrl = await serve(t, first);
  const form = new FormData();
  form.append('profile', new Blob([png], { type: 'image/png' }), 'avatar.png');
  const uploaded = await fetch(`${uploadUrl}/upload`, { method: 'POST', body: form });
  assert.equal(uploaded.status, 200);
  const account = await uploaded.json();
  assert.equal(images.size, 1);
  assert.match(account.profile_image, /^uploads\/Profiles\/.*\.png$/);

  const second = express();
  second.get('/uploads/Profiles/:filename', serveProfileImage);
  const imageUrl = await serve(t, second);
  const response = await fetch(`${imageUrl}/${account.profile_image}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
  assert.equal((await fetch(`${imageUrl}/uploads/Profiles/invalid.png`)).status, 404);

  const spoofed = new FormData();
  spoofed.append('profile', new Blob(['fake image'], { type: 'image/png' }), 'fake.png');
  assert.equal((await fetch(`${uploadUrl}/upload`, { method: 'POST', body: spoofed })).status, 400);
  assert.equal(images.size, 1);

  t.mock.method(students, 'updateDocumentById', async () => { throw new Error('account update failed'); });
  const retry = new FormData();
  retry.append('profile', new Blob([png], { type: 'image/png' }), 'avatar.png');
  assert.equal((await fetch(`${uploadUrl}/upload`, { method: 'POST', body: retry })).status, 500);
  assert.equal(images.size, 1, 'Failed account update removes the newly stored image');
});
