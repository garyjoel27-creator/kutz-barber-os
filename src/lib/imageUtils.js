/**
 * src/lib/imageUtils.js
 * Utilidades de imagen para KUTZ // BARBER OS:
 * 1. Compresión ligera de fotos y avatares (Canvas JPEG)
 * 2. Resolución unificada de retrato del cliente (getClientPortrait)
 * 3. Generador real en HTML5 Canvas de tarjeta 9:16 Antes/Después descargable en PNG
 */

export const compressImage = (file, maxWidth = 1000, maxHeight = 1000, quality = 0.76) => {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      return reject(new Error('El archivo no es una imagen válida'));
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Error al leer el archivo de imagen'));

    reader.onload = (readerEvent) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Error al decodificar la imagen'));

      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else if (height > maxHeight) {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        const compressedBase64 = canvas.toDataURL('image/jpeg', quality);
        resolve(compressedBase64);
      };

      img.src = readerEvent.target.result;
    };

    reader.readAsDataURL(file);
  });
};

/**
 * Comprime retratos de ficha (480x480 máx, ~25-45 KB) para máxima fluidez offline/cloud
 */
export const compressAvatar = (file) => compressImage(file, 480, 480, 0.78);

/**
 * Resolución unificada de la foto de ficha (EMR) de cualquier cliente:
 * Prioridad: client.avatar -> client.photo -> última foto "Después" -> última foto "Antes" -> ''
 */
export function getClientPortrait(client) {
  if (!client || typeof client !== 'object') return '';
  if (typeof client.avatar === 'string' && client.avatar.trim()) {
    return client.avatar.trim();
  }
  if (typeof client.photo === 'string' && client.photo.trim()) {
    return client.photo.trim();
  }
  const treatments = Array.isArray(client.treatments) ? client.treatments : [];
  for (const t of treatments) {
    const afterUrl = t?.photos?.after || t?.afterPhoto;
    if (typeof afterUrl === 'string' && afterUrl.trim()) {
      return afterUrl.trim();
    }
  }
  for (const t of treatments) {
    const beforeUrl = t?.photos?.before || t?.beforePhoto;
    if (typeof beforeUrl === 'string' && beforeUrl.trim()) {
      return beforeUrl.trim();
    }
  }
  return '';
}

function loadCanvasImage(src) {
  return new Promise((resolve) => {
    if (!src || typeof Image === 'undefined') return resolve(null);
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCoverImage(ctx, img, x, y, w, h) {
  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) break;
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

/**
 * Genera una tarjeta real PNG en alta resolución 9:16 (1080x1920) con Antes/Después y receta
 */
export async function generateBeforeAfterCardPng({
  beforeUrl = '',
  afterUrl = '',
  clientName = 'Cliente',
  serviceName = 'Corte & Fade',
  formula = '',
  shopName = 'KUTZ Barber Studio',
  barberName = '',
  instagramHandle = '',
  accentColor = '#10B981',
} = {}) {
  if (typeof document === 'undefined') {
    throw new Error('Canvas no disponible en este entorno');
  }

  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Fondo oscuro editorial limpio
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#0B0E13');
  bgGrad.addColorStop(0.5, '#111620');
  bgGrad.addColorStop(1, '#080A0E');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Halo superior sutil
  const glow = ctx.createRadialGradient(W / 2, 180, 40, W / 2, 180, 620);
  glow.addColorStop(0, `${accentColor}33`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 800);

  // Cabecera marca
  ctx.fillStyle = accentColor;
  ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('ANTES Y DESPUÉS · 9:16', 64, 96);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 46px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText(String(shopName || 'KUTZ Barber').slice(0, 32), 64, 156);

  if (instagramHandle) {
    const cleanIg = instagramHandle.startsWith('@') ? instagramHandle : `@${instagramHandle}`;
    ctx.fillStyle = '#9CA3AF';
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(cleanIg, 64, 200);
  }

  // Cargar imágenes Antes / Después
  const [beforeImg, afterImg] = await Promise.all([
    loadCanvasImage(beforeUrl),
    loadCanvasImage(afterUrl),
  ]);

  const cardX = 56;
  const cardW = W - 112;
  const hasBoth = Boolean(beforeImg && afterImg);

  if (hasBoth) {
    // Apilado limpio Antes (arriba) y Después (abajo)
    const boxH = 650;
    const beforeY = 240;
    const afterY = beforeY + boxH + 28;

    // Bloque ANTES
    ctx.save();
    drawRoundedRect(ctx, cardX, beforeY, cardW, boxH, 36);
    ctx.clip();
    drawCoverImage(ctx, beforeImg, cardX, beforeY, cardW, boxH);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, cardX, beforeY, cardW, boxH, 36);
    ctx.stroke();

    // Etiqueta ANTES
    ctx.fillStyle = 'rgba(10,12,15,0.82)';
    drawRoundedRect(ctx, cardX + 26, beforeY + 26, 170, 54, 16);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('ANTES', cardX + 64, beforeY + 62);

    // Bloque DESPUÉS
    ctx.save();
    drawRoundedRect(ctx, cardX, afterY, cardW, boxH, 36);
    ctx.clip();
    drawCoverImage(ctx, afterImg, cardX, afterY, cardW, boxH);
    ctx.restore();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 5;
    drawRoundedRect(ctx, cardX, afterY, cardW, boxH, 36);
    ctx.stroke();

    // Etiqueta DESPUÉS
    ctx.fillStyle = accentColor;
    drawRoundedRect(ctx, cardX + 26, afterY + 26, 204, 54, 16);
    ctx.fill();
    ctx.fillStyle = '#07090C';
    ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('DESPUÉS', cardX + 62, afterY + 62);
  } else {
    // Foto única grande (Después o Antes)
    const singleImg = afterImg || beforeImg;
    const boxY = 245;
    const boxH = 1320;
    ctx.save();
    drawRoundedRect(ctx, cardX, boxY, cardW, boxH, 40);
    ctx.clip();
    if (singleImg) {
      drawCoverImage(ctx, singleImg, cardX, boxY, cardW, boxH);
    } else {
      ctx.fillStyle = '#181E29';
      ctx.fillRect(cardX, boxY, cardW, boxH);
      ctx.fillStyle = '#9CA3AF';
      ctx.font = '700 36px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('Añade fotos del corte para exportar', cardX + 160, boxY + boxH / 2);
    }
    ctx.restore();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 5;
    drawRoundedRect(ctx, cardX, boxY, cardW, boxH, 40);
    ctx.stroke();

    ctx.fillStyle = accentColor;
    drawRoundedRect(ctx, cardX + 28, boxY + 28, 224, 56, 16);
    ctx.fill();
    ctx.fillStyle = '#07090C';
    ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(afterImg ? 'RESULTADO' : 'ANTES', cardX + 62, boxY + 65);
  }

  // Tarjeta inferior con servicio + receta + barbero
  const footerY = 1605;
  const footerH = 250;
  ctx.fillStyle = '#141923';
  drawRoundedRect(ctx, cardX, footerY, cardW, footerH, 32);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 40px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText(String(serviceName || 'Corte en sillón').slice(0, 38), cardX + 36, footerY + 68);

  if (formula) {
    ctx.fillStyle = '#34D399';
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
    const formulaLines = wrapTextLines(ctx, formula, cardW - 72, 2);
    formulaLines.forEach((line, idx) => {
      ctx.fillText(line, cardX + 36, footerY + 118 + idx * 38);
    });
  }

  ctx.fillStyle = '#9CA3AF';
  ctx.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
  const metaParts = [
    barberName ? `Barbero: ${barberName}` : '',
    clientName ? `Cliente: ${clientName}` : '',
  ].filter(Boolean);
  ctx.fillText(metaParts.join('  ·  ').slice(0, 62), cardX + 36, footerY + 216);

  const safeSlug =
    String(clientName || 'corte')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'corte';
  const filename = `antes-despues-${safeSlug}-9x16.png`;

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

  return { blob, dataUrl, filename };
}

/**
 * Descarga el PNG real o lo comparte como archivo nativo (nunca comparte window.location.href)
 */
export async function downloadOrShareBeforeAfterCard(params, preferShare = false) {
  const { blob, dataUrl, filename } = await generateBeforeAfterCardPng(params);

  if (preferShare && blob && typeof navigator !== 'undefined' && typeof File !== 'undefined') {
    try {
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        await navigator.share({
          title: `${params.shopName || 'Barbería'} · Antes y Después`,
          text: `${params.serviceName || 'Cambio de look'}${params.formula ? ` · ${params.formula}` : ''}`,
          files: [file],
        });
        return { shared: true, filename, dataUrl };
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { cancelled: true, filename, dataUrl };
      }
      // Fallback to direct PNG download
    }
  }

  const downloadUrl = blob ? URL.createObjectURL(blob) : dataUrl;
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (blob) {
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1500);
  }
  return { downloaded: true, filename, dataUrl };
}
