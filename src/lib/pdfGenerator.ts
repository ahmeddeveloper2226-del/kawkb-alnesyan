import { PDFDocument } from 'pdf-lib';
import { DEFAULT_CHAPTERS, NOVEL_META } from './novelContent';

const PAGE_W = 1060;
const PAGE_H = 1500;

async function ensureFontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('700 44px "Amiri"'),
        document.fonts.load('400 28px "Amiri"'),
        document.fonts.load('500 22px "IBM Plex Sans Arabic"'),
      ]),
      new Promise((resolve) => window.setTimeout(resolve, 1600)),
    ]);
    await document.fonts.ready;
  } catch {
    // proceed with available fallback fonts
  }
}

function wrapRtlLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawPaperBase(ctx: CanvasRenderingContext2D): void {
  const grad = ctx.createLinearGradient(0, 0, PAGE_W, PAGE_H);
  grad.addColorStop(0, '#F7F2E8');
  grad.addColorStop(0.55, '#F4EEE2');
  grad.addColorStop(1, '#EDE4D3');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // Subtle archival fiber border frame
  ctx.strokeStyle = 'rgba(84, 68, 52, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(58, 58, PAGE_W - 116, PAGE_H - 116);

  ctx.strokeStyle = 'rgba(84, 68, 52, 0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(68, 68, PAGE_W - 136, PAGE_H - 136);
}

function drawHeaderFooter(
  ctx: CanvasRenderingContext2D,
  runningTitle: string,
  pageNum: number
): void {
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7A6C5C';
  ctx.font = '500 18px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(runningTitle, PAGE_W / 2, 108);

  ctx.strokeStyle = 'rgba(122, 108, 92, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(180, 128);
  ctx.lineTo(PAGE_W - 180, 128);
  ctx.stroke();

  // Bottom orbital divider + page numeral
  ctx.beginPath();
  ctx.moveTo(390, PAGE_H - 118);
  ctx.lineTo(PAGE_W - 390, PAGE_H - 118);
  ctx.stroke();

  ctx.fillStyle = '#E85D2A';
  ctx.beginPath();
  ctx.arc(PAGE_W / 2, PAGE_H - 118, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#5E5144';
  ctx.font = '600 20px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(`— ${pageNum} —`, PAGE_W / 2, PAGE_H - 86);
  ctx.restore();
}

function drawOrbitalEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(110, 92, 74, 0.32)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.rotate(-0.28);
  ctx.strokeStyle = '#E85D2A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 2.1, r * 0.42, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#2A221C';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F4EEE2';
  ctx.beginPath();
  ctx.arc(r * 0.2, -r * 0.12, r * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function renderTitlePageCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d')!;
  drawPaperBase(ctx);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';

  // Top subtle kicker
  ctx.fillStyle = '#7D6D5C';
  ctx.font = '500 24px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('نسخة معاينة رقمية', PAGE_W / 2, 230);

  drawOrbitalEmblem(ctx, PAGE_W / 2, 430, 56);

  ctx.fillStyle = '#5C4E3F';
  ctx.font = '400 32px "Amiri", Georgia, serif';
  ctx.fillText(NOVEL_META.kicker, PAGE_W / 2, 600);

  ctx.fillStyle = '#1B1612';
  ctx.font = '700 92px "Amiri", Georgia, serif';
  ctx.fillText(NOVEL_META.title, PAGE_W / 2, 710);

  // Burnt-orange divider line
  ctx.strokeStyle = '#E85D2A';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(PAGE_W / 2 - 120, 768);
  ctx.lineTo(PAGE_W / 2 + 120, 768);
  ctx.stroke();

  ctx.fillStyle = '#382E26';
  ctx.font = '700 36px "Amiri", Georgia, serif';
  ctx.fillText(`بقلم: ${NOVEL_META.author}`, PAGE_W / 2, 845);

  ctx.fillStyle = '#5B4E42';
  ctx.font = '400 28px "Amiri", Georgia, serif';
  const lines = wrapRtlLines(ctx, `«${NOVEL_META.tagline}»`, 680);
  lines.forEach((line, idx) => {
    ctx.fillText(line, PAGE_W / 2, 1020 + idx * 52);
  });

  ctx.fillStyle = '#7E7060';
  ctx.font = '500 20px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('اقرأ كل فصل وشارك انطباعك لفتح الفصل التالي', PAGE_W / 2, 1290);
  ctx.fillText('ORORA 7 · الأرشيف الأول', PAGE_W / 2, 1335);

  return canvas;
}

function renderChapterPageCanvas(
  chapterOrder: number,
  chapterTitle: string,
  chapterSubtitle: string,
  epigraph: string | undefined,
  paragraphs: string[],
  isOpeningPage: boolean,
  pageNum: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d')!;
  drawPaperBase(ctx);

  drawHeaderFooter(ctx, `${NOVEL_META.title} · ${chapterTitle}`, pageNum);

  ctx.direction = 'rtl';
  let y = 210;

  if (isOpeningPage) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#E85D2A';
    ctx.font = '600 22px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(`الفصل ${chapterOrder}`, PAGE_W / 2, y);
    y += 66;

    ctx.fillStyle = '#1B1612';
    ctx.font = '700 58px "Amiri", Georgia, serif';
    const titleLines = wrapRtlLines(ctx, chapterTitle, 780);
    titleLines.forEach((line) => {
      ctx.fillText(line, PAGE_W / 2, y);
      y += 74;
    });

    ctx.fillStyle = '#6E5F50';
    ctx.font = '500 22px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(chapterSubtitle, PAGE_W / 2, y + 6);
    y += 56;

    if (epigraph) {
      ctx.strokeStyle = 'rgba(110, 95, 80, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(260, y);
      ctx.lineTo(PAGE_W - 260, y);
      ctx.stroke();
      y += 44;

      ctx.fillStyle = '#4B3E33';
      ctx.font = 'italic 400 27px "Amiri", Georgia, serif';
      const epiLines = wrapRtlLines(ctx, epigraph, 700);
      epiLines.forEach((line) => {
        ctx.fillText(line, PAGE_W / 2, y);
        y += 46;
      });
      y += 14;

      ctx.beginPath();
      ctx.moveTo(260, y);
      ctx.lineTo(PAGE_W - 260, y);
      ctx.stroke();
      y += 64;
    } else {
      y += 32;
    }
  } else {
    y = 220;
  }

  // Body prose in refined classical Amiri serif
  ctx.textAlign = 'right';
  const marginX = 128;
  const maxWidth = PAGE_W - marginX * 2;
  ctx.fillStyle = '#221C17';
  ctx.font = '400 32px "Amiri", Georgia, serif';

  for (const para of paragraphs) {
    const lines = wrapRtlLines(ctx, para, maxWidth);
    for (let i = 0; i < lines.length; i++) {
      // Subtle first-line paragraph indent on RTL right side
      const x = i === 0 ? PAGE_W - marginX - 30 : PAGE_W - marginX;
      ctx.fillText(lines[i], x, y);
      y += 60;
    }
    y += 28;
  }

  return canvas;
}

function renderClosingPageCanvas(pageNum: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d')!;
  drawPaperBase(ctx);

  drawHeaderFooter(ctx, `${NOVEL_META.title} · خاتمة المعاينة`, pageNum);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';

  drawOrbitalEmblem(ctx, PAGE_W / 2, 340, 42);

  ctx.fillStyle = '#1B1612';
  ctx.font = '700 48px "Amiri", Georgia, serif';
  ctx.fillText('هل سيكون النسيان خلاصًا؟', PAGE_W / 2, 510);

  const blurb = [
    'في عالم يتجاوز حدود الخيال، يجد يحيى نفسه أمام فرصة استثنائية: السفر إلى كوكب غامض يُعرف باسم «كوكب النسيان»، حيث يمكن للإنسان أن يتخلص من ذكرياته ويبدأ من جديد.',
    'لكن الرحلة إلى هذا الكوكب ليست مجرد مغامرة فضائية، بل مواجهة مع المجهول، وأسئلة عن الذاكرة والحياة والهوية.',
    'يمكنك الآن رفع ملف PDF الكامل للرواية من زر «رفع PDF» أعلى الصفحة، لتقرأ النسخة الكاملة داخل نفس الكتاب ثلاثي الأبعاد.',
  ];

  let y = 630;
  ctx.fillStyle = '#2F261F';
  ctx.font = '400 31px "Amiri", Georgia, serif';
  blurb.forEach((p) => {
    const lines = wrapRtlLines(ctx, p, 740);
    lines.forEach((line) => {
      ctx.fillText(line, PAGE_W / 2, y);
      y += 58;
    });
    y += 30;
  });

  ctx.fillStyle = '#E85D2A';
  ctx.font = '600 24px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(`رواية ${NOVEL_META.title} — ${NOVEL_META.author}`, PAGE_W / 2, 1180);

  ctx.fillStyle = '#756657';
  ctx.font = '500 20px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('شكرًا لمشاركتك آراءك وتقييماتك عبر فصول القصة', PAGE_W / 2, 1235);

  return canvas;
}

let cachedPreviewBytes: Uint8Array | null = null;
let cachedPreviewPromise: Promise<Uint8Array> | null = null;

function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.88): Uint8Array {
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1];
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Generates a real downloadable Arabic PDF (10 crisp pages) with perfect RTL shaping
 * so both the built-in pdf.js reader and PDF downloads display authentic Arabic typography.
 */
export async function generateBuiltInPreviewPdf(): Promise<Uint8Array> {
  if (cachedPreviewBytes) return cachedPreviewBytes.slice();
  if (cachedPreviewPromise) {
    const res = await cachedPreviewPromise;
    return res.slice();
  }

  cachedPreviewPromise = (async () => {
    await ensureFontsReady();
    const pdfDoc = await PDFDocument.create();
    pdfDoc.setTitle('كوكب النسيان — معاينة');
    pdfDoc.setAuthor(NOVEL_META.author);
    pdfDoc.setSubject(NOVEL_META.tagline);

    const canvases: HTMLCanvasElement[] = [];

    // Page 1: Title page
    canvases.push(renderTitlePageCanvas());

    // Pages 2..9: 4 Chapters (2 pages per chapter)
    let pageCounter = 2;
    for (const ch of DEFAULT_CHAPTERS) {
      const paras = ch.paragraphs ?? [];
      const splitIndex = Math.ceil(paras.length / 2);
      const firstHalf = paras.slice(0, splitIndex);
      const secondHalf = paras.slice(splitIndex);

      canvases.push(
        renderChapterPageCanvas(
          ch.order,
          ch.title,
          ch.subtitle,
          ch.epigraph,
          firstHalf,
          true,
          pageCounter++
        )
      );
      canvases.push(
        renderChapterPageCanvas(
          ch.order,
          ch.title,
          ch.subtitle,
          undefined,
          secondHalf.length ? secondHalf : ['يتواصل السكون فوق الحفر الرمادية...'],
          false,
          pageCounter++
        )
      );
    }

    // Page 10: Closing page
    canvases.push(renderClosingPageCanvas(pageCounter));

    // Standard A5 book point dimensions (420 x 595 pt)
    const ptW = 420;
    const ptH = 594.3;

    for (const c of canvases) {
      const jpgBytes = canvasToJpegBytes(c, 0.88);
      const img = await pdfDoc.embedJpg(jpgBytes);
      const page = pdfDoc.addPage([ptW, ptH]);
      page.drawImage(img, { x: 0, y: 0, width: ptW, height: ptH });
    }

    const bytes = await pdfDoc.save();
    cachedPreviewBytes = bytes;
    return bytes;
  })();

  const result = await cachedPreviewPromise;
  return result.slice();
}
