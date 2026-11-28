import { ensureHtml2Canvas, ensureJsPdf } from './script-loader.js?v=2.2.0';

export async function exportElementToPdf({
    element,
    filename,
    onclone,
    backgroundColor = '#14151f',
    fillRgb = [20, 21, 31],
    scale = 2,
    windowWidth = 1200
}) {
    if (!element) return;

    const [html2canvasFn, JsPDF] = await Promise.all([
        ensureHtml2Canvas(),
        ensureJsPdf()
    ]);

    if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
    }

    const wrappedOnClone = (clonedDoc) => {
        clonedDoc.documentElement.classList.add('pdf-export-root');
        clonedDoc.body.classList.add('pdf-export-root');
        if (typeof onclone === 'function') {
            onclone(clonedDoc);
        }
    };

    const canvas = await html2canvasFn(element, {
        scale,
        backgroundColor,
        useCORS: true,
        scrollX: 0,
        scrollY: 0,
        windowWidth,
        onclone: wrappedOnClone
    });

    if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
        throw new Error('No se pudo capturar el contenido para el PDF.');
    }

    const pageWidth = 595.28;
    const pageHeight = 841.89;
    const margin = 20;
    const contentWidth = pageWidth - (margin * 2);
    const contentHeightPerPage = pageHeight - (margin * 2);
    const pxPerPt = canvas.width / contentWidth;
    const sliceHeightPx = Math.floor(contentHeightPerPage * pxPerPt);

    if (!Number.isFinite(sliceHeightPx) || sliceHeightPx <= 0) {
        throw new Error('Dimensiones inválidas al paginar el PDF.');
    }

    const doc = new JsPDF('p', 'pt', 'a4');
    let offsetY = 0;
    let pageIndex = 0;

    while (offsetY < canvas.height) {
        if (pageIndex > 0) doc.addPage('a4', 'p');
        doc.setFillColor(...fillRgb);
        doc.rect(0, 0, pageWidth, pageHeight, 'F');

        const currentSliceHeightPx = Math.min(sliceHeightPx, canvas.height - offsetY);
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = currentSliceHeightPx;

        const ctx = pageCanvas.getContext('2d');
        ctx.drawImage(
            canvas,
            0,
            offsetY,
            canvas.width,
            currentSliceHeightPx,
            0,
            0,
            canvas.width,
            currentSliceHeightPx
        );

        const sliceImgData = pageCanvas.toDataURL('image/jpeg', 0.95);
        const renderHeightPt = currentSliceHeightPx / pxPerPt;
        doc.addImage(sliceImgData, 'JPEG', margin, margin, contentWidth, renderHeightPt, undefined, 'FAST');

        offsetY += currentSliceHeightPx;
        pageIndex++;
    }

    doc.save(filename);
}
