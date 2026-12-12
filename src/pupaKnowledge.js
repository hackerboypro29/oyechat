// Pupa, el asistente de OyeChat.
//
// Con honestidad: esto NO es una inteligencia artificial ni el Muse de
// verdad. Es una lista de respuestas escritas a mano (más las que los
// admins le enseñen en la base de datos) y un buscador de palabras que
// elige la respuesta que mejor pega. Sin claves, sin API y sin fakes.

export const DISCORD = 'https://discord.gg/Xqc4nq9kt7'
export const GITHUB = 'https://github.com/hackerboypro29/oyechat'
export const ZIP = 'https://github.com/hackerboypro29/oyechat/archive/refs/heads/main.zip'
export const EMAIL = 'hackerboypro29@gmail.com'

export const SUGGESTED = [
  '¿Qué es OyeChat?',
  '🌆 ¿Qué es La Esquina?',
  '¿Cómo hago una llamada?',
  'Grupos públicos y privados',
  '🎮 El Discord',
  'Descargar el código',
  'Olvidé mi contraseña',
]

export const BUILT_IN = [
  {
    id: 'saludo',
    topic: 'Saludar',
    keywords: ['hola', 'hello', 'hi', 'hey', 'buenas', 'oye pupa', 'que tal', 'como estas'],
    answer: '¡Oye, mi hermano! 👮 Soy Pupa, el asistente de OyeChat. Pregúntame de llamadas, grupos, admins, el Discord, bajar el código o tu contraseña, y te digo cómo va la cosa.',
  },
  {
    id: 'que-es',
    topic: 'Qué es OyeChat',
    keywords: ['que es oyechat', 'what is oyechat', 'para que sirve', 'de que trata', 'esta pagina', 'this website', 'this site', 'funciones', 'features', 'que tiene', 'que puedo hacer'],
    answer: 'OyeChat es un chat en español, gratis y en el navegador, sin instalar nada 💬 Arriba tiene 🌆 La Esquina para publicar oyes y 🎤 Mi Tarima, tu perfil, y además chats 1 a 1 y grupos en tiempo real, llamadas de audio y video, fotos, archivos, notas de voz, reacciones, admins con corona 👑 y modo oscuro o claro. Y es open source: cualquiera puede ver y usar su código.',
  },
  {
    id: 'gratis',
    topic: 'Si es gratis',
    keywords: ['gratis', 'free', 'cuesta', 'precio', 'pagar', 'cost', 'price', 'instalar', 'install', 'descargar la app', 'aplicacion movil'],
    answer: 'Gratis, boss, y sin instalar nada. OyeChat vive en el navegador, en PC y en móvil: creas tu cuenta, chateas, llamas y haces grupos sin pagar. El código también es gratis, con licencia MIT.',
  },
  {
    id: 'cuenta',
    topic: 'Crear una cuenta',
    keywords: ['cuenta', 'crear cuenta', 'hacer cuenta', 'create account', 'sign up', 'signup', 'registrarme', 'registro', 'nueva cuenta', 'new account', 'como entro', 'hacer una cuenta', 'unirme a oyechat'],
    answer: 'Fácil, homes: en la pantalla de entrar toca “¿No tienes cuenta? Créala”, pon tu email y una contraseña, y luego crea tu perfil con nombre y usuario. Si te pide confirmar el email, revisa tu correo y toca el enlace. Después entras normal con tu email y contraseña.',
  },
  {
    id: 'verificar',
    topic: 'Verificar el email',
    keywords: ['verificar', 'verify', 'confirmar email', 'confirmacion', 'enlace del correo', 'verification', 'no me llega el email', 'correo de verificacion', 'revisar spam'],
    answer: 'Cuando creas la cuenta, Supabase te puede mandar un email de confirmación: toca el enlace y OyeChat te recibe con su pantalla de “¡Cuenta verificada!” ✨ Si no lo ves, revisa spam o promociones. Si el enlace venció, vuelve a intentar entrar o crea el acceso otra vez con el mismo email para pedir uno nuevo.',
  },
  {
    id: 'contrasena',
    topic: 'Contraseña olvidada',
    keywords: ['olvide mi contrasena', 'forgot password', 'contrasena', 'password', 'cambiar contrasena', 'reset password', 'recuperar cuenta', 'no puedo entrar', 'clave olvidada'],
    answer: 'Tranquilo, eso se arregla 🔐 Sal de la cuenta si estás dentro, y en la pantalla de entrar toca “¿Olvidaste tu contraseña?”. Pon tu email, te llega un enlace y ahí escribes una contraseña nueva de al menos 8 caracteres. No se la digas a nadie, ni a mí.',
  },
  {
    id: 'chats',
    topic: 'Empezar un chat',
    keywords: ['empezar un chat', 'start a chat', 'chatear con alguien', 'mandar un mensaje', 'send a message', 'buscar personas', 'directorio', 'personas', 'chat directo', 'mensaje directo', 'dm'],
    answer: 'Toca 👥 Personas, busca a tu gente por nombre o usuario y pulsa “Chatear”. Los mensajes llegan en tiempo real, con “está escribiendo…”, en línea y mensajes no leídos. También puedes buscar chats, personas y texto dentro de mensajes con la barra de búsqueda.',
  },
  {
    id: 'grupos',
    topic: 'Grupos públicos y privados',
    keywords: ['grupo', 'grupos', 'group', 'groups', 'privado', 'publico', 'private group', 'public group', 'invitacion', 'invite only', 'crear grupo', 'create group'],
    answer: 'Con “+ Grupo” creas el tuyo y eliges 👥 🔒 Privado: solo por invitación, no sale en la lista pública. 🌐 Público: cualquiera lo encuentra en Grupos públicos y se puede unir, si no está baneado. En un grupo hay dueño y admins, y se puede invitar, sacar, silenciar, banear o bloquear el chat para que solo escriban admins.',
  },
  {
    id: 'unirme-grupo',
    topic: 'Unirse a un grupo',
    keywords: ['unirme a un grupo', 'uno a un grupo', 'unirme', 'entrar grupo', 'join a group', 'entrar a un grupo', 'grupos publicos', 'explorar grupos', 'find groups', 'como me uno'],
    answer: 'Toca 🌐 en la barra de la izquierda y ahí salen los grupos públicos con sus miembros. Pulsa “Unirme” y ya estás dentro. Los privados no salen ahí, mi hermano: a esos solo se entra si el dueño o un admin te invita.',
  },
  {
    id: 'llamadas',
    topic: 'Llamadas de audio y video',
    keywords: ['llamada', 'llamar', 'call', 'video llamada', 'videollamada', 'video call', 'audio call', 'camara', 'microfono', 'mic', 'camera', 'suena', 'ring', 'llamada en grupo', 'group call'],
    answer: 'Abre un chat directo con esa persona y arriba verás 📞 y 🎥: toca uno y le suena dentro de OyeChat, con silenciar, cámara sí/no y colgar. Ojo, boss: las dos personas necesitan OyeChat abierto, son llamadas 1 a 1 (no en grupo), y la primera vez el navegador pide permiso de micrófono o cámara. Algunas redes móviles estrictas pueden bloquear la conexión directa.',
  },
  {
    id: 'fotos',
    topic: 'Fotos y archivos',
    keywords: ['foto', 'fotos', 'photo', 'picture', 'archivo', 'file', 'adjunto', 'attachment', 'enviar imagen', 'subir', 'upload', 'clip'],
    answer: 'Dentro de un chat toca 📎 y elige la foto o el archivo 📸 Queda dentro de ese chat, y los adjuntos son privados: solo los ven los miembros.',
  },
  {
    id: 'voz',
    topic: 'Notas de voz',
    keywords: ['nota de voz', 'notas de voz', 'voice note', 'voice message', 'grabar', 'record', 'audio mensaje', 'mensaje de voz'],
    answer: 'Cuando escribir no basta, mándalo con tu voz 🎙️ Con la caja de mensaje vacía toca 🎙️, habla, y pulsa ⏹ para enviar. El navegador te va a pedir permiso de micrófono la primera vez.',
  },
  {
    id: 'mensajes',
    topic: 'Reacciones, respuestas y editar',
    keywords: ['mensaje', 'reaccion', 'reaccionar', 'reaction', 'responder', 'reply', 'editar mensaje', 'edit message', 'borrar mensaje', 'delete message', 'emoji', 'emojis'],
    answer: 'Pasa por un mensaje y salen sus botones: 😀 para reaccionar, ↩️ para responder citándolo, ✏️ para editar lo tuyo y 🗑️ para borrarlo. En grupos, los admins con permiso también pueden borrar mensajes de otros. Y en la caja de escribir tienes emojis 😎',
  },
  {
    id: 'admins',
    topic: 'Admins y la corona',
    keywords: ['admin', 'admins', 'corona', 'crown', 'super admin', 'nombre rojo', 'red name', 'permisos', 'permissions', 'panel admin', 'quien manda', 'dar admin'],
    answer: 'La corona se respeta 👑 El super admin sale en rojo brillando con corona dorada, y los admins en violeta. El super admin decide quién es admin y exactamente qué poderes tiene cada uno: sacar, banear, silenciar, borrar mensajes, manejar grupos o usuarios, o dar admin. Todo eso se cumple en la base de datos, no solo en la pantalla.',
  },
  {
    id: 'moderacion',
    topic: 'Kick, ban y mute',
    keywords: ['kick', 'ban', 'ban del grupo', 'ban grupo', 'mute', 'banear', 'baneado', 'silenciar', 'silenciado', 'sacar del grupo', 'expulsar', 'banned', 'muted', 'bloquear chat', 'grupo bloqueado'],
    answer: 'En los grupos, el dueño, sus admins y los admins globales con permiso pueden sacar, banear o silenciar miembros, y bloquear el chat para que solo escriban admins 🔐 Si te silenciaron, OyeChat te lo dice en la caja de escribir. Un baneado de grupo no puede volver hasta que le quiten el baneo, y un baneo global te deja fuera de todo OyeChat. Si crees que fue un error, pregunta en el Discord.',
  },
  {
    id: 'discord',
    topic: 'El Discord',
    keywords: ['discord', 'servidor', 'server', 'comunidad', 'community', 'miembros activos', 'active members', 'invitacion discord'],
    answer: `¡Nuestro Discord es nuevo! 🎮 Acabamos de abrir el servidor y buscamos miembros activos que quieran pasar el rato, dar ideas y hacerlo crecer desde el principio. Si entras ahora, eres de los primeros, mi hermano: ${DISCORD}`,
  },
  {
    id: 'open-source',
    topic: 'Open source y descargar',
    keywords: ['open source', 'codigo abierto', 'descargar', 'download', 'codigo', 'source code', 'github', 'mit', 'licencia', 'license', 'zip', 'usar el codigo', 'mi proyecto', 'fork'],
    answer: `OyeChat es open source de verdad, con licencia MIT 🌐 Cualquiera puede usarlo en su propio código: copiarlo, cambiarlo, publicarlo y hacer su propia versión, gratis. Solo deja el aviso de copyright y la licencia.\n⬇️ Descargar la página: ${ZIP}\n🐙 Ver el código: ${GITHUB}`,
  },
  {
    id: 'contacto',
    topic: 'Contacto',
    keywords: ['contacto', 'contact', 'email', 'correo', 'escribirles', 'escribenos', 'ayuda', 'help', 'soporte', 'support', 'reportar'],
    answer: `Claro, boss ✉️ Nuestro email es ${EMAIL} y te leemos. Para ideas y ayuda rápida también está el Discord nuevo: ${DISCORD}`,
  },
  {
    id: 'tema',
    topic: 'Modo oscuro y claro',
    keywords: ['modo oscuro', 'dark mode', 'modo claro', 'light mode', 'tema', 'theme', 'ojos', 'brillo', 'oscuro', 'claro'],
    answer: 'OyeChat viene en modo oscuro, suave para los ojos 🌙 Para cambiarlo toca ☀️ o 🌙 en la barra de la izquierda, o el enlace de modo en la pantalla de entrar. Tu elección se queda guardada en ese navegador.',
  },
  {
    id: 'privacidad',
    topic: 'Privacidad',
    keywords: ['privacidad', 'privacy', 'privado seguro', 'seguridad', 'secure', 'cifrado', 'encryption', 'e2e', 'quien lee', 'leer mis mensajes', 'rls'],
    answer: 'De frente, sin letra pequeña 🔒 Solo los miembros de un chat pueden leer sus mensajes y adjuntos, y eso lo impone la base de datos con RLS, no solo la pantalla; ni los admins leen chats donde no están. Eso sí: OyeChat no tiene cifrado de extremo a extremo, así que no mandes secretos de estado por aquí.',
  },
  {
    id: 'creador',
    topic: 'Quién lo hizo',
    keywords: ['quien hizo', 'quien creo', 'creador', 'creator', 'who made', 'who created', 'dueno', 'owner', 'luis', 'hackerboypro29', 'autor'],
    answer: 'Lo hizo Luis Enrique, @hackerboypro29, el rey de la casa 👑 Un chat propio, en español y con estilo, para que la familia y los amigos hablen tranquilos. En ℹ️ Acerca de OyeChat está la historia completa.',
  },
  {
    id: 'contribuir',
    topic: 'Cómo ayudar',
    keywords: ['contribuir', 'contribute', 'ayudar', 'issue', 'fallo', 'bug', 'idea', 'ideas', 'sugerencia', 'mejorar', 'pull request'],
    answer: `¡Eso me gusta, mi hermano! 🛠️ Puedes hacer un fork y probar tu idea en ${GITHUB}, abrir un issue si ves un fallo, venir al Discord a contarnos ${DISCORD}, o simplemente compartir OyeChat con tu gente. Las ideas buenas se escuchan.`,
  },
  {
    id: 'perfil',
    topic: 'Perfil y ajustes',
    keywords: ['perfil', 'profile', 'mi tarima', 'tarima', 'portada', 'banner', 'foto de perfil', 'avatar', 'bio', 'seguidores', 'followers', 'seguir a alguien', 'ajustes', 'settings', 'usuario', 'username'],
    answer: 'Tu perfil es 🎤 Mi Tarima, el primer botón de la izquierda: portada, foto, bio, dónde estás, tu web, tus oyes, respuestas, fotos, me gusta y guardados, con seguidores y siguiendo. En “Editar mi tarima” lo cambias todo, y desde ahí mismo publicas y creas tus hashtags. ⚙️ Ajustes se queda para el tema, los avisos del navegador y los bloqueados. Tu @usuario es el que elegiste al crear el perfil.',
  },
  {
    id: 'avisos',
    topic: 'Notificaciones',
    keywords: ['notificacion', 'notificaciones', 'notification', 'push', 'avisos', 'alertas', 'pagina cerrada', 'closed'],
    answer: 'Hay dos clases, boss 🔔 Los Avisos de La Esquina viven en la campana de la izquierda, con su bolita: menciones, respuestas, citas, ecos, me gusta y gente nueva que te sigue. Los avisos del navegador para mensajes llegan mientras OyeChat está abierto en una pestaña y se prenden en ⚙️ Ajustes. Con honestidad: todavía no hay notificaciones push ni llamadas que suenen con la página cerrada.',
  },
  {
    id: 'organizar',
    topic: 'Fijar, archivar y bloquear',
    keywords: ['fijar', 'pin', 'archivar', 'archivo un chat', 'archivar chat', 'archive', 'favorito', 'favorite', 'bloquear persona', 'block someone', 'silenciar chat', 'buscar', 'search'],
    answer: 'Abre los detalles de un chat y puedes 📌 fijarlo arriba, 🗄️ archivarlo, silenciar sus avisos, marcar ⭐ favorito o 🚫 bloquear a esa persona. Y la barra de búsqueda encuentra chats, personas y texto dentro de mensajes.',
  },
  {
    id: 'pupa',
    topic: 'Quién es Pupa',
    keywords: ['quien eres', 'eres una ia', 'eres ia', 'inteligencia artificial', 'are you ai', 'muse', 'robot', 'bot', 'asistente', 'de verdad'],
    answer: 'Soy Pupa, el asistente de OyeChat 👮 Y de frente: no soy una inteligencia artificial ni el Muse de verdad. Respondo con lo que me enseñaron de esta página, y los admins me pueden enseñar respuestas nuevas. Si no sé algo, te lo digo y te mando al Discord.',
  },
  {
    id: 'esquina',
    topic: 'La Esquina y los oyes',
    keywords: ['la esquina', 'esquina', 'publicar', 'publicacion', 'post', 'posts', 'oye', 'oyes', 'feed', 'para ti', 'tendencias', 'explorar oyes', 'encuesta', 'encuestas', 'poll', 'eco', 'ecos', 'repost', 'citar', 'guardados', 'mencionar', 'mencion'],
    answer: '🌆 La Esquina es donde OyeChat publica, mi hermano: tus mensajes públicos se llaman oyes, de hasta 1000 caracteres, con foto, encuesta de 2 a 4 opciones, emojis, @menciones y #temas. Puedes responder en hilo, hacer eco 🔁, citar, dar me gusta, guardar 🔖, compartir el enlace, fijar un oye en tu tarima y reportar lo feo. Tiene Para ti, Siguiendo, Explorar y Tendencias, sin anuncios ni algoritmo secreto: lo reciente, la conversación y tu gente. Los chats siguen a un toque en 💬',
  },
  {
    id: 'hashtags',
    topic: 'Crear hashtags',
    keywords: ['hashtag', 'hashtags', 'crear hashtag', 'crear un tema', 'mi tema', 'tema nuevo', 'seguir un tema', 'etiqueta'],
    answer: '🏷️ Puedes crear tu propio hashtag, con su descripción, desde 🌆 La Esquina o desde 🎤 Mi Tarima, y también mientras escribes si el tema no existe. Los acentos valen: #Música es #Música. Cada tema tiene su página, se puede seguir, y lo que publiquen en él sale en tu Siguiendo.',
  },
  {
    id: 'tecnologia',
    topic: 'Cómo está hecho',
    keywords: ['react', 'supabase', 'vite', 'webrtc', 'tecnologia', 'technology', 'como funciona', 'how does it work', 'base de datos', 'database', 'sql'],
    answer: `La página está hecha en React con Vite y se publica gratis en GitHub Pages ⚙️ Las cuentas, los mensajes en tiempo real y la seguridad viven en Supabase, y las llamadas van directas entre navegadores con WebRTC. Todo el código, con su SQL, está en ${GITHUB}`,
  },
]

const STOP = new Set((
  'el la los las un una unos unas de del al a en y o u es son se me te lo le les mi mis tu tus su sus ' +
  'como cuando donde por para con sin sobre esto esta este eso esa ese hay puedo puede quiero quieres ' +
  'the an and or of to in on for with without is are do does i you my your me it this that how where when can'
).split(' '))

// Sinónimos: cada variante cae en la misma palabra, en español o inglés.
const SYNONYMS = {
  llamadas: 'llamada', llamar: 'llamada', call: 'llamada', calls: 'llamada', calling: 'llamada',
  videollamada: 'llamada', videollamadas: 'llamada', telefono: 'llamada', phone: 'llamada',
  contrasenas: 'contrasena', password: 'contrasena', passwords: 'contrasena', clave: 'contrasena',
  grupos: 'grupo', groups: 'grupo', chats: 'chat', mensajes: 'mensaje', messages: 'mensaje',
  message: 'mensaje', fotos: 'foto', photos: 'foto', pictures: 'foto', imagen: 'foto', image: 'foto',
  archivos: 'archivo', files: 'archivo', admins: 'admin', administrador: 'admin',
  administradores: 'admin', administrator: 'admin', cuentas: 'cuenta', account: 'cuenta',
  correo: 'email', correos: 'email', mail: 'email', descargarme: 'descargar', bajar: 'descargar',
  bajala: 'descargar', download: 'descargar', codigo: 'codigo', code: 'codigo',
  miembros: 'miembro', members: 'miembro', personas: 'persona', people: 'persona',
  baneado: 'ban', banearon: 'ban', banearme: 'ban', edito: 'editar', edit: 'editar',
  borro: 'borrar', mando: 'mandar', envio: 'mandar', llamo: 'llamada', banear: 'ban', banned: 'ban', baneo: 'ban', silenciado: 'mute',
  silenciar: 'mute', muted: 'mute', silencio: 'mute', expulsar: 'kick', sacar: 'kick',
  reacciones: 'reaccion', reactions: 'reaccion', notificaciones: 'notificacion',
  notifications: 'notificacion', ajustes: 'ajuste', settings: 'ajuste',
  // «quien» y «who» NO son palabras vacías: preguntan por el creador.
  who: 'quien', what: 'que', made: 'hizo', created: 'hizo', creo: 'hizo', creator: 'creador',
  owner: 'dueno', help: 'ayuda', free: 'gratis', privacy: 'privacidad',
  encryption: 'cifrado', secure: 'seguridad', dark: 'oscuro', light: 'claro',
  theme: 'tema', profile: 'perfil', search: 'buscar', contribute: 'contribuir',
}

export function normalize(text = '') {
  return String(text)
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // fuera acentos
    .replace(/[^a-z0-9@.]+/g, ' ')
    .trim()
}

function canon(word) {
  if (SYNONYMS[word]) return SYNONYMS[word]
  const singular = word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word
  return SYNONYMS[singular] || singular
}

export function tokens(text = '') {
  return normalize(text).split(' ')
    .filter((w) => w && !STOP.has(w))
    .map(canon)
}

// Una frase que aparece entera vale mucho; cada palabra suelta que pega,
// un poco. Así «llamada de video» gana a «video» suelto en otra respuesta.
export function scoreEntry(query, phrases) {
  const queryTokens = tokens(query)
  if (!queryTokens.length) return 0
  const querySet = new Set(queryTokens)
  const joined = ` ${queryTokens.join(' ')} `
  let score = 0
  const entryTokens = new Set()
  const seenPhrases = new Set()
  for (const phrase of phrases || []) {
    const phraseTokens = tokens(phrase)
    if (!phraseTokens.length) continue
    // «grupo» y «grupos» son la misma frase tras normalizar: una sola vez.
    const key = phraseTokens.join(' ')
    if (seenPhrases.has(key)) continue
    seenPhrases.add(key)
    phraseTokens.forEach((t) => entryTokens.add(t))
    if (joined.includes(` ${phraseTokens.join(' ')} `)) {
      score += 5 + phraseTokens.length * 3
    }
  }
  for (const t of querySet) if (entryTokens.has(t)) score += 3
  return score
}

const THRESHOLD = 6

export function answerQuestion(query, taught = []) {
  const text = String(query || '').trim()
  if (!text) return null

  // Lo que los admins enseñaron manda sobre lo que viene de fábrica,
  // siempre que de verdad pegue con la pregunta.
  let bestTaught = null
  for (const row of taught || []) {
    if (!row || row.enabled === false || !row.answer) continue
    const phrases = [row.question, ...String(row.keywords || '').split(/[,\n]/)]
    const score = scoreEntry(text, phrases)
    if (!bestTaught || score > bestTaught.score) bestTaught = { score, row }
  }
  if (bestTaught && bestTaught.score >= THRESHOLD) {
    return { answer: bestTaught.row.answer, source: 'taught', id: bestTaught.row.id }
  }

  let best = null
  for (const entry of BUILT_IN) {
    const score = scoreEntry(text, entry.keywords)
    if (!best || score > best.score) best = { score, entry }
  }
  if (best && best.score >= THRESHOLD) {
    return { answer: best.entry.answer, source: 'built-in', id: best.entry.id }
  }

  return {
    source: 'fallback',
    answer:
      'Oye… esa no me la enseñaron todavía, mi hermano 🤔 No te voy a inventar una respuesta.\n' +
      'Sí sé de: cuentas y contraseña, La Esquina y Mi Tarima, hashtags, chats, grupos públicos y privados, llamadas, fotos y notas de voz, ' +
      'admins y la corona, privacidad, el Discord, y bajar el código open source.\n' +
      `Para lo demás, pregunta en el Discord ${DISCORD} o escribe a ${EMAIL}`,
  }
}
