import { jsPDF } from 'jspdf';
import {
  FlipchartPage,
  INFINITE_PAGE_ID,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
} from '../types/whiteboard';
import {
  computeElementsBoundingBox,
  preloadElementsImages,
  renderBoardCanvas,
} from './canvasRenderer';

function renderPageToDataURL(page: FlipchartPage, scale = 2, footerLabel?: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = VIRTUAL_WIDTH * scale;
  canvas.height = VIRTUAL_HEIGHT * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.scale(scale, scale);
  renderBoardCanvas(ctx, page.background, page.elements);

  if (footerLabel) {
    ctx.save();
    ctx.font = '500 14px "DM Sans", system-ui, sans-serif';
    ctx.fillStyle =
      page.background === 'chalkboard' ? 'rgba(248, 250, 252, 0.55)' : 'rgba(15, 23, 42, 0.45)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(footerLabel, VIRTUAL_WIDTH - 24, VIRTUAL_HEIGHT - 16);
    ctx.restore();
  }

  return canvas.toDataURL('image/png', 1.0);
}

function renderInfinitePageToDataURL(
  page: FlipchartPage
): { dataUrl: string; width: number; height: number } {
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  const contentBounds = computeElementsBoundingBox(page.elements, measureCtx);

  const pad = 72;
  const minX = contentBounds ? contentBounds.x - pad : 0;
  const minY = contentBounds ? contentBounds.y - pad : 0;
  const worldW = Math.max(VIRTUAL_WIDTH, contentBounds ? contentBounds.width + pad * 2 : VIRTUAL_WIDTH);
  const worldH = Math.max(VIRTUAL_HEIGHT, contentBounds ? contentBounds.height + pad * 2 : VIRTUAL_HEIGHT);

  // Keep output sharp yet memory-safe (max 3840px on longest side)
  const maxDim = 3840;
  const scale = Math.min(2, maxDim / Math.max(worldW, worldH));
  const outW = Math.max(640, Math.round(worldW * scale));
  const outH = Math.max(360, Math.round(worldH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: '', width: worldW, height: worldH };

  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, -minX * scale, -minY * scale);
  renderBoardCanvas(ctx, page.background, page.elements, {
    infiniteWorldRect: {
      minX,
      minY,
      maxX: minX + worldW,
      maxY: minY + worldH,
    },
  });
  ctx.restore();

  return { dataUrl: canvas.toDataURL('image/png', 1.0), width: worldW, height: worldH };
}

function triggerDownload(url: string, filename: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function safeFileSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'flipcast'
  );
}

export async function exportPageAsPNG(page: FlipchartPage, roomCode: string) {
  await preloadElementsImages(page.elements);
  const isInfinite = page.pageId === INFINITE_PAGE_ID;
  const dataUrl = isInfinite
    ? renderInfinitePageToDataURL(page).dataUrl
    : renderPageToDataURL(page, 2);
  if (!dataUrl) return;
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(dataUrl, `${safeFileSlug(roomCode)}-${safeFileSlug(page.name)}-${stamp}.png`);
}

export async function exportAllPagesAsPDF(
  pages: FlipchartPage[],
  roomTitle: string,
  roomCode: string
) {
  if (pages.length === 0) return;

  await Promise.all(pages.map((p) => preloadElementsImages(p.elements)));

  // Dedicated single-page PDF when exporting Infinite Canvas directly
  if (pages.length === 1 && pages[0].pageId === INFINITE_PAGE_ID) {
    const { dataUrl, width, height } = renderInfinitePageToDataURL(pages[0]);
    if (!dataUrl) return;
    const orientation = width >= height ? 'landscape' : 'portrait';
    const pdf = new jsPDF({
      orientation,
      unit: 'px',
      format: [width, height],
      hotfixes: ['px_scaling'],
    });
    pdf.addImage(dataUrl, 'PNG', 0, 0, width, height, undefined, 'FAST');
    const stamp = new Date().toISOString().slice(0, 10);
    pdf.save(`${safeFileSlug(roomTitle || roomCode)}-kanvas-bebas-${stamp}.pdf`);
    return;
  }

  const flipchartOnly = pages.filter((p) => p.pageId !== INFINITE_PAGE_ID);
  const targetPages = flipchartOnly.length > 0 ? flipchartOnly : pages;

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'px',
    format: [VIRTUAL_WIDTH, VIRTUAL_HEIGHT],
    hotfixes: ['px_scaling'],
  });

  targetPages.forEach((page, index) => {
    if (index > 0) {
      pdf.addPage([VIRTUAL_WIDTH, VIRTUAL_HEIGHT], 'landscape');
    }
    const footer = `${page.name}  ·  Halaman ${index + 1} / ${targetPages.length}`;
    const imgData = renderPageToDataURL(page, 1.5, footer);
    if (imgData) {
      pdf.addImage(imgData, 'PNG', 0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT, undefined, 'FAST');
    }
  });

  const stamp = new Date().toISOString().slice(0, 10);
  pdf.save(`${safeFileSlug(roomTitle || roomCode)}-flipcast-${stamp}.pdf`);
}
