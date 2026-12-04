# PC에서 Android 앱 시험하기 (에뮬레이터)

휴대폰에 APK를 설치할 수 없을 때(회사 관리 휴대폰 등) Windows PC에서 가상 휴대폰을 만들어 Plain Notes Android 앱과 Google Drive 동기화를 시험하는 방법입니다. 처음 한 번 설치에 30분~1시간 정도 걸립니다.

## 준비물

- Windows 10/11 64비트, RAM 8GB 이상(16GB 권장), 여유 디스크 15GB 이상
- 릴리스 페이지의 **Plain-Notes-<버전>-android.apk** (릴리스 키로 서명된 APK. CI의 디버그 APK는 Google 로그인이 되지 않습니다)
- 동기화를 시험할 Google 계정 (Google Cloud의 테스트 사용자로 등록된 계정)

## 1. 가상화 켜기

1. **시작 → "Windows 기능 켜기/끄기"**를 엽니다.
2. **Windows 하이퍼바이저 플랫폼**을 체크하고 확인 → 재부팅합니다.
3. 재부팅 뒤 작업 관리자 → 성능 → CPU에서 **가상화: 사용**인지 확인합니다. "사용 안 함"이면 PC의 BIOS/UEFI 설정에서 가상화(Intel VT-x 또는 AMD-V/SVM)를 켜야 합니다.

## 2. Android Studio 설치

1. [developer.android.com/studio](https://developer.android.com/studio)에서 Android Studio를 받아 설치합니다 (Google 서명 앱이라 스마트 앱 컨트롤에 막히지 않습니다).
2. 첫 실행 마법사에서 **Standard**를 고르고 끝까지 진행합니다. Android SDK와 에뮬레이터가 함께 설치됩니다.

## 3. 가상 휴대폰 만들기

1. Android Studio 첫 화면 → **More Actions → Virtual Device Manager**.
2. **+ (Create Virtual Device)** → 휴대폰 모델로 **Pixel 8** 등 선택 → Next.
3. 시스템 이미지는 **Google Play** 표시가 있는 것(예: API 35, x86_64)을 고르고 다운로드합니다. Google 로그인에 Google Play 서비스가 필요하므로 꼭 "Google Play" 또는 "Google APIs" 이미지여야 합니다.
4. Finish → 목록에서 ▶를 눌러 가상 휴대폰을 켭니다.
5. 가상 휴대폰의 **설정 → Google**에서 시험할 Google 계정으로 로그인합니다.

## 4. APK 설치

가장 쉬운 방법: **APK 파일을 켜진 가상 휴대폰 화면 위로 끌어다 놓습니다.** 잠시 뒤 앱 목록에 Plain Notes가 생깁니다.

명령으로 설치하려면 (PowerShell):

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r "$env:USERPROFILE\Downloads\Plain-Notes-<버전>-android.apk"
```

## 5. 동기화 시험

1. 가상 휴대폰에서 Plain Notes를 열고 **설정 → Google Drive 동기화 → Google Drive 연결**.
2. 계정을 고르고 허용합니다. PC 앱과 **같은 Google 계정**이어야 합니다.
3. PC 앱에서 만든 노트가 1분 안에 나타나는지, 가상 휴대폰에서 고친 내용이 PC에 나타나는지 확인합니다.
4. 아래 체크리스트를 따라가며 결과를 기록합니다.

| 확인할 것 | 기대 결과 |
| --- | --- |
| PC에서 노트 작성 → 휴대폰 | 1분 안에, 또는 앱으로 돌아올 때 나타남 |
| 휴대폰에서 편집 → PC | 몇 초~1분 안에 PC 목록과 열린 노트에 반영 |
| 사진 첨부 | 다른 기기에서도 이미지가 보임 |
| 두 곳에서 같은 노트를 동시에 편집 | 한쪽 유지 + "충돌 사본" 생성, 내용 손실 없음 |
| 휴지통으로 이동 → 다른 기기 | 다른 기기에서도 휴지통에 있음 |
| 영구 삭제 → 다른 기기·Drive | 다른 기기와 Drive의 Plain Notes 폴더에서 사라짐 |
| 비행기 모드에서 편집 → 다시 연결 | 연결 후 자동으로 동기화 |
| 연결 해제 + "Drive 사본도 삭제" | Drive 폴더 삭제, 각 기기의 노트는 남음 |

## 잘 안 될 때

- **에뮬레이터가 아주 느리거나 켜지지 않음**: 1단계의 가상화 설정을 확인하세요. 회사 PC는 가상화가 정책으로 막혀 있을 수 있습니다.
- **Google 로그인 창이 닫히며 실패**: 릴리스 APK인지(디버그 APK 아님), 가상 휴대폰 이미지가 Google Play 이미지인지, 계정이 Google Cloud 테스트 사용자인지 확인하세요.
- **"앱이 설치되지 않음"**: 같은 패키지를 다른 키로 서명한 APK(예: 이전 디버그 APK)가 깔려 있으면 먼저 삭제하고 다시 설치합니다.

다 쓴 가상 휴대폰은 Virtual Device Manager에서 삭제하면 디스크 공간이 돌아옵니다.
