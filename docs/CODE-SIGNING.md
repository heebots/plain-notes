# Code signing the Windows installer

Windows **Smart App Control** blocks unsigned installers outright (no "Run anyway"), and SmartScreen warns about an unknown publisher. Signing is needed before handing the installer to general users.

The portable ZIP runs through the signed Node.js runtime (OpenJS Foundation), so it usually runs before signing is in place. Until then, point Smart App Control users to the ZIP.

Independently of Authenticode, every release file carries a GitHub build provenance attestation. Anyone can check that a download was built by this repository's release workflow:

```
gh attestation verify Plain-Notes-Setup-<version>-x64.exe --repo heebots/plain-notes
```

## Recommended: SignPath Foundation (free for open source)

[SignPath Foundation](https://signpath.org) provides free code signing for open-source projects under an OSI-approved license. Plain Notes is MIT-licensed and built on GitHub-hosted runners, which fits. The certificate's publisher name is "SignPath Foundation".

### Apply

1. Apply at [signpath.org/apply](https://signpath.org/apply) with the repository (`https://github.com/heebots/plain-notes`), the license (MIT), the artifact to sign (`Plain-Notes-Setup-<version>-x64.exe` built by `release.yml`), and the download page.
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

Use one artifact configuration that Authenticode-signs every `.exe` in the uploaded ZIP, for example:

```xml
<artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
  <zip-file>
    <pe-file path="*.exe" max-matches="unbounded"><authenticode-sign /></pe-file>
  </zip-file>
</artifact-configuration>
```

From then on **Create draft release** signs both executables users run:

1. **Uninstaller.** Inno Setup writes the uninstaller while compiling and hands it to its SignTool. A first build collects it (`scripts/inno-sign.ps1 -Mode capture`), SignPath signs it, and a second build puts the signed copy in place (`-Mode apply`; the uninstaller is identical between builds, so it matches by hash). The workflow fails if the signed copy is not used.
2. **Installer.** The finished `Plain-Notes-Setup-*.exe` is sent to SignPath, its signature is checked, and the checksum file is rewritten.

Without the token these steps are skipped and the unsigned build is released as before. A configured PFX certificate (`WINDOWS_CERTIFICATE_BASE64`) takes precedence and signs both files locally. The two-build step has not run against a live SignPath project yet; check the first signed release's uninstaller (`Get-AuthenticodeSignature "$env:LOCALAPPDATA\Programs\Plain Notes\unins000.exe"`).

### Policy text to publish (example)

> Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).
> Only releases built by GitHub Actions from this repository's `main` branch are signed, and each release is approved by the repository owner (@heebots).

## Alternatives

- **Paid OV certificate** (tens to hundreds of dollars a year, hardware token or cloud HSM). With `WINDOWS_CERTIFICATE_BASE64` and `WINDOWS_CERTIFICATE_PASSWORD` (PFX) CI signs both the installer and the uninstaller.
- **Microsoft Artifact Signing** (formerly Trusted Signing, about USD 10 a month). Eligibility for individual developers is limited by region; check before applying.
