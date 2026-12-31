# Arquitectura

La interfaz usa React, TypeScript, TanStack Start y Tailwind CSS. El mismo código se ejecuta en la vista web y en la ventana Electron.

El archivo del modelo permanece local. `src/engine/worker.ts` ejecuta los extractores fuera del hilo de la interfaz; `src/engine/sqlite.ts` ofrece una VFS SQLite de solo lectura con lectura por bloques y caché acotada. No se carga el archivo completo en memoria ni se envía a un servicio externo.

`src/engine/derived.ts` añade lo propio de la aplicación sobre esos resultados: nodos de cliente, válvulas de presión como controles y el bloque `[CONTROLS]` con ID de elemento. `CONTROLES_EPANET_2.2.txt` es el único archivo que difiere a propósito del programa Python; el port original sigue en `controls.ts` y se comprueba en las pruebas de paridad.

`reference/python/` conserva las implementaciones aportadas como referencia. `src/test/parity.test.ts` compara las exportaciones y `src/test/session.test.ts` comprueba la sesión y el ZIP. Para regenerar los modelos sintéticos:

```sh
python3 reference/python/make_fixtures.py
bun run test --maxWorkers=2
```

Electron sirve la compilación desde `127.0.0.1`, con aislamiento de contexto y sin integración Node en la ventana. El puerto conserva la identidad original de almacenamiento, aunque cambie el nombre visible. Las fuentes y SQLite WASM se empaquetan localmente.

No se requiere base de datos remota, claves de servicios ni cuentas de usuario. Los modelos reales para pruebas deben permanecer fuera del repositorio. Las variables opcionales `WG_REAL_DB` y `WG_REAL_EXPECTED` permiten verificar un modelo local frente a sus salidas de referencia.
