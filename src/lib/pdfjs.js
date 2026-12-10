// Eén plek waar pdfjs geladen wordt, zodat de bibliotheek en zijn worker altijd
// bij elkaar horen. De e2e-test `e2e/pdf.spec.js` laadt precies deze module en
// faalt als de PDF niet getekend wordt.
//
// Bewust de legacy-build (met polyfills): de gewone build gebruikt JS die
// alleen de allernieuwste browsers kennen (o.a. Map.getOrInsertComputed,
// Chrome 145+), waardoor de PDF op een iets oudere browser niet getekend wordt.
// De worker in /public is de bijbehorende legacy-worker; postinstall
// (package.json) kopieert hem uit node_modules. pdfjs weigert een worker van
// een andere versie, dus die twee mogen nooit uit elkaar lopen.
export async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
  return pdfjs
}
