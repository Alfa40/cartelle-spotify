# Rimette il driver Realtek della scheda audio (dopo la prova fallita del driver generico Microsoft, 18/12/2026).
# Va avviato come amministratore. Usa il driver Realtek già presente sul PC (non scarica niente).
$log = Join-Path $PSScriptRoot 'rimetti-driver-realtek.log'
Start-Transcript -Path $log -Force | Out-Null
$inf = 'C:\Windows\System32\DriverStore\FileRepository\hdxasus.inf_amd64_4a701b927f33bcf8\hdxasus.inf'
pnputil /add-driver $inf /install
$id = (Get-PnpDevice -Class MEDIA -PresentOnly | Where-Object InstanceId -match 'VEN_10EC').InstanceId
Get-PnpDeviceProperty -InstanceId $id -KeyName DEVPKEY_Device_DriverDesc, DEVPKEY_Device_IsRebootRequired | Format-Table KeyName, Data -AutoSize
Stop-Transcript | Out-Null
