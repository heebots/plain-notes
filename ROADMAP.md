# Roadmap

## Windows alpha

- Local Markdown notes, editing, fast search, offline use, attachments, archive transfer and soft delete.
- English and Korean UI, light and dark themes, opt-in MCP bridge.
- Manually chosen sync folder, optimistic conflicts, previous revisions and read-only conflict copies.
- Portable x64 archive, per-user install helper and local preview of the public website.

## Next milestones

1. **User-owned cloud storage.** Let the user select a private vault folder in a desktop cloud client. Verify offline availability and restore a test vault with notes, attachments, and revision history. Start with one provider and validate others separately.
2. **Mobile UI and local storage.** Design and test a phone layout for browsing, editing, searching, and attaching files. Verify offline edits survive reopening before connecting the mobile app to cloud storage. Evaluate Android and iOS storage access on real devices.
3. **Device sync with baseline security.** Use the provider account with multifactor authentication, a private folder, device locks and local encryption, and an independent backup. Verify interrupted sync, concurrent edits, restored notes, and deletion propagation with a test vault. Define user-held encryption and recovery before using a vault that needs protection from the provider.
4. **Browser and AI capture.** After device sync passes, prototype explicitly saving selected browser text and its source URL. For AI clients, test local MCP with create-only access first and require separate opt-in for search or reading.

## Before public beta

- Test remote access and the Android shell app on physical devices: pairing, editing, attachments, export, reconnecting after the computer sleeps, and removing a device. iPhone uses Safari with the same address.

- Review integrity and security with contributors. Test larger vaults, legacy exports and additional desktop cloud providers.
- Improve rich-editor Markdown compatibility and surface revision history in the UI.
- Validate a signed installer, update workflow and clean Windows 10/11 x64 installation.
- Add stop/resume semantics for large imports, richer Notion metadata mapping and retention controls.

## Later platforms

Evaluate a Tauri desktop wrapper for macOS and Linux after the Markdown format and conflict recovery stabilize. Explore Android and iOS storage and sync constraints before committing to a shared mobile design.

After the initial prototypes, verify one older Intel Retina MacBook Pro against its exact model and macOS version. The current Node.js 24 desktop runtime requires macOS 13.5 or later. Evaluate a browser-based client against a supported host for older Macs before committing to a separate legacy runtime.

## Cloud storage verification

- Google Drive web round trip passed inside the designated test folder. The downloaded folder restored the note, attachment, both revisions, folder, and rebuilt search index.
- Desktop-client live folder sync and cross-device concurrent edits still need separate verification.
- Simulated concurrent offline edits in two independent vault directories. After the canonical file and both history branches converged, History detected the other branch and recovered it as a separate note.
- The desktop-folder prototype reflects externally changed files while open. Direct cloud account setup is tracked in Cloud Account Storage. The desktop OAuth helper is tested against simulated responses. Account sign-in and live cloud writes are not available in this build.

## Browser and AI capture verification

- The Chrome extension prototype passes a selected excerpt and URL to the local app for review. It does not read entire web conversations.
- The local MCP profile exposes note creation by default. Search and read require an explicit opt-in. Validate installation in named browser and AI clients before public release.
- The extension passed inside an isolated Chromium profile. The smoke test calls the registered worker handler directly. The native Chrome context menu and named MCP clients still need validation.

Generate a test vault in a new folder with `node scripts/check-cloud-vault.mjs create <sample-folder>`. On a separate device or after downloading the vault to a new folder, use `node scripts/check-cloud-vault.mjs verify <restored-folder>`. The check covers the note, attachment, current and previous revisions, folder, and rebuilt search index. A local copy tests the vault format. Use a cloud download to verify the provider actually transferred the files.

