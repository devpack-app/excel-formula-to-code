# Asks a real copy of Excel for the expected values (Windows + Excel only).
# Usage: node test/dump.mjs > in.json; powershell -File test/excel.ps1 in.json test/expected.json
param([string]$In, [string]$Out)
$job = [IO.File]::ReadAllText((Resolve-Path $In), [Text.Encoding]::UTF8) | ConvertFrom-Json
$xl = New-Object -ComObject Excel.Application
function Set-Value($cell, $v) { [void][System.__ComObject].InvokeMember('Value2', 'SetProperty', $null, $cell, @($v)) }
$xl.Visible = $false; $xl.DisplayAlerts = $false
$res = New-Object Collections.ArrayList
$codes = @{ '-2146826281'='#DIV/0!'; '-2146826246'='#N/A'; '-2146826259'='#NAME?'; '-2146826288'='#NULL!'; '-2146826252'='#NUM!'; '-2146826265'='#REF!'; '-2146826273'='#VALUE!' }
try {
  $wb = $xl.Workbooks.Add()
  $first = $wb.Worksheets.Item(1)
  foreach ($s in $job.sheets) {
    $ws = $wb.Worksheets.Add(); $ws.Name = $s.name
    for ($r = 0; $r -lt $s.rows.Count; $r++) { for ($c = 0; $c -lt $s.rows[$r].Count; $c++) {
      $v = $s.rows[$r][$c]; $cell = $ws.Cells.Item($r + 2, $c + 1)
      if ($null -eq $v) { continue }
      if ($v -is [string]) { $cell.NumberFormat = '@'; Set-Value $cell ($v) }
      elseif ($v -is [bool]) { Set-Value $cell ($v) }
      elseif ($v.serial) { $cell.NumberFormat = 'yyyy-mm-dd'; Set-Value $cell ([double]$v.serial) }
      else { Set-Value $cell ([double]$v) }
    } }
  }
  $ws = $wb.Worksheets.Item('Data'); $i = 0
  for ($k = 0; $k -lt $job.formulas.Count; $k++) {
    $f = $job.formulas[$k]; $key = $job.keys[$k]
    $col = 20 + $i; $i++
    $rng = $ws.Range($ws.Cells.Item(2, $col), $ws.Cells.Item(8, $col)); $rng.NumberFormat = 'General'
    $vals = New-Object Collections.ArrayList
    try {
      $cell = $ws.Cells.Item(2, $col); $arr = $f.StartsWith('{'); $prop = if ($arr) { 'FormulaArray' } else { 'Formula' }
      [void][System.__ComObject].InvokeMember($prop, 'SetProperty', $null, $cell, @('=' + $f.Trim([char[]]'{}')))
      $cell.NumberFormat = 'General'
      [void]$cell.Copy($ws.Range($ws.Cells.Item(3, $col), $ws.Cells.Item(8, $col)))
      for ($r = 2; $r -le 8; $r++) {
        $v = $ws.Cells.Item($r, $col).Value2
        if ($v -is [int]) { $v = @{ error = [string]$codes["$v"] } }
        [void]$vals.Add($v)
      }
      [void]$res.Add(@{ f = $key; v = $vals })
    } catch { [void]$res.Add(@{ f = $key; bad = $_.Exception.Message }) }
  }
  $o = @{ version = "$($xl.Version).$($xl.Build)"; results = $res }
  [IO.File]::WriteAllText($Out, ($o | ConvertTo-Json -Depth 6 -Compress), (New-Object Text.UTF8Encoding $false))
  $wb.Close($false)
} finally { $xl.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($xl); $cell = $rng = $ws = $wb = $xl = $null; [GC]::Collect(); [GC]::WaitForPendingFinalizers() }
