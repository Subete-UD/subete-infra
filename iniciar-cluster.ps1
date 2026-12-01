$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $repos = 'trip-forge-crud','trip-forge-mid','Subete-ServicePyC-TSNode','reservas-subete','Cluster-Subete-viajes-compartidos'
    foreach ($repo in $repos) {
        $destino = Join-Path .. $repo
        if (Test-Path $destino) {
            $origin = git -C $destino remote get-url origin
            if ($LASTEXITCODE -ne 0 -or $origin -notmatch ("github.com[:/]Subete-UD/" + [regex]::Escape($repo) + "(\.git)?$")) { throw "Revisar repositorio en $destino" }
            git -C $destino pull --ff-only
        } else {
            git clone "https://github.com/Subete-UD/$repo.git" $destino
        }
        if ($LASTEXITCODE -ne 0) { throw "No se pudo actualizar $repo" }
    }
    if (!(Test-Path .env.cluster)) {
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try {
            $lineas = foreach ($nombre in 'CLUSTER_SECRET','CLUSTER_JWT','CLUSTER_DB_PASSWORD','RUTAS_SECRET','PERFILES_SECRET','RESERVAS_SECRET') {
                $bytes = New-Object byte[] 32
                $rng.GetBytes($bytes)
                "$nombre=$([BitConverter]::ToString($bytes).Replace('-',''))"
            }
            $lineas | Set-Content .env.cluster -Encoding ascii
        } finally { $rng.Dispose() }
    }
    docker compose --env-file .env.cluster -f compose.cluster.yaml up -d --build
    if ($LASTEXITCODE -ne 0) { throw 'Falló el arranque del clúster' }
    docker compose --env-file .env.cluster -f compose.cluster.yaml restart gateway
    if ($LASTEXITCODE -ne 0) { throw 'Falló la recarga de KrakenD' }
} finally { Pop-Location }

