import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRichMarkup } from '../app/rich-format.mjs';

// Each input must come out without script, event handlers, foreign URLs or active elements.
const attacks = [
  '<img src=x onerror=alert(1)>',
  '<img src="attachment:' + 'a'.repeat(64) + '" onerror="alert(1)">',
  '<a href="javascript:alert(1)">x</a>',
  '<a href="JaVaScRiPt:alert(1)">x</a>',
  '<a href="&#106;avascript:alert(1)">x</a>',
  '<a href=" javascript:alert(1)">x</a>',
  '<a href="data:text/html,<script>alert(1)</script>">x</a>',
  '<a href="vbscript:msgbox(1)">x</a>',
  '<script>alert(1)</script>',
  '<svg onload=alert(1)>',
  '<svg><script>alert(1)</script></svg>',
  '<iframe src="https://example.com"></iframe>',
  '<object data="x"></object><embed src="x">',
  '<math><mtext><img src=x onerror=alert(1)></mtext></math>',
  '<p style="background:url(javascript:alert(1))">x</p>',
  '<p style="color:expression(alert(1))">x</p>',
  '<p style="color:red;background-image:url(https://evil.example/x.png)">x</p>',
  '<div style="width:100%;position:fixed;top:0">x</div>',
  '<p/onclick=alert(1)>x</p>',
  '<p onclick="alert(1)" onmouseover=alert(2)>x</p>',
  '<a href="https://ok.example" onclick="alert(1)">x</a>',
  '<input type="text" autofocus onfocus=alert(1)>',
  '<input type="checkbox" onchange=alert(1)>',
  '<form action="https://evil.example"><button>go</button></form>',
  '<base href="https://evil.example/">',
  '<meta http-equiv="refresh" content="0;url=https://evil.example">',
  '<link rel="stylesheet" href="https://evil.example/x.css">',
  '<style>body{background:url(https://evil.example)}</style>',
  '<!--<img src=x onerror=alert(1)>-->',
  '<<script>script>alert(1)<</script>/script>',
  '<img src="https://evil.example/track.png">',
  '<img srcset="https://evil.example/a.png 1x">',
  '<td background="https://evil.example/x.png">x</td>',
  '<custom-element onclick=alert(1)>x</custom-element>',
  '<p title="x" onclick=alert(1)//">x</p>',
  '<p ="" onclick=alert(1)>x</p>',
  '<img src=`x` onerror=alert(1)>',
  '<a href="https://ok.example"\nonclick="alert(1)">x</a>',
];

for (const input of attacks) {
  test('sanitizer neutralizes: ' + input.slice(0, 60), () => {
    const output = cleanRichMarkup(input);
    assert.doesNotMatch(output, /<[^>]*\son[a-z]+\s*=/i, 'event handler survived: ' + output);
    assert.doesNotMatch(output, /<(script|svg|math|iframe|object|embed|form|button|base|meta|link|style|custom-element)\b/i, 'active element survived: ' + output);
    assert.doesNotMatch(output, /(href|src|srcset|background|action)\s*=\s*"(?!https?:\/\/ok\.example)/i, 'unexpected URL attribute: ' + output);
    assert.doesNotMatch(output, /style="[^"]*(url\(|expression\(|position:)/i, 'unsafe style survived: ' + output);
    assert.doesNotMatch(output, /<input(?![^>]*type="checkbox")/i, 'non-checkbox input survived: ' + output);
  });
}

test('sanitizer keeps ordinary formatting', () => {
  const output = cleanRichMarkup('<p style="text-align:center;color:#a04038">Hi <strong>there</strong> <a href="https://ok.example/x">link</a></p>');
  assert.equal(output, '<p style="text-align:center;color:#a04038">Hi <strong>there</strong> <a href="https://ok.example/x" target="_blank" rel="noopener noreferrer">link</a></p>');
});
