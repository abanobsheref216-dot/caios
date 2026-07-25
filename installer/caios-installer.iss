; CAIOS — Inno Setup script
;
; بيبني installer.exe واحد يلف installer.ps1 وwelcome.html. فتحه على
; جهاز وينداوز فيه Inno Setup (https://jrsoftware.org/isinfo.php)،
; ودوس Build → Compile — الناتج في installer\Output\CAIOS-Setup.exe.
;
; ده مش بيحزم المشروع نفسه جواه — installer.ps1 بينزّل الكود من
; GitHub وقت التشغيل، فالـ .exe يفضل صغير ولو الريبو اتحدّث مش محتاج
; تعيد البناء.

#define MyAppName "CAIOS"
#define MyAppVersion "1.0"
#define MyAppPublisher "Abanob Sheref"
#define MyAppURL "https://github.com/abanobsheref216-dot/caios"

[Setup]
AppId={{B4E1B4F1-CA10-4A15-9E5B-CA105CA105CA}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
DefaultDirName={autopf}\CAIOS
DefaultGroupName=CAIOS
DisableProgramGroupPage=yes
OutputDir=Output
OutputBaseFilename=CAIOS-Setup
Compression=lzma
SolidCompression=yes
PrivilegesRequired=lowest
ArchitecturesInstallIn64BitMode=x64

[Files]
Source: "installer.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "welcome.html"; DestDir: "{app}"; Flags: ignoreversion

[Run]
; بيشغّل installer.ps1 الحقيقي (اللي بينزّل المشروع، يعمل npm install،
; ويعمل شورت كات الداشبورد) أول ما التركيب يخلص. المستخدم بيشوف
; نافذة PowerShell وهي شغالة — مقصود، عشان يبان تقدّم التنزيل.
Filename: "powershell.exe"; \
  Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\installer.ps1"""; \
  Flags: waituntilterminated runascurrentuser; \
  StatusMsg: "بننزّل CAIOS ونجهّز الداشبورد..."

[UninstallDelete]
Type: filesandordirs; Name: "{app}"
