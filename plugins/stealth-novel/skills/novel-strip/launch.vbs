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
shell.Run "node """ & dir & "\control.mjs"" attach", 0, False
