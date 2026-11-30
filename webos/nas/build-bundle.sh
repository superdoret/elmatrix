#!/usr/bin/env bash
# Arma el bundle de despliegue del servidor de fotos y videos de eLMaTrIx para copiarlo al NAS.
#
# Corre en la PC. El NAS no puede hacer `docker pull` (su almacén de certificados es viejo: error x509), así que la imagen
# se descarga acá y viaja en un único archivo: `docker save` en la PC, `docker load` en el NAS. Mismo mecanismo que
# scripts/build-bundle.sh de Padelfy.
#
# Uso: webos/nas/build-bundle.sh [--tag TAG] [--out DIR] [--help]
#
# Resultado en DIR (por defecto webos/nas/dist/):
#   elmatrix-media-<TAG>.tar.gz          contiene el directorio elmatrix-media-<TAG>/ con:
#     images.tar                         `docker save` de la imagen de nginx (linux/amd64, formato que carga Docker 20.10)
#     bundle.env                         TAG, imagen, digest verificado, fecha, commit y si había cambios sin commitear
#     compose.yml, nginx.conf            de esta versión (el rollback usa los del release al que vuelve)
#     deploy.sh                          el script que corre en el NAS, de esta misma versión
#     SHA256SUMS                         SHA-256 de los cinco archivos anteriores
#   elmatrix-media-<TAG>.tar.gz.sha256   SHA-256 del paquete completo, al lado
#
# Códigos de salida: 0 el bundle quedó armado; 1 falló un paso; 2 uso incorrecto.
set -euo pipefail

nas_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "${nas_dir}/../.." && pwd)"
cd "${repo_root}"

# Sin esta plataforma el NAS (x86_64) no podría ejecutar la imagen si la PC fuera ARM.
platform="linux/amd64"
# Imagen FIJADA a una versión exacta y a su digest (el del índice multi-arquitectura publicado en Docker Hub). Si el pull
# trae otro digest, el build se corta: nunca se empaqueta una imagen distinta de la revisada.
# Para actualizarla: cambiar ambos valores (docker pull + docker image inspect -f '{{index .RepoDigests 0}}'), probar y publicar.
media_image="nginx:1.27.5-alpine"
media_digest="sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10"

usage() {
  cat <<'EOF'
uso: webos/nas/build-bundle.sh [--tag TAG] [--out DIR] [--help]

  --tag TAG   etiqueta del bundle. Por defecto la versión de webos/appinfo.json. Cada deploy necesita un tag nuevo.
  --out DIR   directorio de salida (por defecto webos/nas/dist/).
  --help      muestra esta ayuda.

La imagen (nginx:1.27.5-alpine, linux/amd64) está fijada por versión y digest en este script.
Código de salida: 0 si el bundle quedó armado, 1 si falló un paso, 2 si el uso es incorrecto.
EOF
}

fail() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

step() {
  printf '\n==> %s\n' "$*"
}

tag=""
out_dir="${nas_dir}/dist"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --tag)
      [ "$#" -ge 2 ] || { echo "error: --tag necesita un valor." >&2; usage >&2; exit 2; }
      tag="$2"
      shift 2
      ;;
    --out)
      [ "$#" -ge 2 ] || { echo "error: --out necesita un valor." >&2; usage >&2; exit 2; }
      out_dir="$2"
      shift 2
      ;;
    --help | -h)
      usage
      exit 0
      ;;
    *)
      echo "error: opción desconocida: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

command -v docker >/dev/null 2>&1 || fail "no encontré docker en el PATH."
command -v sha256sum >/dev/null 2>&1 || fail "no encontré sha256sum en el PATH."
for f in compose.yml nginx.conf deploy.sh; do
  [ -f "${nas_dir}/${f}" ] || fail "no existe ${nas_dir}/${f}."
done

# --- Versión ----------------------------------------------------------------------------------------------------------
git_sha="desconocido"
git_dirty="desconocido"
if command -v git >/dev/null 2>&1 && git rev-parse HEAD >/dev/null 2>&1; then
  git_sha="$(git rev-parse HEAD)"
  git_dirty="false"
  if [ -n "$(git status --porcelain -- webos/nas)" ]; then
    git_dirty="true"
    echo "advertencia: webos/nas tiene cambios sin commitear; el bundle no corresponde exactamente al commit ${git_sha:0:12}." >&2
  fi
fi

if [ -z "${tag}" ]; then
  tag="$(awk -F'"' '/"version"[[:space:]]*:/ { print $4; exit }' webos/appinfo.json)"
  [ -n "${tag}" ] || fail "no pude leer la versión de webos/appinfo.json: usá --tag."
fi
# Mismas reglas que un tag de Docker: además viaja a comandos remotos y forma parte de nombres de archivo.
if ! [[ "${tag}" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]]; then
  fail "el tag '${tag}' no es válido (letras, números, '_', '.' y '-', máximo 128, sin empezar con '.' o '-')."
fi

printf 'tag: %s\ncommit: %s (cambios sin commitear en webos/nas: %s)\nimagen: %s\nsalida: %s\n' \
  "${tag}" "${git_sha}" "${git_dirty}" "${media_image}" "${out_dir}"

# --- Imagen -----------------------------------------------------------------------------------------------------------
step "docker pull ${media_image} (${platform})"
docker pull --platform "${platform}" "${media_image}"
repo_digests="$(docker image inspect -f '{{join .RepoDigests " "}}' "${media_image}")"
case " ${repo_digests} " in
  *"@${media_digest} "*) echo "digest verificado: ${media_digest}" ;;
  *) fail "el digest de ${media_image} (${repo_digests}) no es el fijado (${media_digest})." ;;
esac
arch="$(docker image inspect -f '{{.Os}}/{{.Architecture}}' "${media_image}")"
[ "${arch}" = "${platform}" ] || fail "la imagen descargada es ${arch}, no ${platform}."

# --- Empaquetado ------------------------------------------------------------------------------------------------------
mkdir -p "${out_dir}"
out_dir="$(cd "${out_dir}" && pwd)"
bundle_name="elmatrix-media-${tag}"
staging="$(mktemp -d "${out_dir}/.${bundle_name}.XXXXXX")"
trap 'rm -rf "${staging}"' EXIT
bundle_dir="${staging}/${bundle_name}"
mkdir -p "${bundle_dir}"

step "docker save ${media_image}"
# Con Docker 25 o más, `--platform` limita el save a una sola plataforma.
if ! docker save --platform "${platform}" -o "${bundle_dir}/images.tar" "${media_image}" 2>/dev/null; then
  docker save -o "${bundle_dir}/images.tar" "${media_image}"
fi
# El Docker 20.10 del NAS carga solo el formato clásico: manifest.json con las capas.
tar_listing="$(tar -tf "${bundle_dir}/images.tar")"
printf '%s\n' "${tar_listing}" | awk '$0 == "manifest.json" { f = 1 } END { exit !f }' \
  || fail "images.tar no trae manifest.json (formato clásico): un Docker 20.10 no podría cargarlo."

cp "${nas_dir}/compose.yml" "${nas_dir}/nginx.conf" "${nas_dir}/deploy.sh" "${bundle_dir}/"
chmod 755 "${bundle_dir}/deploy.sh"

{
  echo "# Generado por webos/nas/build-bundle.sh. No se edita a mano."
  echo "ELMATRIX_TAG=${tag}"
  echo "ELMATRIX_MEDIA_IMAGE=${media_image}"
  echo "ELMATRIX_MEDIA_DIGEST=${media_digest}"
  echo "ELMATRIX_BUILT_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "ELMATRIX_GIT_SHA=${git_sha}"
  echo "ELMATRIX_GIT_DIRTY=${git_dirty}"
} >"${bundle_dir}/bundle.env"

(cd "${bundle_dir}" && sha256sum images.tar bundle.env compose.yml nginx.conf deploy.sh >SHA256SUMS)

step "empaquetando ${bundle_name}.tar.gz"
archive="${out_dir}/${bundle_name}.tar.gz"
# COPYFILE_DISABLE=1: en macOS evita entradas AppleDouble `._*` (deploy.sh exige que la primera entrada sea el directorio).
tar_meta_args=()
if tar --version 2>/dev/null | grep -q bsdtar; then
  tar_meta_args=(--no-xattrs --no-mac-metadata)
fi
COPYFILE_DISABLE=1 tar ${tar_meta_args[@]+"${tar_meta_args[@]}"} -C "${staging}" -czf "${archive}" "${bundle_name}"
archive_listing="$(tar -tzf "${archive}")"
first_entry="$(printf '%s\n' "${archive_listing}" | awk 'NR == 1 { sub(/\/.*/, ""); print }')"
[ "${first_entry}" = "${bundle_name}" ] || fail "el paquete empieza con '${first_entry}' en lugar de ${bundle_name}/."
(cd "${out_dir}" && sha256sum "${bundle_name}.tar.gz" >"${bundle_name}.tar.gz.sha256")

size="$(du -h "${archive}" | cut -f1)"
printf '\nBundle listo: %s (%s)\nSHA-256: %s\n' "${archive}" "${size}" "$(cut -d' ' -f1 "${archive}.sha256")"
echo "Para publicarlo en el NAS: webos/nas/release.sh --no-build --tag ${tag}"
