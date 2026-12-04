# Plain Notes 공개 준비 기준

배포 형태: **GitHub 오픈소스 공개** + 일반 사용자에게 **Windows 설치 파일·포터블 ZIP과 Android APK 직접 배포** (스토어 없음). 동기화는 **사용자 자신의 Google Drive**를 거치며 Plain Notes 서버는 없습니다.

상태 표시: ✅ 완료 · 🟡 진행 중 · ⬜ 남음 (2026-12-04 기준)

## 1단계 · GitHub 공개 (알파)

| 항목 | 기준 | 상태 |
| --- | --- | --- |
| 저장소 | `heebots/plainnotes` 공개, MIT 라이선스, 서드파티 고지 | ✅ |
| 테스트 | CI에서 Windows·Ubuntu 단위 테스트, typecheck, 브라우저·확장 e2e 통과 | ✅ |
| 빌드 | CI가 설치 파일, 포터블 ZIP, 릴리스 서명 APK를 만들고 초안 릴리스에 첨부 | ✅ (0.3.0-alpha.1 초안) |
| 비밀값 | 저장소에 키·인증서·클라이언트 비밀 없음 (GitHub Secrets 사용) | ✅ |
| 보안 신고 | GitHub **Private vulnerability reporting** 켜기 | ⬜ 저장소 Settings → Security |
| 안내 | README·시작하기 문서에 "알파 · 중요한 노트는 따로 백업" | ✅ |

## 2단계 · 일반 사용자 배포 (베타)

| 항목 | 기준 | 상태 |
| --- | --- | --- |
| Google 앱 게시 | 동의 화면 **앱 게시** (테스트 상태는 100명 제한, 7일마다 로그인 만료) | ⬜ [docs/GOOGLE-DRIVE-SETUP.ko.md](docs/GOOGLE-DRIVE-SETUP.ko.md) 4번 |
| 웹사이트·개인정보처리방침 | GitHub Pages 게시, Google 브랜딩에 링크 등록 | 🟡 페이지 준비됨, 게시 필요 |
| Windows 서명 | 설치 파일·제거 프로그램 서명 (스마트 앱 컨트롤 차단 해소) | 🟡 CI 연동 준비됨, SignPath 신청 필요 ([docs/CODE-SIGNING.ko.md](docs/CODE-SIGNING.ko.md)) |
| Android 서명 | 릴리스 키로 서명, 키 오프라인 백업 | ✅ 키 백업은 소유자가 보관 |
| PC 실사용 검증 | 깨끗한 Windows 10·11에서 설치 → 업데이트 → 제거, 포터블 ZIP 실행 | 🟡 포터블 실행·Drive 첫 동기화 확인 |
| Android 실사용 검증 | 에뮬레이터 또는 개인 휴대폰에서 연결·편집·첨부·삭제 동기화 | ⬜ [docs/ANDROID-EMULATOR.ko.md](docs/ANDROID-EMULATOR.ko.md) 체크리스트 |
| 삭제 검증 | 휴지통 → 30일 자동 삭제 → 영구 삭제의 모든 기기·Drive 반영, 제거 시 데이터 삭제 | ✅ 자동 테스트 / ⬜ 실기기 |
| 데이터 안전 | 큰 ENEX·Obsidian 가져오기, 백업 복원, 충돌 사본 | 🟡 |
| 업데이트 안내 | 릴리스 노트 구독 방법 안내 (자동 업데이트는 서명 이후) | ⬜ |
| 지원 | 이슈 템플릿, 알려진 제한 목록 | ⬜ |
| 비공개 베타 | 10~30명, 2~4주, 데이터 손실·보안 문제 0건 | ⬜ |

## 3단계 · 안정판 (1.0)

외부 보안 검토(Drive 동기화·가져오기 파서·원격 접속), 서명 검증 자동 업데이트, 노트 종단간 암호화 검토, 접근성 점검, 수천 개 노트·수 GB 첨부에서의 성능 확인.

## 현재 알려진 제한

- 서명 전 설치 파일은 Windows 스마트 앱 컨트롤에 막힙니다 → 포터블 ZIP 사용.
- 회사에서 관리하는 Android 휴대폰은 APK 설치가 막힐 수 있습니다 (Play 스토어 내부 테스트나 웹 앱 버전이 대안).
- 노트는 Google Drive에 일반 Markdown으로 저장됩니다 (종단간 암호화 없음). Google 계정에 2단계 인증을 켜세요.
- 편집 이력은 만든 PC에만 있습니다. iOS 앱, macOS·Linux 설치 파일은 없습니다.
- 같은 PC의 다른 Windows 계정은 실행 중인 앱의 로컬 API에 접근할 수 있습니다. 공용 PC에서는 쓰지 마세요.

검증 기록은 [BETA-VALIDATION.md](BETA-VALIDATION.md), 서드파티 고지는 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)에 있습니다.
