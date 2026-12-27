import { CoverPalette } from '../../shared/types';

export interface CoverTheme {
  id: CoverPalette;
  label: string;
  bgTop: string;
  bgBottom: string;
  accent: string;
  text: string;
  subtext: string;
  frame: string;
}

export const COVER_THEMES: CoverTheme[] = [
  {
    id: 'indigo',
    label: 'Ai (Indigo)',
    bgTop: '#1d2d44',
    bgBottom: '#0f1a2a',
    accent: '#d9a441',
    text: '#f5f1e8',
    subtext: '#c7d2df',
    frame: 'rgba(217, 164, 65, 0.48)',
  },
  {
    id: 'vermilion',
    label: 'Shu (Vermilion)',
    bgTop: '#8e2d24',
    bgBottom: '#4e1612',
    accent: '#f0c987',
    text: '#faf5ec',
    subtext: '#e8cfc8',
    frame: 'rgba(240, 201, 135, 0.45)',
  },
  {
    id: 'matcha',
    label: 'Matcha',
    bgTop: '#2f4b3c',
    bgBottom: '#1a2d23',
    accent: '#d8c28a',
    text: '#f4f2ea',
    subtext: '#c5d6cb',
    frame: 'rgba(216, 194, 138, 0.45)',
  },
  {
    id: 'sumi',
    label: 'Sumi (Ink)',
    bgTop: '#262523',
    bgBottom: '#141312',
    accent: '#c8553d',
    text: '#f5f2eb',
    subtext: '#beb8ad',
    frame: 'rgba(245, 242, 235, 0.28)',
  },
  {
    id: 'plum',
    label: 'Ume (Plum)',
    bgTop: '#4a2540',
    bgBottom: '#281223',
    accent: '#e2b788',
    text: '#faf3f7',
    subtext: '#dcc2d4',
    frame: 'rgba(226, 183, 136, 0.45)',
  },
  {
    id: 'ochre',
    label: 'Washi (Paper)',
    bgTop: '#e8dcc8',
    bgBottom: '#d4c1a0',
    accent: '#8c3b2b',
    text: '#231f1b',
    subtext: '#574d42',
    frame: 'rgba(140, 59, 43, 0.4)',
  },
];

export function getCoverTheme(palette: CoverPalette): CoverTheme {
  return COVER_THEMES.find((t) => t.id === palette) || COVER_THEMES[0];
}

/**
 * Renders a high-resolution 800x1200 JPEG book cover on an HTML5 canvas.
 * Producing a true JPEG ensures crisp rendering on Kobo e-ink home and sleep screens.
 */
export function renderCoverCanvasDataUrl(params: {
  title: string;
  author: string;
  seriesCode: string;
  palette: CoverPalette;
}): string {
  const { title, author, seriesCode, palette } = params;
  const theme = getCoverTheme(palette);

  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, 240, 1200);
  grad.addColorStop(0, theme.bgTop);
  grad.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 800, 1200);

  // Subtle paper grain dots
  ctx.fillStyle = palette === 'ochre' ? 'rgba(35,31,27,0.03)' : 'rgba(255,255,255,0.025)';
  for (let i = 0; i < 650; i++) {
    const x = (i * 197) % 800;
    const y = (i * 353) % 1200;
    ctx.fillRect(x, y, 2, 2);
  }

  // Outer & inner decorative bookbinding frames
  ctx.strokeStyle = theme.frame;
  ctx.lineWidth = 2;
  ctx.strokeRect(46, 46, 708, 1108);
  ctx.lineWidth = 1;
  ctx.strokeRect(60, 60, 680, 1080);

  // Top accent rule & kicker
  ctx.fillStyle = theme.accent;
  ctx.font = '600 18px Inter, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SYOSETU EDITION', 400, 132);

  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(290, 156);
  ctx.lineTo(510, 156);
  ctx.stroke();

  // Wrap title nicely into centered literary lines
  const chars = Array.from(title.trim());
  const charsPerLine = chars.length > 26 ? 12 : 10;
  const lines: string[] = [];
  for (let i = 0; i < chars.length && lines.length < 5; i += charsPerLine) {
    lines.push(chars.slice(i, i + charsPerLine).join(''));
  }
  if (chars.length > charsPerLine * 5 && lines.length === 5) {
    lines[4] = lines[4].slice(0, -1) + '…';
  }

  const fontSize = lines.length >= 4 ? 48 : lines.length === 3 ? 54 : 60;
  const lineHeight = Math.round(fontSize * 1.48);
  const startY = 470 - Math.round(((lines.length - 1) * lineHeight) / 2);

  ctx.fillStyle = theme.text;
  ctx.font = `600 ${fontSize}px "Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif`;
  lines.forEach((line, idx) => {
    ctx.fillText(line, 400, startY + idx * lineHeight);
  });

  // Lower divider & author
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(340, 865);
  ctx.lineTo(460, 865);
  ctx.stroke();

  ctx.fillStyle = theme.subtext;
  ctx.font = '500 30px "Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif';
  ctx.fillText(author, 400, 935);

  // Series code footer
  ctx.globalAlpha = 0.65;
  ctx.font = '500 18px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(seriesCode.toUpperCase(), 400, 1085);
  ctx.globalAlpha = 1;

  return canvas.toDataURL('image/jpeg', 0.92);
}
