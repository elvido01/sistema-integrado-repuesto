-- 14/12/2026 Caminero Motors: la compra OC-0014 (factura 029017 de Motores
-- del Sur) se dividió en 6 pagarés el 06/10 (OC-0014-01..06). Las entradas de
-- la compra original COMPRA-OC-0014 quedaron en el kardex y se sumaron a las
-- de COMPRA-OC-0014-01: 18 motos con una unidad de más (10 ya vendidas
-- seguían con 1; 8 en almacén salían con 2). MotoPréstamos heredó lo mismo en
-- su saldo inicial del inventario compartido.
--
-- No se borra nada: un AJUSTE de -1 por moto en Caminero. El trigger
-- trg_inventario_espejo copia cada ajuste a la ficha gemela de MotoPréstamos.
-- Aprobado por el dueño el 14/12/2026.

INSERT INTO public.inventario_movimientos
  (producto_id, fecha, tipo, cantidad, costo_unitario, referencia_doc, tenant_id)
SELECT m.producto_id, now(), 'AJUSTE', -1, m.costo_unitario,
       'CORRECCION DOBLE ENTRADA OC-0014', m.tenant_id
  FROM public.inventario_movimientos m
 WHERE m.tenant_id = 'b39506c3-27dc-467d-830b-096731b83113'
   AND m.referencia_doc = 'COMPRA-OC-0014'
   AND m.cantidad = 1
   AND EXISTS (SELECT 1 FROM public.inventario_movimientos d
                WHERE d.producto_id = m.producto_id
                  AND d.referencia_doc = 'COMPRA-OC-0014-01')
   AND NOT EXISTS (SELECT 1 FROM public.inventario_movimientos y
                    WHERE y.producto_id = m.producto_id
                      AND y.referencia_doc = 'CORRECCION DOBLE ENTRADA OC-0014');

-- Verificación: existencia por moto en las dos empresas (debe ser 0 o 1).
SELECT p.codigo,
       CASE p.tenant_id WHEN 'b39506c3-27dc-467d-830b-096731b83113' THEN 'CAMINERO' ELSE 'MOTOPRESTAMOS' END AS empresa,
       SUM(m.cantidad) AS existencia
  FROM public.productos p
  JOIN public.inventario_movimientos m ON m.producto_id = p.id
 WHERE p.tenant_id IN ('b39506c3-27dc-467d-830b-096731b83113', '766fe3d6-6885-4f2b-b2cc-1a91db696fb4')
   AND p.codigo IN (SELECT p2.codigo FROM public.inventario_movimientos m2
                      JOIN public.productos p2 ON p2.id = m2.producto_id
                     WHERE m2.referencia_doc = 'COMPRA-OC-0014'
                       AND m2.tenant_id = 'b39506c3-27dc-467d-830b-096731b83113')
 GROUP BY 1, 2
 ORDER BY 1, 2;

SELECT public.registrar_migracion('correccion_doble_entrada_oc0014.sql');
