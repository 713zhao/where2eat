import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNativeApp, SITE_URL } from '../api/backend';
import appQr from '../assets/app-qr.png'; // QR code for SITE_URL
import { placeName, type Translations } from '../i18n';
import type { Restaurant } from '../types';
import { SLICE_COLORS } from './colors';
import { googleMapsUrl } from './mapsLink';

const WIDTH = 1080;
const HEIGHT = 1350;
const FONT = "system-ui, -apple-system, 'PingFang SC', sans-serif";

export function shareMessage(r: Restaurant, t: Translations): string {
  return `${t.shareText(placeName(r, t))}\n${googleMapsUrl(r)}\n\n${t.shareInvite}\n${SITE_URL}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('QR image failed to load'));
    img.src = src;
  });
}

/** Splits text into lines that fit; Chinese can break between any two characters. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const parts = text.match(/[\u3000-\u9fff\uff00-\uffef]|[^\s\u3000-\u9fff\uff00-\uffef]+\s*/g) ?? [text];
  const lines: string[] = [];
  let line = '';
  for (const part of parts) {
    if (line && ctx.measureText((line + part).trimEnd()).width > maxWidth) {
      lines.push(line.trimEnd());
      line = part;
    } else {
      line += part;
    }
  }
  lines.push(line.trimEnd());
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines) shown[maxLines - 1] += '…';
  return shown.map((l) => {
    let s = l;
    while (s.length > 2 && ctx.measureText(s).width > maxWidth) s = `${s.replace(/…$/, '').slice(0, -1)}…`;
    return s;
  });
}

function drawWheel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  const slice = (Math.PI * 2) / 8;
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.arc(x, y, r * 1.08, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = SLICE_COLORS[(i * 2) % SLICE_COLORS.length];
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r, i * slice - Math.PI / 2 - slice / 2, (i + 1) * slice - Math.PI / 2 - slice / 2);
    ctx.fill();
  }
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.2, y - r * 1.25);
  ctx.lineTo(x + r * 0.2, y - r * 1.25);
  ctx.lineTo(x, y - r * 0.75);
  ctx.fill();
}

/** Draws the picture people send: the chosen place, plus a QR code that opens NomSpin. */
export async function createShareCard(r: Restaurant, t: Translations): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  bg.addColorStop(0, '#fff7ed');
  bg.addColorStop(1, '#fdba74');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  drawWheel(ctx, WIDTH / 2, 290, 180);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#c2410c';
  ctx.font = `700 52px ${FONT}`;
  ctx.fillText(t.shareCardKicker, WIDTH / 2, 590);

  ctx.fillStyle = '#1f2937';
  ctx.font = `800 92px ${FONT}`;
  const nameLines = wrap(ctx, placeName(r, t), WIDTH - 140, r.address ? 2 : 3);
  let y = nameLines.length === 1 ? 735 : 700;
  for (const line of nameLines) {
    ctx.fillText(line, WIDTH / 2, y);
    y += 100;
  }
  if (r.address) {
    ctx.fillStyle = '#4b5563';
    ctx.font = `500 38px ${FONT}`;
    for (const line of wrap(ctx, r.address, WIDTH - 180, 2)) {
      ctx.fillText(line, WIDTH / 2, y - 25);
      y += 48;
    }
  }
  if (r.googlePlaceId) {
    ctx.fillStyle = '#6b7280';
    ctx.font = `400 26px ${FONT}`;
    ctx.fillText('Google Maps', WIDTH / 2, 975);
  }

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(60, 1005, WIDTH - 120, 285, 36);
  ctx.fill();
  ctx.drawImage(await loadImage(appQr), 95, 1035, 225, 225);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1f2937';
  ctx.font = `800 62px ${FONT}`;
  ctx.fillText('NomSpin', 365, 1105);
  ctx.fillStyle = '#4b5563';
  ctx.font = `500 34px ${FONT}`;
  let ty = 1165;
  for (const line of wrap(ctx, t.shareCardInvite, 600, 2)) {
    ctx.fillText(line, 365, ty);
    ty += 46;
  }

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the picture'))), 'image/png'),
  );
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Closing the share sheet without choosing an app rejects; that isn't an error.
const isCancel = (err: unknown) => err instanceof Error && (err.name === 'AbortError' || /cancel/i.test(err.message));

/** Shares only the picture: some apps (WeChat among them) refuse a picture mixed with text. */
export async function sharePicture(blob: Blob): Promise<void> {
  try {
    if (isNativeApp) {
      const { uri } = await Filesystem.writeFile({
        path: 'nomspin.png',
        data: await toBase64(blob),
        directory: Directory.Cache,
      });
      await Share.share({ files: [uri] });
      return;
    }
    const file = new File([blob], 'nomspin.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (err) {
    if (!isCancel(err)) throw err;
  }
}

/** Resolves to true when the message was copied because this browser has no share sheet. */
export async function shareText(message: string): Promise<boolean> {
  try {
    if (isNativeApp) await Share.share({ text: message });
    else if (navigator.share) await navigator.share({ text: message });
    else {
      await navigator.clipboard.writeText(message);
      return true;
    }
  } catch (err) {
    if (!isCancel(err)) throw err;
  }
  return false;
}
