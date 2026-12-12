# OyeChat 💬

App de chat original en **React + Vite + Supabase**, lista para publicar gratis en **GitHub Pages**.
En español, modo oscuro por defecto (con modo claro), para PC y móvil.

🎮 **Discord nuevo:** [discord.gg/Xqc4nq9kt7](https://discord.gg/Xqc4nq9kt7) — el servidor acaba de abrir y buscamos miembros activos que quieran pasar el rato, dar ideas y ayudarnos a hacerlo crecer. ¡Entra y sé de los primeros! 💜

✉️ **Contacto:** [hackerboypro29@gmail.com](mailto:hackerboypro29@gmail.com)

## Lo que tiene

- Cuentas con email y contraseña, perfil con foto, usuario y bio
- 🌆 **La Esquina**, la parte de publicar, encima del chat: los mensajes públicos son **oyes** (hasta 1000 caracteres, foto de hasta 8 MB, encuesta de 2 a 4 opciones, emojis, @menciones y #temas con sugerencias mientras escribes), hilos de respuestas, **ecos** 🔁, citas, me gusta, vistas, guardados, enlace para compartir (`#oye=<id>`), editar, borrar, fijar y reportar. Pestañas **Para ti** (lo reciente + la conversación + tu gente, sin algoritmo secreto), **Siguiendo**, **Explorar** (buscar oyes, personas y temas) y **Tendencias**, en tiempo real
- 🎤 **Mi Tarima**, tu perfil, el primer botón: portada, foto, bio, dónde estás, tu web, desde cuándo estás, cuentas de oyes/siguiendo/seguidores, pestañas Oyes/Respuestas/Fotos/Me gusta/Guardados, oye fijado, publicar y crear hashtags desde ahí mismo; la tarima de otra persona se sigue o se le manda un mensaje
- 🏷️ **Hashtags propios**, con descripción, creados desde La Esquina o desde tu tarima (los acentos valen), cada uno con su página y gente que lo sigue · 🔔 **Avisos** con bolita de sin leer: menciones, respuestas, citas, ecos, me gusta y seguidores nuevos
- Directorio de personas con búsqueda, chats 1 a 1 y grupos
- Mensajes en tiempo real, "está escribiendo…", en línea / última vez, no leídos
- Responder, editar y borrar tus mensajes, reacciones y emojis
- Fotos, archivos y notas de voz (adjuntos privados, solo los ven los del chat)
- Llamadas de audio y video 1 a 1 desde el chat directo (botones 📞 y 🎥 arriba), con silenciar, cámara on/off y colgar
- Buscar chats, personas y texto dentro de mensajes
- Fijar, silenciar y archivar chats · favoritos y bloqueos
- Grupos **privados** (solo invitación) o **públicos** (cualquiera los encuentra y se une), con invitar, sacar, banear, silenciar, admins del grupo, bloquear el chat (solo admins escriben) y borrar el grupo
- 👑 **Sistema admin completo**: super admin en rojo con corona dorada, admins en violeta, permisos por persona (sacar, banear, silenciar, borrar mensajes, manejar grupos/usuarios, dar admin), panel admin, baneo y silencio global — todo cumplido en la base de datos, no solo en la pantalla
- Notificaciones del navegador mientras la página está abierta
- 👮 **Pupa, el asistente de OyeChat**: responde preguntas de la página (llamadas, grupos, admins, Discord, contraseña, código) en español o inglés, también en la pantalla de entrar. No es una IA: usa respuestas escritas a mano, y el super admin o un admin con `manage_users` le puede enseñar respuestas nuevas desde el panel admin (tabla `oye_bot_answers`; las activadas son públicas)
- 📊 **Estadísticas en el panel admin** (super admin o `manage_users`): personas, 🆕 nuevos (2 días o menos) y 🏠 de la casa (más de 2 días) con su lista y filtro, en línea, grupos públicos/privados, chats, mensajes en 24 h y 7 días, admins, baneados, respuestas de Pupa y gráfica de gente nueva. Solo números y perfiles, nunca el contenido de un mensaje ni correos
- Seguridad en la base de datos (RLS): nadie puede leer chats donde no está

## Lo que NO tiene (a propósito, sin fakes)

- Llamadas en grupo, ni sonar con la página cerrada (ambas personas necesitan OyeChat abierto; sin servidor relay TURN, algunas redes móviles estrictas pueden bloquear la llamada)
- Notificaciones push con la página cerrada
- Historias/stories ni cifrado de extremo a extremo
- Carga los últimos 300 mensajes de cada chat y hasta 500 perfiles en el directorio
- La Esquina carga los 500 oyes más recientes (con sus me gusta, ecos, temas y encuestas), hasta 500 temas y tus 100 avisos más recientes, y enseña 150 por lista; un hilo viejo abierto por su enlace se pide aparte. La cuenta de oyes de una tarima sí es exacta. Solo personas con cuenta ven la esquina, la gente bloqueada no aparece y un silenciado no publica. Sin videos, historias, oyes programados, historial de ediciones ni cuenta verificada de pago

---

## Paso 1 · La base de datos (SQL)

1. Entra a tu proyecto en **supabase.com**
2. **SQL Editor → New query**
3. Pega TODO el archivo [`supabase.sql`](./supabase.sql) y pulsa **Run**
4. Si dice **"Success. No rows returned"**, quedó bien

Todas las tablas llevan prefijo `oye_`, así que **no toca** las tablas que ya tienes
(`profiles`, `posts`, `likes`, `reposts`, `follows`, `messages`, `notifications`).
El SQL se puede correr otra vez sin borrar datos.

## Paso 2 · Subir a GitHub

Descomprime el zip primero. La forma más segura es con git, desde la carpeta del proyecto:

```bash
git init
git add .
git commit -m "OyeChat"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/oyechat.git
git push -u origin main
```

(Antes crea el repo vacío **oyechat** en github.com → New repository, sin README.)

> ⚠️ Si subes los archivos arrastrando en la web de GitHub, asegúrate de que también
> suba la carpeta oculta `.github` — sin ella no se publica sola. Con git no hay ese problema.

## Paso 3 · Las dos claves (secrets)

En tu repo: **Settings → Secrets and variables → Actions → New repository secret**.
Crea estos dos, con el nombre exacto:

| Nombre | Valor |
|---|---|
| `VITE_SUPABASE_URL` | `https://ldckvlxwxserxidbnwii.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | tu clave publicable de Supabase (Settings → API) |

La clave **no va escrita en el código**. Ojo con esto: al ser una app de navegador,
esa clave publicable termina dentro de la página publicada — así funciona Supabase,
y por eso la seguridad de verdad son las políticas RLS del SQL. Lo que **nunca** debes
usar aquí es la clave `service_role`.

## Paso 4 · Encender GitHub Pages

1. En el repo: **Settings → Pages**
2. En **Build and deployment → Source**, elige **GitHub Actions**
3. Ve a la pestaña **Actions**; si el workflow ya corrió antes de poner los secrets,
   ábrelo y pulsa **Re-run jobs** (o sube cualquier cambio)
4. Cuando termine en verde, tu app queda en
   `https://TU-USUARIO.github.io/oyechat/`

De ahí en adelante, cada `git push` a `main` la vuelve a publicar sola.

## Paso 5 · Avisarle a Supabase tu dirección

En Supabase: **Authentication → URL Configuration**

- **Site URL**: `https://TU-USUARIO.github.io/oyechat/`
- **Redirect URLs**: añade la misma

Si quieres que la gente entre sin confirmar el email:
**Authentication → Sign In / Providers → Email** y apaga **Confirm email**.
(Déjalo encendido si prefieres emails verificados; la app avisa que revisen su correo.)

## Correrlo en tu PC

```bash
cp .env.example .env    # y pega tu clave publicable dentro de .env
npm install
npm run dev
```

El `.env` está en `.gitignore`, así que no se sube a GitHub.

## Estructura

```
src/App.jsx            la app (auth, chats, grupos, ajustes)
src/Social.jsx         La Esquina 🌆, Mi Tarima 🎤 y los Avisos 🔔
src/socialUtils.js     leer #temas, @menciones y enlaces; feed y tendencias
src/AdminTools.jsx     panel admin, permisos y coronas 👑
src/PupaAssistant.jsx  Pupa 👮 y la sección de enseñarle
src/pupaKnowledge.js   respuestas de fábrica y buscador de palabras
src/CallManager.jsx    llamadas de audio/video 1 a 1
src/supabaseClient.js  conexión a Supabase desde variables de entorno
src/styles.css         diseño original, oscuro/claro
supabase.sql           tablas oye_*, RLS, funciones, storage y realtime
.github/workflows/     publicación automática en GitHub Pages
```

## Open source · Código abierto

**OyeChat es open source.** Cualquiera puede usarlo en su propio código: copiarlo,
cambiarlo, publicarlo y hacer su propia versión, gratis.

*OyeChat is open source — anyone can use it in their own code.*

Está bajo la licencia [MIT](./LICENSE). Solo deja el aviso de copyright y la licencia.
