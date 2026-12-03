-- =====================================================================
-- MOTORES DEL SUR · FACTURA 029017 · PAGARÉ 5/6 VUELVE A FEBRERO (03/12/2026)
-- =====================================================================
-- El generador de cuotas (CompraFooter addMonthsISO con setMonth) pasó
-- "29/10/2026 + 4 meses" a 29/02/2027, que no existe → 01/03/2027. Resultado en
-- "Pago comprometido por mes": febrero US$7,196 y marzo US$17,122, cuando son
-- US$12,159 y US$12,159. Los pagarés de MdS vencen los 29 (confirmado por el
-- dueño); febrero 2027 no tiene 29 → 28/02/2027 (último día, como Postgres).
-- Solo la fila PENDIENTE de MotoPréstamos (766fe3d6); la de Caminero ya está
-- PAGADA (traspasada el 17/10) y no se toca. Monto y pagos no cambian.
-- Se revisaron TODAS las cuotas pendientes de todas las empresas: es la única
-- que cayó del 29-31 al 1-3 del mes siguiente.
-- Aplicado 03/12/2026 15:45. Volver a correrlo no hace nada (ya está en 28/02).
-- =====================================================================

DO $$
DECLARE n int;
BEGIN
  IF EXISTS (SELECT 1 FROM public.compras
              WHERE tenant_id = '766fe3d6-6885-4f2b-b2cc-1a91db696fb4'
                AND numero = 'CAM-OC-0014-05'
                AND (fecha + dias_credito) = '2027-02-28'::date) THEN
    RAISE NOTICE 'CAM-OC-0014-05 ya vence el 28/02/2027: nada que hacer';
    RETURN;
  END IF;

  UPDATE public.compras
     SET dias_credito = ('2027-02-28'::date - fecha), updated_at = now()
   WHERE tenant_id = '766fe3d6-6885-4f2b-b2cc-1a91db696fb4'
     AND numero = 'CAM-OC-0014-05'
     AND estado = 'PENDIENTE'
     AND (fecha + dias_credito) = '2027-03-01'::date;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Se esperaba mover 1 pagaré y se movieron %: revisar a mano', n;
  END IF;
END $$;

SELECT numero, fecha, dias_credito, (fecha + dias_credito) AS vence, pendiente_usd
  FROM public.compras
 WHERE tenant_id = '766fe3d6-6885-4f2b-b2cc-1a91db696fb4' AND numero = 'CAM-OC-0014-05';

SELECT public.registrar_migracion('cxp_mds_029017_pagare5_febrero.sql');
