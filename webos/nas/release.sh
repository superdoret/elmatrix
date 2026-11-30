#!/usr/bin/env bash
# Publica una versión del servidor de fotos y videos de eLMaTrIx en el NAS con un solo comando (mismo mecanismo que
# scripts/release.sh de Padelfy).
#
# Corre en la PC y encadena: build del bundle (webos/nas/build-bundle.sh), copia al NAS por SSH (bundle, .sha256 y el
# deploy.sh de ese mismo bundle) y ejecución remota de `deploy.sh deploy` (verificación, `docker load`, `up`, comprobación
# del listado JSON y vuelta atrás automática si falla). Con --init solo instala deploy.sh y ejecuta `init` (primera vez).
#
# Uso: webos/nas/release.sh [--tag TAG] [--host HOST] [--user USUARIO] [--data DIR] [--script RUTA] [--compose-bin RUTA]
#                           [--no-build] [--init] [--dry-run] [--help]
#
# Credenciales: este script NO recibe ni guarda contraseñas. SSH usa tu clave (o te pide la contraseña del NAS) y `sudo` te
# pide la suya en vivo, porque se abre con `ssh -t`. Una contraseña por parámetro quedaría en el historial y en `ps`.
#
# Variables de entorno (alternativa a las opciones): ELMATRIX_NAS_HOST, ELMATRIX_NAS_USER, ELMATRIX_NAS_DATA,
# ELMATRIX_NAS_SCRIPT, ELMATRIX_NAS_COMPOSE_BIN.
#
# Códigos de salida: 0 desplegado; 1 falló un paso (el deploy remoto devuelve su propio código: 10 volvió atrás solo,
# 11 no pudo volver atrás); 2 uso incorrecto.
#
# Las rutas remotas se arman a propósito en la PC (valores ya validados) y viajan como texto en el comando ssh.
# shellcheck disable=SC2029
set -euo pipefail

nas_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "${nas_dir}/../.." && pwd)"
cd "${repo_root}"

host="${ELMATRIX_NAS_HOST:-192.168.18.201}"
user="${ELMATRIX_NAS_USER:-matias}"
data_dir="${ELMATRIX_NAS_DATA:-/mnt/md0/User/matias/elmatrix-data}"
remote_script="${ELMATRIX_NAS_SCRIPT:-}"
compose_bin="${ELMATRIX_NAS_COMPOSE_BIN:-}"
tag=""
out_dir="${nas_dir}/dist"
do_build=1
do_init=0
dry_run=0

usage() {
  cat <<'EOF'
uso: webos/nas/release.sh [--tag TAG] [opciones]

  --tag TAG           etiqueta de la versión; por defecto la de webos/appinfo.json. Debe ser nueva en cada despliegue.
  --host HOST         IP o nombre del NAS (por defecto 192.168.18.201, o ELMATRIX_NAS_HOST).
  --user USUARIO      usuario SSH del NAS (por defecto matias, o ELMATRIX_NAS_USER).
  --data DIR          directorio de datos en el NAS (por defecto /mnt/md0/User/matias/elmatrix-data).
  --script RUTA       dónde queda deploy.sh en el NAS (por defecto DIR/deploy.sh).
  --compose-bin RUTA  binario de Compose v2 en el NAS (por defecto DIR/bin/docker-compose), por ejemplo el de Padelfy:
                      /mnt/md0/User/matias/padelfy-data/bin/docker-compose
  --no-build          no rearma: usa webos/nas/dist/elmatrix-media-TAG.tar.gz que ya existe.
  --init              primera vez: solo copia deploy.sh y ejecuta `init` en el NAS (no arma ni despliega).
  --dry-run           arma el bundle y muestra lo que haría en el NAS, sin copiar ni desplegar.
  --help              muestra esta ayuda.

No recibe contraseñas: SSH usa tu clave o te la pide, y sudo te la pide en vivo (ssh -t).
Conviene instalar una clave SSH una vez: ssh-copy-id USUARIO@HOST.
Código de salida: 0 desplegado, 1 falló un paso (10/11 vienen del deploy remoto), 2 uso incorrecto.
EOF
}

fail() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

step() {
  printf '\n==> %s\n' "$*"
}

need_value() {
  [ "$#" -ge 2 ] || { echo "error: $1 necesita un valor." >&2; usage >&2; exit 2; }
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --tag) need_value "$@"; tag="$2"; shift 2 ;;
    --host) need_value "$@"; host="$2"; shift 2 ;;
    --user) need_value "$@"; user="$2"; shift 2 ;;
    --data) need_value "$@"; data_dir="$2"; shift 2 ;;
    --script) need_value "$@"; remote_script="$2"; shift 2 ;;
    --compose-bin) need_value "$@"; compose_bin="$2"; shift 2 ;;
    --no-build) do_build=0; shift ;;
    --init) do_init=1; shift ;;
    --dry-run) dry_run=1; shift ;;
    --help | -h) usage; exit 0 ;;
    *) echo "error: opción desconocida: $1" >&2; usage >&2; exit 2 ;;
  esac
done

remote_script="${remote_script:-${data_dir}/deploy.sh}"
if [ -z "${tag}" ]; then
  tag="$(awk -F'"' '/"version"[[:space:]]*:/ { print $4; exit }' webos/appinfo.json)"
fi
[ -n "${tag}" ] || { echo "error: falta --tag y no pude leer la versión de webos/appinfo.json." >&2; exit 2; }
# Todo esto viaja a un comando remoto: solo caracteres seguros.
case "${tag}" in
  *[!A-Za-z0-9._-]* | -* | '') echo "error: --tag solo admite letras, números, '.', '_' y '-' (y no puede empezar con '-')." >&2; exit 2 ;;
esac
for value in "${host}" "${user}" "${data_dir}" "${remote_script}" ${compose_bin:+"${compose_bin}"}; do
  case "${value}" in
    *[!A-Za-z0-9._/@:-]* | '') echo "error: valor no admitido (espacios o caracteres especiales): ${value}" >&2; exit 2 ;;
  esac
done

command -v ssh >/dev/null 2>&1 || fail "no encontré ssh en el PATH."
command -v sha256sum >/dev/null 2>&1 || fail "no encontré sha256sum en el PATH."

remote="${user}@${host}"
remote_incoming="${data_dir}/incoming"
bundle_name="elmatrix-media-${tag}.tar.gz"
bundle="${out_dir}/${bundle_name}"
script_tmp="elmatrix-deploy-${tag}.sh"
deploy_opts="--data '${data_dir}'"
[ -z "${compose_bin}" ] || deploy_opts="${deploy_opts} --compose-bin '${compose_bin}'"

# --- Primera vez: solo deploy.sh + init ----------------------------------------------------------------------------
if [ "${do_init}" -eq 1 ]; then
  step "Plan (init)"
  printf '  NAS:     %s\n  script:  %s\n  datos:   %s\n' "${remote}" "${remote_script}" "${data_dir}"
  if [ "${dry_run}" -eq 1 ]; then
    echo "[dry-run] no copio nada. Quitá --dry-run para continuar."
    exit 0
  fi
  step "Copiando deploy.sh al NAS (puede pedir la contraseña SSH)"
  ssh "${remote}" "cat > ~/${script_tmp}" <"${nas_dir}/deploy.sh" || fail "no pude copiar deploy.sh al NAS."
  step "Ejecutando init en el NAS (sudo te pide la contraseña del NAS)"
  remote_cmd="$(printf 'sudo bash -c %q' \
    "set -e; mkdir -p \"\$(dirname '${remote_script}')\"; cp ~${user}/${script_tmp} '${remote_script}'; chmod 755 '${remote_script}'; rm -f ~${user}/${script_tmp}; \
exec bash '${remote_script}' ${deploy_opts} init")"
  ssh -t "${remote}" "${remote_cmd}"
  exit $?
fi

# --- 1. Bundle -----------------------------------------------------------------------------------------------------
if [ "${do_build}" -eq 1 ]; then
  step "Armando el bundle ${tag}"
  "${nas_dir}/build-bundle.sh" --tag "${tag}" --out "${out_dir}"
else
  step "Usando el bundle existente ${bundle}"
fi
[ -f "${bundle}" ] || fail "no existe ${bundle}."
[ -f "${bundle}.sha256" ] || fail "no existe ${bundle}.sha256."
(cd "${out_dir}" && sha256sum -c "${bundle_name}.sha256" >/dev/null) \
  || fail "el SHA-256 de ${bundle} no coincide con su .sha256: rearmalo sin --no-build."

# --- 2. Plan -------------------------------------------------------------------------------------------------------
step "Plan"
printf '  NAS:      %s\n  bundle:   %s (%s)\n  destino:  %s\n  script:   %s\n' \
  "${remote}" "${bundle}" "$(du -h "${bundle}" | awk '{ print $1 }')" "${remote_incoming}" "${remote_script}"
if [ "${dry_run}" -eq 1 ]; then
  echo "[dry-run] no copio nada ni despliego. Quitá --dry-run para continuar."
  exit 0
fi

# --- 3. Copia ------------------------------------------------------------------------------------------------------
# Por stdin (`cat >`) en lugar de scp: no depende de que el NAS tenga sftp. Va al home del usuario y el `sudo` de abajo lo
# mueve a incoming/. El deploy.sh que se instala es el del propio bundle (siempre la misma versión que despliega).
step "Copiando el bundle y deploy.sh al NAS (puede pedir la contraseña SSH)"
ssh "${remote}" "cat > ~/${bundle_name}" <"${bundle}" || fail "no pude copiar ${bundle} al NAS."
ssh "${remote}" "cat > ~/${bundle_name}.sha256" <"${bundle}.sha256" || fail "no pude copiar el .sha256 al NAS."
tar -xzOf "${bundle}" "elmatrix-media-${tag}/deploy.sh" | ssh "${remote}" "cat > ~/${script_tmp}" \
  || fail "no pude copiar deploy.sh al NAS."

# --- 4. Deploy remoto ----------------------------------------------------------------------------------------------
# Un solo sudo (una sola contraseña) mueve los archivos, instala deploy.sh y ejecuta el deploy. `ssh -t` da la terminal que
# sudo necesita y muestra el progreso en vivo. El código de salida de deploy.sh llega intacto.
step "Desplegando ${tag} en el NAS (sudo te pide la contraseña del NAS)"
remote_cmd="$(printf 'sudo bash -c %q' \
  "set -e; mkdir -p '${remote_incoming}' \"\$(dirname '${remote_script}')\"; \
mv ~${user}/${bundle_name} ~${user}/${bundle_name}.sha256 '${remote_incoming}/'; \
cp ~${user}/${script_tmp} '${remote_script}'; chmod 755 '${remote_script}'; rm -f ~${user}/${script_tmp}; \
exec bash '${remote_script}' ${deploy_opts} deploy '${remote_incoming}/${bundle_name}'")"
status=0
ssh -t "${remote}" "${remote_cmd}" || status=$?

echo
if [ "${status}" -eq 0 ]; then
  echo "Listo: ${tag} desplegada en ${host}. Probalo en http://${host}:8099/ (o el puerto de ELMATRIX_MEDIA_PORT)."
else
  echo "El deploy terminó con código ${status} (ver el detalle arriba)." >&2
fi
exit "${status}"
