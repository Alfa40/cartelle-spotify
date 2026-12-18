# Cambia l'uscita audio predefinita di Windows (non serve essere amministratore).
# Uso: uscita-predefinita.ps1 -Nome "CABLE Input"    oppure    -Nome "Altoparlanti"
param([Parameter(Mandatory)][string]$Nome)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPolicyConfig {
  int A(); int B(); int C(); int D(); int E(); int F(); int G(); int H(); int I(); int J();
  [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
}
[ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] class PolicyConfigClient {}
public static class Uscita {
  public static void Imposta(string id) {
    var p = (IPolicyConfig)new PolicyConfigClient();
    for (int r = 0; r < 3; r++) Marshal.ThrowExceptionForHR(p.SetDefaultEndpoint(id, r));
  }
}
'@
$render = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render'
$ep = Get-ChildItem $render | Where-Object {
    (Get-ItemProperty $_.PSPath).DeviceState -eq 1 -and
    (Get-ItemProperty "$($_.PSPath)\Properties").'{a45c254e-df1c-4efd-8020-67d146a850e0},2' -eq $Nome
} | Select-Object -First 1
if (-not $ep) { "Uscita «$Nome» non trovata"; exit 1 }
[Uscita]::Imposta("{0.0.0.00000000}.$($ep.PSChildName)")
"Uscita predefinita: $Nome"
