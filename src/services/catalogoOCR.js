import { createWorker } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import modelo from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';

export async function crearLector() {
  const langPath = new URL('.', new URL(modelo, location.href)).href;
  let timer;
  const inicio = createWorker('eng', 1, {
    workerPath, corePath: corePath + '#.js', langPath, cacheMethod: 'none', errorHandler: () => {},
  });
  const limite = new Promise((_, reject) => {
    timer = setTimeout(() => {
      inicio.then(w => w.terminate()).catch(() => {});
      reject(new Error('El lector tardó demasiado en iniciar'));
    }, 45000);
  });
  const worker = await Promise.race([inicio, limite]).finally(() => clearTimeout(timer));
  return {
    cerrar: () => worker.terminate(),
    async leer(file) {
      const imagen = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      const escala = Math.min(1, 2200 / Math.max(imagen.width, imagen.height));
      canvas.width = Math.round(imagen.width * escala);
      canvas.height = Math.round(imagen.height * escala);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(imagen, 0, 0, canvas.width, canvas.height);
      imagen.close();
      const resultado = await worker.recognize(canvas, { tessedit_pageseg_mode: '11' });
      return resultado.data.text;
    },
  };
}
