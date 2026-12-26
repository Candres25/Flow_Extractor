# Publicar Flow Extractor en GitHub

## Archivos del repositorio

Sube el contenido del ZIP de código fuente, no el ZIP portátil. La raíz debe contener `README.md`, `LICENSE`, `package.json`, `bun.lock`, los archivos de configuración y las carpetas `src`, `reference`, `public`, `electron`, `scripts`, `docs` y `.github`.

No subas `node_modules`, `dist`, `release`, cachés, archivos `.env`, credenciales, modelos reales `.wtg.sqlite`, archivos de resultados de usuarios ni ejecutables. Los dos modelos de `src/test/fixtures` son sintéticos y sí se incluyen para ejecutar las pruebas.

## Publicación inicial

1. Crea un repositorio llamado `flow-extractor` en GitHub. Elige **Public** si quieres hacerlo accesible a todos.
2. No generes otro README ni otra licencia: este proyecto ya incluye ambos.
3. Descomprime el código fuente y sube su contenido, incluidas las carpetas ocultas `.github` y los archivos de configuración. GitHub Desktop permite hacerlo sin comandos.
4. Usa la descripción: «Extractores locales de curvas, patrones y controles WaterGEMS para Windows. CAQJ. GPL v3».
5. En **Actions**, comprueba que pasa «Comprobaciones».
6. En **Releases**, crea una versión con etiqueta `v0.1.0`, título `Flow Extractor V0.1` y adjunta el ZIP portátil. GitHub ofrece también el código fuente de esa etiqueta.

## Distribución bajo GPL v3

Mantén el texto completo de la licencia y los avisos de autoría. Al distribuir el ejecutable, proporciona también el código fuente correspondiente a esa misma versión y las instrucciones de compilación. El enlace al código de la etiqueta de la Release debe ser accesible para quienes reciben el binario. No basta con entregar únicamente el ejecutable.

Los avisos de Electron y Chromium no se deben borrar. El script de empaquetado añade la licencia propia y las licencias disponibles de las dependencias instaladas a la carpeta portátil. Antes de una publicación, revisa esos avisos y verifica que tienes derechos para licenciar todas las aportaciones propias, incluidos los programas Python aportados al proyecto.

## Comprobaciones previas

- Ejecuta las pruebas y la compilación.
- Prueba abrir un modelo y exportar en un equipo Windows x64, también sin conexión.
- Revisa que no se incluyan modelos reales ni datos privados.
- Conserva el contenido completo de la carpeta portátil al comprimirla.

El material está preparado para subirlo; no crea un repositorio remoto ni publica una Release automáticamente.
