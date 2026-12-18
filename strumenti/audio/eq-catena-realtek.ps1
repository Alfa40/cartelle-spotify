# Strada A (18/12/2026): mette Equalizer APO dentro la catena "composita" degli effetti Realtek della cassa.
# Uso (come amministratore):  eq-catena-realtek.ps1 -Azione metti   |   eq-catena-realtek.ps1 -Azione togli
# "metti" salva prima una copia del registro (backup-*.reg in questa cartella); "togli" la rimette com'era.
param([ValidateSet('metti', 'togli')][string]$Azione = 'metti')
$qui = $PSScriptRoot
Start-Transcript -Path (Join-Path $qui "eq-catena-realtek-$Azione.log") -Force | Out-Null

$EQ = '{EACD2258-FCAC-4FF4-B36D-419E924A6D79}'          # Equalizer APO
$SFX = '{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},13'       # catena composita, effetti di ogni suono (stream)
$render = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render'

# l'uscita attiva "Altoparlanti" della scheda Realtek
$ep = Get-ChildItem $render | Where-Object {
    (Get-ItemProperty $_.PSPath).DeviceState -eq 1 -and
    (Get-ItemProperty "$($_.PSPath)\Properties").'{a45c254e-df1c-4efd-8020-67d146a850e0},2' -eq 'Altoparlanti' -and
    (Get-ItemProperty "$($_.PSPath)\Properties").'{b3f8fa53-0004-438e-9003-51a46e139bfc},6' -match 'Realtek'
} | Select-Object -First 1
if (-not $ep) { 'Uscita Altoparlanti Realtek attiva non trovata: non cambio niente.'; Stop-Transcript | Out-Null; exit 1 }
$guid = $ep.PSChildName
$fx = "$($ep.PSPath)\FxProperties"
"Uscita: $guid"
$ora = @((Get-ItemProperty $fx).$SFX)
"Catena prima: $($ora -join ' ')"

if ($Azione -eq 'metti') {
    $copia = Join-Path $qui ("backup-fx-$guid-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.reg')
    reg export "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render\$guid\FxProperties" $copia /y | Out-Null
    "Copia di sicurezza: $copia"
    if ($ora -notcontains $EQ) { Set-ItemProperty $fx -Name $SFX -Value ([string[]](@($EQ) + $ora)) -Type MultiString }
    # Equalizer APO si aspetta la sua voce per l'uscita (senza effetti da richiamare: li chiama già Windows)
    $child = "HKLM:\SOFTWARE\EqualizerAPO\Child APOs\$guid"
    if (-not (Test-Path $child)) { New-Item $child -Force | Out-Null }
    Set-ItemProperty $child -Name PreMixChild -Value '' ; Set-ItemProperty $child -Name PostMixChild -Value ''
    Set-ItemProperty $child -Name AllowSilentBufferModification -Value 'false'
    Set-ItemProperty $child -Name DisableAutomaticAdjustment -Value 'true'
    Set-ItemProperty $child -Name Version -Value 2 -Type DWord
} else {
    Set-ItemProperty $fx -Name $SFX -Value ([string[]]($ora | Where-Object { $_ -ne $EQ })) -Type MultiString
}
"Catena dopo: $((Get-ItemProperty $fx).$SFX -join ' ')"
Restart-Service Audiosrv -Force
"Servizio audio riavviato: $((Get-Service Audiosrv).Status)"
Stop-Transcript | Out-Null
