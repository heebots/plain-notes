const startupTitle = document.getElementById('startupTitle');
const startupMessage = document.getElementById('startupMessage');
const startupLink = document.getElementById('startupLink');
const sessionToken = document.querySelector('meta[name="plain-notes-session"]').getAttribute('content');

if (location.protocol === 'file:' || !/^[a-f0-9]{64}$/.test(sessionToken)) {
  startupTitle.textContent = 'Open the Plain Notes app';
  startupMessage.textContent = 'Double-click Start Plain Notes.cmd in the extracted Windows folder. Use the address it shows to open your notes.';
  startupLink.hidden = false;
} else {
  import('./app.mjs').then(module => module.start()).catch(error => {
    startupTitle.textContent = 'Plain Notes could not connect';
    startupMessage.textContent = 'Keep the launcher window open and reload this page. ' + (error.message || '');
    startupLink.textContent = 'Reload Plain Notes';
    startupLink.setAttribute('href', location.href);
    startupLink.hidden = false;
  });
}
