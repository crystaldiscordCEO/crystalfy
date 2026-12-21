param([int]$Port = 5178)
$root = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "app"
$types = @{ ".html" = "text/html; charset=utf-8"; ".js" = "text/javascript; charset=utf-8"; ".css" = "text/css; charset=utf-8"; ".png" = "image/png"; ".svg" = "image/svg+xml"; ".json" = "application/json"; ".md" = "text/plain; charset=utf-8" }
Add-Type -AssemblyName System.Net.Http
$client = New-Object System.Net.Http.HttpClient
$proxyHosts = @("api.soundcloud.com", "secure.soundcloud.com", "accounts.spotify.com", "api.spotify.com")
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
try { $listener.Start() } catch { exit 0 }
$last = Get-Date
while ($listener.IsListening) {
  $task = $listener.GetContextAsync()
  while (-not $task.Wait(60000)) {
    if (((Get-Date) - $last).TotalHours -ge 3) { $listener.Stop(); exit 0 }
  }
  $last = Get-Date
  $ctx = $task.Result
  if ($ctx.Request.Url.AbsolutePath -eq "/proxy" -and $ctx.Request.HttpMethod -eq "POST") {
    try {
      $reader = New-Object IO.StreamReader($ctx.Request.InputStream, [Text.Encoding]::UTF8)
      $req = $reader.ReadToEnd() | ConvertFrom-Json
      $target = [Uri]$req.url
      if ($target.Scheme -ne "https" -or $proxyHosts -notcontains $target.Host) { throw "host" }
      $msg = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::new($req.method), $target)
      $contentType = $null
      foreach ($h in $req.headers.PSObject.Properties) {
        if ($h.Name -eq "Content-Type") { $contentType = $h.Value } else { [void]$msg.Headers.TryAddWithoutValidation($h.Name, [string]$h.Value) }
      }
      if ($req.body) {
        $msg.Content = New-Object System.Net.Http.StringContent($req.body, [Text.Encoding]::UTF8)
        if ($contentType) { $msg.Content.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse($contentType) }
      }
      $res = $client.SendAsync($msg).Result
      $bytes = $res.Content.ReadAsByteArrayAsync().Result
      $ctx.Response.StatusCode = [int]$res.StatusCode
      $ctx.Response.ContentType = "application/json; charset=utf-8"
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } catch {
      $ctx.Response.StatusCode = 502
    }
    $ctx.Response.Close()
    continue
  }
  $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart("/")
  if ($path -eq "") { $path = "index.html" }
  $file = [IO.Path]::GetFullPath((Join-Path $root $path))
  if ($file.StartsWith($root) -and (Test-Path $file -PathType Leaf)) {
    $bytes = [IO.File]::ReadAllBytes($file)
    $ext = [IO.Path]::GetExtension($file).ToLower()
    $ctx.Response.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { "application/octet-stream" }
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  } else {
    $ctx.Response.StatusCode = 404
  }
  $ctx.Response.Close()
}
