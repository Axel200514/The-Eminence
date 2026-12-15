import { ensureHtml2Canvas, ensureJsPdf } from './script-loader.js?v=2.2.0';

export async function exportElementToPdf({
    element,
    filename,
    onclone,
    avoidBreakSelector = '',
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

    let measuredHeight = 0;
    const rawAvoidBlocks = [];

    const wrappedOnClone = (clonedDoc) => {
        clonedDoc.documentElement.classList.add('pdf-export-root');
        clonedDoc.body.classList.add('pdf-export-root');
        if (typeof onclone === 'function') {
            onclone(clonedDoc);
        }

        if (avoidBreakSelector && element.id) {
            const clonedTarget = clonedDoc.getElementById(element.id);
            if (clonedTarget) {
                const targetRect = clonedTarget.getBoundingClientRect();
                measuredHeight = targetRect.height;
                if (measuredHeight > 0) {
                    clonedTarget.querySelectorAll(avoidBreakSelector).forEach((node) => {
                        const rect = node.getBoundingClientRect();
                        if (rect.height <= 0) return;
                        rawAvoidBlocks.push({
                            top: Math.max(0, rect.top - targetRect.top),
                            bottom: Math.max(0, rect.bottom - targetRect.top)
                        });
                    });
                }
            }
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

    const scaleRatioY = measuredHeight > 0 ? (canvas.height / measuredHeight) : scale;
    const avoidBlocks = rawAvoidBlocks
        .map((block) => ({
            top: Math.max(0, Math.floor(block.top * scaleRatioY) - 2),
            bottom: Math.min(canvas.height, Math.ceil(block.bottom * scaleRatioY) + 2)
        }))
        .sort((a, b) => a.top - b.top);

    const doc = new JsPDF('p', 'pt', 'a4');
    let offsetY = 0;
    let pageIndex = 0;

    while (offsetY < canvas.height) {
        if (pageIndex > 0) doc.addPage('a4', 'p');
        doc.setFillColor(...fillRgb);
        doc.rect(0, 0, pageWidth, pageHeight, 'F');

        let nextEndY = Math.min(offsetY + sliceHeightPx, canvas.height);

        if (nextEndY < canvas.height && avoidBlocks.length > 0) {
            const minSliceHeight = Math.floor(sliceHeightPx * 0.45);
            let adjustedEndY = nextEndY;

            for (let i = 0; i < avoidBlocks.length; i++) {
                const block = avoidBlocks[i];
                if (block.top > offsetY && block.top < adjustedEndY && block.bottom > adjustedEndY) {
                    if ((block.top - offsetY) >= minSliceHeight) {
                        adjustedEndY = Math.min(adjustedEndY, block.top);
                    }
                }
            }

            if (adjustedEndY > offsetY) {
                nextEndY = adjustedEndY;
            }
        }

        const currentSliceHeightPx = Math.max(1, nextEndY - offsetY);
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

        offsetY = nextEndY;
        pageIndex++;
    }

    doc.save(filename);
}
