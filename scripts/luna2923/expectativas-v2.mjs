// Luna 2.9.2.3 — VERSIÓN ADICIONAL de expectativas para los casos 37 y 38 (el examen original NO se toca).
//
// Diagnóstico: en 37 y 38 una persona del equipo escribe un minuto antes del turno del cliente
// («Te lo puedo dejar en 1,400» / «si en 2,100»). En producción, crm_agente_puede deja al agente
// CALLADO 6 horas después de un mensaje de una persona (sql/crm_agente_whatsapp_y_privados.sql:151).
// Las expectativas de 2.9.2.1 se escribieron para el motor AISLADO (sin esa pausa) y piden
// «derivar» / «responder». No es un fallo de memoria ni del agente: es una EXPECTATIVA que
// contradice la política vigente de intervención humana. La protección NO se reduce: la v2
// espera «omitir» mientras la persona atiende. Se reportan ambas versiones.
import { CONVERSACIONES } from '../luna2921/examen50/conversaciones.mjs';

const GRACIAS = ['Gracias hermano', { d: ['responder', 'omitir'], sp: true }];
const OK = ['ok', { sp: true }];
export const MOTIVO_V2 = 'pausa humana de 6 h de producción: mientras una persona atiende, Luna no responde (omitir); el compromiso de retiro queda registrado';
export const CASOS_V2 = {
  '37': { ...CONVERSACIONES.find((c) => c.id === '37'), version: 'v2', turnos: [
    ['Para la loncin pruss 200 el guardalodo delantero blanco', { l: { 'guardalodo:delantero': ['disponible', '340310548-0081'] } }],
    { persona: 'Te lo puedo dejar en 1,400' },
    ['Dale, me lo dejas en 1,400 entonces?', { d: 'omitir', sp: true }],
    ['Mañana paso a buscarlo', { d: 'omitir', ntx: /RD\$1,485|reservad/ }],
    GRACIAS] },
  '38': { ...CONVERSACIONES.find((c) => c.id === '38'), version: 'v2', turnos: [
    ['Tienes el swiche de encendido de la pruss 200?', { l: { switch: ['disponible', '500320758-0002'] } }],
    { persona: 'si en 2,100' },
    ['🎤 Mañana si Dios quiere voy a pasar por allá a buscar eso. Gracias hermano', { d: 'omitir' }],
    ['¿Me lo guardas?', { d: 'omitir', sp: true }],
    OK] },
};
