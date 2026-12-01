# Servidor de fotos y videos en el NAS (TerraMaster)

Los modos **Fotos familiares**, **Videos familiares** y **Navidad en video** de la app de la TV muestran fotos y videos
reales guardados en el NAS, a pantalla completa. Esta carpeta tiene el servidor que los entrega y los scripts para
publicarlo en el NAS. Es un runbook: primero la instalación (una sola vez), después cada versión nueva.

## Qué es y por qué hace falta

Las carpetas del NAS se comparten por SMB (la red de Windows) y una app web, como la de la TV, no puede leer SMB.
Por eso corre en el NAS un contenedor muy pequeño con **nginx** que:

- sirve las carpetas que elijas por HTTP, **solo lectura** (no se puede subir, borrar ni cambiar nada);
- devuelve el contenido de cada carpeta como una lista en JSON, que la TV usa para navegar;
- permite pedir trozos de un archivo (`Range`: adelantar videos y leer la orientación de las fotos);
- añade las cabeceras CORS para que la app de la TV pueda leerlo;
- hace de intermediario para el RSS de Google Noticias (modo **Noticias**, ver más abajo).

## Cómo se despliega (mismo mecanismo que Padelfy)

El NAS **no puede hacer `docker pull`** (su almacén de certificados es viejo: error x509) y su Docker 20.10 no trae el
plugin `docker compose`. Por eso:

```mermaid
flowchart LR
    PC["PC: release.sh"] --> B["build-bundle.sh<br/>docker pull + docker save"]
    B --> T["dist/elmatrix-media-TAG.tar.gz<br/>+ .sha256"]
    T -->|"ssh (cat >)"| N["NAS: DATA/incoming"]
    N -->|"ssh -t + sudo"| D["deploy.sh deploy<br/>SHA-256, docker load, up -d,<br/>comprobación del listado JSON"]
    D -->|falla| R["vuelve solo al release anterior"]
```

- La imagen (`nginx:1.27.5-alpine`, `linux/amd64`, fijada por versión **y digest**) se descarga en la PC y viaja dentro del
  bundle (`docker save`); en el NAS se carga con `docker load`. El bundle lleva SHA-256 del paquete y de cada archivo.
- En el NAS se usa **Compose v2 standalone** (v2.29.7) en `DATA/bin/docker-compose`, fijado por su SHA-256.
- Un único script, `deploy.sh`, hace todo en el NAS: `init`, `install-compose`, `deploy`, `apply`, `rollback`, `status`.
- `release.sh` encadena todo desde la PC con un solo comando. **No recibe contraseñas**: SSH usa tu clave y `sudo` te
  pide la suya en vivo (`ssh -t`).

### Decisión de red: `network_mode: host` (sin `netfix`)

Padelfy necesita `netfix` y un guardián del bridge porque TOS deja los bridges `br-*` de Docker con una dirección
link-local (169.254.x.x) y el puerto publicado deja de responder. Acá el contenedor usa **red host**: nginx escucha
directamente en el puerto 8099 del NAS. No hay bridge ni puerto publicado, así que ese problema no aplica y no hacen falta
`netfix`, `autostart` ni cron. Además la TV tiene que llegar al puerto **desde la red de casa** (Padelfy, en cambio, solo
escucha en 127.0.0.1). Docker vuelve a levantar el contenedor al encender el NAS (`restart: unless-stopped`).

Consecuencia: el puerto (`ELMATRIX_MEDIA_PORT`, 8099 por defecto) no puede estar ocupado por otro servicio del NAS; si lo
está, el deploy falla en la comprobación y vuelve atrás. Se admiten puertos entre 1024 y 65535.

## Archivos

| Archivo | Para qué |
|---|---|
| `compose.yml` | El servicio `media` (contenedor `elmatrix-media`, red host, imagen por variable del bundle). |
| `nginx.conf` | Plantilla de nginx: listados JSON, CORS, `Range`, solo `GET`/`HEAD`, `OPTIONS` 204, proxy de noticias `/news/rss`. El puerto lo completa la imagen. |
| `build-bundle.sh` | (PC) Arma `dist/elmatrix-media-<TAG>.tar.gz` y su `.sha256`. |
| `release.sh` | (PC) Arma el bundle, lo copia al NAS y ejecuta `deploy.sh deploy` por SSH. |
| `deploy.sh` | (NAS) Instala, despliega, vuelve atrás e informa el estado. |
| `deploy.test.sh` | Pruebas de `deploy.sh` con dobles de Docker (`bash webos/nas/deploy.test.sh`). |

En el NAS (valores por defecto):

```text
/mnt/md0/User/matias/elmatrix-data/      DATA (fuera del repositorio)
├── .env                                 puerto y carpetas (MEDIA_<n>); sin secretos
├── deploy.sh                            lo instala release.sh en cada versión
├── bin/docker-compose                   Compose v2.29.7 (SHA-256 verificado)
├── incoming/                            llegan los bundles (.tar.gz y .sha256)
├── releases/<TAG>/                      bundle.env, compose.yml, nginx.conf, deploy.sh de cada versión (se guardan 3)
└── state/                               current, previous y media.compose.yml (generado desde el .env)
```

## Instalación (una sola vez)

Valores por defecto: NAS `192.168.18.201`, usuario `matias`. Se cambian con `--host`/`--user` o con las variables
`ELMATRIX_NAS_HOST`/`ELMATRIX_NAS_USER` (también `ELMATRIX_NAS_DATA`, `ELMATRIX_NAS_SCRIPT`, `ELMATRIX_NAS_COMPOSE_BIN`).

1. **SSH activo y con clave.** En TOS: Panel de control → Terminal/SSH, activá SSH. En la PC:

   ```sh
   ssh-copy-id matias@192.168.18.201
   ```

2. **Instalar `deploy.sh` y crear el directorio de datos** (pide la contraseña de `sudo` del NAS):

   ```sh
   webos/nas/release.sh --init
   ```

   Crea `/mnt/md0/User/matias/elmatrix-data` con su `.env` (puerto 8099 y ejemplos comentados) y lista las carpetas de
   `/mnt/md0` para que veas cuáles existen. Si el `.env` ya existe no lo toca.

3. **Compose v2 en el NAS.** Si Padelfy ya está instalado, su binario es el mismo (v2.29.7) y se reutiliza: se copia
   verificando el SHA-256.

   ```sh
   ssh -t matias@192.168.18.201 sudo bash /mnt/md0/User/matias/elmatrix-data/deploy.sh \
     install-compose /mnt/md0/User/matias/padelfy-data/bin/docker-compose
   ```

   Sin Padelfy: descargalo en la PC, comprobá el SHA-256 y copialo al NAS.

   ```sh
   curl -fLO https://github.com/docker/compose/releases/download/v2.29.7/docker-compose-linux-x86_64
   sha256sum docker-compose-linux-x86_64   # 383ce6698cd5d5bbf958d2c8489ed75094e34a77d340404d9f32c4ae9e12baf0
   ssh matias@192.168.18.201 'cat > ~/docker-compose' < docker-compose-linux-x86_64
   ssh -t matias@192.168.18.201 sudo bash /mnt/md0/User/matias/elmatrix-data/deploy.sh install-compose /home/matias/docker-compose
   ```

   `install-compose` rechaza cualquier archivo cuyo SHA-256 no sea el fijado. Alternativa: no copiarlo y pasar
   `--compose-bin /mnt/md0/User/matias/padelfy-data/bin/docker-compose` a `release.sh` en cada versión (con esa opción un
   SHA-256 distinto solo da una advertencia).

4. **Elegir las carpetas.** Editá el `.env` del NAS:

   ```sh
   ssh -t matias@192.168.18.201 sudo vi /mnt/md0/User/matias/elmatrix-data/.env
   ```

   Una línea por carpeta, `MEDIA_<n>=<ruta en el NAS>:<nombre en la TV>`:

   ```sh
   ELMATRIX_MEDIA_PORT=8099
   MEDIA_1=/mnt/md0/Fotos:Fotos
   MEDIA_2=/mnt/md0/Videos:Videos
   MEDIA_3=/mnt/md0/Videos/Navidad:Navidad
   ```

   - En TOS las carpetas compartidas del volumen 1 están en `/mnt/md0/<carpeta>` (comprobalo con `ls /mnt/md0`).
   - Se montan **siempre de solo lectura**. La ruta tiene que existir; no se admite `/` ni una ruta que contenga o esté
     dentro del directorio de datos. El nombre (letras, números, `.`, `_`, `-`) es el que verás en la TV y no se repite.
   - Las rutas pueden tener espacios. No se admiten `"`, `\`, `$` ni `` ` ``.
   - No hace falta tocar `compose.yml`: `deploy.sh` genera `state/media.compose.yml` desde estas líneas.

5. **Primera versión:** seguí la sección siguiente.

## Cada versión

```sh
webos/nas/release.sh                 # tag = versión de webos/appinfo.json
webos/nas/release.sh --tag 1.4.0-nas2  # si la versión de la app no cambió: cada deploy necesita un tag nuevo
webos/nas/release.sh --dry-run       # arma el bundle y muestra el plan, sin copiar ni desplegar
```

`release.sh` arma el bundle (o usa el existente con `--no-build`), comprueba su SHA-256, lo copia junto con su
`deploy.sh` al NAS y ejecuta allá, con un solo `sudo`:

| Paso | Qué hace `deploy.sh deploy` |
|---|---|
| 1. preflight | Exige `.env`, Docker y Compose v2 con el SHA-256 fijado; valida puerto y carpetas; rechaza un contenedor `elmatrix-media` ajeno (por ejemplo uno levantado a mano con la guía vieja); verifica el SHA-256 del paquete; el tag no puede ser el actual ni existir ya. |
| 2. verificación | Extrae a `incoming/` y verifica el `SHA256SUMS` interno. |
| 3. `docker load` | Carga la imagen y guarda el release en `releases/<TAG>/`. |
| 4. configuración | Genera `state/media.compose.yml` (carpetas de solo lectura) y ejecuta `compose config`. |
| 5. `up -d` | Levanta el release y espera (hasta 60 s, `--timeout`) a que `http://127.0.0.1:PUERTO/` devuelva 200 con una lista JSON que incluya **cada** carpeta configurada. Si no, **vuelve solo al release anterior**. |
| 6. confirmación | Actualiza `state/current` y `state/previous` y borra releases viejos (conserva 3, más el actual y el anterior). |

Códigos de salida: `0` bien; `1` falló antes de tocar el servicio (sigue como estaba); `2` uso incorrecto; `10` falló
y volvió solo al release anterior; `11` falló y no pudo volver (o era el primer deploy: queda detenido).

## Cambiar carpetas o puerto (sin versión nueva)

```sh
ssh -t matias@192.168.18.201 sudo vi /mnt/md0/User/matias/elmatrix-data/.env
ssh -t matias@192.168.18.201 sudo bash /mnt/md0/User/matias/elmatrix-data/deploy.sh apply
```

`apply` valida, regenera las carpetas y vuelve a levantar el release actual. Si la comprobación falla, restaura la
configuración de carpetas anterior (código `10`).

## Comprobaciones

- Desde la PC, en el navegador: `http://192.168.18.201:8099/` tiene que mostrar un JSON como:

  ```json
  [
  { "name":"Fotos", "type":"directory", "mtime":"..." },
  { "name":"Videos", "type":"directory", "mtime":"..." }
  ]
  ```

  y `http://192.168.18.201:8099/Fotos/` lista lo que hay dentro. Si ves eso, la TV también lo puede leer.
- En el NAS: `sudo bash /mnt/md0/User/matias/elmatrix-data/deploy.sh status` muestra release actual y anterior,
  contenedor, puerto, carpetas (marca las que no existen), si responde el listado y el estado del binario de Compose.

## Noticias (proxy de Google Noticias)

El modo **Noticias** de la TV lee el RSS de Google Noticias, pero Google no manda cabeceras CORS y la app de la TV no
puede leerlo directo. Por eso el mismo nginx responde en `/news/rss` y `/news/rss/...` pidiendo esa misma ruta a
`https://news.google.com/rss...` y le añade el CORS de siempre:

- solo va a `news.google.com` (el host es fijo, desde la TV solo cambia la ruta y la búsqueda) y solo con `GET`;
- no reenvía cookies en ningún sentido;
- resuelve el DNS al pedir (no al arrancar): si el NAS arranca sin internet, nginx levanta igual y las fotos y videos
  siguen andando; solo las noticias muestran "Sin conexión".

Viene en la plantilla `nginx.conf`, así que **hay que volver a desplegar el NAS** una vez (desde la versión 1.5.0):

```sh
webos/nas/release.sh                 # tag = versión de webos/appinfo.json (1.5.0)
```

Para comprobarlo desde la PC: `http://192.168.18.201:8099/news/rss?hl=es&gl=ES&ceid=ES:es` tiene que devolver un XML
(`<rss ...>`). El NAS necesita salida a internet por HTTPS (puerto 443).

## Configurar la TV

En la app: **OK → Ajustes → Servidor NAS** y escribí `http://192.168.18.201:8099` (si escribís solo `IP:8099` se completa
el `http://`). Después, en cada modo (**Fotos familiares**, **Videos familiares**, **Navidad en video**) activalo, entrá a
sus opciones y en **Carpeta** pulsá OK para elegir la carpeta navegando las del NAS.

Conviene darle al NAS una IP fija en el router para que la dirección no cambie.

## Volver a la versión anterior

```sh
ssh -t matias@192.168.18.201 sudo bash /mnt/md0/User/matias/elmatrix-data/deploy.sh rollback
```

Pide confirmación (o `--yes`), levanta el release anterior y comprueba el listado. Otro `rollback` vuelve a avanzar. Si
la imagen del release anterior ya no está cargada en Docker, falla sin tocar nada: volvé a desplegar ese bundle.

## Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| `release.sh`: el SHA-256 no coincide con el `.sha256` | El bundle cambió: rearmalo sin `--no-build`. |
| `deploy`: el SHA-256 del bundle no coincide | La copia llegó corrupta: volvé a ejecutar `release.sh`. |
| `no existe .../.env: ejecutá primero init` | Falta la instalación: `webos/nas/release.sh --init`. |
| `no encuentro el binario de compose` o su SHA-256 no coincide | Paso 3 de la instalación (`install-compose`), o `--compose-bin`. |
| `carpeta(s) inválida(s)` / `no hay carpetas configuradas` | Revisá las líneas `MEDIA_<n>` del `.env`; el mensaje dice cuál y por qué. |
| `ya existe un contenedor 'elmatrix-media' que no es de este deploy` | Quedó uno de la instalación manual anterior: `sudo docker rm -f elmatrix-media` y repetí. |
| `el release X ya es el actual` / `ya existe releases/X` | Usá otro tag: `release.sh --tag 1.4.0-nas2`. |
| Tiempo agotado esperando el listado (código 10 u 11) | `sudo docker logs --tail 60 elmatrix-media`. Lo más común: el puerto ya lo usa otro servicio del NAS; cambiá `ELMATRIX_MEDIA_PORT`. |
| La PC no abre `http://IP:8099/` pero `status` dice que responde | Firewall de TOS: permití el puerto 8099 en la red local. |
| La TV dice "Sin conexión" | Comprobá la URL en Ajustes → Servidor NAS y que la PC sí abra el listado. |

Para diagnosticar con ayuda, pegá la salida de `deploy.sh status` y de `sudo docker logs --tail 60 elmatrix-media`
(no tienen secretos).

## Seguridad

- Es solo para tu red local: **no abras el puerto 8099 en el router** ni lo publiques en internet. Cualquiera que llegue
  a ese puerto puede ver las fotos de las carpetas montadas (no hay contraseña).
- Es de solo lectura: las carpetas se montan con `read_only` y nginx rechaza todo lo que no sea leer (`GET`/`HEAD`).
- El proxy de noticias solo llega a `news.google.com/rss` (host fijo, solo `GET`, sin cookies): no sirve para pedir
  otras páginas de internet desde tu red.
- Solo se ve lo que configures en `MEDIA_<n>`; el resto del NAS no es accesible. Los archivos y carpetas ocultos (que
  empiezan con punto) no se sirven.
- Con red host el contenedor comparte la red del NAS; nginx corre con la configuración de la imagen oficial y solo
  escucha en el puerto configurado.

## No verificado todavía en el NAS real

Se probó en la PC: las pruebas de `deploy.sh` con dobles (`deploy.test.sh`), el armado real del bundle, la plantilla de
nginx (`nginx -t` con el puerto reemplazado), `compose config` con las carpetas generadas y la comprobación de salud contra
un nginx real. Falta en el NAS: `docker load` del bundle en Docker 20.10, la red host en TOS (y su firewall), que el
contenedor vuelva solo tras reiniciar el NAS, y `release.sh` de punta a punta por SSH.
