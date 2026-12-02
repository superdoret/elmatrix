#!/usr/bin/env bash
# Build, package, install and launch eLMaTrIx on a registered webOS TV.
# Usage: ./deploy.sh <tv-name>      (names come from `ares-setup-device --list`)
# After a successful install it also publishes the .ipk as GitHub release v<version>, once per version, from a clean tree.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

usage() {
  echo "Uso: $0 <nombre-de-la-tv>" >&2
  echo "TVs registradas (ares-setup-device --list):" >&2
  ares-setup-device --list 2>/dev/null | awk 'NR > 2 && $1 { print "  " $1 }' >&2 || true
  exit 2
}

[ $# -eq 1 ] && [ "$1" != "-h" ] && [ "$1" != "--help" ] || usage
device="$1"

for tool in node npm ares-package ares-install ares-launch ares-setup-device; do
  command -v "$tool" >/dev/null 2>&1 || { echo "error: falta '$tool' (npm i -g @webos-tools/cli)." >&2; exit 1; }
done

ares-setup-device --list 2>/dev/null | awk 'NR > 2 { print $1 }' | grep -qx -- "$device" \
  || { echo "error: la TV '$device' no está registrada." >&2; usage; }

app_id="$(node -p "require('./appinfo.json').id")"
version="$(node -p "require('./appinfo.json').version")"
ipk_dir="$(mktemp -d)"
trap 'rm -rf "$ipk_dir"' EXIT

echo "==> Compilando v${version}"
npm run build

echo "==> Empaquetando"
ares-package dist --outdir "$ipk_dir"
ipk="${ipk_dir}/${app_id}_${version}_all.ipk"
[ -f "$ipk" ] || { echo "error: no se generó ${ipk##*/}." >&2; exit 1; }

echo "==> Instalando en ${device}"
ares-install --device "$device" "$ipk"

echo "==> Abriendo ${app_id}"
ares-launch --device "$device" "$app_id"

echo "Listo: eLMaTrIx v${version} en ${device}."

# Release: best effort (the TV already has the app), only for a committed tree and a version not released yet.
publish_release() {
  local tag="v${version}"
  command -v gh >/dev/null 2>&1 || { echo "Release omitida: falta 'gh'."; return 0; }
  if [ -n "$(git status --porcelain)" ]; then
    echo "Release omitida: hay cambios sin commitear (el .ipk no corresponde a un commit)."; return 0
  fi
  if gh release view "$tag" >/dev/null 2>&1; then
    echo "Release ${tag} omitida: ya existe (sube la versión en appinfo.json y package.json para publicar otra)."; return 0
  fi
  echo "==> Publicando release ${tag}"
  gh release create "$tag" "$ipk" --target "$(git rev-parse HEAD)" --title "eLMaTrIx webOS ${version}" \
    --notes "Paquete instalable de la app de TV: ares-install --device <tv> ${ipk##*/}" \
    || echo "aviso: no se pudo publicar la release ${tag} (¿el commit está subido a GitHub?)."
}
publish_release
