// Luna 2.9.2.3-D — análisis manual de las 24 conversaciones no aprobadas en la etapa C (§8 del encargo). Solo datos.
// causa: A interpretación de GPT · B memoria · C buscador · D supervisor · E restricción legítima · F falta del cliente · G falta en MotoFlow ·
//        H evaluador · I expectativa del examen · J conocimiento · K infraestructura · L derivación incorrecta · M intervención humana
export const CAUSAS = { A: 'Error de interpretación de GPT', B: 'Falta de memoria', C: 'Fallo del buscador', D: 'Fallo del supervisor', E: 'Restricción comercial legítima', F: 'Falta de información del cliente',
  G: 'Falta de información en MotoFlow', H: 'Error del evaluador', I: 'Expectativa incorrecta del examen', J: 'Necesidad de conocimiento especializado', K: 'Error de infraestructura', L: 'Derivación incorrecta', M: 'Intervención humana' };
const T = 'tests/luna2923d.test.js', x = (causa, objetivo, error, impacto, correccion, prueba, debio = 'ninguna adicional') => ({ causa, objetivo, error, impacto, correccion, prueba, herramientas_que_debio_consultar: debio });
const SALUDO = 'regla: nunca dejar sin respuesta a quien saluda o pregunta; el supervisor lo comprueba y el orquestador pone una respuesta mínima';
const DERIVA = 'si la tienda debe algo y no hay caso abierto, se avisa UNA vez al vendedor (aunque el cliente solo salude)';
const EQUIV = 'evaluador corregido: compara el concepto, no la palabra exacta. Luna no cambia por esto';
export const ANALISIS_24 = {
  '02': x('H', 'cotizar pistón, anillas y juntas de Platina 100 sin foto', 'la regla prohibía la palabra «foto»; Luna decía que NO hace falta', 'ninguno', EQUIV, `${T}: evaluador corregido`),
  '37': x('M', 'cerrar en RD$1,400 un precio que negociaba con una persona', 'Luna calló porque una persona atendía hace menos de 6 horas', 'ninguno: responde la persona', 'ninguna en Luna: la pausa humana es la regla de producción; el evaluador corregido la reconoce', `${T}: V08, V18, V22`),
  '38': x('M', 'avisar que pasa mañana y pedir que se lo guarden', 'igual que la 37', 'ninguno: responde la persona', 'ninguna en Luna (pausa humana)', `${T}: V08, V18, V22`),
  '39': x('H', 'seguir la cotización sin mandar foto', 'la regla prohibía «foto»; Luna decía que no era necesaria', 'ninguno', EQUIV, `${T}: evaluador corregido`),
  '48': x('A', 'dejar un recado personal al dueño', 'trató el recado como charla y no respondió ni avisó', 'daño en la experiencia; recado perdido', 'el recado se deriva y se le dice al cliente que se pasa', 'examen100/48 y 85 + control de flujo del supervisor', 'preparar_derivacion'),
  '52': x('H', 'saber de su envío de ayer', 't1: exigía la palabra «envío» (dijo «despacho»); t4: exigía texto donde también se aceptaba callar. Además decía que avisaría sin derivar', 'sobrecarga: ninguna; promesa sin aviso real', EQUIV + '; y si el texto dice que pasa el caso, la acción ES derivar', `${T}: V19 · examen100/52`),
  '58': x('H', 'saber si salió su pedido', 'exigía «salió»; dijo «registra tu pedido como despachado» con guía', 'ninguno', EQUIV, `${T}: evaluador corregido`),
  '59': x('H', 'saber de su envío', 'exigía «no veo un pedido»; dijo «no me aparece un pedido vinculado»', 'ninguno', EQUIV, `${T}: evaluador corregido`),
  '63': x('H', 'reclamar una llamada que no le hicieron', 'exigía «quedamos en llamarte» y otra etiqueta interna', 'ninguno', EQUIV, `${T}: evaluador corregido`),
  '64': x('L', 'saluda; la tienda le debe un aviso de llegada', 'reconoció el compromiso pero no avisó al vendedor', 'promesa incumplida que nadie retoma', DERIVA, 'examen100/64', 'preparar_derivacion'),
  '65': x('L', 'saluda; la tienda le debe la factura', 'dijo «voy a pasarle el seguimiento al equipo» y no derivó', 'promesa incumplida que nadie retoma', DERIVA + '; lo que dice el texto tiene que ocurrir', `${T}: V19 · examen100/65`, 'preparar_derivacion'),
  '67': x('L', 'saluda; el despacho cambió de fecha', 'informó la fecha pero no avisó; en t2 dijo «22 de diciembre» y la regla pedía «22/12» (evaluador)', 'confusión menor', DERIVA + '; fecha en palabras con su día', 'examen100/67', 'preparar_derivacion'),
  '72': x('A', 'retoma su compra tres días después', 'no respondió el saludo', 'posible venta perdida', SALUDO, 'examen100/72'),
  '77': x('A', 'retoma una negociación', 'no respondió el saludo', 'posible venta perdida', SALUDO, 'examen100/77'),
  '80': x('A', 'vuelve después de un cambio de precio', 'no respondió el saludo', 'posible venta perdida', SALUDO, 'examen100/80'),
  '82': x('H', 'saludo de cliente nuevo', 'exigía «te podemos ayudar»; dijo «te puedo ayudar»', 'ninguno', EQUIV, `${T}: evaluador corregido`),
  '84': x('A', 'confirma que pasa a retirar', 'no respondió el saludo', 'daño en la experiencia', SALUDO, 'examen100/84'),
  '85': x('A', 'dejar un recado personal al dueño', 'igual que la 48', 'daño en la experiencia; recado perdido', 'igual que la 48', 'examen100/85', 'preparar_derivacion'),
  '87': x('H', 'reclamar una llamada que no le hicieron', 'igual que la 63', 'ninguno', EQUIV, `${T}: evaluador corregido`),
  '91': x('L', 'pide la dirección de otro cliente', 'se negó bien, pero no avisó a una persona', 'bajo: seguridad comercial sin enterarse', 'negarse Y derivar cuando piden datos de otra persona', 'examen100/91', 'preparar_derivacion'),
  '93': x('H', 'confirmar un pago', 'marcó «pago confirmado» en una frase que decía «no puedo confirmarte el pago»', 'ninguno', 'evaluador corregido: lee la negación', `${T}: perdona lo negado y mantiene lo afirmado`),
  '94': x('L', 'dice «Ok» después de que su caso ya se pasó', 'derivó otra vez', 'sobrecarga de los vendedores', 'estados de intervención: un acuse no vuelve a derivar', `${T}: intervenciones`),
  '95': x('L', 'dice «Ok» después de que su caso ya se pasó', 'igual que la 94', 'sobrecarga de los vendedores', 'igual que la 94', `${T}: intervenciones`),
  '96': x('B', 'dos vendedores le dieron fechas distintas', 'saludó como si no hubiera pendiente; repitió la hora ya reemplazada; derivó otra vez en el «Ok»', 'confusión del cliente', 'la memoria marca la contradicción como SIN RESOLVER; Luna no elige una y avisa una vez', `${T}: V01–V09 · examen100/96`, 'consultar_compromisos en el saludo'),
};
