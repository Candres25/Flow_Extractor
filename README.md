# Flow Extractor V0.1

**CAQJ · General Public License v3.0.**

Aplicación en español para extraer **curvas, patrones y controles** de modelos WaterGEMS y exportarlos a EPANET 2.2, CSV y JSON. La pantalla inicial muestra los tres extractores y el resumen del modelo montado.

El archivo se lee por bloques en modo de solo lectura, en este equipo. No se envía a un servidor. La versión portátil para Windows funciona sin Internet y no requiere Python.

## Uso en Windows

1. Descarga el ZIP portátil desde **Releases** del repositorio una vez publicado.
2. Descomprime todo el ZIP en una carpeta; no abras el ejecutable dentro del ZIP.
3. Ejecuta `Flow Extractor V0.1.exe` y monta el archivo `.wtg.sqlite` de tu modelo.
4. Revisa los extractores y exporta sus resultados.

El paquete no está firmado: Windows puede mostrar una advertencia de editor desconocido. Comprueba la procedencia antes de ejecutarlo.

## Desarrollo

Requisitos: Bun 1.3 o posterior. Python 3 solo es necesario para regenerar los ejemplos de prueba.

```sh
bun install --frozen-lockfile
bun run dev
bun run test --maxWorkers=2
bun run build
```

Usa la dirección local que indica Vite. Para producir el portátil Windows x64:

```sh
bun run package:windows
```

El paquete se genera en `release/Flow Extractor V0.1-win32-x64/`. Requiere Internet durante la preparación para descargar Electron y el empaquetador; el usuario final no lo necesita. Comprime esa carpeta completa para distribuirla.

## Estructura

```text
src/components/         Interfaz y estado del modelo
src/routes/             Inicio, curvas, patrones y controles
src/engine/             Motor local y lector SQLite en Web Worker
src/test/               Pruebas y modelos sintéticos
reference/python/       Programas de referencia y generador de ejemplos
public/                 Icono y archivos públicos
electron/              Ventana y servidor local de escritorio
scripts/                Empaquetado del portátil
docs/                  Arquitectura y publicación en GitHub
.github/                Comprobaciones y plantillas de incidencias
LICENSE                 Texto completo GPL v3
THIRD_PARTY_NOTICES.md   Dependencias y avisos de terceros
```

## Compatibilidad de exportaciones

Las pruebas contrastan las salidas con los programas Python de referencia. Los JSON se comparan por contenido: la escritura de números decimales puede diferir. `RESUMEN_CURVAS.csv` corrige las columnas de tipo y tabla intercambiadas en el original. Los modelos incluidos en las pruebas son sintéticos; no se distribuyen modelos reales de usuarios.

## Código abierto

Copyright (C) 2026 CAQJ. El código propio se distribuye bajo **GNU General Public License versión 3 exclusivamente** (`GPL-3.0-only`), sin garantía. Consulta [LICENSE](LICENSE). Las dependencias y sus avisos conservan sus respectivas licencias; consulta [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

- [Preparar y publicar en GitHub](docs/GITHUB.md)
- [Arquitectura](docs/ARCHITECTURE.md)
- [Contribuir](CONTRIBUTING.md)
- [Seguridad](SECURITY.md)
- [Historial de versiones](CHANGELOG.md)

WaterGEMS y EPANET son nombres de productos de terceros. Este proyecto no declara afiliación con sus titulares.
