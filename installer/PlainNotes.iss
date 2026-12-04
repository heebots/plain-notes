; Windows installer for Plain Notes. Built in CI by scripts/build-windows.ps1:
;   ISCC.exe /DAppVersion=<version> /DSourceDir=<staged app folder> installer\PlainNotes.iss
; Installs for the current user only (no administrator rights), keeps notes and
; settings in %LOCALAPPDATA%\Plain Notes untouched on upgrade and uninstall.

#ifndef AppVersion
  #define AppVersion "0.0.0-dev"
#endif
#ifndef SourceDir
  #define SourceDir "..\dist\stage\Plain Notes"
#endif

[Setup]
AppId={{8C1F6C1E-4B0A-4F5B-9D63-3E5A2C7B9A10}
AppName=Plain Notes
AppVersion={#AppVersion}
AppVerName=Plain Notes {#AppVersion}
AppPublisher=Plain Notes contributors
VersionInfoVersion=0.3.0.2
DefaultDirName={localappdata}\Programs\Plain Notes
DefaultGroupName=Plain Notes
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=Plain-Notes-Setup-{#AppVersion}-x64
SetupIconFile=..\app\icons\plain-notes.ico
UninstallDisplayIcon={app}\app\icons\plain-notes.ico
UninstallDisplayName=Plain Notes
LicenseFile=..\LICENSE
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
#ifdef SignTool
SignTool=signtool
SignedUninstaller=yes
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
#if FileExists(CompilerPath + "Languages\Korean.isl")
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"
#endif

[CustomMessages]
english.StartAtSignIn=Start Plain Notes in the background when I sign in (needed only for use from other devices)
english.LaunchApp=Open Plain Notes
english.DeleteData=Also delete your notes and settings on this computer?%n%nThis permanently deletes the folder%n%1%nincluding the default vault, attachments, revision history and device pairings, and signs this computer out of Google Drive. It cannot be undone.%n%nNot affected: a vault you placed elsewhere in Settings, the copy in Google Drive (first use Settings → Sync with Google Drive → Manage sync → tick "Also permanently delete the copy in Google Drive" → Disconnect), other devices, and exports you saved.%n%nChoose No to keep your notes.
#if FileExists(CompilerPath + "Languages\Korean.isl")
korean.StartAtSignIn=로그인할 때 Plain Notes를 백그라운드로 시작 (다른 기기에서 사용할 때만 필요)
korean.LaunchApp=Plain Notes 열기
korean.DeleteData=이 컴퓨터의 노트와 설정도 삭제할까요?%n%n다음 폴더를 영구 삭제합니다.%n%1%n기본 보관함, 첨부파일, 수정 이력, 연결된 기기가 포함되고 이 컴퓨터의 Google Drive 로그인도 해제되며, 되돌릴 수 없습니다.%n%n삭제되지 않는 것: 설정에서 다른 위치로 지정한 보관함, Google Drive의 사본(먼저 앱의 설정 → Google Drive 동기화 → 동기화 관리 → "Google Drive에 있는 노트 사본도 완전히 삭제" 체크 → 연결 해제), 다른 기기, 직접 저장한 내보내기 파일.%n%n노트를 남기려면 '아니요'를 누르세요.
#endif

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "startup"; Description: "{cm:StartAtSignIn}"; Flags: unchecked

[InstallDelete]
; Program files are replaced as a whole on upgrade; user data lives elsewhere.
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\src"
Type: filesandordirs; Name: "{app}\scripts"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Plain Notes"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\src\launch.mjs"" --open --app-window"; WorkingDir: "{app}"; IconFilename: "{app}\app\icons\plain-notes.ico"; Flags: runminimized
Name: "{autodesktop}\Plain Notes"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\src\launch.mjs"" --open --app-window"; WorkingDir: "{app}"; IconFilename: "{app}\app\icons\plain-notes.ico"; Flags: runminimized; Tasks: desktopicon
Name: "{userstartup}\Plain Notes (background)"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\src\launch.mjs"" --background"; WorkingDir: "{app}"; IconFilename: "{app}\app\icons\plain-notes.ico"; Flags: runminimized; Tasks: startup

[Run]
Filename: "{app}\runtime\node.exe"; Parameters: """{app}\src\launch.mjs"" --open --app-window"; WorkingDir: "{app}"; Description: "{cm:LaunchApp}"; Flags: nowait postinstall skipifsilent runminimized

[UninstallRun]
Filename: "{app}\runtime\node.exe"; Parameters: """{app}\scripts\quit-running.mjs"""; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "QuitPlainNotes"

[Code]
// Stop a running copy before files are replaced, so an upgrade never needs a reboot.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  if FileExists(ExpandConstant('{app}\runtime\node.exe')) then
    Exec(ExpandConstant('{app}\runtime\node.exe'), '"' + ExpandConstant('{app}\scripts\quit-running.mjs') + '"', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := '';
end;

// Offer (default: No) to remove notes and settings too. The question is asked before the
// program files go, so the Google sign-in can still be withdrawn with the bundled runtime;
// the folder itself is deleted once the uninstall has finished.
var
  DeleteUserData: Boolean;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
  ResultCode: Integer;
begin
  DataDir := ExpandConstant('{localappdata}\Plain Notes');
  if (CurUninstallStep = usUninstall) and not UninstallSilent and DirExists(DataDir) then
  begin
    DeleteUserData := MsgBox(FmtMessage(CustomMessage('DeleteData'), [DataDir]), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
    if DeleteUserData and FileExists(ExpandConstant('{app}\runtime\node.exe')) then
      Exec(ExpandConstant('{app}\runtime\node.exe'), '"' + ExpandConstant('{app}\scripts\forget-google.mjs') + '"', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end;
  if (CurUninstallStep = usPostUninstall) and DeleteUserData and DirExists(DataDir) then
    DelTree(DataDir, True, True, True);
end;
