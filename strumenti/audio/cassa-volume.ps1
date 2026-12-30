# Regola il volume della cassa vera (Altoparlanti Realtek) per il «Recupero del volume» di Suono del PC.
# Resta acceso: legge dall'ingresso un numero per riga (dB, da -96 a 0) e lo mette subito. Scrive «ok <dB>» o «errore ...».
# Lo avvia dj/motore/equalizzatore.py. Non tocca altre uscite audio.
param([string]$Nome = 'Altoparlanti*')
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume { int a(); int b(); int c(); int SetMasterVolumeLevel(float db, ref Guid ctx); int e(); int GetMasterVolumeLevel(out float db); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int a(); int b(); int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice d); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumeratore {}
public static class Cassa {
  static IAudioEndpointVolume v;
  public static void Apri(string id) { IMMDevice d; ((IMMDeviceEnumerator)new Enumeratore()).GetDevice(id, out d);
    Guid g = typeof(IAudioEndpointVolume).GUID; object o; Marshal.ThrowExceptionForHR(d.Activate(ref g, 23, IntPtr.Zero, out o)); v = (IAudioEndpointVolume)o; }
  public static void Metti(float db) { Guid z = Guid.Empty; Marshal.ThrowExceptionForHR(v.SetMasterVolumeLevel(db, ref z)); }
  public static float Leggi() { float db; v.GetMasterVolumeLevel(out db); return db; }
}
"@
try {
  $dev = Get-PnpDevice -Class AudioEndpoint -Status OK | Where-Object { $_.FriendlyName -like $Nome } | Select-Object -First 1
  if (-not $dev) { [Console]::Out.WriteLine("errore cassa non trovata"); exit 1 }
  [Cassa]::Apri(($dev.InstanceId -replace '^SWD\\MMDEVAPI\\', '').ToLower())
  [Console]::Out.WriteLine("pronto " + [Cassa]::Leggi())
} catch { [Console]::Out.WriteLine("errore " + $_.Exception.Message); exit 1 }
while ($null -ne ($riga = [Console]::In.ReadLine())) {
  try {
    $db = [float]::Parse($riga.Trim(), [Globalization.CultureInfo]::InvariantCulture)
    [Cassa]::Metti([Math]::Max(-96, [Math]::Min(0, $db)))
    [Console]::Out.WriteLine("ok " + [Cassa]::Leggi())
  } catch { [Console]::Out.WriteLine("errore " + $_.Exception.Message) }
}
