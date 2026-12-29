On Error Resume Next
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

localAppData = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%")
alias1 = localAppData & "\Microsoft\WindowsApps\OpenAI.Codex_2p2nqsd0c76g0\chatgpt-desktop.exe"
alias2 = localAppData & "\Microsoft\WindowsApps\chatgpt-desktop.exe"
args = " --remote-debugging-address=127.0.0.1 --remote-debugging-port=19229"

Err.Clear
shell.Run """" & alias1 & """" & args, 1, False
If Err.Number <> 0 Then
  Err.Clear
  shell.Run """" & alias2 & """" & args, 1, False
End If

dir = fso.GetParentFolderName(WScript.ScriptFullName)
controlPath = dir & "\control.mjs"
nodeExe = "node"

cfgPath = localAppData & "\CodexNovelPlugin\launcher.cfg"
If fso.FileExists(cfgPath) Then
  Set cfgFile = fso.OpenTextFile(cfgPath, 1, False)
  If Not cfgFile.AtEndOfStream Then
    line1 = Trim(cfgFile.ReadLine)
    If Len(line1) > 0 And fso.FileExists(line1) Then controlPath = line1
  End If
  If Not cfgFile.AtEndOfStream Then
    line2 = Trim(cfgFile.ReadLine)
    If Len(line2) > 0 And fso.FileExists(line2) Then nodeExe = line2
  End If
  cfgFile.Close
End If

shell.Run """" & nodeExe & """ """ & controlPath & """ attach", 0, False
