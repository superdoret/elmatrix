#!/usr/bin/env bash
# Pruebas de webos/nas/deploy.sh sin Docker, sin red y sin root: se carga el script solo con sus funciones
# (ELMATRIX_DEPLOY_SOURCE_ONLY=1) y se reemplazan docker, compose y la sonda HTTP por funciones de prueba. Los bundles
# de prueba son reales (tar.gz con SHA-256), así que la verificación de sumas corre de verdad.
# Uso: bash webos/nas/deploy.test.sh
#
# Cada caso corre en un subshell a propósito: las variables y los dobles quedan locales a ese caso.
# shellcheck source-path=SCRIPTDIR disable=SC2030,SC2031,SC2329
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
failures=0
total=0

# caso NOMBRE FUNCION: corre FUNCION en un subshell limpio (DATA temporal, carpetas de medios y dobles) y cuenta el resultado.
caso() {
  local name="$1" fn="$2" out rc
  total=$((total + 1))
  out="$(
    set -u
    export ELMATRIX_DEPLOY_SOURCE_ONLY=1
    # shellcheck source=deploy.sh
    source "${here}/deploy.sh"
    set +e
    WORK="$(mktemp -d)"
    DATA="${WORK}/data"
    MEDIA_ROOT="${WORK}/nas"
    mkdir -p "${DATA}/state" "${DATA}/releases" "${DATA}/incoming" "${DATA}/bin" "${MEDIA_ROOT}/Fotos" "${MEDIA_ROOT}/Videos"
    printf 'ELMATRIX_MEDIA_PORT=8099\nMEDIA_1=%s/Fotos:Fotos\nMEDIA_2=%s/Videos:Videos\n' "${MEDIA_ROOT}" "${MEDIA_ROOT}" >"${DATA}/.env"
    CALLS="${WORK}/calls"
    : >"${CALLS}"
    BAD_TAG=""
    IMAGE_MISSING=""
    TIMEOUT=1
    WAIT_INTERVAL=0
    SCRIPT_PATH="/opt/elmatrix/deploy.sh"
    # Binario de compose de prueba: responde la versión y su SHA-256 pasa a ser el "fijado".
    COMPOSE_BIN="${DATA}/bin/docker-compose"
    printf '#!/bin/sh\necho 2.29.7\n' >"${COMPOSE_BIN}"
    chmod +x "${COMPOSE_BIN}"
    COMPOSE_SHA256="$(sha256sum "${COMPOSE_BIN}" | awk '{ print $1 }')"
    docker() {
      echo "docker $*" >>"${CALLS}"
      case "$1" in
        info | version) return 0 ;;
        inspect) return 1 ;;
        load) return 0 ;;
        image) [ -z "${IMAGE_MISSING}" ] ;;
        ps) [ ! -f "${WORK}/up-tag" ] || printf 'elmatrix-media\tUp 5 minutes\n' ;;
      esac
    }
    # compose_in TAG args...: anota la llamada; un `up` deja corriendo ese release.
    compose_in() {
      echo "compose_in $*" >>"${CALLS}"
      case " $* " in *" up "*) echo "$1" >"${WORK}/up-tag" ;; esac
      return 0
    }
    # La sonda responde el listado JSON salvo que el release levantado sea BAD_TAG (o no haya ninguno).
    probe_listing() {
      local up
      up="$(command cat "${WORK}/up-tag" 2>/dev/null || true)"
      [ -n "${up}" ] && [ "${up}" != "${BAD_TAG}" ] || return 1
      printf '[\n{ "name":"Fotos", "type":"directory", "mtime":"x" },\n{ "name":"Videos", "type":"directory", "mtime":"x" }\n]\n'
    }
    "${fn}"
    rc=$?
    rm -rf "${WORK}"
    exit "${rc}"
  )" && rc=0 || rc=$?
  if [ "${rc}" -eq 0 ]; then
    printf 'ok   %s\n' "${name}"
  else
    failures=$((failures + 1))
    printf 'FALLÓ %s\n%s\n' "${name}" "${out}"
  fi
}

afirmar() { # afirmar DESCRIPCION CONDICION...
  local d="$1"
  shift
  "$@" || { echo "  no se cumple: ${d}"; return 1; }
}
no() { ! "$@"; }
contiene() { case "$1" in *"$2"*) return 0 ;; *) return 1 ;; esac; }
llamo() { command grep -q -- "$1" "${CALLS}"; }

# make_bundle TAG [tamper]: arma WORK/elmatrix-media-TAG.tar.gz (+ .sha256) con la misma estructura que build-bundle.sh.
# Con "tamper" el contenido no coincide con su SHA256SUMS interno.
make_bundle() {
  local tag="$1" mode="${2:-}" dir="${WORK}/build/elmatrix-media-$1"
  mkdir -p "${dir}"
  echo "imagenes-${tag}" >"${dir}/images.tar"
  printf 'ELMATRIX_TAG=%s\nELMATRIX_MEDIA_IMAGE=nginx:1.27.5-alpine\nELMATRIX_BUILT_AT=2026-11-29T00:00:00Z\n' "${tag}" >"${dir}/bundle.env"
  echo "services: {}" >"${dir}/compose.yml"
  echo "server {}" >"${dir}/nginx.conf"
  echo "#!/bin/sh" >"${dir}/deploy.sh"
  (cd "${dir}" && sha256sum images.tar bundle.env compose.yml nginx.conf deploy.sh >SHA256SUMS)
  [ "${mode}" != "tamper" ] || echo "alterado" >>"${dir}/compose.yml"
  tar -C "${WORK}/build" -czf "${WORK}/elmatrix-media-${tag}.tar.gz" "elmatrix-media-${tag}"
  (cd "${WORK}" && sha256sum "elmatrix-media-${tag}.tar.gz" >"elmatrix-media-${tag}.tar.gz.sha256")
  rm -rf "${WORK}/build"
  printf '%s' "${WORK}/elmatrix-media-${tag}.tar.gz"
}

# run_deploy BUNDLE: corre cmd_deploy como lo hace el script (con el trap que dispara el rollback automático).
run_deploy() {
  BUNDLE="$1"
  COMMAND=deploy
  (
    set -e
    trap on_exit EXIT
    cmd_deploy
  )
}

# --- verificación del bundle ------------------------------------------------------------------------------------------
t_rechaza_bundle_con_sha_distinto() {
  local b rc
  b="$(make_bundle 1.0.0)"
  echo "0000000000000000000000000000000000000000000000000000000000000000  elmatrix-media-1.0.0.tar.gz" >"${b}.sha256"
  run_deploy "${b}" >/dev/null 2>&1
  rc=$?
  afirmar "sale con 1" [ "${rc}" = "1" ] || return 1
  afirmar "no cargó imágenes" no llamo "docker load" || return 1
  afirmar "no levantó nada" no llamo "compose_in" || return 1
  afirmar "no creó el release" [ ! -d "${DATA}/releases/1.0.0" ]
}

t_rechaza_bundle_con_contenido_alterado() {
  local b rc
  b="$(make_bundle 1.0.0 tamper)"
  run_deploy "${b}" >/dev/null 2>&1
  rc=$?
  afirmar "sale con 1" [ "${rc}" = "1" ] || return 1
  afirmar "no cargó imágenes" no llamo "docker load"
}

t_rechaza_tag_igual_al_actual() {
  local b rc
  b="$(make_bundle 1.0.0)"
  echo 1.0.0 >"${DATA}/state/current"
  run_deploy "${b}" >/dev/null 2>&1
  rc=$?
  afirmar "sale con 1" [ "${rc}" = "1" ] || return 1
  afirmar "no levantó nada" no llamo "compose_in"
}

# --- carpetas montadas (MEDIA_N) --------------------------------------------------------------------------------------
t_media_acepta_carpetas_validas_y_las_monta_solo_lectura() {
  validate_media >/dev/null || return 1
  render_media_override "${WORK}/media.yml" || return 1
  afirmar "monta Fotos" command grep -q "target: \"/srv/media/Fotos\"" "${WORK}/media.yml" || return 1
  afirmar "monta Videos" command grep -q "source: \"${MEDIA_ROOT}/Videos\"" "${WORK}/media.yml" || return 1
  afirmar "todas de solo lectura" [ "$(command grep -c 'read_only: true' "${WORK}/media.yml")" = "2" ]
}

# media_falla LINEA: con esa única línea MEDIA_1 la validación tiene que fallar.
media_falla() {
  printf 'MEDIA_1=%s\n' "$1" >"${DATA}/.env"
  ( validate_media ) >/dev/null 2>&1 && { echo "  aceptó: $1"; return 1; }
  return 0
}

t_media_rechaza_rutas_peligrosas_o_invalidas() {
  media_falla "/:Todo" || return 1
  media_falla "${DATA}:Datos" || return 1
  media_falla "${DATA}/releases:Rel" || return 1
  media_falla "${WORK}:Padre" || return 1
  media_falla "${MEDIA_ROOT}/NoExiste:X" || return 1
  media_falla "relativa/Fotos:Fotos" || return 1
  media_falla "${MEDIA_ROOT}/Fotos:.oculta" || return 1
  media_falla "${MEDIA_ROOT}/Fotos:con/barra" || return 1
  media_falla "${MEDIA_ROOT}/Fotos" || return 1
  media_falla "${MEDIA_ROOT}/Fo\$tos:Fotos" || return 1
}

t_media_rechaza_nombres_repetidos() {
  printf 'MEDIA_1=%s/Fotos:Fotos\nMEDIA_2=%s/Videos:Fotos\n' "${MEDIA_ROOT}" "${MEDIA_ROOT}" >"${DATA}/.env"
  ( validate_media ) >/dev/null 2>&1 && return 1
  return 0
}

t_media_acepta_espacios_en_la_ruta() {
  mkdir -p "${MEDIA_ROOT}/Fotos de casa"
  printf 'MEDIA_1=%s/Fotos de casa:Casa\n' "${MEDIA_ROOT}" >"${DATA}/.env"
  validate_media >/dev/null || return 1
  render_media_override "${WORK}/media.yml" || return 1
  afirmar "ruta entre comillas" command grep -q "source: \"${MEDIA_ROOT}/Fotos de casa\"" "${WORK}/media.yml"
}

t_deploy_sin_carpetas_falla_antes_de_tocar_nada() {
  local b rc
  b="$(make_bundle 1.0.0)"
  echo "ELMATRIX_MEDIA_PORT=8099" >"${DATA}/.env"
  run_deploy "${b}" >/dev/null 2>&1
  rc=$?
  afirmar "sale con 1" [ "${rc}" = "1" ] || return 1
  afirmar "no levantó nada" no llamo "compose_in"
}

t_puerto_invalido_rechazado() {
  printf 'ELMATRIX_MEDIA_PORT=80a\n' >"${DATA}/.env"
  ( media_port ) >/dev/null 2>&1 && return 1
  return 0
}

# --- deploy y rollback ------------------------------------------------------------------------------------------------
t_primer_deploy_ok() {
  local b
  b="$(make_bundle 1.0.0)"
  run_deploy "${b}" >/dev/null 2>&1 || return 1
  afirmar "actual 1.0.0" [ "$(state_get current)" = "1.0.0" ] || return 1
  afirmar "sin anterior" [ -z "$(state_get previous)" ] || return 1
  afirmar "release guardado" [ -f "${DATA}/releases/1.0.0/compose.yml" ] || return 1
  afirmar "nginx.conf guardado" [ -f "${DATA}/releases/1.0.0/nginx.conf" ] || return 1
  afirmar "cargó la imagen" llamo "docker load" || return 1
  afirmar "levantó 1.0.0" llamo "compose_in 1.0.0 up -d" || return 1
  afirmar "override de carpetas generado" [ -f "${DATA}/state/media.compose.yml" ]
}

t_deploy_con_salud_fallida_vuelve_al_anterior() {
  local b1 b2 rc
  b1="$(make_bundle 1.0.0)"
  run_deploy "${b1}" >/dev/null 2>&1 || return 1
  b2="$(make_bundle 1.1.0)"
  BAD_TAG=1.1.0
  run_deploy "${b2}" >/dev/null 2>&1
  rc=$?
  afirmar "sale con 10 (rollback OK)" [ "${rc}" = "10" ] || return 1
  afirmar "sigue en 1.0.0" [ "$(state_get current)" = "1.0.0" ] || return 1
  afirmar "volvió a levantar 1.0.0" [ "$(command cat "${WORK}/up-tag")" = "1.0.0" ] || return 1
  afirmar "descartó el release fallido" [ ! -d "${DATA}/releases/1.1.0" ]
}

t_primer_deploy_fallido_sale_11() {
  local b rc
  b="$(make_bundle 1.0.0)"
  BAD_TAG=1.0.0
  run_deploy "${b}" >/dev/null 2>&1
  rc=$?
  afirmar "sale con 11" [ "${rc}" = "11" ] || return 1
  afirmar "sin actual" [ -z "$(state_get current)" ] || return 1
  afirmar "detuvo el stack" llamo "compose_in 1.0.0 down"
}

t_salud_exige_cada_carpeta_en_el_listado() {
  printf 'MEDIA_3=%s/Fotos:Otra\n' "${MEDIA_ROOT}" >>"${DATA}/.env"
  echo 1.0.0 >"${WORK}/up-tag"
  ( check_listing ) >/dev/null 2>&1 && return 1
  return 0
}

t_rollback_manual_intercambia_actual_y_anterior() {
  local b1 b2
  b1="$(make_bundle 1.0.0)"
  run_deploy "${b1}" >/dev/null 2>&1 || return 1
  b2="$(make_bundle 1.1.0)"
  run_deploy "${b2}" >/dev/null 2>&1 || return 1
  ASSUME_YES=1
  ( COMMAND=rollback; trap on_exit EXIT; cmd_rollback ) >/dev/null 2>&1 || return 1
  afirmar "actual 1.0.0" [ "$(state_get current)" = "1.0.0" ] || return 1
  afirmar "anterior 1.1.0" [ "$(state_get previous)" = "1.1.0" ] || return 1
  afirmar "levantó 1.0.0" [ "$(command cat "${WORK}/up-tag")" = "1.0.0" ]
}

t_rollback_sin_imagen_falla_sin_tocar() {
  local b1 b2 rc
  b1="$(make_bundle 1.0.0)"
  run_deploy "${b1}" >/dev/null 2>&1 || return 1
  b2="$(make_bundle 1.1.0)"
  run_deploy "${b2}" >/dev/null 2>&1 || return 1
  IMAGE_MISSING=1
  ASSUME_YES=1
  ( COMMAND=rollback; trap on_exit EXIT; cmd_rollback ) >/dev/null 2>&1
  rc=$?
  afirmar "falla" [ "${rc}" -ne 0 ] || return 1
  afirmar "sigue en 1.1.0" [ "$(state_get current)" = "1.1.0" ]
}

t_retencion_conserva_actual_y_anterior() {
  KEEP_RELEASES=1
  run_deploy "$(make_bundle 1.0.0)" >/dev/null 2>&1 || return 1
  run_deploy "$(make_bundle 1.1.0)" >/dev/null 2>&1 || return 1
  run_deploy "$(make_bundle 1.2.0)" >/dev/null 2>&1 || return 1
  afirmar "borró el más viejo" [ ! -d "${DATA}/releases/1.0.0" ] || return 1
  afirmar "conserva el anterior" [ -d "${DATA}/releases/1.1.0" ] || return 1
  afirmar "conserva el actual" [ -d "${DATA}/releases/1.2.0" ]
}

# --- apply ------------------------------------------------------------------------------------------------------------
t_apply_relevanta_el_actual_con_las_carpetas_nuevas() {
  local b
  b="$(make_bundle 1.0.0)"
  run_deploy "${b}" >/dev/null 2>&1 || return 1
  printf 'ELMATRIX_MEDIA_PORT=8099\nMEDIA_1=%s/Fotos:Fotos\n' "${MEDIA_ROOT}" >"${DATA}/.env"
  : >"${CALLS}"
  ( COMMAND=apply; set -e; trap on_exit EXIT; cmd_apply ) >/dev/null 2>&1 || return 1
  afirmar "levantó el actual" llamo "compose_in 1.0.0 up -d" || return 1
  afirmar "quitó Videos del override" no command grep -q "/srv/media/Videos" "${DATA}/state/media.compose.yml"
}

t_apply_fallido_restaura_la_configuracion_anterior() {
  local b rc
  b="$(make_bundle 1.0.0)"
  run_deploy "${b}" >/dev/null 2>&1 || return 1
  mkdir -p "${MEDIA_ROOT}/Navidad"
  printf 'MEDIA_3=%s/Navidad:Navidad\n' "${MEDIA_ROOT}" >>"${DATA}/.env" # la sonda de prueba no la lista: falla la salud
  ( COMMAND=apply; set -e; trap on_exit EXIT; cmd_apply ) >/dev/null 2>&1
  rc=$?
  afirmar "sale con 10" [ "${rc}" = "10" ] || return 1
  afirmar "override anterior restaurado" no command grep -q "/srv/media/Navidad" "${DATA}/state/media.compose.yml" || return 1
  afirmar "sin copia .prev" [ ! -e "${DATA}/state/media.compose.yml.prev" ]
}

# --- status -----------------------------------------------------------------------------------------------------------
t_status_informa_release_carpetas_y_respuesta() {
  local b out
  b="$(make_bundle 1.0.0)"
  run_deploy "${b}" >/dev/null 2>&1 || return 1
  out="$(cmd_status 2>&1)"
  afirmar "release actual" contiene "${out}" "Actual:    1.0.0" || return 1
  afirmar "carpeta Fotos" contiene "${out}" "Fotos <- ${MEDIA_ROOT}/Fotos" || return 1
  afirmar "responde" contiene "${out}" "responde con el listado JSON" || return 1
  afirmar "contenedor" contiene "${out}" "elmatrix-media"
}

t_status_avisa_si_no_responde() {
  local out
  out="$(cmd_status 2>&1)"
  afirmar "sin release" contiene "${out}" "Actual:    (ninguno)" || return 1
  afirmar "no responde" contiene "${out}" "NO responde"
}

# --- binario de compose -----------------------------------------------------------------------------------------------
t_compose_por_defecto_con_sha_distinto_se_rechaza() {
  COMPOSE_SHA256="1111111111111111111111111111111111111111111111111111111111111111"
  ( check_compose_bin ) >/dev/null 2>&1 && return 1
  return 0
}

t_compose_explicito_con_sha_distinto_solo_advierte() {
  COMPOSE_SHA256="1111111111111111111111111111111111111111111111111111111111111111"
  COMPOSE_BIN_EXPLICIT=1
  local out
  out="$(check_compose_bin 2>&1)" || return 1
  afirmar "advierte" contiene "${out}" "ADVERTENCIA"
}

t_compose_que_no_es_v2_se_rechaza() {
  printf '#!/bin/sh\necho 1.29.2\n' >"${COMPOSE_BIN}"
  COMPOSE_SHA256="$(sha256sum "${COMPOSE_BIN}" | awk '{ print $1 }')"
  ( check_compose_bin ) >/dev/null 2>&1 && return 1
  return 0
}

t_install_compose_verifica_el_sha() {
  local src="${WORK}/docker-compose-descargado"
  printf '#!/bin/sh\necho 2.29.7\n' >"${src}"
  rm -f "${COMPOSE_BIN}"
  COMPOSE_SHA256="2222222222222222222222222222222222222222222222222222222222222222"
  ( INSTALL_SRC="${src}"; cmd_install_compose ) >/dev/null 2>&1 && { echo "  aceptó un SHA distinto"; return 1; }
  afirmar "no instaló" [ ! -e "${COMPOSE_BIN}" ] || return 1
  COMPOSE_SHA256="$(sha256sum "${src}" | awk '{ print $1 }')"
  ( INSTALL_SRC="${src}"; cmd_install_compose ) >/dev/null 2>&1 || return 1
  afirmar "instalado y ejecutable" [ -x "${COMPOSE_BIN}" ]
}

# --- init -------------------------------------------------------------------------------------------------------------
t_init_crea_estructura_y_env_sin_pisar() {
  rm -f "${DATA}/.env"
  cmd_init >/dev/null 2>&1 || return 1
  afirmar "crea .env" [ -f "${DATA}/.env" ] || return 1
  afirmar "puerto por defecto" command grep -qx "ELMATRIX_MEDIA_PORT=8099" "${DATA}/.env" || return 1
  afirmar "ejemplo comentado" command grep -q "^# MEDIA_1=/mnt/md0/" "${DATA}/.env" || return 1
  afirmar "crea releases" [ -d "${DATA}/releases" ] || return 1
  echo "MEDIA_9=x" >>"${DATA}/.env"
  cmd_init >/dev/null 2>&1 || return 1
  afirmar "no pisa el .env existente" command grep -q "MEDIA_9=x" "${DATA}/.env"
}

# --- plantilla de nginx: proxy de noticias -----------------------------------------------------------------------------
# news_block: el bloque `location` del proxy de noticias de nginx.conf (desde su línea hasta la llave que lo cierra).
news_block() {
  awk '/location .*\/news/ { on = 1 } on { print; if ($0 ~ /^    }/) exit }' "${here}/nginx.conf"
}

t_nginx_proxy_de_noticias_solo_google_news() {
  local block
  block="$(news_block)"
  afirmar "existe la location de noticias" [ -n "${block}" ] || return 1
  afirmar "cubre /news/rss y /news/rss/..." contiene "${block}" 'location ~ ^/news(/rss(/.*)?)$' || return 1
  afirmar "solo GET" contiene "${block}" "limit_except GET" || return 1
  afirmar "host fijo" contiene "${block}" "set \$news_host news.google.com;" || return 1
  afirmar "proxy al host fijo" contiene "${block}" "proxy_pass https://\$news_host;" || return 1
  afirmar "DNS perezoso (arranca sin red)" contiene "${block}" "resolver " || return 1
  afirmar "SNI" contiene "${block}" "proxy_ssl_server_name on;" || return 1
  afirmar "sin cookies hacia Google" contiene "${block}" 'proxy_set_header Cookie "";' || return 1
  afirmar "sin cookies hacia la TV" contiene "${block}" "proxy_hide_header Set-Cookie;" || return 1
  afirmar "sin add_header propio (hereda el CORS del server)" no contiene "${block}" "add_header" || return 1
  # envsubst de la imagen solo reemplaza ELMATRIX_*: ninguna otra variable puede ir con ${...}.
  afirmar "solo variables ELMATRIX_ con \${...}" no command grep -Eq '\$\{[^E]|\$\{E[^L]' "${here}/nginx.conf"
}

caso "deploy: rechaza un bundle cuyo SHA-256 no coincide con su .sha256" t_rechaza_bundle_con_sha_distinto
caso "deploy: rechaza un bundle con contenido que no coincide con SHA256SUMS" t_rechaza_bundle_con_contenido_alterado
caso "deploy: rechaza un tag igual al release actual" t_rechaza_tag_igual_al_actual
caso "carpetas: acepta rutas válidas y las monta de solo lectura" t_media_acepta_carpetas_validas_y_las_monta_solo_lectura
caso "carpetas: rechaza /, el directorio de datos, rutas inexistentes o relativas y nombres inválidos" t_media_rechaza_rutas_peligrosas_o_invalidas
caso "carpetas: rechaza nombres repetidos" t_media_rechaza_nombres_repetidos
caso "carpetas: acepta espacios en la ruta" t_media_acepta_espacios_en_la_ruta
caso "deploy: sin carpetas configuradas falla antes de tocar nada" t_deploy_sin_carpetas_falla_antes_de_tocar_nada
caso "puerto: rechaza un valor no numérico" t_puerto_invalido_rechazado
caso "deploy: primer deploy correcto" t_primer_deploy_ok
caso "deploy: si falla la salud vuelve solo al release anterior (código 10)" t_deploy_con_salud_fallida_vuelve_al_anterior
caso "deploy: primer deploy fallido deja todo detenido (código 11)" t_primer_deploy_fallido_sale_11
caso "salud: exige que cada carpeta aparezca en el listado" t_salud_exige_cada_carpeta_en_el_listado
caso "rollback: intercambia actual y anterior" t_rollback_manual_intercambia_actual_y_anterior
caso "rollback: sin la imagen cargada falla sin tocar el estado" t_rollback_sin_imagen_falla_sin_tocar
caso "retención: borra releases viejos y conserva actual y anterior" t_retencion_conserva_actual_y_anterior
caso "apply: vuelve a levantar el release actual con las carpetas nuevas" t_apply_relevanta_el_actual_con_las_carpetas_nuevas
caso "apply: si falla la salud restaura la configuración anterior (código 10)" t_apply_fallido_restaura_la_configuracion_anterior
caso "status: informa release, carpetas y que responde" t_status_informa_release_carpetas_y_respuesta
caso "status: avisa si no responde" t_status_avisa_si_no_responde
caso "compose: con la ruta por defecto un SHA distinto se rechaza" t_compose_por_defecto_con_sha_distinto_se_rechaza
caso "compose: con --compose-bin un SHA distinto solo advierte" t_compose_explicito_con_sha_distinto_solo_advierte
caso "compose: rechaza un binario que no es v2" t_compose_que_no_es_v2_se_rechaza
caso "install-compose: verifica el SHA-256 fijado antes de instalar" t_install_compose_verifica_el_sha
caso "init: crea la estructura y el .env sin pisar uno existente" t_init_crea_estructura_y_env_sin_pisar
caso "nginx: el proxy de noticias solo va a Google News, solo GET y sin cookies" t_nginx_proxy_de_noticias_solo_google_news

printf '\n%s de %s casos, %s fallidos\n' "$((total - failures))" "${total}" "${failures}"
[ "${failures}" -eq 0 ]
