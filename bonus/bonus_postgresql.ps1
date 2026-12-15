# Bonus : lance PostgreSQL 18 dans un conteneur temporaire sans réseau, exécute bonus_postgresql.sql
# sur ml_trajets.csv (exporté en partie 6), puis supprime le conteneur. Le CSV est lu dans le dossier notebook.

$ErrorActionPreference = 'Stop'

$containerName = 'velocite-postgresql-bonus'
$csvPath = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../notebook/ml_trajets.csv') -ErrorAction Stop).Path
$sqlPath = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'bonus_postgresql.sql') -ErrorAction Stop).Path

docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw 'Docker Desktop doit être démarré avant cette démonstration.'
}

$existing = docker ps -a --format '{{.Names}}'
if ($LASTEXITCODE -ne 0) {
    throw 'Impossible de consulter les conteneurs Docker.'
}
if ($existing -contains $containerName) {
    throw "Le conteneur $containerName existe déjà ; arrêt par précaution."
}

$mountCsv = "type=bind,source=$csvPath,target=/tmp/ml_trajets.csv,readonly"
$mountSql = "type=bind,source=$sqlPath,target=/tmp/bonus_postgresql.sql,readonly"
docker run --rm --detach --name $containerName --network none `
    --env POSTGRES_HOST_AUTH_METHOD=trust `
    --mount $mountCsv --mount $mountSql postgres:18-alpine
if ($LASTEXITCODE -ne 0) {
    throw 'Impossible de démarrer PostgreSQL.'
}

try {
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        docker exec $containerName pg_isready -U postgres -q
        if ($LASTEXITCODE -eq 0) {
            $ready = $true
            break
        }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) {
        throw 'PostgreSQL ne répond pas après 60 secondes.'
    }

    docker exec $containerName psql -v ON_ERROR_STOP=1 -U postgres `
        -d postgres -f /tmp/bonus_postgresql.sql
    if ($LASTEXITCODE -ne 0) {
        throw 'La comparaison PostgreSQL a échoué.'
    }
}
finally {
    docker stop $containerName | Out-Null
}
