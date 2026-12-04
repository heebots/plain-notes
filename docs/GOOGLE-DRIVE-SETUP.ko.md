# Google Drive 동기화 설정 (배포하는 사람이 한 번만)

Plain Notes는 사용자 자신의 Google Drive로 모든 기기를 동기화합니다. Plain Notes 서버는 없습니다. 배포용 빌드가 Google에 로그인하려면 Google Cloud 프로젝트 하나와 OAuth 클라이언트 두 개가 필요합니다. 일반 사용자는 이 과정을 하지 않습니다.

앱은 `drive.file` 권한만 요청합니다. 앱이 만든 파일만 다룰 수 있고 사용자의 다른 Drive 파일은 볼 수 없습니다. Google은 이 권한을 "민감하지 않음"으로 분류합니다.

## 1. 프로젝트와 동의 화면

1. [Google Cloud 콘솔](https://console.cloud.google.com/)에서 프로젝트를 만듭니다 (예: `plain-notes`).
2. **API 및 서비스 → 라이브러리**에서 **Google Drive API**를 사용 설정합니다.
3. **Google 인증 플랫폼 → 브랜딩**: 앱 이름 `Plain Notes`, 지원 이메일, 로고, 홈페이지 `https://heebots.github.io/plainnotes/`, 개인정보처리방침 `https://heebots.github.io/plainnotes/privacy.html`. 사용자 유형은 **외부**. (웹사이트는 저장소의 Actions → **Publish official website**로 게시합니다.)
4. **데이터 액세스**: `.../auth/drive.file` 하나만 추가합니다.
5. **대상**: 테스트 중에는 내 Google 계정을 테스트 사용자로 추가합니다. 공개 전에 **앱 게시**를 눌러야 누구나 로그인할 수 있습니다. 동의 화면에 앱 이름·로고를 보이게 하는 브랜드 인증을 권장합니다.

## 2. PC용 클라이언트

1. **클라이언트 → 클라이언트 만들기 → 데스크톱 앱**, 이름 `Plain Notes desktop`.
2. 클라이언트 ID와 보안 비밀을 복사합니다. 설치형 앱에서는 비밀로 취급되지 않지만 저장소에는 넣지 마세요.
3. GitHub 저장소 시크릿 `GOOGLE_DESKTOP_CLIENT_ID`, `GOOGLE_DESKTOP_CLIENT_SECRET`을 추가하면 릴리스 빌드에 자동으로 들어갑니다.
4. 개발 중에는 `PLAIN_NOTES_GOOGLE_CLIENT_ID`, `PLAIN_NOTES_GOOGLE_CLIENT_SECRET` 환경 변수를 설정하고 실행합니다.

## 3. Android용 클라이언트

1. **클라이언트 만들기 → Android**, 패키지 이름 `org.plainnotes.app`.
2. 서명 키의 SHA-1 지문: `keytool -list -v -keystore plain-notes-release.jks -alias plain-notes`. 디버그 빌드로 시험하려면 디버그 키(`~/.android/debug.keystore`, 비밀번호 `android`)의 SHA-1로 클라이언트를 하나 더 만듭니다.
3. 앱 코드에는 넣을 것이 없습니다. Google Play 서비스가 패키지 이름과 서명으로 앱을 확인합니다.

두 클라이언트는 **같은 프로젝트**에 있어야 합니다. `drive.file`로 만든 파일은 프로젝트에 속하므로, 그래야 휴대폰과 PC가 같은 폴더를 봅니다.

## 4. 앱 게시 (공개 전에 꼭)

**테스트 중** 상태에서는 등록한 테스트 사용자(최대 100명)만 로그인할 수 있고, **Google 로그인이 7일마다 만료**됩니다. 만료되면 앱에 로그인 만료 안내가 나오고 다시 연결해야 합니다. 일반 사용자에게 배포하기 전에:

1. 브랜딩 페이지의 홈페이지·개인정보처리방침 링크를 채우고 웹사이트를 게시합니다.
2. **대상 → 앱 게시**를 누릅니다. `drive.file`은 민감하지 않은 범위라 별도 심사 없이 바로 게시됩니다.
3. 동의 화면에 앱 이름과 로고를 보이게 하려면 **브랜드 인증**을 요청합니다 (선택, 며칠 소요).

게시 후 이미 받은 로그인은 자동으로 연장되지 않으니, 테스트하던 기기는 한 번 다시 연결하세요.

## 이 저장소의 현재 상태 (2026-12-04)

- 프로젝트 `plain-notes-516407`, Drive API 사용 설정, 범위 `drive.file`만 등록
- 클라이언트: `Plain Notes desktop`(데스크톱), `Plain Notes Android`(패키지 `org.plainnotes.app`, 릴리스 키 SHA-1 `15:C5:38:…:89:FB`)
- 게시 상태: **테스트 중** (테스트 사용자 1명) → 공개 전에 위 4번 필요
