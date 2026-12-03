// Pairing page served to devices that reach Plain Notes through a reverse proxy
// before they have a device credential. A successful pairing sets an HttpOnly
// cookie and opens the app.
const korean = (navigator.language || '').toLowerCase().startsWith('ko');
const text = korean ? {
  intro: 'Plain Notes가 실행 중인 컴퓨터에서 설정 → 다른 기기를 열고 \'기기 연결\'을 누르세요. 표시된 코드를 입력하세요.',
  code: '연결 코드', name: '이 기기 이름', submit: '연결', defaultName: '내 휴대폰', working: '연결하는 중…',
} : {intro: '', code: 'Pairing code', name: 'Name for this device', submit: 'Pair', defaultName: 'My phone', working: 'Pairing…'};
const $ = id => /** @type {HTMLElement} */ (document.getElementById(id));
if (korean) {
  document.documentElement.lang = 'ko';
  $('pairIntro').textContent = text.intro;
}
$('codeLabel').textContent = text.code;
$('nameLabel').textContent = text.name;
$('pairSubmit').textContent = text.submit;
const name = /** @type {HTMLInputElement} */ ($('name'));
name.placeholder = text.defaultName;
if (matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.dataset.theme = 'dark';
$('pairForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = /** @type {HTMLButtonElement} */ ($('pairSubmit'));
  button.disabled = true;
  button.textContent = text.working;
  $('pairError').textContent = '';
  try {
    const response = await fetch('/api/pair', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({code: /** @type {HTMLInputElement} */ ($('code')).value, name: name.value || text.defaultName}),
    });
    if (response.ok) { location.replace('/'); return; }
    const {error} = await response.json().catch(() => ({}));
    $('pairError').textContent = error || response.statusText;
  } catch (error) {
    $('pairError').textContent = error.message;
  }
  button.disabled = false;
  button.textContent = text.submit;
});
