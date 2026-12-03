import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// Google sign-in for the desktop app: OAuth 2.0 for installed apps with PKCE and a
// loopback redirect to the app's own local address. Only the drive.file scope is
// requested, so Plain Notes can reach the files it creates and nothing else.

export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const endpoints = {
  authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  revoke: 'https://oauth2.googleapis.com/revoke',
};

/**
 * Start an authorization with an expiring, single-use callback.
 * @param {{clientId: string, clientSecret?: string, redirectUri: string}} config
 * @param {{request?: typeof fetch, urls?: typeof endpoints}} [options]
 */
export function beginAuthorization(config, {request = fetch, urls = endpoints} = {}) {
  const {clientId, clientSecret, redirectUri} = config;
  const redirect = new URL(redirectUri);
  if (!clientId || redirect.protocol !== 'http:' || redirect.hostname !== '127.0.0.1' || !redirect.port ||
      redirect.username || redirect.password || redirect.search || redirect.hash) {
    throw new Error('Invalid desktop OAuth configuration.');
  }
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const expires = Date.now() + 10 * 60_000;
  let consumed = false;
  const authorization = new URL(urls.authorization);
  authorization.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, state,
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    access_type: 'offline', prompt: 'consent',
  }).toString();
  return {
    url: authorization.href,
    /** @param {URL} callback */
    async complete(callback) {
      const received = Buffer.from(callback.searchParams.get('state') ?? '');
      const expected = Buffer.from(state);
      if (consumed || Date.now() >= expires || callback.origin !== redirect.origin || callback.pathname !== redirect.pathname ||
          callback.searchParams.getAll('state').length !== 1 || received.length !== expected.length || !timingSafeEqual(received, expected)) {
        throw Object.assign(new Error('This sign-in link expired or was already used. Start again from Settings.'), {status: 400});
      }
      consumed = true;
      const code = callback.searchParams.get('code');
      if (callback.searchParams.has('error') || !code) throw Object.assign(new Error('Google sign-in was cancelled.'), {status: 400});
      const body = new URLSearchParams({grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier});
      if (clientSecret) body.set('client_secret', clientSecret);
      const response = await request(urls.token, {method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(15_000)});
      if (!response.ok) throw Object.assign(new Error('Google rejected the sign-in.'), {status: 502});
      const token = await response.json();
      if (typeof token?.refresh_token !== 'string' || typeof token?.access_token !== 'string') {
        throw Object.assign(new Error('Google did not return a long-lived sign-in. Try again.'), {status: 502});
      }
      if (typeof token.scope === 'string' && !token.scope.split(' ').includes(SCOPE)) {
        throw Object.assign(new Error('Allow Plain Notes to use its own files in Google Drive, then try again.'), {status: 400});
      }
      return token;
    },
  };
}

/**
 * Exchange a refresh token for a short-lived access token.
 * @param {{clientId: string, clientSecret?: string, refreshToken: string}} credentials
 */
export async function refreshAccess({clientId, clientSecret, refreshToken}, {request = fetch, urls = endpoints} = {}) {
  const body = new URLSearchParams({grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId});
  if (clientSecret) body.set('client_secret', clientSecret);
  const response = await request(urls.token, {method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(15_000)});
  if (response.status === 400 || response.status === 401) {
    throw Object.assign(new Error('Google sign-in expired. Connect Google Drive again in Settings.'), {status: 401, signedOut: true});
  }
  if (!response.ok) throw Object.assign(new Error('Google sign-in is temporarily unavailable.'), {status: 503, retry: true});
  const token = await response.json();
  return {accessToken: token.access_token, expires: Date.now() + (Number(token.expires_in) || 3600) * 1000 - 60_000};
}

export async function revoke(tokenValue, {request = fetch, urls = endpoints} = {}) {
  await request(urls.revoke + '?' + new URLSearchParams({token: tokenValue}), {method: 'POST', signal: AbortSignal.timeout(10_000)}).catch(() => null);
}
