# Third-party notices

Reviewed December 5, 2026. The project is licensed under MIT. Third-party components retain their own terms.

## The app

The app has no third-party runtime code. It uses the browser's own facilities (IndexedDB, DecompressionStream, Web Crypto, service workers). With sync on, it loads Google Identity Services from `accounts.google.com`, under Google's terms. That library is not redistributed. The extension targets Chrome's Manifest V3 APIs.

## Source development and tests

The pinned lockfile contains the following npm dependencies. They are for development and testing only and are not part of the published app.

| Package | Locked version | License |
| --- | --- | --- |
| @types/node | 24.10.1 | MIT |
| undici-types | 7.16.0 | MIT |
| fsevents | 2.3.2 | MIT, optional macOS dependency |
| TypeScript | 5.9.3 | Apache-2.0 |
| Playwright and Playwright Core | 1.62.1 | Apache-2.0 |

Use `npm run check:licenses` when reviewing changes to the lockfile. Review the upstream terms again when adding a package, browser binary, font, codec, or generated asset to a release.

## Feature-level patent screening

- Archives use ZIP with stored entries for output and stored or DEFLATE entries for import. The IETF lists no disclosures directly on RFC 1951. This is a narrow standards check. [IETF disclosure record](https://datatracker.ietf.org/ipr/search/?rfc=1951&submit=rfc)
- Image preview uses the user's browser for PNG, JPEG, GIF, and WebP. Plain Notes does not ship a separate image decoder or encoder. Google's libwebp grant is limited to claims Google can license and the covered implementations. [libwebp patent grant](https://chromium.googlesource.com/webm/libwebp/+/refs/heads/main/PATENTS)
- Apache-2.0 includes a patent grant limited to covered contributor claims. Its scope does not extend to unrelated patents or features of the whole app. [Apache License, section 3](https://www.apache.org/licenses/LICENSE-2.0.html)
- Sync talks to the user's own Google Drive through Google's public API. Importers read formats supplied by the user. Provider terms and brand permissions are separate from software licenses. The app does not include a model, cloud client, proprietary typeface, or third-party editor.
- A keyword search surfaced patent publications about synchronization conflict resolution and website clipping. The implementation keeps both versions as conflict copies rather than merging. The extension sends one explicit selection to the app for review. These publications are leads for a claim review. Their appearance in search does not establish that any claim covers the app. [Synchronization publication](https://patents.google.com/patent/US10540368B2/en) · [Clipping publication](https://patents.google.com/patent/US10444946B2/en)

This is a source and packaging-level review. It does not determine freedom to operate. A freedom-to-operate review requires a jurisdiction-specific search and analysis of active patent claims. Product-name trademark clearance is separate and has not been performed. [WIPO freedom-to-operate guidance](https://www.wipo.int/en/web/patentscope/db/glossary)
