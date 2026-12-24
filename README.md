# Probon · Motor 2D para crear juegos

Probon es un motor 2D determinista y un conjunto de herramientas para crear juegos top-down estilo *Necesse*: mundo procedural por chunks, supervivencia, colonos, crafteo, multijugador autoritativo y un editor visual completo. El juego de ejemplo incluido (`SampleGame`) sirve para validar el motor; el producto es la API, el editor y el runtime.

## Ejecutar

- En FreeMilk: pulsa **Run**. El `Dockerfile` inicia `server.mjs`, que sirve la app y el WebSocket de multijugador en `/ws`.
- En local: `node server.mjs` (Node 22) y abre `http://localhost:8080`.
- No hay dependencias npm ni paso de build: todo es JavaScript ES Modules y WebGL2.

## Inicio y uso fácil (Aurora)

Al abrir la app aparece la pantalla de **Proyectos** (ver más abajo) y, desde **Ir a Inicio**, la pantalla **Inicio**, con un aspecto sobrio y profesional de identidad propia («Aurora»): fondo de zafiro profundo con luces de aurora, paneles de vidrio elevados, texto marfil, teclas de resina ámbar con canto duro, jade para lo que está en vivo y coral para peligro, sin emojis. Cada botón lleva un icono de línea (`src/ui/icons.js`) y su nombre, para entrar a todo sin buscar entre menús:

- **Jugar**: entra directo al mundo. Debajo hay doce accesos en tarjetas horizontales con icono de línea: Mapa, Datos, Rig, Animación, UI, Partículas, Física, Galería, Shader, IA, Versiones y Scripts; y al pie **Proyectos**, Guardar, Ajustes y Amigos.
- **Proyectos (pantalla al entrar)**: al abrir el motor se ve la pantalla de proyectos (`src/ui/project-chooser.js`, `src/studio/project-library.js`) con **Nuevo proyecto** (escribe el nombre o se propone «Proyecto N»), la lista de proyectos guardados en el dispositivo (nombre, fecha, **Abrir**, **Borrar** con confirmación en dos toques y marca de **Activo**), **Importar .probon** e **Ir a Inicio**. Crear o abrir un proyecto recarga el motor con su propio mundo, datos, UI, grafo, galería, mods, guardado `.probon`, partida y versiones (`probon.project.v1:<id>`, `probon.probony.save:<id>` y `probon.project.versions:<id>`; hasta 32 proyectos). El proyecto único del formato anterior (`probon.project.v1`) se migra una sola vez a la lista sin borrar sus claves antiguas, que siguen siendo las suyas. El botón **Proyectos** de Inicio vuelve a esta pantalla y la barra superior, el HUD y los atajos del juego se ocultan mientras está abierta.
- **Proyecto 2D vacío (sin la colonia)**: en Proyectos se elige entre **2D vacío** y **Colonia de ejemplo** (`src/studio/project-mode.js`). «2D vacío» crea un proyecto con modo `blank`: no se crea `SampleGame` ni su mundo procedural, HUD, misiones o mods; en su lugar corre `BlankGame` (`src/game/blank.js`) con una escena inicial, fondo y cámara. El HUD de la colonia se oculta y Studio abre en **Escena**, donde se coloca un sprite importado (PNG por cuadrícula, Aseprite o TexturePacker), se ajustan sus X/Y, se elige cuál se mueve al probar y se pulsa **Probar escena** (o **Jugar**): el sprite se mueve con WASD, flechas, mando o joystick táctil y la barra **Volver a editar** (o Esc) regresa a Studio conservando la escena guardada. Guardar, exportar e importar `.probon` conservan el modo y los sprites; los proyectos anteriores sin campo `mode` se abren como **Colonia de ejemplo** con sus mismas claves de partida y versiones.
- **Todo se ve sin deslizar la página**: la interfaz ocupa exactamente la pantalla (sin scroll ni zoom del navegador; los campos usan 16px en móvil para que iOS no amplíe la página al escribir) y cada panel tiene su propio scroll interno si hace falta.
- **El motor se ve mientras editas (taller en vivo)**: los botones **Inicio** (icono de casa) están en la barra del juego, del editor y del Studio. El editor abre en **taller**: el viewport del proyecto queda visible (arriba en vertical, a la izquierda en horizontal) y debajo están a la vez las pestañas, los paneles y los huesos del Rig, así que cada cambio se ve en tiempo real; **Ampliar** oculta el proyecto para trabajar a pantalla completa. En el Studio del móvil el viewport en vivo queda arriba (con el jugador centrado en él) y debajo se ven a la vez el grafo Escena y el panel elegido (IA, Inspector, Galería con huesos, Versiones, Errores, Optimizar); **Escena** agranda el grafo y volver a pulsarla restaura el taller.
- **Controles claros**: barra del juego con iconos de línea (Inicio, Crear, Guardar, Pausa, Ajustes, Amigos), Diario/Vida/Energía/Hambre con iconos y barras más gruesas, botones táctiles grandes con icono y texto (Usar, Construir, Crafteo, Atacar), joystick más grande y hotbar en dos filas (5 + 4) siempre visible.
- **Editor y Studio cómodos**: pestañas del editor en cuadrícula con icono y nombre (Mapa, Datos, Rig, Animación, UI, Partículas, Física, Script, Importar, Consola, Perfil, Inspector), secciones en tarjetas, controles y textos más grandes, y labels legibles en todos los paneles.

Todo el aspecto visual de Probon se define en `theme-aurora.css`, que se carga después de `styles.css`, `theme-godot.css` y `theme-probon.css`: paleta zafiro/jade/ámbar, superficies de vidrio con luz superior, tipografía redondeada, iconos de trazo nítidos, teclas con canto duro y paneles con esquina cortada, con las mismas reglas en Inicio, editor, Studio, galería, historial, HUD y multijugador. En Inicio cada herramienta tiene su acento de color y en escritorio la portada coloca la marca y el botón Jugar en la cabecera; en teléfono las teclas miden 44-48 px, las pestañas del editor se ven todas en filas completas y legibles (sin cortar nombres) y las acciones del Studio se reparten en dos filas sin cortarse. Cada cambio aplicado en vivo (mapa, datos, UI, tema, shader, galería, código del motor o mod) se ve al instante en el proyecto sin reiniciar y muestra el aviso «En vivo» bajo la barra con lo que se aplicó.

## Controles del juego de ejemplo

| Acción | Teclado / ratón | Mando |
|---|---|---|
| Mover | WASD / flechas | Stick izquierdo |
| Interactuar / comer / dormir | E | A |
| Atacar / recolectar | clic izquierdo o Space | X |
| Crafteo | Tab | Y |
| Construir | B (con un objeto colocable seleccionado) | B |
| Cambiar de objeto | rueda del ratón o 1–9 | D-pad en menús |
| Pausa | P | Start |
| Guardar | botón Guardar o F5 | — |

El ratón izquierdo actúa sobre el mundo: con una herramienta golpea o recolecta; con un objeto colocable y B activo, construye. La rueda recorre la hotbar. En Android/iPhone se muestra un joystick táctil abajo a la izquierda (además de poder arrastrar en la mitad izquierda del mundo) y botones grandes con icono de línea y texto (Usar, Construir, Crafteo, Atacar); la hotbar y los paneles funcionan al toque. El botón Inicio vuelve a la pantalla de Inicio y Crear abre Studio.

## Studio visual estilo Godot/Unity

El botón **Studio** de la barra superior abre **Probon Studio** a pantalla completa, con el juego visible en el centro en tiempo real:

- **Izquierda · Escena / Nodos**: grafo de nodos del motor (Mundo, Jugador, Cámara, Render 2D, ECS, Colonos, Enemigos, Física, Audio, IA, Guardado, Optimizador y Errores) con valores en vivo, creación, conexión, borrado y auto-organización de nodos.
- **Centro · Viewport**: el juego sigue renderizando detrás mientras editas; la simulación no se pausa y el jugador queda protegido en modo Studio.
- **Derecha · IA**: copiloto local vinculado al grafo y al runtime, más el **Puente de IA externa** para FreeMilk, FreeBuff u otra IA y el editor **Código del motor** (ProbonScript que se ejecuta dentro del motor). El copiloto local ejecuta órdenes como «pon tormenta», «haz de noche», «crea un colono», «añade 20 madera», «pinta un árbol», «añade un nodo Audio», «conecta IA con Colonos», «calidad media», «optimiza 60 FPS» o «guarda» al instante. El puente externo elige rol, genera un prompt con el estado del motor (incluido tu código) y ejecuta las órdenes JSON que devuelva la IA, también `run_code` para lanzar código dentro del motor.
- **Derecha · Inspector**: propiedades y acciones en vivo del nodo seleccionado; desde ahí se controla cámara, calidad, audio, IA, guardado y colonos.
- **Derecha · Galería**: editor pixel art integrado con rejilla 16×16, lápiz, borrador, balde, gotero, espejo, paleta, plantillas (limo, árbol, espada, casa, personaje, corazón, flor, estrella, hongo), fotogramas, deshacer/rehacer, **capas** con visibilidad y opacidad, **huesos** con pesos por píxel y pose por fotograma, **varios timelines** por sprite con FPS, **vista previa** de la animación, exportación PNG del fotograma y de la hoja del timeline y guardado en el proyecto.
- **Derecha · Versiones**: **historial global** con deshacer y rehacer (botones **Deshacer** / **Rehacer** en la barra superior, `Ctrl/Cmd+Z` y `Ctrl/Cmd+Shift+Z` o `Ctrl+Y`, o pulsando cualquier paso de la lista) que registra los cambios de **mapa**, **datos**, **UI**, **Shader Graph**, **atlas externos** y **galería**; los gestos continuos (arrastrar el pincel, pintar píxeles, mover sliders o nodos) se funden en un solo paso. Incluye **versiones visuales del proyecto**: cada versión guarda miniatura, fecha, resumen (tiles/objetos del mapa, ítems/recetas, layout UI, nodos del shader, hojas de atlas y capas/huesos/timelines/fotogramas de la galería) y una copia completa; se pueden previsualizar sin tocar el proyecto, renombrar al crearlas y restaurar. Las versiones viven en la clave local de su proyecto (`probon.project.versions:<id>`; el proyecto antiguo conserva `probon.project.versions`), separadas de la partida y del proyecto guardado: al restaurar se crea antes una copia automática «Antes de restaurar» y el guardado actual no cambia hasta pulsar **Guardar**.
- **Derecha · Errores**: localizador de errores con captura de ventana, promesas, motor y mods; muestra archivo/línea, pila, pista de corrección, autocomprobación de ECS/atlas/transforms/chunks/guardado y autocorrección de entidades con frames o transforms inválidos.
- **Derecha · Optimizador**: analiza FPS, frame medio/p95, draw calls, memoria, luces, partículas, chunks y sprites; aplica calidad, presupuesto de luces, radio de chunks y partículas para mantener 60 FPS; el modo automático baja la calidad cuando el frame supera el presupuesto y la vuelve a subir cuando hay margen estable.
- **Arriba**: **Guardar** guarda partida + proyecto (datos, UI 9-slice, fuentes SDF, HUD, shader graph 2D, atlas externos PNG, mods, grafo, galería pixel); **Exportar** descarga un archivo `.probon`; **Cargar** recupera el proyecto de este dispositivo, incluidos los atlas externos reimportados; **Importar** lee un `.probon`; **Shader 2D** abre el editor de materiales canvas_item por nodos; **Herramientas** abre el editor clásico (Mapa, Datos, Rig, Animación, UI, Partículas, Física, Script/Mods, Importar, Consola, Perfil, Inspector); **Jugar** vuelve al juego.
- **Abajo**: consola del Studio con acciones de IA, optimizador, guardado y errores.

### Shader Graph 2D

El botón **Shader 2D** de Studio abre un editor de materiales `canvas_item` por nodos, pensado para efectos 2D y no para un grafo 3D:

- **Barra superior**: nombre del shader, estado de compilación, **Guardar** (guarda el shader dentro del proyecto) y **Volver** a Studio.
- **Paleta izquierda**: búsqueda y nodos disponibles Canvas, Color, UV, Time, Ruido, Textura, Mezcla, Onda y Deformación de vértices, más plantillas **Agua** y **Disolver**.
- **Centro**: lienzo de nodos con puertos por tipo (`float`, `vec2`, `vec4`), cables que se crean arrastrando de una salida a una entrada compatible, se reemplazan por entrada y se borran tocándolos; arrastre del fondo, zoom con botones o rueda y **Ajustar** para encuadrar el grafo.
- **Derecha**: vista previa WebGL2 animada sobre un sprite del juego con fondo de transparencia a cuadros, y controles de uniforms (sliders, colores y activadores) generados desde los nodos: escala/velocidad del ruido, amplitud/frecuencia/velocidad de onda y deformación, disolver/umbral/borde de la mezcla, color/alfa y velocidad de tiempo. Los cambios de uniforms se aplican en vivo sin recompilar.
- **Abajo**: consola de compilación en español con el resultado GLSL y los errores por línea de shader (vértice, fragmento, enlace o grafo).
- **Compilación**: el grafo se traduce a GLSL ES 3.00; la salida Canvas escribe `outColor` y la deformación de vértices desplaza `VERTEX` en el vertex shader. El layout (nombre, nodos, posiciones, parámetros y cables) se serializa en `shaderGraph` dentro del proyecto `.probon` y se recupera con **Cargar** o **Importar**.

### Puente de IA externa (FreeMilk, FreeBuff y otras)

En la pestaña **IA** del Studio, debajo del copiloto local, está el **Puente de IA externa**:

- **Roles del motor**: Creador sin código (todo), Programador del motor (código ProbonScript, pruebas, diagnóstico y optimizador), Director de juego (ítems, recetas, misiones, clima, colonos, enemigos), Artista 2D (galería pixel, tema, calidad, Shader Graph), Arquitecto de mundo (tiles, autotiling, Wang, edificios) y Probador (pruebas, diagnóstico, optimizador). El rol limita qué comandos acepta el puente.
- **Comandos sin código**: `create_item`, `create_recipe`, `create_quest`, `give_item`, `set_weather`, `set_time`, `create_colonist`, `spawn_enemy`, `set_theme`, `set_quality`, `paint_sprite`, `set_shader`, `add_graph_node`, `connect_graph_nodes`, `set_tile`, `set_autotile`, `set_wang`, `place_building`, `write_code`, `run_code`, `run_tests`, `diagnose`, `optimize`, `save` y `play`. El puente valida el rol y ejecuta la orden sobre el juego, el editor, el código del motor, la galería o el Shader Graph.
- **Código del motor (ProbonScript)**: en **IA** hay un editor **Código del motor**. Escribes ahí código ProbonScript y lo ejecutas dentro del motor con **Ejecutar en el motor** (o con `run_code` desde el puente). El código tiene acceso a `game`, `engine`, `studio`, `editor`, `graph`, `gallery`, `shaderGraph`, `optimizer`, `diagnostics`, `ui`, `audio`, `mods`, `player()` y `toast(msg)`; admite `let/const`, `fn`, `if/else`, `while`, `for`, `return`, `print(...)`, objetos, listas y `on("tick", fn() { ... })`. Los eventos `on("tick")` quedan activos mientras corre el juego hasta pulsar **Detener on(…)** o ejecutar otro código. El código se guarda en el proyecto `.probon` (`engineCode`) y en el dispositivo, y el prompt del puente lo incluye para que FreeMilk y FreeBuff lo lean, lo reemplacen con `write_code` o lo ejecuten con `run_code` (`args.code` escribe y ejecuta; sin `args.code` ejecuta el código del editor). Los errores de sintaxis o ejecución se muestran con archivo y línea y se registran en el localizador de errores.
- **Modo manual (cualquier IA chat)**: escribe la orden, elige rol y conexión (FreeMilk, FreeBuff u Otra IA), pulsa **Generar prompt** o **Copiar prompt**, pégalo en el chat de esa IA y pega aquí su respuesta JSON `{"reply":"...","commands":[{"command":"...","args":{...}}]}`; pulsa **Ejecutar respuesta**. No requiere claves ni API.
- **Modo directo (compatible OpenAI)**: pulsa **Pedir directo**; el servidor `server.mjs` expone `GET/POST /api/ai` y llama al endpoint indicado en el panel o configurado en el entorno (`FREEMILK_AI_URL`, `FREEBUFF_AI_URL` o `AI_URL`; modelo en `*_MODEL`; clave en `*_KEY` o `AI_KEY`). La clave se queda en el servidor. Si no hay endpoint configurado, el puente genera el prompt manual como alternativa.
- **Persistencia**: los ítems, recetas y misiones creados por la IA se guardan en el proyecto `.probon` (`aiBridge`) y se reaplican al cargar; el código del motor se guarda en `engineCode` y en este dispositivo; el resto de ajustes usan los guardados existentes (mundo, datos, galería, Shader Graph, UI).

### Qué más le falta al 2D y siguientes pasos

Ya están cubiertos nodos, IA, píxel, optimización, diagnóstico, guardado, chunks, luces, shaders, partículas, física, esqueleto, UI 9-slice con arrastre libre de nodos e imágenes PNG/SVG soltadas con fuentes SDF, Shader Graph 2D, reimportación de PNG/atlas externos, terrenos Wang de dos bordes, historial global con deshacer/rehacer, versiones visuales del proyecto y colliders/joints dibujables en el mapa con prueba de movimiento. Lo que añadiría en la siguiente iteración, siempre pensando en 2D:

1. **Sprite sheet slicer** para dividir hojas de sprites externas en fotogramas; la galería ya incluye capas, huesos con pesos y varios timelines por sprite.
2. **Exportación nativa real** (Tauri/Capacitor) y perfiles de render por móvil; ahora se ofrece PWA + servidor Node.

## Qué incluye

### Núcleo
- **ECS ligero en SoA** (`src/core/ecs.js`) con componentes tipados, queries por lotes y hasta 22 000 entidades.
- **Bucle fijo a 60 Hz** desacoplado del render, con acumulador, pausa/reanudación y perfilador por sistema.
- **Mundo determinista por chunks** (`src/core/worldgen.js`, `src/core/chunks.js`): mismo seed + coordenadas producen el mismo chunk; streaming con radio configurable, cola por distancia, histéresis de descarga y generación en Web Workers.
- **Persistencia por deltas** (`src/game/sample.js`, `src/core/save.js`): suelo modificado, recursos retirados, construcciones, inventario, colonos, misiones, tiempo/clima y jugador. Guardado versionado v3 con migraciones v1 → v3.
- **Física 2D determinista** (`src/core/physics.js`): AABB/círculo, colisiones con tiles y colliders ECS, raycasts, línea de visión.
- **Colliders y joints del mapa en la partida** (`src/core/map-runtime.js`, `src/core/map-defs.js`): las definiciones activas del proyecto `.probon` actúan durante el juego en el paso fijo determinista de 60 Hz; los actores, colonos, limos y recursos chocan con los colliders de círculo, caja y polígono adjuntos a entidades y edificios, y los joints revolute, prismático y distancia mueven puertas, compuertas y objetos con motor, límites, deslizamiento y resorte; cada collider puede ser sólido, sensor (detecta la entrada y salida de jugador, colonos, limos y recursos y emite eventos `<evento>:enter` y `<evento>:exit` para misiones, mods y ProbonScript) o zona de efecto (aplica impulso, freno, daño o curación con su potencia mientras un cuerpo está dentro). El proyecto decide qué definiciones están activas (las desactivadas no se aplican) y el guardado de la partida y la prueba de movimiento del editor no cambian.
- **Pathfinding** (`src/core/pathfinding.js`): A* 8-direcciones con presupuesto de nodos, string-pulling y un `NavMesh` poligonal local por rectángulos convexos.

### Renderizado
- **WebGL2 por lotes** (`src/render/renderer.js`): todos los tiles, sprites y partículas comparten un batch; 10 000 sprites pueden dibujarse en un draw call.
- **Atlas procedural y reimportable** (`src/render/atlas.js`): tiles animados, recursos, personajes en 4 direcciones, iconos, edificios, partículas y sombras; sin recursos externos. Los PNG + JSON de Aseprite/TexturePacker se registran como regiones reales del atlas, conservan el id del frame al reimportar y regeneran el mapa de normales.
- **Iluminación 2D** con luces puntuales y direccional, mapas de normales generados desde el atlas, atenuación, luces de hogueras/antorchas y ambientes día/noche/clima.
- **Shaders interactivos**: hit flash, dissolve, outline, viento en vértices (follaje), squash/stretch y agua animada por frames.
- **HDR y post-procesado**: framebuffer RGBA16F si `EXT_color_buffer_float` está disponible, bloom con extracción y blur separable, tone mapping ACES, viñeta y sombras de nubes en parallax. La calidad se puede bajar a media o baja desde Ajustes.
- **Partículas** (`src/render/particles.js`): colisiones, gravedad, drag, viento, atractores y emisores de clima.

### Juego de ejemplo
- Mundo top-down con isla inicial, biomas, árboles, rocas, menas, arbustos, fibra, flores y setas.
- Jugador con hambre, energía, vida, ataque, recolección, construcción y respawn.
- Crafteo dirigido por datos (`src/game/data.js`), estaciones de mesa de trabajo y hoguera.
- Colonos con necesidades, roles, prioridades, trabajos, pathfinding, recolección y depósito en el almacén.
- Limos nocturnos que persiguen y atacan; se queman al amanecer y sueltan gel.
- Clima dinámico (despejado, nublado, lluvia, tormenta con relámpagos, nieve), ciclo día/noche y partículas ambientales.
- Diálogo con el Anciano y misiones: «Primer refugio» y la misión del mod «Baya lunar».
- Minimapa, hotbar, diario, colonia, vida/energía/hambre, subtítulos y telemetría.

### Editor visual (`Editor`)
- **Mapa**: pincel de tiles 1×1/3×3/5×5, autotiling por 8 vecinos con 47 variantes y reglas editables por grupo (pradera, bosque, sendero, agua y muro), **Wang de dos bordes** con dos terrenos elegibles, 16 piezas de transición por vecinos N/E/S/W (lados, esquinas y bordes orgánicos), vista previa de las 16 piezas, pinceles rápidos para base/borde y reglas Wang guardadas/restauradas en el proyecto `.probon`; el render resuelve la variante Wang por vecinos en tiempo real y cae al autotiling de 8 vecinos cuando no hay borde. Vista previa de bordes/esquinas, colocación de edificios, borrado de objetos, snapping de 1 tile y cursor gizmo con validez. Añade **colliders y joints dibujables** (`src/editor/map-physics.js`): colliders de círculo, caja y polígono y joints revolute, prismático y distancia dibujados sobre entidades y edificios; se superponen en el viewport con un canvas 2D, se seleccionan, borran y **prueban con movimiento** (motor ±, parar y vaivén automático con los joints del laboratorio) y se guardan/restauran en el proyecto `.probon` (`mapPhysics`) y en el historial; al jugar, las definiciones activas de ese proyecto se aplican a la partida en marcha (ver Núcleo). Al seleccionar un collider aparecen tiradores para el radio del círculo, las esquinas de la caja y los vértices del polígono (un «+» en cada borde añade un vértice, arrastrarlo lo mueve y **Borrar vértice** lo quita); al seleccionar un joint se arrastran el anclaje, el eje (prismático) y los límites (ángulo del revolute, distancias del prismático y longitud de reposo del distance). El panel **Propiedades** permite cambiar radio, ancho/alto, ángulo, límites, velocidad y fuerza del motor, amortiguación, rigidez, impulso y activado; cada cambio se ve al instante en el overlay y se guarda con el proyecto y el historial (los arrastres se funden en un solo paso). Cada collider tiene tres usos: **sólido** (choca), **sensor** (detecta la entrada y salida de jugador, colonos, limos y recursos y emite eventos `<evento>:enter` y `<evento>:exit` para misiones, mods y ProbonScript) y **zona de efecto** (impulso, freno, daño o curación mientras un cuerpo está dentro); el overlay los dibuja con línea discontinua y color por uso o efecto, y **Probar movimiento** lanza una sonda que recorre cada sensor y zona mostrando sus eventos (entra/sale, impulso, freno, daño, curación) en el viewport y en la lista de la prueba. El editor abre en taller con el proyecto visible arriba y las herramientas abajo; el botón **Ampliar** oculta el proyecto para trabajar a pantalla completa.
- **Datos**: editor JSON validado de ítems, recetas, edificios, enemigos y biomas, con aplicación en runtime.
- **Rig**: huesos, jerarquía, longitud/rotación con arrastre, rest pose, pintado de pesos por vértice con mapa de calor y auto-pesos.
- **Animación**: timeline con fotogramas, curvas Bézier/Hermite por canal, eventos, onion skin, clips, poses guardadas y biblioteca.
- **Rigging esquelético** (`src/animation/skeleton.js`): FK, IK TwoBone, CCDIK y FABRIK, slots/attachments, mallas con pesos, skinning CPU, importación/exportación JSON propia, Spine y DragonBones.
- **UI**: pestaña con nodos de imagen 9-slice, ancla, ancho/alto, offsets y cuatro márgenes editables; tema global; **fuentes SDF** (generación desde tipografía o PNG de glifos, vista previa a escala, fuente activa, errores de glifos ausentes); vista previa donde se arrastra cualquier nodo (panel, etiqueta, botón, barra o fila) para recolocarlo y se sueltan imágenes PNG o SVG para añadirlas como imagen con márgenes 9-slice editables, cada cambio guardado en el proyecto y el historial; el layout se guarda en el proyecto y se puede aplicar al diario o al crafteo.
- **UI declarativa** (`src/ui/ui.js`): layouts JSON, nodos de imagen con 9-slice y márgenes editables (incluidas las imágenes PNG/SVG soltadas en la vista previa), anclajes con desplazamiento, temas globales (bosque, ámbar, océano, contraste), nodos `label` y `button` con texto nítido por fuente SDF y aplicación del mismo panel 9-slice al HUD del diario o del crafteo.
- **Fuentes SDF** (`src/ui/sdf-font.js`): genera un atlas de distancias firmadas (8 bits) desde una tipografía del sistema o desde un PNG de glifos en rejilla (columnas × filas + charset), con métricas de avance, línea base, línea y nitidez; rasteriza texto a cualquier tamaño por interpolación bilineal del campo de distancias y `smoothstep`, sin pixelarse, en el HUD (valores vitales y estado), la hotbar (teclas y contadores), los paneles del diario/crafteo y los nodos `label`/`button` con `"font": true` o `"font": "id"` (los `label` admiten `"maxWidth"` para envolver líneas); valida glifos ausentes con errores que indican carácter y código Unicode; guarda el atlas y sus métricas en el proyecto `.probon` (`sdfFonts`) y en el estado de la UI.
- **Galería pixel con capas, huesos y timelines** (`src/studio/pixel-gallery.js`): capas por sprite con visibilidad y opacidad; huesos con posición, ángulo, largo y pesos pintados por píxel (herramienta Peso); pose por fotograma (desplazamiento y rotación) que deforma los píxeles según sus pesos; varios timelines por sprite con FPS propios; vista previa animada; exportación PNG del fotograma actual y de la hoja del timeline; guardado/restauración de capas, huesos, pesos y clips en el proyecto `.probon` (compatible con proyectos anteriores de un solo fotograma por capa).
- **Historial global y versiones visuales** (`src/studio/history.js`, `src/studio/versions.js`, `src/studio/studio.js`): el historial guarda estados de mapa (tiles, reglas de autotiling/Wang, edificios, recursos retirados y colliders/joints dibujables), datos, UI (layout, paneles HUD y tema), Shader Graph, atlas externos y galería, con etiquetas por dominio, deshacer, rehacer y salto a cualquier paso; los gestos continuos se funden en un solo paso. Las versiones visuales se guardan aparte en la clave de su proyecto (`probon.project.versions:<id>`) con miniatura PNG, fecha, resumen y copia del proyecto, se previsualizan sin cambiar el proyecto y al restaurarlas se crea antes una copia «Antes de restaurar» sin sobrescribir la partida ni el proyecto guardado hasta pulsar **Guardar**.
- **Partículas**: editor de estallidos con cantidad, velocidad, vida, gravedad, tamaño y color; vista previa y aplicación al mundo.
- **Física**: puerta con revolute + límites/motor, deslizador prismático, tela y cuerda por Verlet, y fluido aproximado por densidad.
- **Script / Mods**: editor ProbonScript con validación por archivo/línea, autocompletado, hot reload y mods por capas.
- **Importar**: **Reimportar PNG + atlas externo** para Aseprite y TexturePacker: carga el PNG y el JSON de frames, valida tamaños, `meta.size`, márgenes, frames ausentes/fuera del PNG, rotaciones no soportadas y espacio en el atlas; registra las regiones en el atlas de Probon, reutiliza el id/región al reimportar el mismo frame, regenera textura y mapa de normales, refresca el renderer sin reiniciar y guarda el PNG + JSON en el proyecto para recuperarlo con **Cargar**. Desde la misma pestaña se elige un frame importado y se crea un sprite del juego junto al jugador sin reiniciar. También mantiene Tiled, LDtk, Aseprite/TexturePacker (metadatos sin PNG), Spine y DragonBones.
- **Consola**: comandos en runtime y REPL del lenguaje.
- **Perfil**: tiempos por sistema (avg/p95/max), frame time, memoria, draw calls, chunks y telemetría; botón de stress de 10 000 sprites.
- **Inspector**: inspección y edición en vivo de componentes ECS.

### Lenguaje y mods
`src/scripting/probon-script.js` implementa ProbonScript: `let/const/var`, tipos opcionales, funciones, `if/else`, `while`, `for`, `return`, arrays, objetos, propiedades, llamadas, operadores y eventos con `on(evento, fn)`. Errores con archivo/línea. El mod integrado `src/mods/mods.js` añade:

- Ítem `lunaBerry`.
- Receta de hoguera `2 bayas + 1 hongo → 1 baya lunar`.
- Misión «Baya lunar» (recompensa: amuleto del colono).
- Mecánica nocturna: si llevas una baya lunar, recuperas energía lentamente de noche.

### Multijugador
- `server.mjs`: servidor autoritativo a 60 Hz y snapshots a 15 Hz con WebSocket propio (sin dependencias), con varias salas a la vez: cada sala tiene nombre, jugadores máximos y contraseña opcional, y mantiene su propio mundo, tiempo, clima, recursos retirados, edificaciones y definiciones activas de colliders y joints. Interés espacial de 24 tiles, seed compartido y posiciones autoritativas. El primer cliente de cada sala siembra sus definiciones y su mundo, el servidor simula sus joints con el mismo paso fijo determinista de 60 Hz y reparte su estado dentro del interés espacial; al salir se libera el puesto y la sala se cierra cuando queda vacía. El servidor guarda en disco el mundo de cada sala (un archivo por sala en `saves/`, o en `PROBON_SAVE_DIR`) con autoguardado cada minuto y al cerrarse la sala; al volver a crear una sala con el mismo nombre y la misma contraseña se restaura su mundo en vez de empezar de cero.
- `src/net/client.js`: predicción local del movimiento, reconciliación con snapshots, jugadores remotos renderizados como entidades y protocolo versionado v8. Al unirse a una sala recibe las definiciones del mapa, el mundo de la sala (recursos retirados y edificaciones) y la hora de su último guardado; reconcilia los joints (suaviza errores pequeños y corrige en seco los grandes) y los cambios locales de mundo y de física se aplican en caliente a los clientes de esa sala sin reconectar. Si el WebSocket se cierra por una caída de red, reintenta la conexión con espera creciente (1, 2, 4… segundos) conservando URL y nombre, limpia los jugadores remotos viejos, repite la bienvenida con las definiciones activas y los snapshots sin duplicar entidades ni joints; el panel muestra el estado y un botón para cancelar la reconexión.
- Minimapa: los snapshots incluyen a todos los jugadores de la sala (`roomPlayers`) y el minimapa los dibuja con un punto de su color y su nombre; si quedan fuera de su radio, dibuja una flecha en el borde apuntando hacia ellos. Las posiciones se interpolan con el mismo retraso y suavizado que los sprites remotos (~100 ms) para que los puntos no salten entre snapshots; el mapa grande sigue dibujando a los jugadores remotos con su etiqueta de nombre.
- Guardado de salas: el panel Multijugador muestra cuándo se guardó en disco el mundo de la sala actual y un botón **Borrar guardado** que elimina su guardado en el servidor; el autoguardado y el guardado al cerrarse la sala actualizan esa hora.
- Modo espectador: al morir, el jugador queda fuera del mundo (sin movimiento ni snapshots propios) hasta reaparecer; el servidor indica qué jugadores vivos de su sala se pueden observar, avisa a la sala cuando alguien entra o sale del modo espectador y la cámara del HUD sigue al objetivo elegido, con botones para cambiar de objetivo y volver al cuerpo al reaparecer. Al cambiar de objetivo con los botones del HUD, la cámara desliza desde el objetivo anterior hasta el nuevo en medio segundo (curva suave) en vez de cortar; los botones «Alejar» y «Acercar» amplían o reducen el zoom de la vista (con el valor visible y límites 0.8×–2.6×) para ver más de la sala, y al reaparecer se restaura el zoom normal.
- Chat de voz: un botón de pulsar para hablar en el HUD graba del micrófono con WebAudio mientras se mantiene pulsado y manda fragmentos PCM (base64) al servidor; el servidor los reenvía sólo a los demás jugadores de la sala dentro del interés espacial. Se reproducen atenuados por distancia, con un indicador sobre el jugador que habla, y el panel permite silenciar a cada jugador y muestra si el micrófono está disponible.
- Red simulada para probar el multijugador a mano: desde la consola, `netlag <ms>` retrasa los mensajes del WebSocket en ambos sentidos, `netloss <porcentaje>` descarta ese porcentaje de mensajes (con contadores separados de salida y entrada) y `netclear` (o `off`/`0`) quita las dos cosas y entrega lo que estaba en espera; el panel Multijugador muestra la latencia y la pérdida mientras están activas.
- Prueba de carga: `/api/loadtest` (POST con `{rooms, seconds}` o GET `?run=1&rooms=32&seconds=3`) lanza en un hilo de trabajo de Node (`loadtest-worker.mjs`) una simulación de hasta 32 salas a 60 Hz con sus clientes, joints y snapshots, sin bloquear el bucle principal ni tocar las salas reales; GET sin `run` devuelve el estado y el último resultado. El panel Multijugador tiene la sección **Prueba de carga** (salas, segundos y botón **Lanzar prueba de carga**) y la consola el comando `loadtest [salas] [segundos]`, con 32 salas y 3 s por defecto; ambos muestran frame medio, p95, memoria, salas activas, clientes, joints, snapshots, Hz y si se mantiene dentro del presupuesto de 60 Hz (16,67 ms por frame).
- `src/net/protocol.js`, `src/net/map-sync.js`, `src/net/room-world.js`, `src/net/room-roster.js`: constantes compartidas del protocolo (versión, radio de interés, intervalo de snapshots y límites de las salas), mundo mínimo del servidor con los objetivos de los joints, estado de joints filtrado por interés y reconciliación de joints en el cliente; mundo de la sala (recursos retirados y edificaciones) con su limpieza, su clave por nombre y contraseña y el intervalo de autoguardado; y lista de jugadores de la sala con su creador y los bloqueados. La prueba de carga vive en `src/net/load-test.js` (simulación y formato compartidos) y `src/net/load-test-client.js` (cliente HTTP para el panel y la consola).
- Salas en el panel Multijugador: conectar, crear una sala (nombre, jugadores máximos de 1 a 16 y contraseña opcional) o elegir una de la lista con sus jugadores y entrar con la contraseña; al salir se libera el puesto sin cerrar la conexión.
- Expulsión y bloqueo en la sala: el creador (el primero en entrar) ve en la lista **Jugadores de la sala** un botón **Expulsar** y otro **Bloquear** junto a cada jugador; el servidor saca al elegido con un aviso y lo devuelve a la lista de salas, bloquea su nombre y su sesión para esa sala mientras viva y avisa al resto (la lista marca a los bloqueados). Junto a cada bloqueado, el creador ve **Desbloquear**: el servidor quita su nombre y sus sesiones de la lista de bloqueados, actualiza la lista para todos y avisa de que puede volver a entrar; la consola lo hace con `room unblock <nombre>`. Si el creador se va, el papel pasa al siguiente jugador (el siguiente en entrar) y la lista lo marca como **Creador**.
- Jugadores remotos: el cliente guarda un búfer de sus últimos snapshots y dibuja su sprite interpolado a 60 FPS con unos 100 ms de retraso; la dirección se interpola por el camino corto, los saltos grandes se corrigen en seco y cada sprite remoto muestra una etiqueta con el nombre del jugador (la burbuja de chat queda por encima de la etiqueta). Si el snapshot siguiente se retrasa o se pierde (por ejemplo con `netloss`), el sprite y el punto del minimapa siguen moviéndose hasta 150 ms con la velocidad del último tramo conocido en vez de congelarse; al llegar el snapshot se vuelve a la interpolación normal y un salto grande corta la extrapolación.
- Rastro de jugadores remotos: el cliente guarda las posiciones interpoladas de los últimos ~3 segundos de cada jugador remoto (un punto cada 100 ms y como mucho 30 puntos) y dibuja detrás de su sprite una estela de puntos que se desvanece hacia atrás, también en el minimapa con un color más tenue; un salto grande (reaparición o reconexión) o salir de la sala limpia el rastro. Se activa o desactiva desde Ajustes → Multijugador.
- Chat entre jugadores: un botón en el HUD abre un panel con el historial (nombre y hora) y un campo de escritura táctil grande; el cliente manda los mensajes al servidor y el servidor los reparte sólo a los jugadores dentro del interés espacial. Cada jugador remoto muestra sobre su sprite una burbuja con su último mensaje que se desvanece a los pocos segundos.
- Avisos del sistema en el chat: las entradas y salidas de jugadores, las expulsiones, los bloqueos, los desbloqueos y los cambios de creador aparecen también en el historial del chat de todos los que están en la sala como mensajes del sistema con su hora y un estilo propio, sin nombre de jugador ni burbuja sobre ningún sprite.

## Consola: comandos útiles

Abre **Editor → Consola**. Ejemplos:

```text
help
help salas
help room
give workbench 1
weather storm
time 0.9
tp 12 -4
spawn colonist
stress sprites 10000
stress clear
profile
fps 3
loadtest
loadtest 16 2
inspect 3
project list
project new "Sala B"
project open "Sala A"
project save
project delete "Sala B"
undo
redo
tab datos
shot mi-mapa
ent list colono
ent spawn colono 12 -4
ent spawn limo 8 6
ent get 14
ent set 14 vida 80
ent remove 14
map tile 4 6 agua
map fill 2 2 8 5 arena
map erase 4 6
player get
player hp 80
player exp 50
volume musica 0.5
mute
connect
room list
room create "Sala A" 4 clave
room join 4 clave
kick Beto
ban 9
room unblock Beto
sensor list
sensor off presionar
physics test 2
netlag 250
netloss 20
netclear
test
test guardado
eval = 2 + 3 * 4
history 10
history clear
```

La consola tiene **ayuda con búsqueda** (`help [búsqueda]` filtra por nombre, uso o tema), **autocompletado** con `Tab` y lista de sugerencias para comandos y argumentos (ítems, climas, salas, jugadores, sensores, proyectos, entidades, pestañas y tiles), e **historial persistente** con `↑`/`↓` que se guarda en el dispositivo (`probon.console.history`, últimos 60). `help` muestra una línea por uso en los comandos con subórdenes (`room list`, `room create …`, `room join …`, `room leave`; igual con `project`, `ent`, `map` y `player`). Cada comando muestra su resultado en la consola y en el panel **Multijugador** (sección Consola), y si falta un argumento explica su uso.

- **Proyecto**: `project list`, `project new <nombre>`, `project open <nombre>`, `project save` y `project delete <nombre>` (pide confirmación repitiendo la misma orden) usan la biblioteca de proyectos y Studio; el proyecto activo recibe las claves de guardado al momento.
- **Editor**: `undo` y `redo` mueven el historial global de Studio; `tab <nombre>` abre una pestaña (acepta `animacion`, `particulas` o `fisica` sin acentos); `shot [nombre]` captura el siguiente frame renderizado del canvas a PNG y lo descarga; `capture [nombre] [hud|escenario]` guarda en el dispositivo un PNG del viewport actual (el mundo con el HUD, o solo el escenario con `escenario`) y muestra el nombre del archivo y su tamaño.
- **Entidades**: `ent list [tipo]` (colono, limo, recurso, edificio, actor, jugador o todos), `ent spawn <colono|limo> [x y]`, `ent remove <id>`, `ent get <id>` y `ent set <id> <propiedad> <valor>` (vida, maxhp, x, y, energia, hambre, frame, solid o `componente.campo`).
- **Mapa**: `map tile <x> <y> <tile>`, `map fill <x1 y1 x2 y2> <tile>` (hasta 4096 casillas) y `map erase <x> <y>` (vuelve al tile procedural); los tiles se nombran en español (`agua`, `arena`, `pradera`, `bosque`, `roca`, `nieve`, `sendero`, `suelo_de_madera`, `suelo_de_piedra`, `muro`, `aguas_profundas`) o por id, y cada cambio queda en el historial de Studio.
- **Jugador**: `player get` (vida, energía, hambre, posición y nivel), `player hp <valor>` y `player exp <n>` (la experiencia negativa se resta; cada 100 de experiencia sube un nivel).
- **Sonido**: `volume <canal> <0..1>` con `master`, `musica`, `sfx`, `ui` o `ambiente`, y `mute` para silenciar o devolver el volumen general.
- **REPL**: `= 2 + 3 * 4` (el punto y coma final es opcional) devuelve 14; `eval player.x;` y `eval world.getTile(4, 6);` funcionan porque el REPL tiene `player`, `world` y `game`; `player` expone `x`, `y` (casillas), `hp`, `maxHp`, `energy`, `hunger`, `level` y `exp` en vivo.
- Los comandos de salas hablan con el cliente (`connect`, `disconnect`, `room list|create|join|leave|unblock`, `kick`, `ban`); `sensor list|on|off` activa o desactiva sensores del mapa; `physics status|test|stop` prueba joints, sensores y zonas; `fps [segundos]` mide los FPS; `loadtest [salas] [segundos]` lanza la prueba de carga en el servidor (32 salas a 60 Hz durante 3 s por defecto) y comparte el resultado con el panel Multijugador; `test [filtro]` ejecuta todas las pruebas o las que coincidan.

`stress sprites 10000` crea 10 000 sprites en un batch; el perfil muestra draw calls y tiempos. `test` ejecuta las pruebas del núcleo (determinismo, ECS, pathfinding, guardado, lenguaje, esqueleto/IK, UI 9-slice con arrastre de nodos e imágenes PNG/SVG soltadas, fuentes SDF, galería pixel con capas/huesos/timelines, Shader Graph 2D, atlas externo, Wang de dos bordes, puente IA, código del motor, historial global con deshacer/rehacer, versiones del proyecto con límite y cuota, colliders y joints dibujables del mapa con prueba de movimiento, biblioteca de proyectos con límite, migración y lanzamiento tras recargar, pantalla de Proyectos, proyecto nuevo y aplicar proyecto, consola con ayuda, autocompletado, historial persistente, proyectos, editor, entidades, mapa, jugador, sonido y REPL, comandos de salas, sensores, física, FPS y pruebas, prueba de carga de 32 salas a 60 Hz, instalación de la app PWA/APK, proyecto 2D vacío con escena, sprites, prueba, guardado y modos, pantalla de Inicio y catálogo).

## Ajustes y accesibilidad
- **Ajustes → App**: botón **Instalar en la pantalla de inicio** para instalar la PWA (con el evento `beforeinstallprompt` cuando el navegador lo ofrece), enlace **Descargar APK de Android** a la última compilación que publica GitHub Actions (la APK se guarda en base64 en `downloads/probon-android-apk.json` y el servidor la descarga como `/downloads/probon-android.apk`, además de la release `android-latest`) y enlace a la compilación en Actions, estado de la versión web/PWA y de la última APK, y aviso si falla el certificado HTTPS o si el APK usa un certificado de depuración en vez del de publicación. En el móvil muestra los pasos de instalación según el sistema (Safari en iPhone/iPad, Chrome en Android) y la app se registra con su icono; el `sw.js` y el manifiesto permiten abrirla desde la pantalla de inicio. La APK se compila en `.github/workflows/android-apk.yml` con `android/build-apk.sh` y un WebView que sirve la app empaquetada.
- Volúmenes de maestro, música y efectos; activar/desactivar capas.
- Filtros de daltonismo (protanopia, deuteranopia, tritanopia) sobre el canvas.
- Subtítulos activables, escalado de UI y calidad de render.
- Remapeo de teclas por acción; navegación por mando en paneles y editor.
- La simulación se pausa en el editor y en paneles; el render sigue activo.
- Interfaz amigable y adaptable a vista vertical y horizontal: pantalla de Inicio con accesos grandes, HUD, hotbar, controles táctiles, paneles, editor, Studio y Shader Graph se reajustan al tamaño de la pantalla y a las áreas seguras (notch, isla dinámica e indicador de inicio), sin deslizar la página y con scroll interno sólo dentro de cada panel cuando falta espacio.
- **Al entrar al motor se pone en horizontal**: en un teléfono táctil en vertical, `src/ui/orientation.js` gira la interfaz 90° (poner el teléfono en horizontal) y pide el bloqueo de orientación al navegador (y el manifiesto declara `landscape`); el escenario toma el tamaño visible, Inicio pasa a cuatro columnas, el HUD usa la disposición horizontal con teclas grandes, el editor deja el mapa a la izquierda y el panel a la derecha, y el Studio pone grafo, viewport y panel a la vez. Los punteros, el joystick, el mapa, el Shader Graph, la galería y el mando convierten sus coordenadas al espacio girado; si el teléfono ya está en horizontal o es escritorio, no se gira nada.

## Estructura

```text
index.html, styles.css, theme-godot.css, theme-probon.css, theme-aurora.css, icon.svg, manifest.webmanifest, sw.js
src/main.js                  aplicación, HUD, paneles y arranque
src/engine.js                orquestador de runtime
src/core/                    ECS, chunks, física, colliders, sensores, zonas y joints del mapa en runtime, pathfinding, guardado, profiler, scripting base, optimizador y localizador de errores
src/render/                  atlas procedural y reimportable, renderizador WebGL2, partículas
src/game/                    juego de ejemplo (SampleGame), proyecto 2D vacío (BlankGame) y datos
src/animation/               Skeleton2D con FK/IK/skinning/clips
src/editor/                  editor, RigLab, PhysicsLab, MapPhysics (colliders y joints dibujables), importadores y consola de comandos (catálogo, ayuda, autocompletado e historial)
src/studio/                  Probon Studio, grafo de nodos, shader graph 2D, galería pixel, IA local, puente IA externa, código del motor, historial/versiones, biblioteca de proyectos, modo de proyecto (colonia o 2D vacío) y proyecto .probon
src/ui/                       Proyectos (ProjectChooser), Inicio (HomeHub), iconos de línea, UISystem declarativa, 9-slice, FocusNavigator, fuentes SDF, marcadores del minimapa, rastro de jugadores remotos, orientación horizontal, captura del viewport en PNG e instalación de la app (PWA/APK)
src/mods/                    gestor de mods por capas
src/net/                     cliente multijugador, protocolo, mundo de salas y sincronización de colliders y joints
src/scripting/               ProbonScript
src/audio/                   WebAudio, música dinámica y SFX
src/tests/                   pruebas ejecutables desde la consola
server.mjs                   servidor web + WebSocket autoritativo + API de prueba de carga
loadtest-worker.mjs          hilo de trabajo que simula las salas de la prueba de carga
android/                     app Android (WebView sin AndroidX) y script que compila la APK
downloads/                   APK Android en base64 (servida como .apk) y su informe de versión/firma, actualizados por Actions
.github/workflows/android-apk.yml  compila la APK, la publica y actualiza downloads/
Dockerfile, package.json
```

## Estado y límites conocidos

Esta es una primera versión funcional e integrada del motor y del editor, construida para ejecutarse en navegador/WebGL2. La exportación multiplataforma se ofrece como PWA (instalable en Windows, Linux, macOS, iOS y Android) más servidor Node y una APK Android que se compila en GitHub Actions con la app web empaquetada; la firma de publicación de la APK usa los secretos `ANDROID_KEYSTORE_*` si están configurados y, si faltan, un certificado de depuración (Ajustes → App lo avisa). La iluminación 2D incluye luces y normal maps, y la oclusión (`LightOccluder`) se calcula con textura polar por luz a partir de los tiles de muro; no se usan sombras poligonales de geometría arbitraria. El navmesh poligonal está implementado como módulo de pathfinding; los colonos del ejemplo usan A* con presupuesto y string-pulling. Las pruebas se ejecutan desde la consola (`test`) o en un navegador con la app servida; no se ejecutó una verificación en headless desde este dispositivo.
