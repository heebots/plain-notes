# Windows 설치 파일 코드 서명

서명되지 않은 설치 파일은 Windows **스마트 앱 컨트롤**이 실행 버튼 없이 차단하고, SmartScreen은 "알 수 없는 게시자" 경고를 띄웁니다. 일반 사용자에게 배포하려면 서명이 필요합니다.

포터블 ZIP은 서명된 Node.js 런타임(OpenJS Foundation)으로 실행되므로 서명 전에도 대부분 실행됩니다. 서명이 준비될 때까지는 포터블 ZIP을 우선 안내합니다.

## 추천: SignPath Foundation (오픈소스 무료)

[SignPath Foundation](https://signpath.org)은 OSI 승인 라이선스의 오픈소스 프로젝트에 무료로 코드 서명 인증서를 제공합니다. Plain Notes는 MIT 라이선스이고 GitHub Actions(GitHub 호스팅 러너)에서 빌드하므로 조건에 맞습니다. 서명 인증서의 게시자 이름은 "SignPath Foundation"으로 표시됩니다.

### 신청

1. [signpath.org/apply](https://signpath.org/apply)에서 신청합니다. 보통 다음을 묻습니다.
   - 저장소: `https://github.com/heebots/plainnotes`
   - 라이선스: MIT
   - 서명할 파일: GitHub Actions `release.yml`이 만드는 `Plain-Notes-Setup-<버전>-x64.exe`
   - 프로젝트 설명, 다운로드 페이지(릴리스 페이지), 코드 서명 정책 페이지
2. 프로젝트 조건으로 **코드 서명 정책**을 README나 웹사이트에 공개해야 합니다. 아래 "공개할 서명 정책" 문구를 쓰면 됩니다.
3. 승인되면 SignPath에서 조직(Organization), 프로젝트, 서명 정책이 만들어지고 GitHub 연동(Trusted Build System, SignPath GitHub App)을 안내받습니다.

### 승인 후 설정 (한 번만)

GitHub 저장소 **Settings → Secrets and variables → Actions**에서:

| 종류 | 이름 | 값 |
| --- | --- | --- |
| Secret | `SIGNPATH_API_TOKEN` | SignPath에서 발급한 제출용 API 토큰 |
| Variable | `SIGNPATH_ORGANIZATION_ID` | SignPath 조직 ID |
| Variable | `SIGNPATH_PROJECT_SLUG` | 프로젝트 슬러그 (예: `plainnotes`) |
| Variable | `SIGNPATH_POLICY_SLUG` | 서명 정책 슬러그 (예: `release-signing`) |

SignPath 프로젝트의 Artifact Configuration은 업로드된 설치 파일 하나를 서명하도록 `<zip-file>` 안의 `Plain-Notes-Setup-*.exe`에 Authenticode 서명을 지정합니다. 그 다음부터 **Create draft release**를 실행하면 CI가 설치 파일을 SignPath에 보내 서명을 받아 릴리스에 붙입니다. 토큰이 없으면 이 단계는 건너뜁니다.

### 남은 과제: 제거 프로그램 서명

Inno Setup은 설치할 때 제거 프로그램(`unins000.exe`)을 따로 만듭니다. 설치 파일만 서명하면 제거 프로그램은 서명되지 않아, 스마트 앱 컨트롤이 켜진 PC에서는 Windows 설정의 "제거"가 막힐 수 있습니다. 승인 후 SignPath와 상의해 Inno Setup의 `SignedUninstaller` 방식(제거 프로그램도 서명)으로 설정하는 것이 다음 단계입니다. 그 전까지 스마트 앱 컨트롤 사용자는 포터블 ZIP을 쓰는 것이 안전합니다.

### 공개할 서명 정책 (예시)

> Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).
> 서명은 GitHub Actions에서 이 저장소의 `main` 브랜치 소스로 빌드한 릴리스에만 적용됩니다. 릴리스는 저장소 소유자(@heebots)가 승인합니다.

## 다른 방법

- **유료 OV 인증서**: 연 수십~수백 달러. 하드웨어 토큰이나 클라우드 HSM이 필요하고, 새 인증서는 평판이 쌓일 때까지 경고가 남을 수 있습니다. `WINDOWS_CERTIFICATE_BASE64`, `WINDOWS_CERTIFICATE_PASSWORD` 시크릿이 있으면 CI가 설치 파일과 제거 프로그램을 모두 서명합니다 (PFX 형식일 때).
- **Microsoft Artifact Signing (구 Trusted Signing)**: 월 약 10달러. 개인 개발자 신청 가능 지역이 제한되어 있으니 신청 전에 확인하세요.
