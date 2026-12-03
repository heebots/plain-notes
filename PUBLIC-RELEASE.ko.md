# Plain Notes 공개 준비 기준

배포 형태: **GitHub 오픈소스 공개** + 일반 사용자에게 **Windows 설치 파일과 Android APK 직접 배포** (스토어 없음). 동기화는 사용자 자신의 컴퓨터가 서버 역할을 하는 방식입니다.

## 1단계 · GitHub 공개 (알파, 개발자·얼리어답터 대상)

아래가 모두 충족되면 공개할 수 있습니다.

| 항목 | 기준 | 상태 |
| --- | --- | --- |
| 테스트 | CI에서 Windows·Ubuntu 단위 테스트, typecheck, 브라우저·확장 e2e 통과 | 저장소 첫 푸시 후 확인 |
| 빌드 | CI가 설치 파일, 포터블 ZIP, Android 디버그 APK를 만든다 | 저장소 첫 푸시 후 확인 |
| 비밀값 | 저장소에 키·인증서·개인 경로 없음, `.gitignore`에 키 파일 형식 포함 | 확인 완료 |
| 보안 신고 | GitHub **Private vulnerability reporting** 켜기, SECURITY.md 안내 | 공개 직전 설정 |
| 안내 | README 첫 화면에 "알파 · 중요한 노트는 따로 백업" 명시 | 완료 |
| 라이선스 | MIT, 서드파티 고지 (Node.js 런타임) | 완료 |

권장: GitHub Actions의 `uses:` 항목을 태그 대신 커밋 SHA로 고정하고, Dependabot(Actions)을 켭니다.

## 2단계 · 일반 사용자 배포 (베타)

| 항목 | 기준 | 비고 |
| --- | --- | --- |
| Windows 서명 | 설치 파일을 코드 서명 (SmartScreen 경고 감소) | Azure Trusted Signing(월 약 10달러) 또는 OV 인증서. `WINDOWS_CERTIFICATE_*` 시크릿 추가 시 CI가 자동 서명 |
| Android 서명 | 릴리스 키로 APK 서명, 인증서 SHA-256 지문을 릴리스 페이지에 공개 | `ANDROID_KEYSTORE_*` 시크릿. 키를 잃어버리면 업데이트 불가 → 오프라인 백업 필수 |
| 실기기 검증 | 깨끗한 Windows 10·11에서 설치 → 업데이트 → 제거, 실제 Android 2대 이상에서 연결·편집·첨부·내보내기 | BETA-VALIDATION.md에 기록 |
| 원격 접속 검증 | Tailscale Serve로 휴대폰 연결, 컴퓨터 절전·재시작 후 재연결, 기기 연결 해제 | |
| 데이터 안전 | 큰 ENEX·Obsidian 자료 가져오기, 백업 복원, 충돌 시 사본 저장 | |
| 업데이트 안내 | 앱에 새 버전 알림(릴리스 페이지 링크) 또는 릴리스 노트 구독 방법 안내 | 자동 업데이트는 서명 이후 |
| 개인정보 | 개인정보 처리방침 (수집 없음, 서버 없음, Tailscale 사용 시 Tailscale 정책 적용) | GitHub Pages에 게시 |
| 지원 | 이슈 템플릿, 연락처, 알려진 제한 목록 | |
| 비공개 베타 | 10~30명, 2~4주, 데이터 손실·보안 문제 0건 | |

## 3단계 · 안정판 (1.0)

외부 보안 검토(특히 원격 접속·가져오기 파서), 자동 업데이트(서명 검증), 접근성 점검, 장기 사용 데이터(수천 개 노트·수 GB 첨부)에서의 성능 확인.

## 현재 알려진 제한

- 다른 기기 사용에는 HTTPS 리버스 프록시(Tailscale Serve 권장)가 필요하고, 컴퓨터가 켜져 있어야 합니다. 휴대폰 오프라인 편집은 지원하지 않습니다.
- iOS 앱은 없습니다. iPhone은 Safari에서 같은 주소로 사용할 수 있습니다 (홈 화면에 추가 가능).
- macOS·Linux 설치 파일은 없습니다 (소스 실행은 가능).
- 같은 PC의 다른 Windows 계정은 실행 중인 앱의 로컬 API에 접근할 수 있습니다. 공용 PC에서는 사용하지 마세요.

샘플·격리 환경 검증 기록은 [BETA-VALIDATION.md](BETA-VALIDATION.md), 서드파티 고지는 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)에 있습니다.
