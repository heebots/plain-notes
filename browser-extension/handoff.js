(() => {
  if (!['http://127.0.0.1:43147', 'http://127.0.0.1:43148'].includes(location.origin)) return;
  const id = /^#plain-notes-capture=([a-f0-9-]{36})$/.exec(location.hash)?.[1];
  const dialog = document.getElementById('selectionCaptureDialog');
  if (!id || !dialog) return;
  const deliver = async () => {
    const capture = await chrome.runtime.sendMessage({type: 'plain-notes-capture', id}).catch(() => null);
    if (!capture) return;
    document.addEventListener('plain-notes-capture-accepted', async () => {
      await chrome.runtime.sendMessage({type: 'plain-notes-capture', id, consume: true}).catch(() => {});
      history.replaceState(null, '', location.pathname + location.search);
    }, {once: true});
    document.dispatchEvent(new CustomEvent('plain-notes-capture', {detail: capture}));
  };
  if (document.documentElement.dataset.captureReady === 'true') void deliver();
  else {
    const observer = new MutationObserver(() => {
      if (document.documentElement.dataset.captureReady !== 'true') return;
      observer.disconnect();
      void deliver();
    });
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ['data-capture-ready']});
  }
})();
