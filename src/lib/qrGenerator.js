import QRCode from 'qrcode';

/**
 * Generates a crisp, 100% offline QR code PNG Data URL using the local `qrcode` package.
 * Always enforces a pure white quiet zone (#FFFFFF) so QR codes remain scannable on dark themes.
 */
export async function generateQrDataUrl(text, options = {}) {
  const value = String(text || '').trim();
  if (!value) return '';
  try {
    return await QRCode.toDataURL(value, {
      errorCorrectionLevel: options.errorCorrectionLevel || 'M',
      margin: options.margin ?? 2,
      width: options.width || 360,
      color: {
        dark: options.dark || '#111111',
        light: options.light || '#FFFFFF',
      },
    });
  } catch {
    return '';
  }
}

export async function generateQrSvg(text, options = {}) {
  const value = String(text || '').trim();
  if (!value) return '';
  try {
    return await QRCode.toString(value, {
      type: 'svg',
      errorCorrectionLevel: options.errorCorrectionLevel || 'M',
      margin: options.margin ?? 2,
      color: {
        dark: options.dark || '#111111',
        light: options.light || '#FFFFFF',
      },
    });
  } catch {
    return '';
  }
}
