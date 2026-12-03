// Ask a running Plain Notes to stop, so the installer or uninstaller can replace its files.
// Only the loopback app on the default ports is contacted.
for (const port of [43147, 43148]) {
  const origin = 'http://127.0.0.1:' + port;
  const page = await fetch(origin + '/', {signal: AbortSignal.timeout(1500)}).catch(() => null);
  if (!page?.headers.get('X-Plain-Notes-Version')) { await page?.body?.cancel().catch(() => {}); continue; }
  const token = (await page.text()).match(/name="plain-notes-session" content="([a-f0-9]{64})"/)?.[1];
  if (token) await fetch(origin + '/api/quit', {method: 'POST', headers: {'X-Plain-Notes': token}, signal: AbortSignal.timeout(3000)}).catch(() => null);
}
