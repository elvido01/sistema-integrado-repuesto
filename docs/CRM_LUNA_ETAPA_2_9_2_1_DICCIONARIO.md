# Luna 2.9.2.1 — Diccionario y cobertura del vocabulario

Repuestos Morla · 18/12/2026 · Lectura del inventario real en solo lectura (`READ ONLY`).

## 1. Herramienta de descubrimiento

[scripts/luna2921/vocabulario.mjs](../scripts/luna2921/vocabulario.mjs):

```bash
node scripts/luna2921/vocabulario.mjs              # inventario REAL de Morla (solo lectura)
node scripts/luna2921/vocabulario.mjs --ficticio   # catálogo ficticio
```

1. Lee las descripciones de los productos activos.
2. Saca la **familia** de cada uno: la primera palabra, saltando kit, juego, jgo, set y de, y en singular.
3. Mide qué familias reconoce el motor (`conceptoDeDescripcion`).
4. Lista las familias frecuentes (8 productos o más) que no reconoce, ordenadas por cantidad.

Resultado: [vocabulario-real.json](evidencias/luna2921/vocabulario-real.json). La línea base, antes de ampliar el diccionario, está en [vocabulario-real-ANTES.json](evidencias/luna2921/vocabulario-real-ANTES.json).

## 2. Cobertura antes y después

| | Antes | Después |
|---|---:|---:|
| Conceptos de pieza | 63 | **127** |
| Entradas del diccionario dominicano | 42 | **55** |
| Productos activos leídos | 5,792 | 5,801 (el inventario creció 9 productos entre las dos lecturas) |
| Productos cuya pieza se reconoce | 2,873 (**49.6 %**) | 5,022 (**86.6 %**) |
| Familias frecuentes (≥8 productos) reconocidas | 54/130 (**41.5 %**) | 123/130 (**94.6 %**) |

**Meta de la sección 4** (90 % de las familias frecuentes): **cumplida**, con 94.6 %.

**Familias frecuentes nuevas que se reconocen (69).** Entre paréntesis, la cantidad de productos:

- catalina (171), tornillo (134), eje (111)
- «caja» de bola → rodamiento (107)
- retenedora → sello (79)
- tuerca (62), tapón (60), tubo (60)
- spring → resorte (56)
- amortiguador (52), puño (51), tambor (50), barra (48), rolo (42), selenio (40), casco (38), burro (34), aceite (34), correa (33), taza (33), cilindro (33), timón (32)
- mata perro (28), varilla (27), separador (27), brazo (27), campo (27), llave (26), ramal (25), cola (25), bocina (24), soporte (22)
- pateo → pedal de encendido (21)
- bendix (21), relay (20), candado (20), cigüeñal (20)
- tapita → tapón (19)
- cubierta (19), pesa (18), campana (18)
- coil → bobina (17)
- transmisión (17, más 13 escritas «transmicion»)
- cachimbo (17)
- swichert y swicht → switch (16 y 12)
- arandela (16), forro (16), piano (15), catre (15), medidor (15), taira (14), zócalo (14), chorizo (14), pico (13), copa (13), oreja (13)
- manifor → manifold (12)
- fusible (12)
- flash → flasher (10)
- peter (10), ribete (10), falda (9), visera (8), plato (8), cono (8), abanico (8), envolvente (8)

**Familias que siguen sin reconocerse (7).** Se dejaron así a propósito. Los motivos son una **hipótesis sin revisar con el dueño**:

| Familia | Productos | Motivo probable |
|---|---:|---|
| llavero | 14 | Accesorio, no repuesto. Se dejó fuera para no confundirlo con «llave» |
| conjunto | 13 | Palabra genérica: la pieza viene después y depende de cada producto |
| pianito | 10 | Sin confirmar a qué pieza se refiere en el catálogo |
| una | 10 | No es una pieza: descripciones que empiezan con «UNA…» |
| silicón | 9 | Insumo, no repuesto |
| casquillo | 8 | Sin confirmar si equivale a buje |
| media | 8 | Ambigua (media luna, media caña…) |

## 3. Términos pedidos en la sección 4

| Término | Se reconoce como | Tipo |
|---|---|---|
| millero | millero | directo (no confundir con el cable del millero) |
| tacómetro | **tacómetro**, concepto propio | **ambiguo: NO se aprobó como millero** |
| tablero | — | **ambiguo: se pregunta** |
| guarda lodo | guardalodo | directo |
| mica | mica | según contexto: solo la mica o el direccional completo |
| careta | careta | directo |
| foco | bombillo | directo |
| direccional | direccional | directo |
| aleta | aleta | directo |
| cloche | embrague | directo |
| pitón | pistón | **posible**: se anota y se confirma (puede ser un error del audio) |
| anilla | anilla | según contexto (motor): anillas del pistón |
| seyo | sello | **posible** |
| calibre | caliper | **posible**: también puede ser una medida |
| caliper | caliper | directo |
| swiche / suiche / swichert / swicht | switch | directo |
| manesilla | manesilla | se distingue de pedal (pie) y manecilla (mano) |
| resbalón | deslizador de cadena | **posible**: el catálogo no usa la palabra |
| caja de bola / balinera | rodamiento | directo |
| zapata | banda de freno | directo |
| banda de freno | banda | directo |
| estándar / standard / STD | **medida STD** | **es una medida, nunca una marca** |

## 4. Reglas que no se relajaron

- **Ninguna equivalencia dudosa se aprueba sola.** Las entradas con `ambiguo: true` (baja, pitón, calibre, seyo, anilla, millero, mica, foco, careta, palanca de freno, resbalón, tacómetro, tablero, selenio, campo, estándar) se anotan como «posible» en la traza y **no reemplazan el texto**. Las que pueden cambiar el producto (tablero, selenio, campo) se aclaran antes de dar un precio.
- **Palabras débiles**: llave, pico, cola, copa, barra, plato, cono, campo, campana, brazo, oreja, casco, correa, pesa, taza, piano, catre, chorizo, medidor, soporte, falda, separador y tapa. Solo cuentan como pieza si el mensaje tiene una señal comercial («tienes», «precio», «necesito», «y el…») o junto a otra pieza.
- Las aprobaciones por empresa siguen el circuito de 2.9.1/2.9.2: `luna29_proponer` → revisión de un administrador → `luna29_revisar`. Ese circuito **no está aplicado en producción**.

## 5. Límite

La cobertura mide si se reconoce **la familia** de la pieza a partir de la primera palabra de la descripción. No mide si el producto elegido es el correcto para la moto: eso lo miden el buscador, el supervisor y el examen.
