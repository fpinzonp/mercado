/**
 * Reduce la foto a JPEG con lado mayor `ladoMax` (respeta la orientación de la cámara).
 * 800 px basta para guardarla; para leer la letra pequeña de un tag hace falta más (LADO_LECTURA).
 */
export const LADO_LECTURA = 1600;
export const CALIDAD_LECTURA = 0.88;
export async function reducirImagen(file, ladoMax = 800, calidad = 0.8) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const escala = Math.min(1, ladoMax / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * escala);
  const h = Math.round(bitmap.height * escala);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo procesar la foto'))), 'image/jpeg', calidad),
  );
}
