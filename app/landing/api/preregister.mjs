const UPSTREAM_URL = 'https://gromo-early-access.vercel.app/api/preregister';
const MAX_BODY_BYTES = 4096;
const ALLOWED_FIELDS = new Set(['email', 'platform', 'ageConfirmed', 'consent', 'website']);

const ERRORS = {
  METHOD_NOT_ALLOWED: [405, '사전예약은 신청 버튼으로 보내 주세요.'],
  UNSUPPORTED_MEDIA_TYPE: [415, '신청 내용을 다시 확인해 주세요.'],
  PAYLOAD_TOO_LARGE: [413, '신청 내용이 너무 길어요. 다시 확인해 주세요.'],
  INVALID_REQUEST: [400, '이메일, 사용할 기기와 필수 동의를 확인해 주세요.'],
  RATE_LIMITED: [429, '신청이 잠시 몰리고 있어요. 잠시 후 다시 시도해 주세요.'],
  SERVICE_UNAVAILABLE: [503, '신청을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.'],
  UPSTREAM_TIMEOUT: [504, '응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.'],
};

class RequestError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function respond(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

function fail(res, code) {
  const [status, message] = ERRORS[code];
  respond(res, status, { ok: false, code, message });
}

function parseBody(value) {
  const text = Buffer.isBuffer(value) ? value.toString('utf8') : value;
  const serialized = typeof text === 'string' ? text : JSON.stringify(text);
  if (serialized === undefined) throw new RequestError('INVALID_REQUEST');
  if (Buffer.byteLength(serialized) > MAX_BODY_BYTES) {
    throw new RequestError('PAYLOAD_TOO_LARGE');
  }
  try {
    return typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    throw new RequestError('INVALID_REQUEST');
  }
}

async function readBody(req) {
  if (Number(req.headers?.['content-length']) > MAX_BODY_BYTES) {
    throw new RequestError('PAYLOAD_TOO_LARGE');
  }
  if (req.body !== undefined) return parseBody(req.body);

  const raw = await new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    const cleanup = () => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('aborted', onError);
    };
    const onError = () => {
      cleanup();
      reject(new RequestError('INVALID_REQUEST'));
    };
    const onData = (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        cleanup();
        req.resume();
        reject(new RequestError('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(buffer);
    };
    const onEnd = () => {
      cleanup();
      resolve(Buffer.concat(chunks));
    };
    req.on('error', onError);
    req.on('aborted', onError);
    req.on('data', onData);
    req.on('end', onEnd);
  });
  return parseBody(raw);
}

function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  if (Object.keys(body).some((key) => !ALLOWED_FIELDS.has(key))) return null;
  if (body.ageConfirmed !== true || body.consent !== true) return null;
  if (body.platform !== 'ios' && body.platform !== 'android') return null;
  if (body.website !== undefined && body.website !== '') return null;
  if (typeof body.email !== 'string') return null;

  const email = body.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const [local, domain] = email.split('@');
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return null;
  }
  if (!domain.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    return null;
  }

  return { email, platform: body.platform, ageConfirmed: true, consent: true, website: '' };
}

export function createPreregisterHandler({ fetchImpl = globalThis.fetch, timeoutMs = 12_000 } = {}) {
  return async function preregister(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      fail(res, 'METHOD_NOT_ALLOWED');
      return;
    }
    const contentType = req.headers?.['content-type'];
    if (typeof contentType !== 'string' || contentType.split(';')[0].trim().toLowerCase() !== 'application/json') {
      fail(res, 'UNSUPPORTED_MEDIA_TYPE');
      return;
    }

    let payload;
    try {
      payload = validate(await readBody(req));
    } catch (error) {
      fail(res, error instanceof RequestError ? error.code : 'INVALID_REQUEST');
      return;
    }
    if (!payload) {
      fail(res, 'INVALID_REQUEST');
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const upstream = await fetchImpl(UPSTREAM_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: controller.signal,
      });
      if (!upstream.ok) {
        fail(res, upstream.status === 429 ? 'RATE_LIMITED' : 'SERVICE_UNAVAILABLE');
        return;
      }
      const result = await upstream.json();
      if (result?.ok !== true) {
        fail(res, 'SERVICE_UNAVAILABLE');
        return;
      }
      respond(res, 200, { ok: true });
    } catch {
      fail(res, controller.signal.aborted ? 'UPSTREAM_TIMEOUT' : 'SERVICE_UNAVAILABLE');
    } finally {
      clearTimeout(timeout);
    }
  };
}

export default createPreregisterHandler();
