// Google Drive access for the browser app through Google Identity Services (token model).
// Tokens last about an hour. The current one is also kept in this browser's storage until it
// expires, so reopening the app (phones close background apps often) does not ask Google again;
// it allows only the Plain Notes folder (drive.file). A fresh one is requested quietly when possible; when Google needs the user (or the browser blocks the pop-up outside a
// click), sync reports it and the next "Sync now" or "Connect" click asks again.

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
let library;
function loadLibrary() {
  library ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve(/** @type {any} */ (window).google);
    script.onerror = () => { library = undefined; reject(Object.assign(new Error('Could not reach Google sign-in. Check the connection and try again.'), {status: 503})); };
    document.head.append(script);
  });
  return library;
}

/** @param {string} clientId */
const KEY = 'plain-notes-drive-token';
const saved = () => { try { const value = JSON.parse(localStorage.getItem(KEY) || 'null'); return value?.token && value.expires > Date.now() ? value : null; } catch { return null; } };
const keep = value => { try { if (value) localStorage.setItem(KEY, JSON.stringify(value)); else localStorage.removeItem(KEY); } catch { /* Storage unavailable: memory only. */ } };

export function webTokens(clientId) {
  let current = saved() || {token: '', expires: 0};
  return {
    /** @param {boolean} interactive */
    async request(interactive) {
      if (current.token && current.expires - Date.now() > 60_000 && !interactive) return current.token;
      const google = await loadLibrary();
      // Never wait forever: a sign-in window that never answers ends the attempt.
      let timer;
      const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('Google sign-in did not answer. Choose Sync now to try again.'), {status: 401})), interactive ? 180_000 : 30_000); });
      return Promise.race([limit, new Promise((resolve, reject) => {
        const client = google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPE,
          prompt: interactive ? '' : 'none',
          callback: response => {
            if (response.error || !response.access_token || !google.accounts.oauth2.hasGrantedAllScopes(response, SCOPE)) {
              reject(Object.assign(new Error(interactive ? 'Google sign-in did not finish. Allow access to the Plain Notes folder and try again.'
                : 'Google needs you to confirm sign-in. Choose Sync now.'), {status: 401}));
              return;
            }
            current = {token: response.access_token, expires: Date.now() + Number(response.expires_in || 3600) * 1000};
            keep(current);
            resolve(current.token);
          },
          error_callback: () => reject(Object.assign(new Error(interactive ? 'The Google sign-in window was closed or blocked. Allow pop-ups for this site and try again.'
            : 'Google needs you to confirm sign-in. Choose Sync now.'), {status: 401})),
        });
        client.requestAccessToken();
      })]).finally(() => clearTimeout(timer));
    },
    /** The current token if it is good for at least another minute, else ''. */
    fresh() { return current.token && current.expires - Date.now() > 60_000 ? current.token : ''; },
    /** Google refused the token: forget it so the next request gets a new one. */
    forget() { current = {token: '', expires: 0}; keep(null); },
    signOut() {
      const token = current.token;
      current = {token: '', expires: 0};
      keep(null);
      if (token) void loadLibrary().then(google => google.accounts.oauth2.revoke(token, () => {})).catch(() => {});
    },
  };
}
