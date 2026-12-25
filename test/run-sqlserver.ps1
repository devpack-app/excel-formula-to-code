[Console]::InputEncoding = [Text.Encoding]::UTF8; [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$reader = New-Object IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$job = $reader.ReadToEnd() | ConvertFrom-Json
$db = New-Object Data.SqlClient.SqlConnection "Server=$env:SQLSERVER_DSN;Database=tempdb;Integrated Security=True"
$db.Open()
function Run($sql) { $c = $db.CreateCommand(); $c.CommandText = $sql; $c }
$out = New-Object Collections.ArrayList
foreach ($sql in $job.setup) { [void](Run $sql).ExecuteNonQuery() }
foreach ($sql in $job.queries) {
  $rows = New-Object Collections.ArrayList
  try {
    $r = (Run $sql).ExecuteReader()
    try { while ($r.Read()) {
      $v = $r.GetValue(0)
      if ($v -is [DBNull]) { $v = $null } elseif ($v -is [datetime]) { $v = $v.ToString('yyyy-MM-dd') }
      [void]$rows.Add($v)
    } } finally { $r.Close() }
    [void]$out.Add($rows)
  } catch {
    $m = $_.Exception.InnerException.Message
    if (-not $m) { $m = $_.Exception.Message }
    [void]$out.Add(@(@{ error = $m }))
  }
}
foreach ($t in $job.tables) { [void](Run "DROP TABLE $t").ExecuteNonQuery() }
$db.Close()
ConvertTo-Json -InputObject $out -Depth 5 -Compress
