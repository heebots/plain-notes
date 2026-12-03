# Third-party notices

Reviewed December 1, 2026. The project is licensed under MIT. Third-party components retain their own terms.

## Windows download

| Component | Use and license |
| --- | --- |
| Node.js 24.22.3 | The official Windows x64 executable is redistributed without modification. Node.js uses MIT for its own code. Its distribution includes third-party components with their own notices, including V8, OpenSSL, ICU, and zlib. The complete upstream license file is shipped unchanged as `runtime/LICENSE`. [Versioned notice](https://github.com/nodejs/node/blob/v24.22.3/LICENSE) |
| SQLite | The app accesses SQLite and FTS5 through Node's `node:sqlite`. The SQLite project dedicates its deliverable code to the public domain. [SQLite copyright statement](https://www.sqlite.org/copyright.html) |

The app has no npm runtime dependencies. Chrome, Chrome for Testing, Playwright browser downloads, cloud desktop clients, system fonts, and Windows components are not redistributed in the Windows download. The Windows launcher uses OS facilities already installed on the device. The extension targets the browser's Manifest V3 APIs.

## Source development and tests

The pinned lockfile contains the following npm dependencies. They are for development and testing, and their binaries and package directories are outside the shipped app.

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
- The cloud-folder workflow uses files transferred by the user's provider client. Importers read formats supplied by the user. Provider terms and brand permissions are separate from software licenses. The app does not include a model, cloud client, proprietary typeface, or third-party editor.
- A keyword search surfaced patent publications about synchronization conflict resolution and website clipping. The implementation reviewed here relies on the user's sync client and keeps local revision files for manual recovery. The extension sends one explicit selection for local review. These publications are leads for a claim review. Their appearance in search does not establish that any claim covers the app. [Synchronization publication](https://patents.google.com/patent/US10540368B2/en) · [Clipping publication](https://patents.google.com/patent/US10444946B2/en)

This is a source and packaging-level review. It does not determine freedom to operate. A freedom-to-operate review requires a jurisdiction-specific search and analysis of active patent claims. Product-name trademark clearance is separate and has not been performed. [WIPO freedom-to-operate guidance](https://www.wipo.int/en/web/patentscope/db/glossary)
