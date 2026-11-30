#!/usr/bin/env bash
# Deploy del servidor de fotos y videos de eLMaTrIx en el NAS (TerraMaster, TOS): un único archivo autosuficiente que
# viaja dentro del bundle que arma webos/nas/build-bundle.sh en la PC. Mismo mecanismo que el deploy de Padelfy
# (ADR-0024 de ese repositorio), reducido a un solo servicio nginx de solo lectura.
#
# Uso (con sudo; si no se es root se vuelve a ejecutar con sudo):
#   deploy.sh init
#   deploy.sh install-compose ARCHIVO        instala Compose v2 standalone en DATA/bin verificando su SHA-256 fijado
#   deploy.sh deploy BUNDLE.tar.gz
#   deploy.sh apply                          vuelve a levantar el release actual con las carpetas y el puerto del .env
#   deploy.sh rollback
#   deploy.sh status
#
# Opciones comunes: --data DIR, --compose-bin PATH, --yes, --timeout SEG, --help.
#
# RED: el servicio usa `network_mode: host` (nginx escucha directamente en ELMATRIX_MEDIA_PORT del NAS, alcanzable por la TV
# desde la red de casa). Por eso NO hacen falta el `netfix` ni el `autostart` de Padelfy: el problema de TOS es la dirección
# link-local de los bridges `br-*` de Docker, y con red host no hay bridge ni puerto publicado. Docker (que TOS levanta al
# arrancar) vuelve a iniciar el contenedor por su `restart: unless-stopped`.
#
# CARPETAS: se configuran en DATA/.env con líneas `MEDIA_<n>=<ruta en el NAS>:<nombre en la TV>`. Antes de cada `up` se
# validan (ruta absoluta y existente, nunca `/` ni algo que contenga o esté dentro de DATA, nombre simple y sin repetir) y se
# genera DATA/state/media.compose.yml con un volumen de SOLO LECTURA por carpeta. No se edita compose.yml.
#
# Compatibilidad: bash 3.2 o más nuevo, Docker 20.10 y Docker Compose standalone v2. No usa curl, wget ni git: la
# comprobación de salud habla HTTP por /dev/tcp con 127.0.0.1 (con red host es el mismo puerto que usa la TV).
#
# Códigos de salida:
#   0   todo bien
#   1   falló un paso antes de tocar el servicio (preflight, bundle inválido, carpeta inválida): sigue como estaba
#   2   uso incorrecto
#   10  el deploy (o apply) falló después de tocar el servicio y la vuelta atrás automática salió bien
#   11  falló y la vuelta atrás también falló, o no había release anterior (primer deploy: queda detenido)
#
# Estructura en el directorio de datos (DATA):
#   .env  bin/docker-compose  incoming/  releases/<TAG>/ (bundle.env, compose.yml, nginx.conf, deploy.sh)
#   state/ (current, previous, media.compose.yml)
set -euo pipefail

PATH="${PATH}:/sbin:/usr/sbin:/usr/local/sbin"
export PATH

if [ -z "${BASH_VERSION:-}" ]; then
  echo "error: este script necesita bash. Usá: sudo bash $0 ..." >&2
  exit 1
fi

DEFAULT_DATA="/mnt/md0/User/matias/elmatrix-data"
PROJECT="elmatrix-media"
CONTAINER="elmatrix-media"
DEFAULT_PORT=8099
KEEP_RELEASES=3
# Compose v2 standalone fijado: misma versión que usa Padelfy en este NAS. SHA-256 del archivo oficial
# docker-compose-linux-x86_64 de https://github.com/docker/compose/releases/tag/v2.29.7 (publicado junto al binario).
COMPOSE_VERSION="2.29.7"
COMPOSE_SHA256="383ce6698cd5d5bbf958d2c8489ed75094e34a77d340404d9f32c4ae9e12baf0"

DATA="${ELMATRIX_DATA:-${DEFAULT_DATA}}"
COMPOSE_BIN=""
COMPOSE_BIN_EXPLICIT=0
ASSUME_YES=0
TIMEOUT=60
WAIT_INTERVAL=2
COMMAND=""
BUNDLE=""
INSTALL_SRC=""
SCRIPT_PATH="$0"
ORIGINAL_ARGS=("$@")

# Estado de la ejecución (lo usan el trap y la vuelta atrás automática).
STEP_N=0
STEP_TOTAL=0
LOCK_DIR=""
TMP_DIR=""
NEW_TAG=""
NEW_RELEASE_CREATED=0
PREV_TAG=""
ROLLBACK_ARMED=0
APPLY_ARMED=0
MEDIA_NAMES=()
MEDIA_SOURCES=()

usage() {
  cat <<'EOF'
uso: sudo bash deploy.sh [opciones] COMANDO

Comandos:
  init                     crea DATA (bin, incoming, releases, state) y un .env con el puerto y ejemplos de carpetas.
                           No pisa un .env existente.
  install-compose ARCHIVO  copia ARCHIVO a DATA/bin/docker-compose solo si su SHA-256 es el de Compose v2.29.7
                           (docker-compose-linux-x86_64). Sirve también el de Padelfy:
                           /mnt/md0/User/matias/padelfy-data/bin/docker-compose
  deploy BUNDLE.tar.gz     verifica el bundle (SHA-256), carga la imagen, levanta el release y comprueba que
                           http://127.0.0.1:PUERTO/ devuelva el listado JSON con cada carpeta. Si falla, vuelve solo al
                           release anterior.
  apply                    vuelve a levantar el release actual con las carpetas y el puerto del .env (tras editarlo).
                           Si falla, restaura la configuración anterior.
  rollback                 vuelve al release anterior (pide confirmación salvo --yes).
  status                   release actual y anterior, contenedor, carpetas, si responde y binario de compose.

Opciones:
  --data DIR               directorio de datos (por defecto /mnt/md0/User/matias/elmatrix-data o ELMATRIX_DATA).
  --compose-bin PATH       binario de Docker Compose v2 (por defecto DIR/bin/docker-compose). Con esta opción un SHA-256
                           distinto del fijado solo genera una advertencia; con el de por defecto es un error.
  --yes, -y                no pide confirmación.
  --timeout SEG            espera máxima de la comprobación de salud (por defecto 60).
  --help, -h               muestra esta ayuda.

Códigos de salida: 0 bien, 1 falló antes de tocar el servicio, 2 uso incorrecto, 10 falló y volvió atrás solo,
11 falló y no pudo volver atrás (o era el primer deploy).
EOF
}

ts() { date '+%Y-%m-%d %H:%M:%S'; }
log() { printf '%s %s\n' "$(ts)" "$*"; }
warn() { printf '%s ADVERTENCIA: %s\n' "$(ts)" "$*" >&2; }
err() { printf '%s ERROR: %s\n' "$(ts)" "$*" >&2; }
step() {
  STEP_N=$((STEP_N + 1))
  printf '\n%s [%s/%s] %s\n' "$(ts)" "${STEP_N}" "${STEP_TOTAL}" "$*"
}
die() {
  err "$*"
  exit 1
}

# --- Argumentos -----------------------------------------------------------------------------------------------------------
parse_args() {
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --data) [ "$#" -ge 2 ] || { echo "error: --data necesita un valor" >&2; exit 2; }; DATA="$2"; shift 2 ;;
      --compose-bin) [ "$#" -ge 2 ] || { echo "error: --compose-bin necesita un valor" >&2; exit 2; }; COMPOSE_BIN="$2"; COMPOSE_BIN_EXPLICIT=1; shift 2 ;;
      --timeout) [ "$#" -ge 2 ] || { echo "error: --timeout necesita un valor" >&2; exit 2; }; TIMEOUT="$2"; shift 2 ;;
      --yes | -y) ASSUME_YES=1; shift ;;
      --help | -h) usage; exit 0 ;;
      -*) echo "error: opción desconocida: $1" >&2; usage >&2; exit 2 ;;
      *)
        if [ -z "${COMMAND}" ]; then
          COMMAND="$1"
        elif [ "${COMMAND}" = "deploy" ] && [ -z "${BUNDLE}" ]; then
          BUNDLE="$1"
        elif [ "${COMMAND}" = "install-compose" ] && [ -z "${INSTALL_SRC}" ]; then
          INSTALL_SRC="$1"
        else
          echo "error: argumento inesperado: $1" >&2
          exit 2
        fi
        shift
        ;;
    esac
  done
  case "${COMMAND}" in
    init | install-compose | deploy | apply | rollback | status) ;;
    "") usage >&2; exit 2 ;;
    *) echo "error: comando desconocido: ${COMMAND}" >&2; usage >&2; exit 2 ;;
  esac
  case "${TIMEOUT}" in
    '' | *[!0-9]*) echo "error: --timeout debe ser un número de segundos" >&2; exit 2 ;;
  esac
  if [ "${COMMAND}" = "deploy" ] && [ -z "${BUNDLE}" ]; then
    echo "error: deploy necesita la ruta del bundle (.tar.gz)" >&2
    exit 2
  fi
  if [ "${COMMAND}" = "install-compose" ] && [ -z "${INSTALL_SRC}" ]; then
    echo "error: install-compose necesita la ruta del binario descargado" >&2
    exit 2
  fi
  [ -n "${COMPOSE_BIN}" ] || COMPOSE_BIN="${DATA}/bin/docker-compose"
}

# --- Herramientas y entorno -------------------------------------------------------------------------------------------------
require_tools() {
  local missing="" tool
  for tool in "$@"; do
    command -v "${tool}" >/dev/null 2>&1 || missing="${missing} ${tool}"
  done
  [ -z "${missing}" ] || die "faltan herramientas requeridas en el NAS:${missing}."
}

ensure_root() {
  if [ "$(id -u)" -ne 0 ]; then
    command -v sudo >/dev/null 2>&1 || die "hace falta root y no hay sudo: ejecutá este script como root."
    exec sudo -E bash "${SCRIPT_PATH}" ${ORIGINAL_ARGS[@]+"${ORIGINAL_ARGS[@]}"}
  fi
}

# env_get VARIABLE ARCHIVO: valor de VARIABLE=valor (vacío si no está).
env_get() {
  awk -v key="$1" -F= '$1 == key { sub(/^[^=]*=/, ""); print; exit }' "$2" 2>/dev/null || true
}

state_get() { [ -f "${DATA}/state/$1" ] && awk 'NR == 1 { print; exit }' "${DATA}/state/$1" || true; }
state_set() {
  printf '%s\n' "$2" >"${DATA}/state/$1.tmp"
  mv -f "${DATA}/state/$1.tmp" "${DATA}/state/$1"
}

media_override() { printf '%s' "${DATA}/state/media.compose.yml"; }

# compose_in TAG args...: Compose sobre el release TAG, con sus variables y las carpetas generadas desde el .env.
compose_in() {
  local rel="${DATA}/releases/$1"
  shift
  "${COMPOSE_BIN}" -p "${PROJECT}" --env-file "${rel}/bundle.env" --env-file "${DATA}/.env" \
    -f "${rel}/compose.yml" -f "$(media_override)" "$@"
}

confirm() {
  [ "${ASSUME_YES}" = "1" ] && return 0
  [ -t 0 ] || die "sin terminal no puedo pedir confirmación: agregá --yes."
  local answer
  printf '%s [s/N] ' "$1" >&2
  read -r answer
  case "${answer}" in s | S | si | sí | Si | Sí) return 0 ;; *) return 1 ;; esac
}

# Lock contra ejecuciones concurrentes (mkdir es atómico; no depende de flock).
acquire_lock() {
  LOCK_DIR="${DATA}/.elmatrix-deploy.lock"
  local owner
  if ! mkdir "${LOCK_DIR}" 2>/dev/null; then
    owner="$(awk 'NR == 1 { print; exit }' "${LOCK_DIR}/pid" 2>/dev/null || true)"
    if [ -n "${owner}" ] && kill -0 "${owner}" 2>/dev/null; then
      LOCK_DIR=""
      die "ya hay otra ejecución de deploy.sh en curso (pid ${owner}). Esperá a que termine."
    fi
    warn "lock huérfano de un proceso que ya no existe (pid ${owner:-?}): se reemplaza."
    rm -rf "${LOCK_DIR}"
    mkdir "${LOCK_DIR}" || { LOCK_DIR=""; die "no pude tomar el lock en ${LOCK_DIR}."; }
  fi
  echo "$$" >"${LOCK_DIR}/pid"
}

# --- Configuración: puerto y carpetas ----------------------------------------------------------------------------------------
# media_port: ELMATRIX_MEDIA_PORT del .env (8099 si falta). Por debajo de 1024 están los servicios del propio NAS.
media_port() {
  local port
  port="$(env_get ELMATRIX_MEDIA_PORT "${DATA}/.env")"
  port="${port:-${DEFAULT_PORT}}"
  case "${port}" in
    '' | *[!0-9]*) die "ELMATRIX_MEDIA_PORT debe ser un número entre 1024 y 65535 (valor: ${port})." ;;
  esac
  [ "${port}" -ge 1024 ] && [ "${port}" -le 65535 ] || die "ELMATRIX_MEDIA_PORT debe estar entre 1024 y 65535 (valor: ${port})."
  printf '%s' "${port}"
}

# media_lines: las líneas MEDIA_<n>=valor del .env, ordenadas por n, como "n|valor".
media_lines() {
  awk '/^MEDIA_[0-9]+=/ { i = index($0, "="); key = substr($0, 7, i - 7); print key "|" substr($0, i + 1) }' "${DATA}/.env" 2>/dev/null \
    | sort -t'|' -k1,1n
}

# validate_media: valida cada MEDIA_<n> y deja las carpetas en MEDIA_SOURCES (ruta real) y MEDIA_NAMES. Junta todos los
# errores y falla una sola vez (antes de tocar el servicio).
validate_media() {
  local line key value path name real data_real errors=0 seen=" "
  MEDIA_NAMES=()
  MEDIA_SOURCES=()
  data_real="$(cd "${DATA}" 2>/dev/null && pwd -P)" || die "no existe ${DATA}."
  while IFS= read -r line; do
    [ -n "${line}" ] || continue
    key="MEDIA_${line%%|*}"
    value="${line#*|}"
    case "${value}" in
      *:*) path="${value%:*}"; name="${value##*:}" ;;
      *) err "${key}: falta el nombre (formato MEDIA_<n>=/ruta/en/el/nas:Nombre)."; errors=$((errors + 1)); continue ;;
    esac
    if ! [[ "${name}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
      err "${key}: nombre inválido '${name}' (letras, números, '.', '_' y '-', empezando con letra o número)."
      errors=$((errors + 1))
      continue
    fi
    case "${seen}" in
      *" ${name} "*) err "${key}: el nombre '${name}' ya se usa en otra carpeta."; errors=$((errors + 1)); continue ;;
    esac
    case "${path}" in
      /*) ;;
      *) err "${key}: la ruta '${path}' no es absoluta."; errors=$((errors + 1)); continue ;;
    esac
    case "${path}" in
      *'"'* | *\\* | *'$'* | *'`'*) err "${key}: la ruta tiene caracteres no admitidos (\" \\ \$ \`): ${path}"; errors=$((errors + 1)); continue ;;
    esac
    if ! real="$(cd "${path}" 2>/dev/null && pwd -P)"; then
      err "${key}: no existe la carpeta ${path}."
      errors=$((errors + 1))
      continue
    fi
    if [ "${real}" = "/" ]; then
      err "${key}: no se monta la raíz del sistema (/)."
      errors=$((errors + 1))
      continue
    fi
    case "${real}/" in
      "${data_real}/"*) err "${key}: ${path} está dentro del directorio de datos (${DATA})."; errors=$((errors + 1)); continue ;;
    esac
    case "${data_real}/" in
      "${real}/"*) err "${key}: ${path} contiene el directorio de datos (${DATA})."; errors=$((errors + 1)); continue ;;
    esac
    seen="${seen}${name} "
    MEDIA_NAMES+=("${name}")
    MEDIA_SOURCES+=("${real}")
  done <<EOF
$(media_lines)
EOF
  [ "${errors}" -eq 0 ] || die "hay ${errors} carpeta(s) inválida(s) en ${DATA}/.env: corregilas y volvé a intentar."
  [ "${#MEDIA_NAMES[@]}" -gt 0 ] || die "no hay carpetas configuradas: agregá líneas MEDIA_1=/ruta/en/el/nas:Nombre en ${DATA}/.env."
  return 0
}

# render_media_override ARCHIVO: escribe el compose de las carpetas (después de validate_media), siempre de solo lectura.
render_media_override() {
  local out="$1" i
  {
    echo "# Generado por deploy.sh desde las líneas MEDIA_<n> de ${DATA}/.env. No se edita a mano: se regenera en cada deploy/apply."
    echo "services:"
    echo "  media:"
    echo "    volumes:"
    for i in "${!MEDIA_NAMES[@]}"; do
      echo "      - type: bind"
      echo "        source: \"${MEDIA_SOURCES[$i]}\""
      echo "        target: \"/srv/media/${MEDIA_NAMES[$i]}\""
      echo "        read_only: true"
    done
  } >"${out}.tmp"
  mv -f "${out}.tmp" "${out}"
}

# --- Binario de Compose ------------------------------------------------------------------------------------------------------
sha_of() { sha256sum "$1" | awk '{ print $1 }'; }

check_compose_bin() {
  local cv sha
  [ -x "${COMPOSE_BIN}" ] || die "no encuentro el binario de compose en ${COMPOSE_BIN}: instalalo con 'install-compose' o usá --compose-bin."
  cv="$("${COMPOSE_BIN}" version --short 2>/dev/null || true)"
  case "${cv#v}" in 2.*) ;; *) die "el binario de compose ${COMPOSE_BIN} no es v2 (devolvió '${cv:-nada}')." ;; esac
  sha="$(sha_of "${COMPOSE_BIN}")"
  if [ "${sha}" = "${COMPOSE_SHA256}" ]; then
    log "compose ${cv} en ${COMPOSE_BIN} (SHA-256 verificado, v${COMPOSE_VERSION})."
  elif [ "${COMPOSE_BIN_EXPLICIT}" = "1" ]; then
    warn "el SHA-256 de ${COMPOSE_BIN} no es el de Compose v${COMPOSE_VERSION} fijado; se usa igual porque lo pediste con --compose-bin."
  else
    die "el SHA-256 de ${COMPOSE_BIN} no coincide con el de Compose v${COMPOSE_VERSION} (${COMPOSE_SHA256}): reinstalalo con 'install-compose'."
  fi
}

# --- Salud ---------------------------------------------------------------------------------------------------------------
# probe_listing [PUERTO]: GET / por /dev/tcp a 127.0.0.1 e imprime el cuerpo. Código 0 solo con HTTP 200.
probe_listing() {
  local port="${1:-}"
  [ -n "${port}" ] || port="$(media_port)"
  (
    exec 3<>"/dev/tcp/127.0.0.1/${port}" || exit 1
    printf 'GET / HTTP/1.0\r\nHost: localhost\r\n\r\n' >&3
    IFS= read -r -t 10 line <&3 || exit 1
    case "${line}" in *" 200 "*) ;; *) exit 1 ;; esac
    while IFS= read -r -t 10 line <&3; do
      case "${line}" in '' | $'\r') break ;; esac
    done
    while IFS= read -r -t 10 line <&3 || [ -n "${line}" ]; do
      printf '%s\n' "${line}"
      line=""
    done
  ) 2>/dev/null
}

# check_listing: la raíz responde 200 con una lista JSON y cada carpeta configurada aparece en ella.
check_listing() {
  local body name missing=""
  [ "${#MEDIA_NAMES[@]}" -gt 0 ] || validate_media >/dev/null
  body="$(probe_listing)" || { err "http://127.0.0.1:$(media_port)/ no responde 200."; return 1; }
  case "$(printf '%s' "${body}" | awk 'NF { print $1; exit }')" in
    '['*) ;;
    *) err "la raíz no devolvió un listado JSON."; return 1 ;;
  esac
  for name in "${MEDIA_NAMES[@]}"; do
    case "${body}" in
      *"\"name\":\"${name}\""*) ;;
      *) missing="${missing} ${name}" ;;
    esac
  done
  [ -z "${missing}" ] || { err "el listado no muestra:${missing}."; return 1; }
}

# wait_listing: reintenta check_listing hasta TIMEOUT segundos.
wait_listing() {
  local deadline=$((SECONDS + TIMEOUT))
  while :; do
    if check_listing 2>/dev/null; then
      log "http://127.0.0.1:$(media_port)/ responde con el listado JSON (${#MEDIA_NAMES[@]} carpeta(s))."
      return 0
    fi
    if [ "${SECONDS}" -ge "${deadline}" ]; then
      check_listing || true
      err "tiempo agotado (${TIMEOUT}s) esperando el listado. ¿El puerto $(media_port) lo usa otro servicio del NAS? Revisá: sudo docker logs ${CONTAINER}"
      return 1
    fi
    sleep "${WAIT_INTERVAL}"
  done
}

# --- Cambio de release --------------------------------------------------------------------------------------------------
# switch_to TARGET: levanta TARGET (el mismo contenedor se recrea con su compose y su imagen) y espera el listado.
switch_to() {
  local target="$1" image
  [ -f "${DATA}/releases/${target}/compose.yml" ] || { err "no existe el release ${target} en ${DATA}/releases."; return 1; }
  image="$(env_get ELMATRIX_MEDIA_IMAGE "${DATA}/releases/${target}/bundle.env")"
  docker image inspect "${image}" >/dev/null 2>&1 \
    || { err "la imagen ${image} de ${target} ya no está cargada en Docker: hay que volver a desplegar su bundle."; return 1; }
  log "levantando ${target}."
  compose_in "${target}" up -d --remove-orphans || return 1
  wait_listing
}

auto_rollback() {
  err "el deploy de ${NEW_TAG} falló: vuelta atrás automática."
  if [ -z "${PREV_TAG}" ]; then
    err "es el primer deploy: no hay release anterior. Se detiene el servicio."
    compose_in "${NEW_TAG}" down >/dev/null 2>&1 || true
    return 11
  fi
  if switch_to "${PREV_TAG}"; then
    log "vuelta atrás OK: el servicio volvió a ${PREV_TAG}."
    return 10
  fi
  err "la vuelta atrás a ${PREV_TAG} FALLÓ: el servicio puede estar caído."
  return 11
}

# apply_restore: vuelve a las carpetas anteriores (copia media.compose.yml.prev) y relevanta el release actual.
apply_restore() {
  local cur line
  cur="$(state_get current)"
  err "apply falló: se restaura la configuración anterior de carpetas."
  [ -f "$(media_override).prev" ] && mv -f "$(media_override).prev" "$(media_override)"
  # El listado se comprueba contra las carpetas de la configuración restaurada, no las del .env nuevo.
  MEDIA_NAMES=()
  while IFS= read -r line; do
    case "${line}" in *'target: "/srv/media/'*) line="${line#*/srv/media/}"; MEDIA_NAMES+=("${line%\"}") ;; esac
  done <"$(media_override)"
  if compose_in "${cur}" up -d --remove-orphans && wait_listing; then
    warn "el servicio sigue con la configuración anterior; corregí ${DATA}/.env (el puerto también vuelve a leerse de ahí)."
    return 10
  fi
  return 11
}

on_exit() {
  local rc=$?
  trap - EXIT INT TERM
  set +e
  if [ "${rc}" -ne 0 ] && [ "${ROLLBACK_ARMED}" = "1" ]; then
    ROLLBACK_ARMED=0
    auto_rollback
    rc=$?
  fi
  if [ "${rc}" -ne 0 ] && [ "${APPLY_ARMED}" = "1" ]; then
    APPLY_ARMED=0
    apply_restore
    rc=$?
  fi
  [ -n "${TMP_DIR}" ] && rm -rf "${TMP_DIR}"
  # Un release creado en esta ejecución que no quedó vigente no se conserva (la imagen sí: puede ser la de otro release).
  if [ "${NEW_RELEASE_CREATED}" = "1" ] && [ -n "${NEW_TAG}" ] && [ "$(state_get current)" != "${NEW_TAG}" ]; then
    rm -rf "${DATA:?}/releases/${NEW_TAG}"
  fi
  [ -n "${LOCK_DIR}" ] && rm -rf "${LOCK_DIR}"
  if [ "${rc}" -ne 0 ] && [ -n "${COMMAND}" ]; then
    printf '\nPara diagnosticar: sudo bash %s --data %s status   y   sudo docker logs --tail 60 %s\n' \
      "${SCRIPT_PATH}" "${DATA}" "${CONTAINER}" >&2
  fi
  exit "${rc}"
}

# prune_releases: conserva actual, anterior y los KEEP_RELEASES más nuevos.
prune_releases() {
  local cur prev n=0 rel
  cur="$(state_get current)"
  prev="$(state_get previous)"
  # shellcheck disable=SC2012 # los tags solo tienen letras, números, '.', '_' y '-' (los valida deploy)
  ls -1t "${DATA}/releases" 2>/dev/null | while IFS= read -r rel; do
    n=$((n + 1))
    [ "${rel}" = "${cur}" ] || [ "${rel}" = "${prev}" ] || [ "${n}" -le "${KEEP_RELEASES}" ] && continue
    log "retención: se borra el release viejo ${rel}."
    rm -rf "${DATA:?}/releases/${rel}"
  done
}

# --- init -----------------------------------------------------------------------------------------------------------------
write_env() {
  cat >"${DATA}/.env" <<'EOF'
# Configuración del servidor de fotos y videos de eLMaTrIx en el NAS (la lee deploy.sh). No tiene secretos.
# Después de cambiarla: sudo bash deploy.sh apply   (si el servicio ya está desplegado)

# Puerto HTTP en el NAS (la TV usa http://IP_DEL_NAS:PUERTO). Entre 1024 y 65535. No lo abras en el router.
ELMATRIX_MEDIA_PORT=8099

# Carpetas que se muestran en la TV, SIEMPRE de solo lectura. Una línea por carpeta:
#   MEDIA_<n>=<ruta en el NAS>:<nombre en la TV>
# - La ruta es absoluta y tiene que existir. En TOS las carpetas compartidas están en /mnt/md0/<carpeta> (el volumen 1);
#   comprobalo con: ls /mnt/md0
# - El nombre es el que verás en la TV (letras, números, '.', '_' y '-'), sin repetir.
# - No se permite / ni una ruta que contenga o esté dentro del directorio de datos.
# Ejemplos (quitá el # y ajustá las rutas):
# MEDIA_1=/mnt/md0/Fotos:Fotos
# MEDIA_2=/mnt/md0/Videos:Videos
# MEDIA_3=/mnt/md0/Videos/Navidad:Navidad
EOF
  chmod 644 "${DATA}/.env"
}

cmd_init() {
  STEP_TOTAL=3
  step "directorios en ${DATA}"
  local d
  mkdir -p "${DATA}"
  for d in bin incoming releases state; do mkdir -p "${DATA}/${d}"; done
  log "directorios listos."

  step "archivo .env"
  if [ -f "${DATA}/.env" ]; then
    log "${DATA}/.env ya existe: no se modifica."
  else
    write_env
    log "se creó ${DATA}/.env con el puerto ${DEFAULT_PORT} y ejemplos de carpetas comentados."
  fi
  if [ -d /mnt/md0 ]; then
    log "carpetas en /mnt/md0 (posibles carpetas compartidas):"
    for d in /mnt/md0/*/; do [ -d "${d}" ] && printf '  %s\n' "${d%/}"; done
  fi

  step "binario de Compose"
  if [ -x "${COMPOSE_BIN}" ]; then
    if [ "$(sha_of "${COMPOSE_BIN}")" = "${COMPOSE_SHA256}" ]; then
      log "compose v${COMPOSE_VERSION} en ${COMPOSE_BIN} (SHA-256 verificado)."
    else
      warn "${COMPOSE_BIN} existe pero su SHA-256 no es el de Compose v${COMPOSE_VERSION}."
    fi
  else
    warn "no existe ${COMPOSE_BIN}: instalalo con 'install-compose ARCHIVO' antes del primer deploy."
  fi
  log "init terminado. Siguiente paso: editá las líneas MEDIA_<n> de ${DATA}/.env (sudo vi ${DATA}/.env) y desplegá."
}

cmd_install_compose() {
  local dest="${DATA}/bin/docker-compose" sha
  [ -f "${INSTALL_SRC}" ] || die "no existe ${INSTALL_SRC}."
  sha="$(sha_of "${INSTALL_SRC}")"
  [ "${sha}" = "${COMPOSE_SHA256}" ] \
    || die "el SHA-256 de ${INSTALL_SRC} (${sha}) no es el de Compose v${COMPOSE_VERSION} linux-x86_64 (${COMPOSE_SHA256}). No se instala."
  mkdir -p "${DATA}/bin"
  if [ "$(cd "$(dirname "${INSTALL_SRC}")" && pwd -P)/$(basename "${INSTALL_SRC}")" != "$(cd "${DATA}/bin" && pwd -P)/docker-compose" ]; then
    cp -f "${INSTALL_SRC}" "${dest}.tmp"
    chmod 755 "${dest}.tmp"
    mv -f "${dest}.tmp" "${dest}"
  else
    chmod 755 "${dest}"
  fi
  log "Compose v${COMPOSE_VERSION} instalado en ${dest} (SHA-256 verificado)."
}

# --- deploy -----------------------------------------------------------------------------------------------------------------
cmd_deploy() {
  STEP_TOTAL=6
  local cur sib exp act top tmp_rel image owner port

  step "preflight"
  [ -f "${BUNDLE}" ] || die "no existe el bundle ${BUNDLE}."
  [ -f "${DATA}/.env" ] || die "no existe ${DATA}/.env: ejecutá primero init."
  docker info >/dev/null 2>&1 || die "docker no responde (¿el daemon está levantado?)."
  check_compose_bin
  port="$(media_port)"
  validate_media
  log "puerto ${port}; carpetas: ${MEDIA_NAMES[*]}."
  # Un contenedor con el mismo nombre que no es de este proyecto (por ejemplo el del README viejo) impediría el `up`.
  if owner="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "${CONTAINER}" 2>/dev/null)"; then
    [ "${owner}" = "${PROJECT}" ] \
      || die "ya existe un contenedor '${CONTAINER}' que no es de este deploy (proyecto '${owner:-ninguno}'). Borralo con: sudo docker rm -f ${CONTAINER}"
  fi
  cur="$(state_get current)"
  PREV_TAG="${cur}"

  sib="${BUNDLE}.sha256"
  act="$(sha_of "${BUNDLE}")"
  if [ -f "${sib}" ]; then
    exp="$(awk 'NR == 1 { print $1 }' "${sib}")"
    [ "${exp}" = "${act}" ] || die "el SHA-256 del bundle no coincide con ${sib} (esperado ${exp}, obtenido ${act}): la copia está corrupta."
    log "SHA-256 del bundle OK contra ${sib}."
  else
    warn "no hay ${sib}: solo se verificará el SHA256SUMS interno."
  fi

  top="$(tar -tzf "${BUNDLE}" 2>/dev/null | awk 'NR == 1 { sub(/\/.*/, ""); print; exit }' || true)"
  case "${top}" in elmatrix-media-?*) ;; *) die "el bundle no tiene la estructura esperada (directorio elmatrix-media-<TAG>/)." ;; esac
  NEW_TAG="${top#elmatrix-media-}"
  [[ "${NEW_TAG}" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]*$ ]] || die "tag inválido en el bundle: ${NEW_TAG}"
  [ "${NEW_TAG}" != "${cur}" ] || die "el release ${NEW_TAG} ya es el actual: generá el bundle con otro --tag."
  [ ! -d "${DATA}/releases/${NEW_TAG}" ] || die "ya existe ${DATA}/releases/${NEW_TAG}: borralo a mano o usá otro tag."
  log "release a desplegar: ${NEW_TAG}; actual: ${cur:-(ninguno)}."

  step "extracción y verificación del bundle"
  mkdir -p "${DATA}/incoming"
  TMP_DIR="$(mktemp -d "${DATA}/incoming/.extract.XXXXXX")"
  tar -xzf "${BUNDLE}" -C "${TMP_DIR}" || die "no pude extraer el bundle."
  tmp_rel="${TMP_DIR}/${top}"
  (cd "${tmp_rel}" && sha256sum -c SHA256SUMS >/dev/null 2>&1) || die "el SHA256SUMS interno del bundle no coincide: bundle corrupto."
  [ "$(env_get ELMATRIX_TAG "${tmp_rel}/bundle.env")" = "${NEW_TAG}" ] || die "bundle.env no coincide con el nombre del bundle (${NEW_TAG})."
  log "SHA256SUMS interno OK."

  step "carga de la imagen (docker load)"
  docker load -i "${tmp_rel}/images.tar" | awk '{ print "  " $0 }'
  image="$(env_get ELMATRIX_MEDIA_IMAGE "${tmp_rel}/bundle.env")"
  docker image inspect "${image}" >/dev/null 2>&1 || die "tras el load no está la imagen ${image} del bundle."
  mkdir -p "${DATA}/releases/${NEW_TAG}" "${DATA}/state"
  NEW_RELEASE_CREATED=1
  cp "${tmp_rel}/bundle.env" "${tmp_rel}/compose.yml" "${tmp_rel}/nginx.conf" "${tmp_rel}/deploy.sh" "${DATA}/releases/${NEW_TAG}/"
  rm -rf "${TMP_DIR}"
  TMP_DIR=""

  step "configuración (carpetas de solo lectura y compose config)"
  render_media_override "$(media_override)"
  compose_in "${NEW_TAG}" config -q || die "compose config falla con bundle.env, .env y las carpetas: revisá ${DATA}/.env."
  log "compose config OK."

  step "levantando ${NEW_TAG}"
  # Desde acá se toca el servicio: cualquier falla dispara la vuelta atrás automática (trap).
  ROLLBACK_ARMED=1
  compose_in "${NEW_TAG}" up -d --remove-orphans || exit 1
  wait_listing || exit 1

  step "confirmando el release y retención"
  ROLLBACK_ARMED=0
  [ -z "${cur}" ] || state_set previous "${cur}"
  state_set current "${NEW_TAG}"
  touch "${DATA}/releases/${NEW_TAG}"
  prune_releases
  log "deploy OK: ${NEW_TAG} sirve ${#MEDIA_NAMES[@]} carpeta(s) en http://IP_DEL_NAS:${port}/ . Anterior: ${cur:-(ninguno)}."
}

# --- apply ----------------------------------------------------------------------------------------------------------------
cmd_apply() {
  STEP_TOTAL=2
  local cur
  step "preflight"
  cur="$(state_get current)"
  [ -n "${cur}" ] || die "no hay release desplegado: usá deploy."
  check_compose_bin
  media_port >/dev/null
  validate_media
  [ ! -f "$(media_override)" ] || cp -f "$(media_override)" "$(media_override).prev"
  render_media_override "$(media_override)"
  if ! compose_in "${cur}" config -q; then
    [ ! -f "$(media_override).prev" ] || mv -f "$(media_override).prev" "$(media_override)"
    die "compose config falla con la configuración nueva: no se tocó el servicio."
  fi

  step "levantando ${cur} con la configuración nueva"
  APPLY_ARMED=1
  compose_in "${cur}" up -d --remove-orphans || exit 1
  wait_listing || exit 1
  APPLY_ARMED=0
  rm -f "$(media_override).prev"
  log "apply OK: ${cur} sirve ${MEDIA_NAMES[*]} en el puerto $(media_port)."
}

# --- rollback ---------------------------------------------------------------------------------------------------------------
cmd_rollback() {
  STEP_TOTAL=2
  local cur prev
  step "preflight"
  cur="$(state_get current)"
  prev="$(state_get previous)"
  [ -n "${cur}" ] || die "no hay release actual: nada que revertir."
  [ -n "${prev}" ] || die "no hay release anterior a donde volver."
  [ -f "${DATA}/releases/${prev}/compose.yml" ] || die "falta ${DATA}/releases/${prev}: no se puede volver."
  check_compose_bin
  validate_media
  [ -f "$(media_override)" ] || render_media_override "$(media_override)"
  confirm "¿Volver de ${cur} a ${prev}?" || die "cancelado."

  step "volviendo a ${prev}"
  if ! switch_to "${prev}"; then
    err "el rollback a ${prev} falló: se intenta volver a ${cur}."
    switch_to "${cur}" || err "tampoco se pudo volver a ${cur}: el servicio puede estar caído."
    exit 11
  fi
  state_set previous "${cur}"
  state_set current "${prev}"
  log "rollback OK: actual=${prev}, anterior=${cur} (otro rollback vuelve a avanzar)."
}

# --- status -----------------------------------------------------------------------------------------------------------------
cmd_status() {
  local cur prev line value path name port
  cur="$(state_get current)"
  prev="$(state_get previous)"
  printf 'Datos:     %s\n' "${DATA}"
  printf 'Actual:    %s\n' "${cur:-(ninguno)}"
  printf 'Anterior:  %s\n' "${prev:-(ninguno)}"
  if [ -n "${cur}" ] && [ -f "${DATA}/releases/${cur}/bundle.env" ]; then
    printf 'Imagen:    %s  (construido %s)\n' \
      "$(env_get ELMATRIX_MEDIA_IMAGE "${DATA}/releases/${cur}/bundle.env")" \
      "$(env_get ELMATRIX_BUILT_AT "${DATA}/releases/${cur}/bundle.env")"
  fi
  printf '\nContenedor:\n'
  docker ps -a --filter "label=com.docker.compose.project=${PROJECT}" --format '  {{.Names}}\t{{.Status}}' || true
  port="$( (media_port) 2>/dev/null || echo '?')"
  printf '\nPuerto:    %s (red host)\n' "${port}"
  printf 'Carpetas (solo lectura):\n'
  while IFS= read -r line; do
    [ -n "${line}" ] || continue
    value="${line#*|}"
    path="${value%:*}"
    name="${value##*:}"
    if [ -d "${path}" ]; then
      printf '  %s <- %s\n' "${name}" "${path}"
    else
      printf '  %s <- %s  (NO EXISTE)\n' "${name}" "${path}"
    fi
  done <<EOF
$(media_lines)
EOF
  printf '\nRespuesta: '
  if [ "${port}" != "?" ] && probe_listing "${port}" >/dev/null; then
    printf 'responde con el listado JSON en http://127.0.0.1:%s/ (la TV usa http://IP_DEL_NAS:%s)\n' "${port}" "${port}"
  else
    printf 'NO responde en http://127.0.0.1:%s/\n' "${port}"
  fi
  printf '\nCompose:   %s ' "${COMPOSE_BIN}"
  if [ ! -x "${COMPOSE_BIN}" ]; then
    printf '(NO EXISTE)\n'
  elif [ "$(sha_of "${COMPOSE_BIN}")" = "${COMPOSE_SHA256}" ]; then
    printf '(v%s, SHA-256 verificado)\n' "${COMPOSE_VERSION}"
  else
    printf '(SHA-256 distinto del fijado v%s)\n' "${COMPOSE_VERSION}"
  fi
  printf '\nReleases disponibles:\n'
  # shellcheck disable=SC2012
  ls -1t "${DATA}/releases" 2>/dev/null | awk '{ print "  " $0 }' || true
}

# --- principal --------------------------------------------------------------------------------------------------------------
# Con ELMATRIX_DEPLOY_SOURCE_ONLY=1 el archivo solo define funciones (lo usa deploy.test.sh).
if [ -n "${ELMATRIX_DEPLOY_SOURCE_ONLY:-}" ]; then
  # shellcheck disable=SC2317 # el exit solo corre si el archivo se ejecuta en lugar de cargarse con source
  return 0 2>/dev/null || exit 0
fi
parse_args "$@"
require_tools docker tar gzip sha256sum awk sort mkdir
ensure_root

case "${COMMAND}" in
  init | install-compose) ;;
  *) [ -d "${DATA}" ] || die "no existe ${DATA}: ejecutá primero init (o indicá --data)." ;;
esac

trap on_exit EXIT
trap 'exit 130' INT TERM

mkdir -p "${DATA}"
if [ "${COMMAND}" != "status" ]; then
  acquire_lock
fi

case "${COMMAND}" in
  init) cmd_init ;;
  install-compose) cmd_install_compose ;;
  deploy) cmd_deploy ;;
  apply) cmd_apply ;;
  rollback) cmd_rollback ;;
  status) cmd_status ;;
esac
