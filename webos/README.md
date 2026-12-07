# eLMaTrIx para LG webOS TV

Reproduce en tu tele el cartel de LEDs de eLMaTrIx: una matriz virtual 16:9 (192x108 LEDs en una pantalla de 1920x1080) que rota widgets. Funciona solo, sin Raspberry ni servidor. Sin dependencias, sin paso de compilación.

## Probar en el navegador (2 minutos)

```bash
cd webos
python3 -m http.server 8080
# abrí http://localhost:8080/ en Chrome
```

- Abrí el archivo con `http://`, no con `file://` (con `file://` las fuentes caen a una fuente mínima de respaldo).
- Tests: `cd webos && npm install && npm test` (equivale a `node --test`; requiere Node 20+; incluye comprobaciones del build ES5).

Parámetros de URL útiles para pruebas:

| Parámetro | Efecto |
|-----------|--------|
| `?only=clock` | Muestra solo un widget (`clock`, `worldclock`, `countdown`, `rates`, `forecast`, `sports`, `news`, `phrases`, `word`, `pixelart`) |
| `&time=14:07` | Congela la hora actual |
| `&offline=1` | Simula que no hay red |
| `&set=pixelart.style:scene` | Cambia una opción sin guardarla (varias separadas por coma) |
| `&seed=3` | Azar reproducible |
| `&hint=0` | Oculta la ayuda de teclas |
| `&keys=@Reloj_mundial,right,ok` | Abre los ajustes y pulsa teclas del mando (`down`, `ok`, `back`…; `t:texto` escribe; `@Nombre_de_fila` baja hasta esa fila). Sirve para capturas y pruebas |
| `&music=0` | Desactiva la música (útil para capturas y pruebas) |
| `&set=global.perf_mode:minimo,global.perf_overlay:true` | Ajustes globales temporales (modo rendimiento, medidor), sin guardarlos |

## Línea de créditos

En la parte inferior de la pantalla, en todos los modos, aparece "Desarrollado por Matias Toro" a la izquierda y la versión (por ejemplo "v1.6.4") a la derecha. El texto está en un solo sitio (`index.html`, elemento `#credit`) y un test comprueba que llega a `dist/index.html`. La versión sale de `appinfo.json`: el build la inyecta en `dist/index.html` y, si abrís `index.html` directamente para desarrollar, la app la lee de `appinfo.json`. Los Ajustes también la muestran.

**Cambiar la versión**: editá `"version"` en `appinfo.json` y en `package.json` (y `package-lock.json`); un test comprueba que coincidan. webOS exige el formato x.y.z. El paquete se llama según la versión: `com.elmatrix.tv_1.6.4_all.ipk`. La rejilla de LEDs reserva una franja inferior del 6,5 % de la altura para esa línea, así que no tapa el contenido.

## Compilar para el televisor (ES5)

El código fuente es JavaScript moderno. Los televisores con webOS 3.x (Chromium 38) no lo entienden (`async/await`, `URLSearchParams`, `fetch`...), así que el paquete para la TV se genera con Babel en `dist/`:

```bash
cd webos
npm install        # una sola vez (solo herramientas de desarrollo)
npm run build      # genera dist/ (ES5, un solo script + polyfills)
```

`dist/` contiene `index.html`, `appinfo.json`, iconos, `css/`, `assets/fonts/` y `js/elmatrix.js` + `js/polyfills.js`. Para volver a compilar tras un cambio, repetí `npm run build`.

## Instalar en el televisor

Requisitos: TV LG con webOS 3.x o superior, cuenta de LG Developer y la app **Developer Mode** instalada en la TV con el modo activado.

1. Instalá las herramientas: `npm i -g @webos-tools/cli`
2. Registrá la TV: `ares-setup-device` (agregá un dispositivo con la IP de la TV, puerto 9922, usuario `prisoner`)
3. Compilá y empaquetá: `npm run build` y luego `ares-package dist` (genera `com.elmatrix.tv_<versión>_all.ipk`, por ejemplo `com.elmatrix.tv_1.6.4_all.ipk`)
4. Instalá: `ares-install --device <nombre> com.elmatrix.tv_1.6.4_all.ipk`
5. Abrila: `ares-launch --device <nombre> com.elmatrix.tv`

Los pasos 3 a 5 están automatizados en `./deploy.sh <nombre-de-la-tv>` (desde `webos/`): compila, empaqueta, instala y abre la app. Sin argumento o con un nombre desconocido lista las TVs registradas. Después publica el `.ipk` como release de GitHub `v<versión>` (con `gh`), una sola vez por versión y solo si no hay cambios sin commitear y el commit está subido; si falla o se omite, la instalación en la TV no se ve afectada.

Resultado esperado: aparece la app "eLMaTrIx" en la TV y empieza a rotar widgets. Si la pantalla queda negra, mirá la consola con `ares-inspect --device <nombre> --app com.elmatrix.tv --open`.

### Compatibilidad con webOS 3.x

Se cubre con el build ES5, que incluye: Babel (sintaxis), `regenerator-runtime` (async/await), polyfills propios (`fetch` sobre XHR, `Object.assign`, `fill` en arrays tipados, etc.), un analizador de URL propio y CSS sin variables ni `gap`/`inset`/grid. Las zonas horarias usan `Intl`; si el motor no lo soporta de forma fiable, se usa una tabla interna de desfases y horario de verano (UTC, Europa, EE. UU., Argentina, Brasil, Japón y otras comunes; zonas fuera de la tabla se descartan en ese caso).

## Control remoto

| Tecla | En el cartel | En ajustes |
|-------|--------------|------------|
| Derecha / Izquierda | Widget siguiente / anterior | Cambiar valor, abrir opciones |
| OK | Abrir ajustes | Activar, cambiar o editar |
| Rojo | Abrir ajustes | Cerrar |
| Amarillo o Pausa/Play | Pausar o continuar | Borrar elemento de una lista |
| Atrás | Salir de la app (lo maneja la TV) | Volver / cerrar |
| Verde | **Fijar o liberar el modo actual** (ver abajo) | Borrar carácter (teclado en pantalla) |

**Fijar el modo**: con Verde (o la primera fila de Ajustes, "Fijar modo actual") el modo que se está mostrando se queda en pantalla y **sigue animándose** sin reiniciarse; la rotación se detiene hasta que lo liberes. Izquierda/Derecha cambian de modo y el modo nuevo queda fijado; Amarillo pausa también si está fijado. Mientras está fijo aparece "Fijo" en la línea inferior, y un aviso al fijar y al liberar. **Navidad es la excepción pensada**: al fijarlo se queda el *modo* (no pasa al siguiente) pero las **escenas de dentro siguen rotando** con su duración, fundidos y orden normales (aleatorio sin repetir la anterior) y la visita no termina mientras esté fijo; el aviso dice «las escenas siguen rotando». Amarillo (pausa) congela todo, también la rotación de escenas. Al liberar, la visita vuelve a su lógica normal y termina cuando acaba la escena en curso y se cumplió «Escenas por visita». Un widget declara este comportamiento con la propiedad `pinRotatesInternally`; ningún otro modo es una galería interna. Es solo de la sesión (no se guarda). La música no cambia (un Navidad fijado mantiene la música navideña). Los modos con contenido de duración propia (frases que se desplazan, pantallas "Sin conexión") se repiten sin pausa en vez de estirarse.

En el escritorio: flechas, Enter, Esc, y las letras `r`, `y`, `g`, `b` como teclas de color; Espacio pausa.

## Widgets

Reloj, Reloj mundial, **Reloj Tetris**, Cuenta regresiva, Cotizaciones (CoinGecko + dolarapi.com), Pronóstico (Open-Meteo), Deportes (TheSportsDB), Frases positivas, Palabra y Pixel art (escena de día/noche y Snake; la Navidad es un modo aparte).

El **Acuario**: los peces miran hacia donde nadan (la cabeza va delante, la cola detrás) en las dos direcciones y los dos tamaños de sprite.

Modos visuales (no necesitan red): **Navidad** (galería de 15 escenas, ver abajo), **Lluvia Matrix**, **Chimenea**, **Acuario**, **Fuegos artificiales**, **Plasma**, **Juego de la vida** (se reinicia solo si se estanca), **Estrellas** y **Visualizador de música** (barras de espectro; si no hay sonido muestra un espectro simulado).

Fotos y videos reales del NAS (necesitan un servidor en el NAS, vienen desactivados): **Fotos familiares**, **Videos familiares** y **Navidad en video** (ver abajo).

**Noticias** (titulares de Google Noticias por tema; también necesita el servidor del NAS y viene desactivado, ver abajo).

### Listas y buscadores en Ajustes (todo con el mando)

Los ajustes comparten tres piezas, todas manejables solo con el mando:

- **Editor de listas** (Frases positivas, Palabra, Reloj mundial, Cuenta regresiva): cada elemento se edita con OK, **Amarillo** lo borra, **+ Añadir** crea uno nuevo y Izquierda/Derecha saltan de 10 en 10 en listas largas (arriba a la derecha se ve el total y la posición, por ejemplo `252 elementos · 14/252`). En las listas con valores originales aparece **Restaurar lista original**; pide una segunda confirmación (OK de nuevo) y cualquier otra tecla la cancela.
- **Buscador** (ciudades del reloj mundial, ciudad del pronóstico, equipo de deportes): una fila de filtro (región o deporte, con Izquierda/Derecha), una fila **Buscar** (OK abre el teclado en pantalla; los resultados se actualizan mientras escribes) y la lista de resultados. Muestra **Buscando…**, **Sin resultados** o **Sin conexión** según el caso.
- **Orden de los eventos**: la lista de Cuenta regresiva sigue el orden de la pantalla (próximos, luego pasados del más reciente al más antiguo, y al final los inválidos), incluidos los pasados; al añadir o cambiar la fecha, el cursor sigue al evento.
- **Selector de fecha** (Cuenta regresiva): cinco columnas día / mes / año (desde 1900) / repetir (**Una sola vez** o **Cada año**) / **Destacado** (Sí o No); Izquierda/Derecha cambian de columna y Arriba/Abajo el valor. Nunca deja una fecha imposible (31 de febrero se ajusta solo).

| Widget | Qué se edita |
|--------|--------------|
| Frases positivas | **Lista de frases** (hasta 300, 160 caracteres cada una). Valores originales: las 56 de siempre. Si la lista queda vacía se usan las originales |
| Palabra | **Lista de palabras** (hasta 600). Valores originales: las 252 de siempre. Si queda vacía se usan las originales |
| Reloj mundial | **Ciudades**: se elige de una lista incorporada de 266 ciudades en español, agrupadas por región y en orden alfabético (con filtro por región y por texto). Hasta 6. Por defecto Barcelona, Rosario y Tokio |
| Cuenta regresiva | **Eventos**: nombre (teclado) + fecha (selector); con **Cada año** el evento se repite cada año (el 29 de febrero cae el 28 en años no bisiestos). La lista muestra **todos**; en pantalla solo salen los de hoy hasta el mismo día del mes siguiente |
| Pronóstico | **Ciudad**: búsqueda mundial con Open-Meteo (nombre, región y país; guarda coordenadas y zona horaria) |
| Deportes | **Equipo**: filtro de deporte (en español) + búsqueda por nombre |

**Reloj mundial y entradas sin zona** (1.6.2): una ciudad guardada solo con el nombre (versiones antiguas, escritura libre) ya no desaparece. Al cargar los ajustes se busca su zona por el nombre en la lista de ciudades (sin importar mayúsculas ni acentos; también «New York», «London»…) y se corrige sola; si no se puede (nombre desconocido o ambiguo, p. ej. «Córdoba») el widget la muestra igualmente con «ZONA NO VÁLIDA» y en Ajustes aparece como «(sin zona: elige una ciudad)»: OK abre el buscador para arreglarla y Amarillo la borra. Las ciudades solo se añaden con el buscador, nunca con texto libre.

Los ajustes guardados con versiones anteriores siguen funcionando: la ciudad de texto del pronóstico se convierte una vez en una ciudad con coordenadas (se busca sola la primera vez que el widget se muestra con red), el equipo guardado como texto se busca y se recuerda con su identificador, y las listas de zonas y eventos conservan su formato `Nombre|Zona` / `Nombre|AAAA-MM-DD` (los eventos que se repiten cada año añaden `|yearly` y los destacados `|star`).

Horas del reloj mundial en webOS 3 (Chromium 38): no se confía en `Intl` para zonas horarias, así que **las 266 ciudades** (169 zonas IANA distintas) usan la tabla propia de `js/zones.js` (desplazamientos y reglas de horario de verano UE, EE. UU., Australia, Nueva Zelanda, Chile, Israel y Egipto). Una prueba compara la tabla con `Intl` de Node para todas las ciudades durante 2026 y 2027, con muestreo horario alrededor de los cambios de hora. Quedaron fuera las zonas con reglas que la tabla no modela (Marruecos, Cuba, Líbano, Groenlandia, Azores…).

### Rendimiento: medidor y modo rendimiento

**Mostrar rendimiento** (Ajustes, sección general; también la tecla **INFO** del mando o la letra `i` en el escritorio) muestra abajo, en el centro de la línea inferior (entre el crédito y la versión, junto a «Fijo» sin solaparse), una línea como:

`Lluvia Matrix · 30 fps · 4.2 ms (máx 9) · carga 13% · lag 2 ms · mem 38 MB`

- **fps**: fotogramas realmente presentados por segundo (ventana de 1 s).
- **ms (máx)**: coste medio y máximo por fotograma = tiempo de dibujo del widget + tiempo de pintar los LEDs.
- **carga**: *estimación*, no es CPU real (una app web no puede leerla): milisegundos ocupados en el último segundo (dibujo + pintado) divididos por 1000, entre 0 y 100. Sirve para **comparar unos modos con otros**.
- **lag**: retraso medio de un temporizador de 1 s (cuánto tarda el bucle de eventos en atender), otra pista de saturación.
- **mem**: memoria JS usada, solo si el navegador ofrece `performance.memory` (Chromium 38 sí); si no, `mem n/d`.

El texto se actualiza una vez por segundo y solo si cambió, así que el propio medidor casi no cuesta. En **Ajustes → Rendimiento por modo** hay una lista de solo lectura, ordenada de más a menos coste, con el promedio, el máximo y los fotogramas medidos de cada modo desde que arrancó la app (OK sobre un modo reinicia su medida; «Reiniciar todas las medidas» borra todo). El ajuste se guarda y se aplica al instante.

**Modo rendimiento** (Ajustes, general; se guarda y se aplica al instante, reiniciando el modo en pantalla):

| Nivel | Rejilla de LEDs | Aspecto | Fotogramas | Partículas |
|-------|-----------------|---------|------------|------------|
| Normal | 192 columnas | LEDs redondos con brillo | los de cada widget (hasta 30) | 100 % |
| Ahorro | 192 columnas | redondos, sin brillo | máx. 20 | 60 % |
| Mínimo | 192 columnas | cuadrados planos, sin brillo | máx. 12 | 30 % |

**Todos los niveles usan la misma rejilla de 192 columnas**: los widgets colocan sus textos pensando en ella, y una rejilla más gruesa los hacía solaparse (Cuenta regresiva, Cotizaciones, Pronóstico). Un nivel ahorra trabajo con el aspecto del LED, los fotogramas y las partículas, nunca cambiando la rejilla. Las escenas de **Navidad** están dibujadas sobre una rejilla de diseño de 192x100; si la rejilla fuera menor se dibujan fuera de pantalla y se **reducen con un filtro de caja** (sin recortar nada, centradas). Los widgets pesados (fuegos artificiales, estrellas, acuario, chimenea, escenas de Navidad) reducen su número de partículas con el factor de calidad (`ctx.quality`) sin dejar de animarse; el acuario omite los rayos de luz. No se incluyó un nivel «Auto» (bajar solo de nivel): habría que decidir con medidas ruidosas de una TV real y se prefirió dejarlo manual.

### Cuenta regresiva: eventos destacados

Un evento con **Destacado** en Sí se ve con una estrella dorada que titila, el nombre en dorado y destellos alrededor; si es hoy, hay confeti y fuegos artificiales. Los efectos nunca tapan los textos, usan menos partículas en los niveles de rendimiento Ahorro y Mínimo, y no cambian el orden ni saltan la ventana de un mes.

### Cuenta regresiva: muchos eventos

Hasta 4 eventos caben en la misma pantalla; con más se muestran **de 5 en 5**, con un indicador `1/3` arriba a la derecha, cambiando de página cada 6 segundos. El widget dura como mínimo lo necesario para enseñar todas las páginas (aunque la **Duración** configurada sea menor). En pantalla solo salen los eventos de hoy hasta el mismo día del mes siguiente, incluido (31 de enero llega al 28 o 29 de febrero); los que se repiten cada año cuentan por su próxima fecha. Los eventos pasados solo se ocultan si **Mostrar eventos pasados** está en No. Arriba se indica `+N ocultos` (pasados ocultos más los de más adelante), y si no queda ninguno se lee «Sin eventos este mes»; un evento con fecha inválida se muestra al final como «FECHA INVÁLIDA» en vez de desaparecer; los de la misma fecha mantienen el orden de la lista.

### Deportes

Se muestra, por páginas de 5 segundos con indicador `1/4`: **últimos resultados** (con marcador, en verde/amarillo/rojo según ganó, empató o perdió el equipo), **próximos partidos** (fecha y hora local), **clasificación** de su liga (siempre incluye al equipo) y **ficha** (estadio, liga, país, deporte, posición). La clave de API por defecto es `123` (la clave `3` antigua se convierte en `123`).

Limitaciones de la capa gratuita de TheSportsDB (medidas con la clave `123`): `eventslast` y `eventsnext` devuelven **1 partido** cada uno; para completar se usan también los últimos y próximos partidos de la liga del equipo (`eventspastleague` y `eventsnextleague`, filtrados por equipo), así que normalmente se ven 2 resultados y 1-2 próximos; la clasificación trae solo las **5 primeras** filas; `all_sports.php` devuelve solo Fútbol y Automovilismo (la lista de deportes del buscador incluye también los habituales, con nombre en español); la búsqueda de equipos devuelve **un solo equipo** por consulta; y hay un límite de unas 30 peticiones por minuto (Cloudflare responde 429). Con límite alcanzado el widget muestra lo que consiguió o «Sin conexión» y reintenta en la siguiente vuelta; los datos se guardan en caché (equipo 24 h, partidos 10 min, clasificación 1 h).

### Reloj Tetris

Port del reloj de Tetris de la Raspberry (`src/tetris.py` y `src/tetris_led.py`): la hora (HH:MM) se forma con piezas de Tetris que **caen una tras otra y giran mientras bajan**; los cuatro dígitos se construyen a la vez, con los mismos datos de piezas del original. Cuando cambia el minuto, las piezas de los dígitos que cambian se desploman fuera del campo y caen las nuevas; los dígitos que no cambian no se tocan. En la pantalla grande se muestra dentro de un campo enmarcado con rejilla, el título TETRIS, un contador de **puntos** (suma al asentarse cada pieza) y una vista de la **pieza siguiente**.

Opciones en Ajustes: **Formato 24 horas** (por defecto sí; en 12 horas la hora de un dígito deja el primer hueco vacío) y **Duración**. Con **Fijar modo** (Verde) se queda en pantalla.

### Navidad: galería de escenas

El widget **Navidad** muestra escenas navideñas animadas, todas dibujadas con código (sin imágenes), una detrás de otra con un fundido suave entre ellas, y pide la música navideña mientras está en pantalla. En cada visita muestra varias escenas seguidas y luego vuelve a la rotación normal. Escenas:

| Escena | Escena | Escena |
|--------|--------|--------|
| Árbol de Navidad | Muñeco de nieve | Papá Noel sobre los tejados |
| Chimenea con medias | Belén | Reyes Magos |
| Pueblo nevado | Casa de jengibre | Globo de nieve |
| Corona de Adviento | Aurora boreal sobre pinos | Pingüinos y osos polares |
| Chocolate caliente | Bolas del árbol | Año Nuevo ("Feliz <año>": en enero el año que empieza, el resto del año el próximo) |

Opciones en Ajustes (se pueden editar solo con el mando): **Duración** de cada escena (6 a 60 s, por defecto 18), **Escenas por visita** (por defecto 4), **Orden de las escenas** (aleatorio, sin repetir la misma dos veces seguidas, o secuencial) y un interruptor **Escena: …** por cada una (todas activas; si apagás todas se usan todas). Con **Fijar modo** (Verde) el modo se queda y las escenas siguen rotando entre sí (ver *Fijar el modo*). Pixel art ya no incluye la escena navideña: está solo en este modo. Un estilo `Navidad` guardado en Pixel art pasa a `Al azar`.

### Fotos y videos del NAS: Fotos familiares, Videos familiares y Navidad en video

Tres modos que muestran **fotos y videos reales** guardados en tu NAS, a pantalla completa y a resolución real (no en la
rejilla de LEDs). Vienen **desactivados**: necesitan un pequeño servidor en el NAS (nginx de solo lectura en el puerto
8099). Se publica desde la PC con `webos/nas/release.sh` (bundle con `docker save`, copia por SSH y `deploy.sh` en el NAS
con comprobación y vuelta atrás automática, el mismo mecanismo que Padelfy); las carpetas se eligen en el `.env` del NAS.
Guía completa (TerraMaster, Docker 20.10): [`nas/README.md`](nas/README.md).

Configuración en la TV: **Ajustes → Servidor NAS** (por ejemplo `http://192.168.18.201:8099`; solo se aceptan direcciones
`http://` o `https://`). Después, en las opciones de cada modo, **Carpeta → OK** abre un navegador de carpetas del NAS:
OK entra en una carpeta, **▸ Elegir esta carpeta** la guarda, **.. (subir)** o Atrás vuelve a la carpeta de arriba.

- **Fotos familiares**: las fotos de la carpeta (JPG, PNG, GIF, WebP, BMP) con un fundido entre una y otra. Opciones:
  **Carpeta**, **Incluir subcarpetas** (sí), **Segundos por foto** (8, de 3 a 120), **Orden** (*Al azar*, sin repetir
  hasta haberlas mostrado todas, o *En orden*) y **Duración de la visita** (120 s, de 10 a 3600). Las fotos del
  móvil se giran según su orientación EXIF (el navegador de la TV no lo hace solo).
- **Videos familiares**: los videos de la carpeta (MP4, M4V, MOV, WebM, MKV) uno detrás de otro, con un fundido a negro
  entre ellos. Opciones: **Carpeta**, **Incluir subcarpetas**, **Segundos por video** (0 = el video completo; hasta 600),
  **Sonido** (*Audio del video* o *Sin sonido*), **Orden** y **Duración de la visita**. Mientras se reproduce un video
  la música de fondo se detiene siempre, y vuelve al terminar.
- **Navidad en video**: igual que Videos familiares, pensado para clips navideños (por ejemplo videos 4K gratuitos de
  [Pexels](https://www.pexels.com/es-es/buscar/videos/navidad/) o [Pixabay](https://pixabay.com/es/videos/search/navidad/)
  descargados al NAS). Por defecto usa la carpeta `Navidad` con el audio del video.

Comportamiento común: la visita dura lo indicado en **Duración de la visita** (un video largo se corta al terminar la
visita); con **Fijar modo** (Verde) sigue mostrando fotos o videos sin parar y, al volver, continúa donde se quedó (no
empieza otra vez por el primero). **Pausa** (Amarillo) congela la foto o pausa el video. Si falta el servidor aparece
"Configurá el Servidor NAS", si el NAS no responde "Sin conexión", y si la carpeta no tiene fotos o videos, "Sin fotos en
/carpeta". Una foto o un video que no se puede abrir (o que no arranca en 15 s, o que se queda trabado) se salta; tras
5 fallos seguidos el modo muestra un aviso y vuelve a la rotación. La lista de archivos se guarda 10 minutos: lo que
agregues al NAS aparece en la siguiente visita pasado ese tiempo.

**Formatos de video**: lo más seguro es **MP4 con H.264 y audio AAC**. HEVC (H.265), `.mov` del iPhone, MKV o WebM
dependen del modelo de TV (si la TV no los decodifica, se saltan). El 4K depende del decodificador de cada modelo de TV;
ante la duda, usá 1080p. **El audio Opus dentro de un MP4 no se reproduce en webOS 3** (Chromium 38 no lo soporta; es lo que
traen muchos videos bajados de YouTube); se arregla cambiando solo el audio a AAC, sin recodificar la imagen:
`ffmpeg -i entrada.mp4 -map 0:v:0 -map 0:a:0 -c:v copy -c:a aac -b:a 160k -movflags +faststart salida.mp4`. La interfaz de una app web en la TV es de 1920x1080,
así que las **fotos se ven como mucho a resolución Full HD** aunque el archivo sea más grande (y una foto de muchos
megapíxeles tarda más en cargar).

Cada uno tiene sus opciones en Ajustes (se guardan en el almacenamiento local de la app). Si no hay red, los widgets con datos muestran "Sin conexión" y la rotación sigue.

### Noticias

Titulares de **Google Noticias** por tema, uno por vez: arriba el tema (por ejemplo **CASTELLÓN**) y el número de
titular, en el medio el titular (hasta 3 líneas con letra grande; si es muy largo usa letra chica) y abajo el medio y
hace cuánto se publicó ("hace 25 min", "hace 3 h" o el día). Recorre los titulares de cada tema y pasa al siguiente; la
visita siguiente continúa donde quedó.

Google Noticias no deja que una app de la TV lea su RSS directamente (no manda cabeceras CORS), así que la TV lo pide a
través del **servidor del NAS** (`/news/rss`, ver [nas/README.md](nas/README.md#noticias-proxy-de-google-noticias)): hace
falta tener configurado **Ajustes → Servidor NAS** y haber desplegado en el NAS la versión 1.5.0 o posterior.

Opciones:

- **Temas**: uno por línea con el formato `Etiqueta|búsqueda|país` (país `ES` o `AR`; si falta, `ES`). Búsqueda vacía =
  portada del país. Por defecto: `España||ES`, `Castellón|Castellón|ES`, `Sant Jordi|"Sant Jordi" Castellón|ES`,
  `Argentina||AR` y `Rosario|Rosario Santa Fe|AR`. Las comillas buscan la frase exacta.
- **Titulares por tema** (4, de 1 a 10), **Segundos por titular** (7, de 3 a 30) y **Duración de la visita** (60 s,
  de 10 a 600).

Cada tema se pide como mucho cada 15 minutos. Sin servidor configurado aparece "Configurá el Servidor NAS"; si ningún
tema responde, "Sin conexión" (si alguno responde, se muestran los que sí); si no hay titulares, "Sin noticias".
Para probarlo solo: `index.html?only=news`.

## Música de fondo

Suena en todos los modos, siempre suave. La tecla **Azul** la apaga o la enciende; el volumen y la fuente se cambian en Ajustes (el volumen general de la TV sigue siendo el de la TV).

| Ajuste | Qué hace |
|--------|----------|
| Música de fondo / Volumen | Enciende o apaga; volumen de 0 a 100 % (por defecto 35 %) |
| Fuente de la música | **Radio en línea** (por defecto) o **Música incluida (sin internet)** |
| Emisora de fondo | **Kiss FM España (radio comercial, con anuncios)** (por defecto), SomaFM: Drone Zone, SomaFM: Deep Space One o SomaFM: Space Station Soma |
| Música en Navidad | **Villancicos (incluidos)** (por defecto) o "Radio: Christmas Lounge (lounge navideño)" |

Cómo funciona:

- **Todo el sonido sale por un único elemento `<audio>` con MP3.** Es lo que se comprobó en una TV real con webOS 3: ver "Qué se encontró en webOS 3" más abajo.
- **Radio en línea**: reproduce una emisora ambient de [SomaFM](https://somafm.com) (MP3 de 128 kbps) o, si la elegís, **Kiss FM España** ([kissfm.es](https://kissfm.es), MP3 de 56 kbps). Necesita internet. La URL de Kiss FM redirige a la emisión real con un permiso firmado que caduca; la TV sigue las redirecciones sola y la app vuelve a pedir la URL en cada reconexión.
- **Sin conexión o si falla la emisora**: reintenta a los 2 s y 4 s; tras 3 fallos seguidos, o si la TV no tiene red, pasa a la **música incluida** (`assets/music/ambient.mp3`, en bucle). Cada 3 minutos comprueba en silencio si la radio responde y, si es así, hace el cambio con fundidos.
- **Música incluida**: dos pistas MP3 de unos 4,5 minutos (`ambient.mp3` y `christmas.mp3`, ~2,2 MB cada una, 64 kbps mono 32 kHz) generadas por nosotros con síntesis (pads suaves, campanitas, reverb y eco). Son **versiones propias de melodías de dominio público**, sin licencia de terceros.
- **Navidad**: al mostrarse el modo Navidad, la música pasa a `christmas.mp3`: Noche de paz, Away in a Manger, Oh abeto, Jingle Bells (lento) y We Wish You a Merry Christmas (lento), con tonalidad, octava y voz distintas en cada pasada. No necesita internet. La opción "Radio: Christmas Lounge" es música *lounge* navideña, no villancicos clásicos.
- **Un solo elemento a la vez**: los cambios son secuenciales (baja el volumen del actual, se cambia la fuente y sube el nuevo), nunca dos sonando juntos.
- **Visualizador**: usa el analizador de audio solo en navegadores modernos. En la TV siempre usa el espectro simulado (y también si el analizador lee solo ceros durante ~2 s).
- **Sonido bloqueado**: si el motor web no deja iniciar el audio sin interacción, aparece "Pulsa OK para activar el sonido" y arranca con la primera tecla.

### Niveles: que todas las fuentes suenen igual de fuerte

En la TV el volumen de un `<audio>` no puede pasar de 1,0 y Web Audio no suena, así que solo se puede **bajar** lo que suena más fuerte. Cada emisora tiene un *trim* fijo en `js/music/stations.js` (0,05 a 1,0) y el volumen final es `volumen de la música × trim × nivel de esa estación`, siempre ≤ 1,0.

| Fuente | Nivel medido (LUFS) | Trim inicial |
|--------|--------------------|--------------|
| Kiss FM España | -15,2 (pico -7,6 dBFS) | 1,0 (la referencia) |
| Música incluida (`ambient.mp3` / `christmas.mp3`) | -16,1 / -15,9 (pico real -4,2 / -3,4 dBFS) | 1,0 |
| SomaFM (todas) | **no se pudo medir** desde el equipo de desarrollo (somafm.com devolvió 403) | 0,7 (≈ -3 dB, **una estimación inicial**) |

Los archivos incluidos se renderizan a ≈ -16 LUFS con pico real ≤ -1,5 dBFS (ganancia + limitador suave en `tools/lib/offline-synth.js`; se midieron con `ffmpeg -af ebur128=peak=true`). Si SomaFM te suena más fuerte o más suave que Kiss FM, ajustalo **de oído**: en Ajustes, la fila **Nivel de esta estación** (Izquierda/Derecha en pasos de 5 %, de 50 % a 100 %) cambia el nivel de la emisora seleccionada (o de la música incluida, si esa es la fuente) y se aplica al instante con un aviso del porcentaje. Se guarda por emisora, así que al cambiar de emisora vuelve su nivel. Si hace falta, cambiá el trim base en la tabla.

### Qué se encontró en webOS 3 (Chromium 38)

Probado en una TV real: el audio de **Web Audio no sale por los altavoces** (aunque el contexto corre), y los **WAV no funcionan** en `<audio>` (error 4). Los **MP3** sí, tanto de internet como (por probar) archivos locales. Por eso la música sintetizada ya no se genera en la TV: se renderiza una vez en el ordenador y se incluye como MP3. La reproducción de los MP3 incluidos en la TV **no se ha verificado todavía**.

### Volver a generar la música incluida

Solo hace falta si cambias las melodías o la síntesis (`tools/music/` y `tools/lib/offline-synth.js`); `npm run build` **no** necesita ffmpeg porque los MP3 ya están en `assets/music/`.

```bash
cd webos
npm run render-music   # requiere ffmpeg; genera assets/music/ambient.mp3 y christmas.mp3 (determinista)
npm run build
```

Créditos: radio de **SomaFM** (somafm.com), independiente y financiada por sus oyentes, y **Kiss FM España** (kissfm.es), emisora comercial. **No se revisaron formalmente los términos de uso de ninguna de las dos**: son emisiones públicas usadas para escucha personal; Kiss FM puede incluir anuncios y locución, y no es música ambient. Las URL están en una sola tabla (`js/music/stations.js`) por si alguna cambia o desaparece. Para un local público, revisá los términos o elegí "Música incluida".

## Limitaciones de la v1

- No incluidos: Imágenes (GIF), Sistema, Comandos, Notificaciones y la sincronización con el panel web de la Raspberry: dependen del hardware de la Raspberry o de su servidor. (El Tetris de la Raspberry sí está: es el widget **Reloj Tetris**; antes figuraba aquí por error.)
- La música incluida es sintética (osciladores), no una grabación; las melodías de los villancicos están escritas de memoria y pueden diferir de la partitura. La radio depende de internet y de que la emisora acepte la conexión (SomaFM devolvió 403 en pruebas desde un entorno de desarrollo).
- **No verificado**: cómo suena la música incluida, su reproducción como archivo local en la TV, el rendimiento en la TV real; las pruebas de audio usan un elemento `<audio>` simulado.
- La clave de TheSportsDB es la gratuita (`3`); CoinGecko puede limitar peticiones.
- webOS 3.x se soporta solo mediante `dist/` (build ES5). El motor Chromium 38 **no se pudo ejecutar localmente**: se verificó que el JavaScript compilado sea ES5 válido y que no use APIs ni CSS ausentes en Chromium 38, pero la ejecución real depende de probar en la TV.
- **No verificado en una TV real**: solo se probó en Chrome de escritorio (headless), tests de Node y capturas. No se probó el motor web de webOS, el rendimiento en el procesador de la TV, las teclas físicas del control ni `ares-package`/`ares-install` (las herramientas no estaban instaladas). La clave `resolution` de `appinfo.json` debería confirmarse contra tu versión de webOS.
- **Fotos y videos del NAS — no verificado en la TV**: qué formatos reproduce cada modelo (HEVC, `.mov`, MKV, 4K), y si Chromium 38 envía bien la petición parcial (`Range`) que
  lee la orientación EXIF de las fotos (si falla, la foto se muestra sin girar). Las pruebas usan una capa de medios y un
  servidor simulados; el servidor nginx sí se probó en Docker (listados JSON, CORS, `Range`, solo lectura). Los scripts del
  NAS (`nas/deploy.sh`, `nas/release.sh`) se probaron con dobles de Docker (`nas/deploy.test.sh`) y el bundle se armó en la
  PC, pero **no se desplegaron todavía en el NAS real**.
- Las fuentes BDF son de dominio público (excepto `tom-thumb`, MIT); ver `assets/fonts/README*`.

## Estructura

`appinfo.json`, `index.html`, `css/`, `nas/` (servidor de fotos y videos para el NAS), `js/` (renderer, `nas.js`, `exif.js` y `media.js` (fotos y videos del NAS), parser BDF, scheduler, ajustes, `compat.js`, `zones.js`, `audio.js`, `music/` (emisoras y reproductor), `widgets/`), `assets/fonts/`, `assets/music/` (MP3 incluidos), `tests/`, `tools/` (build, iconos, fuente de respaldo y render de la música), `dist/` (generado, no se versiona).
