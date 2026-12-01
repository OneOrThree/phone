import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createPreregisterHandler } from './preregister.mjs';

const valid = { email: 'someone@example.com', platform: 'ios', ageConfirmed: true, consent: true, website: '' };

async function request({ body = valid, method = 'POST', headers = {}, chunks, upstream, timeoutMs } = {}) {
  const req = Readable.from(chunks ?? []);
  Object.assign(req, { method, headers: { 'content-type': 'application/json', ...headers } });
  if (chunks === undefined) req.body = body;
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value) { this.body = JSON.parse(value); },
  };
  const calls = [];
  const handler = createPreregisterHandler({
    timeoutMs,
    fetchImpl: async (...args) => {
      calls.push(args);
      return upstream ? upstream(...args) : { ok: true, json: async () => ({ ok: true }) };
    },
  });
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers: res.headers, calls };
}

test('동의한 최소 항목만 기존 접수 서비스로 보내고 성공을 확인한다', async () => {
  const response = await request({ body: { ...valid, email: ' Someone@Example.com ', platform: 'android' } });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { ok: true });
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.calls.length, 1);
  const [url, options] = response.calls[0];
  assert.equal(url, 'https://gromo-early-access.vercel.app/api/preregister');
  assert.deepEqual(JSON.parse(options.body), { ...valid, platform: 'android' });
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'error');
  assert.ok(options.signal instanceof AbortSignal);
});

test('Vercel의 파싱된 본문과 Vite의 Node 요청 스트림을 모두 처리한다', async () => {
  const serialized = JSON.stringify(valid);
  for (const input of [
    { body: serialized },
    { body: Buffer.from(serialized) },
    { chunks: [serialized.slice(0, 20), Buffer.from(serialized.slice(20))] },
  ]) {
    const response = await request(input);
    assert.equal(response.status, 200);
    assert.equal(response.calls.length, 1);
  }
});

test('필수 동의, 이메일, 기기 또는 허니팟 검증에 실패하면 외부로 전송하지 않는다', async () => {
  for (const body of [
    { ...valid, ageConfirmed: false },
    { ...valid, ageConfirmed: 'true' },
    { ...valid, consent: false },
    { ...valid, platform: 'desktop' },
    { ...valid, email: 'not-an-email' },
    { ...valid, email: 'a@-example.com' },
    { ...valid, email: 'a..b@example.com' },
    { ...valid, email: `${'a'.repeat(65)}@example.com` },
    { ...valid, website: 'bot.example' },
    { ...valid, trackingConsent: true },
    { ...valid, gender: 'female' },
    {}, [], null, 'not json',
  ]) {
    const response = await request({ body });
    assert.equal(response.status, 400);
    assert.equal(response.body.code, 'INVALID_REQUEST');
    assert.equal(response.calls.length, 0);
  }
});

test('POST와 JSON만 허용한다', async () => {
  const get = await request({ method: 'GET' });
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, 'POST');
  assert.equal(get.calls.length, 0);
  const form = await request({ headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(form.status, 415);
  assert.equal(form.calls.length, 0);
  const json = await request({ headers: { 'content-type': 'application/json; charset=utf-8' } });
  assert.equal(json.status, 200);
});

test('헤더, 파싱된 본문, 스트림의 크기 제한을 초과하면 외부로 전송하지 않는다', async () => {
  for (const input of [
    { headers: { 'content-length': '4097' } },
    { body: { ...valid, email: 'a'.repeat(4097) } },
    { chunks: ['a'.repeat(2000), 'b'.repeat(2097)] },
  ]) {
    const response = await request(input);
    assert.equal(response.status, 413);
    assert.equal(response.calls.length, 0);
  }
});

test('업스트림의 성공 응답이 확인되지 않으면 신청 완료로 표시하지 않는다', async () => {
  for (const upstream of [
    async () => ({ ok: false, status: 400 }),
    async () => ({ ok: false, status: 503 }),
    async () => ({ ok: true, json: async () => ({ ok: false, email: 'sensitive@example.com' }) }),
    async () => ({ ok: true, json: async () => ({ ok: 'true' }) }),
    async () => ({ ok: true, json: async () => { throw new Error('sensitive upstream detail'); } }),
    async () => { throw new Error('sensitive upstream detail'); },
  ]) {
    const response = await request({ upstream });
    assert.equal(response.status, 503);
    assert.equal(response.body.ok, false);
    assert.equal(response.body.code, 'SERVICE_UNAVAILABLE');
    assert.doesNotMatch(JSON.stringify(response.body), /sensitive/);
  }
});

test('접수 서비스의 요청 제한과 타임아웃을 구분한다', async () => {
  const limited = await request({ upstream: async () => ({ ok: false, status: 429 }) });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.code, 'RATE_LIMITED');
  const timeout = await request({
    timeoutMs: 5,
    upstream: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }),
  });
  assert.equal(timeout.status, 504);
  assert.equal(timeout.body.code, 'UPSTREAM_TIMEOUT');
});
