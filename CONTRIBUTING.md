# Contributing

Use Node from `.node-version`. Before opening a pull request, run:

~~~text
npm ci
npm run check
npm run typecheck
npm test
npx playwright install chromium
npm run test:web
npm run test:extension
~~~

`npm start` builds the site and serves the app at `http://127.0.0.1:8080/plain-notes/app/`. The tests use a stand-in Google Drive (`test/fake-drive.mjs`), so they never touch a real account.

- Keep code, comments and documentation in English. Put new interface text in `app/strings.mjs` (English and Korean) and in every `app/locales/<code>.json`; `npm test` fails if a language is missing a text.
- User-facing explanations belong on the website (`site/`), developer documentation in the repository. When you change English website text, add the new text to every table in `site/i18n/` (the test lists what is missing; a pull request may use the English text as a placeholder and say so).
- When touching storage or sync, keep existing vaults and ZIP backups readable, and add a test in `test/vault.test.mjs` or `test/drive-sync.test.mjs`.
- Treat imported files and attachments as untrusted input.
- Reproduce import issues with a synthetic export. Never attach personal notes to an issue.

GitHub Actions runs the checks on every push and pull request (`ci.yml`) and CodeQL (`codeql.yml`). **Publish official website** (`pages.yml`) tests and publishes the website and app to GitHub Pages. Run it manually after merging to `main`.
