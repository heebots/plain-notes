# Code signing the Windows installer

Windows **Smart App Control** blocks unsigned installers outright (no "Run anyway"), and SmartScreen warns about an unknown publisher. Signing is needed before handing the installer to general users.

The portable ZIP runs through the signed Node.js runtime (OpenJS Foundation), so it usually runs before signing is in place. Until then, point Smart App Control users to the ZIP.

## Recommended: SignPath Foundation (free for open source)

[SignPath Foundation](https://signpath.org) provides free code signing for open-source projects under an OSI-approved license. Plain Notes is MIT-licensed and built on GitHub-hosted runners, which fits. The certificate's publisher name is "SignPath Foundation".

### Apply

1. Apply at [signpath.org/apply](https://signpath.org/apply) with the repository (`https://github.com/heebots/plainnotes`), the license (MIT), the artifact to sign (`Plain-Notes-Setup-<version>-x64.exe` built by `release.yml`), and the download page.
2. Publish a code signing policy in the README or on the website (see below).
3. After approval SignPath sets up an organization, project and signing policy and explains the GitHub integration (Trusted Build System and the SignPath GitHub App).

### After approval

Under **Settings → Secrets and variables → Actions** add:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `SIGNPATH_API_TOKEN` | Submitter API token from SignPath |
| Variable | `SIGNPATH_ORGANIZATION_ID` | SignPath organization ID |
| Variable | `SIGNPATH_PROJECT_SLUG` | Project slug |
| Variable | `SIGNPATH_POLICY_SLUG` | Signing policy slug |

The project's artifact configuration should Authenticode-sign `Plain-Notes-Setup-*.exe` inside `<zip-file>`. From then on **Create draft release** sends the installer to SignPath, waits, checks the signature and attaches the signed installer. Without the token the step is skipped.

### Open item: signing the uninstaller

Inno Setup writes a separate uninstaller (`unins000.exe`) at install time. Signing only the installer leaves the uninstaller unsigned, so Smart App Control may block **Uninstall** in Windows Settings. The next step after approval is to configure Inno Setup's `SignedUninstaller` with SignPath. Until then, Smart App Control users are better served by the portable ZIP.

### Policy text to publish (example)

> Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).
> Only releases built by GitHub Actions from this repository's `main` branch are signed, and each release is approved by the repository owner (@heebots).

## Alternatives

- **Paid OV certificate** (tens to hundreds of dollars a year, hardware token or cloud HSM). With `WINDOWS_CERTIFICATE_BASE64` and `WINDOWS_CERTIFICATE_PASSWORD` (PFX) CI signs both the installer and the uninstaller.
- **Microsoft Artifact Signing** (formerly Trusted Signing, about USD 10 a month). Eligibility for individual developers is limited by region; check before applying.
