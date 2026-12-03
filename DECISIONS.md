# Technical decisions and open items

| Decision | Rationale and follow-up |
| --- | --- |
| Node.js 24 and browser shell for alpha | The build host had a working Node runtime and FTS5 but no Rust toolchain. A dependency-free runtime and pinned Windows x64 bundle let us test the whole stack locally. For a native window, evaluate Tauri 2 with the required Windows C++ build tools, Rust and WebView2, plus per-platform packaging. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) |
| DOM, CSS and checked JavaScript | The prototype needs no front-end build or runtime dependencies. TypeScript checkJs covers the app, services and Node scripts. Stricter typing of API responses is a follow-up. |
| Inline rich-text editing over Markdown | Basic formatting is displayed and edited in one surface. Markdown remains canonical, and unchanged rendered blocks retain their source when other paragraphs are edited. CommonMark parity, richer paste support and TipTap evaluation are open. |
| Markdown files plus rebuildable FTS5 | Users can copy or read notes without the app. A per-process in-memory index avoids conflicting SQLite database files inside synced folders. Incremental indexing and performance benchmarks are open. |
| Cloud provider desktop folders | A single folder model works without provider accounts inside the app, app-owned secrets or an OAuth backend. Real provider timing, silent overwrites, interrupted downloads and simultaneous offline edits need a third-party matrix. There is no explicit distributed merge or sync status. |
| MCP subset and manual capture | Search, read and additive capture run over stdio with no vendor API. Future work includes SDK adoption, current protocol support, client interoperability, and a review-before-save browser extension using minimal host permissions. |
| Portable ZIP and per-user install helper | The build bundles checksum-pinned official Node x64 and its license. A signed MSI or native setup executable, automatic updates and Windows ARM64 are open. Build inputs are pinned. ZIP timestamps are not normalized across machines. |
| Local-only delivery | The Pages draft and workflows ship as source. Repository creation, a published download URL and live site deployment are pending the owner's first GitHub release. |

## Execution stages

1. Verify the runtime, loopback and SQLite FTS5, then implement the vault and local API.
2. Connect the editor, search, navigation, settings, attachments and file exchange.
3. Add capture, MCP, conflict handling, Windows packaging and the static site.
4. Verify an isolated test vault, run automated tests, syntax and type checks, and smoke-test the Windows bundle before handing over the alpha.

