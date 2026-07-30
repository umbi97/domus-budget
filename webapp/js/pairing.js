// Connecting this device to a budget.
//
// A budget is not chosen from a list: the access code identifies both the
// budget and what its holder may do there. So pairing asks for two things —
// where the server is, and the code — and the server answers with the rest.

import { addBudget, updateBudget, deviceId } from './db.js';
import { APP_ID, APP_NAME } from './config.js';
import { t } from './i18n.js';

// Accepts what a person types off a note: "192.168.1.50:8321",
// "pc-casa.tailnet.ts.net", with or without scheme or trailing slash.
export function normalizeBaseUrl(input) {
  let text = (input || '').trim();
  if (!text) return '';
  if (!/^https?:\/\//i.test(text)) text = `http://${text}`;
  try {
    const url = new URL(text);
    return url.origin;
  } catch {
    return '';
  }
}

// Tells "wrong address" from "wrong code" — two different errors, and the
// difference between a pairing that succeeds and one that gives up.
export async function probeServer(baseUrl) {
  try {
    const response = await fetch(new URL('/api/health', baseUrl), {
      cache: 'no-store',
    });
    if (!response.ok) return false;
    const body = await response.json();
    return body.app === APP_ID;
  } catch {
    return false;
  }
}

export class PairError extends Error {
  constructor(kind, message, retryAfter = 0) {
    super(message);
    this.kind = kind;
    this.retryAfter = retryAfter;
  }
}

async function requestPairing(baseUrl, code, deviceName) {
  const base = normalizeBaseUrl(baseUrl);
  if (!base) {
    throw new PairError('address', t('pairing.invalidAddress'));
  }
  let response;
  try {
    response = await fetch(new URL('/api/pair', base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        device_id: await deviceId(),
        device_name: deviceName,
      }),
    });
  } catch {
    throw new PairError('unreachable', t('pairing.unreachable'));
  }
  if (response.status === 429) {
    const minutes = Math.max(
      1, Math.ceil(Number(response.headers.get('Retry-After') || 900) / 60));
    throw new PairError('rate',
      t('pairing.tooManyAttempts', { count: minutes }), minutes);
  }
  if (response.status === 401) {
    const reachable = await probeServer(base);
    throw reachable
      ? new PairError('code', t('pairing.invalidCode'))
      : new PairError('address',
        t('pairing.notThisApp', { app: APP_NAME }));
  }
  if (!response.ok) {
    throw new PairError('unreachable',
      t('pairing.serverError', { status: response.status }));
  }
  const data = await response.json();
  return {
    remote_uid: data.budget_uid,
    remote_id: data.budget_id,
    name: data.budget_name,
    base_url: base,
    token: data.token,
    role: data.role,
  };
}

export async function pairBudget(baseUrl, code, deviceName = '') {
  return addBudget(await requestPairing(baseUrl, code, deviceName));
}

// Gives a code to a budget this device already holds data for: the replica
// inherited from before access codes existed, or one whose code was revoked.
// Updating in place keeps that replica — and anything still pending in it.
export async function attachCode(budget, baseUrl, code, deviceName = '') {
  const paired = await requestPairing(baseUrl, code, deviceName);
  return updateBudget(budget.key, { ...paired, revoked: false });
}

// Re-checks the stored token at boot: how a device notices that its code was
// revoked, or that its role changed, without waiting for a write to fail.
// Returns 'ok', 'revoked', 'changed' or 'unknown' (server unreachable —
// which is an ordinary state, not a reason to lock anybody out).
export async function refreshSession(budget) {
  if (!budget || !budget.token) return 'unknown';
  let response;
  try {
    response = await fetch(new URL('/api/session', budget.base_url), {
      headers: { Authorization: `Bearer ${budget.token}` },
      cache: 'no-store',
    });
  } catch {
    return 'unknown';
  }
  if (response.status === 401) {
    await updateBudget(budget.key, { revoked: true });
    return 'revoked';
  }
  if (!response.ok) return 'unknown';
  const data = await response.json();
  const patch = {};
  if (data.role !== budget.role) patch.role = data.role;
  if (data.budget_name !== budget.name) patch.name = data.budget_name;
  if (budget.revoked) patch.revoked = false;
  if (!Object.keys(patch).length) return 'ok';
  await updateBudget(budget.key, patch);
  // A role change rewrites what the whole UI may offer: rebuild from scratch.
  return patch.role ? 'changed' : 'ok';
}
