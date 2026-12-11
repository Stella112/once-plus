param([string]$json, [string]$outdir)
Add-Type -AssemblyName System.Speech
$items = Get-Content $json -Raw | ConvertFrom-Json
foreach ($it in $items) {
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $s.SelectVoice("Microsoft Zira Desktop"); $s.Rate = 1
  $s.SetOutputToWaveFile((Join-Path $outdir ($it.id + ".wav")))
  $s.Speak($it.text); $s.Dispose()
}
