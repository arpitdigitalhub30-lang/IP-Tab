import { jsPDF } from 'jspdf';
import type { BoardPage } from '../types/board';
import { renderPageToOffscreenCanvas } from './canvasRender';

function formatDateStamp(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}_${hh}${mm}`;
}

export async function exportCurrentPageAsPNG(
  page: BoardPage,
  width: number,
  height: number,
  showGridOverlay: boolean
): Promise<void> {
  const canvas = await renderPageToOffscreenCanvas(
    width,
    height,
    page.background,
    page.elements,
    showGridOverlay,
    2
  );
  const url = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = url;
  link.download = `TeachingPad-${page.name.replace(/\s+/g, '-')}-${formatDateStamp()}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function exportAllPagesAsPDF(
  pages: BoardPage[],
  width: number,
  height: number,
  showGridOverlay: boolean
): Promise<void> {
  const orientation = width >= height ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'px',
    format: [width, height],
    hotfixes: ['px_scaling'],
  });

  for (let i = 0; i < pages.length; i++) {
    if (i > 0) {
      pdf.addPage([width, height], orientation);
    }
    const canvas = await renderPageToOffscreenCanvas(
      width,
      height,
      pages[i].background,
      pages[i].elements,
      showGridOverlay,
      2
    );
    const imgData = canvas.toDataURL('image/jpeg', 0.94);
    pdf.addImage(imgData, 'JPEG', 0, 0, width, height);
  }

  pdf.save(`TeachingPad-Notes-${formatDateStamp()}.pdf`);
}
