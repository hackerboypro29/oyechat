import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import styles from './styles.css?inline'

// Los estilos viajan dentro del mismo archivo JS, no como un .css aparte.
// Asi nunca puede pasar que el telefono cargue la app nueva pero se quede
// sin la hoja de estilos (pantalla blanca sin diseno) por un asset que
// todavia no propago en GitHub Pages o que quedo mal guardado en cache:
// si el JS cargo, el diseno cargo con el.
if (!document.getElementById('oyechat-styles')) {
  const style = document.createElement('style')
  style.id = 'oyechat-styles'
  style.textContent = styles
  document.head.appendChild(style)
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
