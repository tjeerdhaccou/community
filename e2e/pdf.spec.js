import { test, expect } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";

// Bewaakt de tekenpagina: kan de browser een PDF echt tekenen met de pdfjs die
// we meeleveren? In november 2026 liep `pdfjs-dist` na een pakketupdate uit de
// pas met `public/pdf.worker.min.mjs`; de build slaagde gewoon, maar leden
// konden wekenlang geen document openen. Deze test laadt dezelfde module als
// `src/views/Tekenen.jsx` (`src/lib/pdfjs.js`) en dezelfde worker uit /public,
// en faalt als er geen pagina op het canvas komt. Geen login nodig.
//
// Draait alleen tegen de dev-server: daar is de bronmodule direct op te vragen.

const TEGEN_DEV_SERVER = !process.env.E2E_BASE_URL;

async function maakTestPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText("Testovereenkomst", { x: 60, y: 760, size: 28, font });
  page.drawText("Ondergetekende verklaart akkoord te gaan.", { x: 60, y: 720, size: 14, font });
  page.drawRectangle({ x: 60, y: 600, width: 200, height: 60 });
  return Array.from(await doc.save());
}

// Tekent pagina 1 op een canvas en telt de pixels die niet wit zijn.
async function tekenEerstePagina(page, bytes) {
  return page.evaluate(async (bytes) => {
    const { loadPdfjs } = await import("/src/lib/pdfjs.js");
    const pdfjs = await loadPdfjs();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
    const pg = await doc.getPage(1);
    const viewport = pg.getViewport({ scale: 1 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    await pg.render({ canvasContext: ctx, viewport }).promise;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let inkt = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0 && (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200)) inkt++;
    }
    return { paginas: doc.numPages, inkt, versie: pdfjs.version };
  }, bytes);
}

test.describe("PDF op de tekenpagina", () => {
  test.skip(!TEGEN_DEV_SERVER, "draait alleen tegen de lokale dev-server");

  test("pdfjs en de worker tekenen een pagina", async ({ page }) => {
    await page.goto("/login");
    const uitkomst = await tekenEerstePagina(page, await maakTestPdf());
    expect(uitkomst.paginas).toBe(1);
    expect(uitkomst.inkt, "er staat niets op het canvas").toBeGreaterThan(500);
  });

  test("ook in een browser zonder de nieuwste JavaScript", async ({ page }) => {
    // Boots een iets oudere browser na: deze functies kwamen pas in 2026 in
    // Chrome. De legacy-build van pdfjs hoort ze zelf aan te vullen.
    await page.addInitScript(() => {
      for (const proto of [Map.prototype, WeakMap.prototype]) {
        delete proto.getOrInsertComputed;
        delete proto.getOrInsert;
      }
      delete Math.sumPrecise;
    });
    await page.goto("/login");
    const uitkomst = await tekenEerstePagina(page, await maakTestPdf());
    expect(uitkomst.inkt, "er staat niets op het canvas").toBeGreaterThan(500);
  });
});
