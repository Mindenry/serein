export interface ValidatedUpload {
  extension: 'png' | 'jpg' | 'webp' | 'pdf';
  mime: string;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Validates a payment slip by inspecting magic bytes rather than trusting the
 * client-provided MIME type or filename. Accepted: PNG, JPEG, WebP, PDF.
 */
export function validateSlipBuffer(buffer: Buffer): ValidatedUpload | null {
  if (!buffer || buffer.length < 12) return null;
  if (PNG.every((byte, index) => buffer[index] === byte)) return { extension: 'png', mime: 'image/png' };
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { extension: 'jpg', mime: 'image/jpeg' };
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { extension: 'webp', mime: 'image/webp' };
  }
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') return { extension: 'pdf', mime: 'application/pdf' };
  return null;
}
