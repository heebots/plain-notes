// Run by the uninstaller when the user chooses to delete their data: withdraw this
// computer's Google sign-in so the removed app leaves no working access to Drive behind.
// Only Google's revocation endpoint is contacted, and only if a sign-in exists.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const data = process.env.PLAIN_NOTES_DATA || join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'Plain Notes');
let account = null;
try { account = JSON.parse(readFileSync(join(data, 'google-account.json'), 'utf8')); } catch { /* Not connected. */ }
if (typeof account?.refreshToken === 'string') {
  await fetch('https://oauth2.googleapis.com/revoke?' + new URLSearchParams({token: account.refreshToken}),
    {method: 'POST', signal: AbortSignal.timeout(8000)}).catch(() => null);
}
