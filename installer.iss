; Inno Setup script for DJAudioSuite.
; Build the PyInstaller app first (see build_exe.spec), then compile this with:
;   "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" installer.iss /DSourceDir=<path to the folder containing DJAudioSuite.exe>
; SourceDir defaults to dist_app\DJAudioSuite (the normal PyInstaller --distpath output) if not overridden.

#ifndef SourceDir
#define SourceDir "dist_app\DJAudioSuite"
#endif

#define MyAppName "DJ Audio Suite"
#define MyAppVersion "1.0.0"
#define MyAppExeName "DJAudioSuite.exe"

[Setup]
AppId={{B6C2B6A1-6B0E-4A3B-9F7E-7B7E6B5B6C2A}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=installer_output
OutputBaseFilename=DJAudioSuite-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
SetupIconFile=assets\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; The app bundles librosa/numba/scipy — the unpacked install is large, so
; don't offer a 32-bit target.
PrivilegesRequired=lowest

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional shortcuts:"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Flags: nowait postinstall skipifsilent
