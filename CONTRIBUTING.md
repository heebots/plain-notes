# Contributing

Use Node from .node-version. Run npm ci, npm run check, npm run typecheck and npm test before opening a pull request. Use a disposable vault for manual tests. Reproduce import issues with a synthetic export and include the export format, operating system and expected metadata.

Keep code, technical comments and technical documentation in English. Put user-facing UI strings in app/strings.mjs and update both locales. When touching storage, preserve compatibility with existing Markdown, test external edits and verify that interrupted work can be recovered. Treat attachment and archive contents as untrusted input.

## First GitHub project

1. Create an empty GitHub repository. Start with visibility **Private** while reviewing the alpha. Leave GitHub's README, gitignore and license generation off, since the source already contains those files.
2. In a terminal in the source directory, run the following. Replace OWNER and REPOSITORY in the remote URL. Check the staged file list before committing so it contains only the source and documentation.

~~~text
git init -b main
git add .
git status --short
git commit -m "Create Plain Notes Windows alpha"
git remote add origin https://github.com/OWNER/REPOSITORY.git
git push -u origin main
~~~

3. Open the repository's **Actions** tab and check the CI result. It builds an unsigned Windows package artifact after Windows and Ubuntu tests pass. No public release or Pages deployment is triggered by the push.
4. When ready, run **Create Windows draft release** from Actions. Review and test the artifact, then publish the release manually from GitHub Releases when you choose. Switch repository visibility only when you are ready to share.
5. Add a visible **Download for Windows** button in site/install.html using the published Windows ZIP asset URL. Enable GitHub Actions as the Pages deployment source in repository **Settings → Pages**, then run **Publish official website** from Actions. The workflow deploys the site/ directory. [GitHub Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

Avoid committing local notes, exports, private logs and unpublished AI conversations. Keep the portable ZIP as a release asset.

