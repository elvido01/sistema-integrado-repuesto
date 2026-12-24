# Motor de referencia 3.1.2 (versión A de los exámenes 3.2)

`motor312.mjs` es el motor publicado en 3.1.2 (commit `a079988857c7dc01128a43ddaca70c183701b00b`) empaquetado con esbuild,
sin ningún cambio, para que el laboratorio corra A (3.1.2), B (3.2 sin conocimiento) y C (3.2 con conocimiento de
simulación) con el mismo inventario, el mismo GPT-6 Luna y los mismos casos.

Regenerar (debe dar la misma huella `HUELLA_REF312`):

```bash
git worktree add /tmp/wt312 a07998885
# entrada: exporta orquestarTurno, estadoInicial2922, indiceConocimiento, huellaConocimiento, VERSION_* desde el worktree
node scripts/luna32/ref312/regenerar.mjs /tmp/wt312
```

## Cómo se usó en 3.2 (actualizado al cerrar la etapa)

- **Examen C, columna A (3.1.2):** NO se volvió a pagar. Se toma la corrida REAL con GPT-6 Luna de 3.1.2 sobre las mismas
  100 conversaciones (laboratorio EX-0113, paquete 7bffb78a178b). Las columnas B (3.2 sin conocimiento, examen100) y C (3.2 con
  conocimiento simulado, conocimiento100) sí se corrieron en 3.2.
- **Exámenes deterministas (B 200 y técnico 112):** cada versión se corre con `--motor=<worktree>/supabase/functions/_shared`
  (3.1.1 = 224a8af9d, 3.1.2 = a07998885, 3.1.2-B = 77bfaa152). Este paquete queda como referencia reproducible del motor 3.1.2.
- **Huella:** `regenerar.mjs` reconstruye el paquete desde el worktree, pero la huella byte a byte NO coincide con la congelada
  (a83b3da4…): el paquete original se armó con otras opciones de esbuild que no quedaron registradas. No se presenta como
  idéntico: la referencia válida para comparar 3.1.2 es el worktree a07998885 (`--motor`), que es el código publicado.
