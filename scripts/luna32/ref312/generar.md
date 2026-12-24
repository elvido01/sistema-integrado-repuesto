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
