; BreezeMail Windows installer (Inno Setup 6).
; Built by CI: iscc /DAppVersion=x.y.z /DSourceDir=<Release folder> breezemail.iss
; Installs per-user (no admin prompt), so OTA updates can run silently.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\..\build\windows\x64\runner\Release"
#endif

[Setup]
AppId={{CED38BF5-32E6-455E-A65E-617614A03899}
AppName=BreezeMail
AppVersion={#AppVersion}
AppVerName=BreezeMail {#AppVersion}
AppPublisher=Controller Nerds
DefaultDirName={localappdata}\Programs\BreezeMail
DefaultGroupName=BreezeMail
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\..\dist
OutputBaseFilename=BreezeMail-Windows-Setup-{#AppVersion}
SetupIconFile=..\..\windows\runner\resources\app_icon.ico
UninstallDisplayIcon={app}\breezemail.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=force
RestartApplications=no

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\BreezeMail"; Filename: "{app}\breezemail.exe"
Name: "{userdesktop}\BreezeMail"; Filename: "{app}\breezemail.exe"; Tasks: desktopicon

[Run]
; Interactive install: offer to launch. Silent OTA update: relaunch automatically.
Filename: "{app}\breezemail.exe"; Description: "Launch BreezeMail"; Flags: nowait postinstall skipifsilent
Filename: "{app}\breezemail.exe"; Flags: nowait skipifnotsilent
