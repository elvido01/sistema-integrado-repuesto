import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Wallet, ArrowDownToLine, FileCheck } from 'lucide-react';
import CuentaBancariaSelect from '@/components/bancos/CuentaBancariaSelect';
import { abonoDeFactura, formasParaGuardar, salidaParaLaCuenta } from '@/lib/saleDeLaCuenta';

const FORMAS_PAGO = [
  { value: 'Efectivo', label: 'Efectivo de caja', icon: Wallet, requiereRef: false },
  { value: 'Transferencia', label: 'Transferencia', icon: ArrowDownToLine, requiereRef: true },
  { value: 'Cheque', label: 'Cheque', icon: FileCheck, requiereRef: true },
];

const formatCurrency = (val) =>
  new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP' }).format(val || 0);

const PaySupplierCommitmentModal = ({ isOpen, onClose, commitment, onConfirm }) => {
  const [formaPago, setFormaPago] = useState('Efectivo');
  const [referencia, setReferencia] = useState('');
  const [monto, setMonto] = useState('');
  const [cuentaId, setCuentaId] = useState(null);
  const [cuentaSel, setCuentaSel] = useState(null);
  const [tasa, setTasa] = useState(''); // RD$ por US$ de hoy (facturas en dólares)
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && commitment) {
      setFormaPago('Efectivo');
      setReferencia('');
      setMonto((commitment.monto_pendiente || 0).toFixed(2));
      setCuentaId(null);
      setCuentaSel(null);
      setTasa(commitment.tasa_hoy ? String(commitment.tasa_hoy) : '');
      setSubmitting(false);
    }
  }, [isOpen, commitment]);

  if (!commitment) return null;

  const formaSelected = FORMAS_PAGO.find(f => f.value === formaPago);
  const referenciaRequerida = formaSelected?.requiereRef && !referencia.trim();
  const montoNum = parseFloat(monto) || 0;
  // (30/11/2026) Factura en dólares: se ve la tasa, se puede cambiar, y se
  // rebajan dólares. Antes el panel solo bajaba pesos.
  const esUSD = commitment.moneda === 'USD' && Number(commitment.pendiente_usd) > 0;
  const tasaNum = parseFloat(tasa) || 0;
  const pendiente = esUSD
    ? Math.round(Number(commitment.pendiente_usd) * tasaNum * 100) / 100
    : (commitment.monto_pendiente || 0);
  const abono = abonoDeFactura(commitment, montoNum, tasaNum);
  const faltaTasa = esUSD && !(tasaNum > 0);
  const cambiarTasa = (v) => {
    setTasa(v);
    // Si se iba a pagar completa, sigue completa a la tasa nueva.
    if (Math.abs(montoNum - pendiente) < 0.02) {
      setMonto((Number(commitment.pendiente_usd) * (parseFloat(v) || 0)).toFixed(2));
    }
  };
  const esEfectivo = formaPago === 'Efectivo';
  const salida = salidaParaLaCuenta([{ forma: formaPago, monto: abono.monto }], cuentaSel, tasaNum);
  const montoInvalido = montoNum <= 0 || montoNum > pendiente + 0.01 || !(abono.monto > 0);

  const handleConfirm = async () => {
    if (referenciaRequerida || montoInvalido || faltaTasa || salida.faltaTasa) return;
    setSubmitting(true);
    try {
      await onConfirm({
        forma_pago: formasParaGuardar([{ forma: formaPago }], cuentaSel)[0].forma,
        referencia_pago: referencia.trim() || null,
        monto_abonado: Math.min(montoNum, pendiente),
        tasa: esUSD ? tasaNum : null,
        cuenta_bancaria_id: salida.monto > 0 ? cuentaId : null,
        monto_cuenta: salida.monto, // ya en la moneda de la cuenta
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="text-morla-blue font-bold uppercase tracking-wide">
            Pagar a Suplidor
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="bg-slate-50 border border-slate-200 rounded p-3">
            <p className="text-[10px] uppercase font-bold text-slate-400">Suplidor</p>
            <p className="font-bold text-slate-800 uppercase">{commitment.suplidor_nombre || 'N/A'}</p>
            <div className="flex justify-between items-center mt-1">
              <span className="text-xs text-slate-500">Factura: {commitment.numero || commitment.referencia || '---'}</span>
              <span className="text-2xl font-extrabold text-red-600">{formatCurrency(pendiente)}</span>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Monto a abonar
            </Label>
            <Input
              type="number"
              step="0.01"
              max={pendiente}
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              className="text-right font-mono"
            />
            {esUSD && (
              <div className="flex items-center justify-between gap-2 rounded border border-emerald-300 bg-emerald-50 px-3 py-2">
                <Label htmlFor="tasa-pago-supl" className="text-xs font-bold text-emerald-900">Tasa del día</Label>
                <Input id="tasa-pago-supl" type="number" step="0.01" value={tasa} onChange={(e) => cambiarTasa(e.target.value)} className="h-8 w-24 text-right font-mono bg-white" />
                <span className="text-xs text-emerald-900 text-right">
                  {faltaTasa ? 'Escribe la tasa de hoy' : <>Se abonan <b>US$ {Number(abono.usd || 0).toFixed(2)}</b> de {Number(commitment.pendiente_usd).toFixed(2)} = {formatCurrency(abono.monto)}</>}
                </span>
              </div>
            )}
            {montoInvalido && !faltaTasa && (
              <p className="text-[11px] text-red-500">
                El monto debe ser mayor a 0 y no exceder el pendiente.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Forma de pago
            </Label>
            <Select value={formaPago} onValueChange={(v) => { setFormaPago(v); if (v === 'Efectivo') { setCuentaId(null); setCuentaSel(null); } }}>
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FORMAS_PAGO.map(f => (
                  <SelectItem key={f.value} value={f.value}>
                    <span className="flex items-center gap-2">
                      <f.icon className="w-4 h-4" />
                      {f.label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {formaSelected?.requiereRef && (
            <>
              <div className="space-y-2">
                <Label htmlFor="referencia-pago-supl" className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  {formaPago === 'Cheque' ? 'No. de cheque' : 'No. de transferencia / referencia'}
                </Label>
                <Input
                  id="referencia-pago-supl"
                  autoFocus
                  value={referencia}
                  onChange={(e) => setReferencia(e.target.value)}
                  placeholder={formaPago === 'Cheque' ? 'Ej: 0123456' : 'Ej: TRX20260427-0001'}
                />
              </div>
            </>
          )}
          {(formaSelected?.requiereRef || (esUSD && esEfectivo)) && (
            <CuentaBancariaSelect value={cuentaId} onChange={setCuentaId} onSelect={setCuentaSel}
              moneda={esUSD ? undefined : 'DOP'} contexto="pago_suplidor" opcionCaja={esEfectivo}
              label={esEfectivo ? 'De dónde sale el efectivo' : 'Sale de la cuenta'} />
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={submitting || referenciaRequerida || montoInvalido || faltaTasa || salida.faltaTasa}
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {submitting ? 'Procesando...' : 'Confirmar pago'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default PaySupplierCommitmentModal;
