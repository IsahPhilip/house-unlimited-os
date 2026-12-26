import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';

const mimeFormats = new Map([
  ['image/jpeg', 'jpeg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

export async function encodeAvatar(input: unknown, contentType?: string) {
  const format = mimeFormats.get(contentType?.split(';')[0].trim() ?? '');
  if (
    !format ||
    !Buffer.isBuffer(input) ||
    input.length === 0 ||
    input.length > 2_097_152
  ) {
    throw new BadRequestException(
      'Choose a JPEG, PNG or WebP image up to 2 MB',
    );
  }
  try {
    const image = sharp(input, {
      limitInputPixels: 16_000_000,
      failOn: 'error',
    });
    const metadata = await image.metadata();
    if (metadata.format !== format || (metadata.pages ?? 1) > 1)
      throw new Error('Unsupported image');
    // Re-encode raster pixels without EXIF, account metadata, or arbitrary input bytes.
    return await image
      .rotate()
      .resize(384, 384, { fit: 'cover' })
      .webp({ quality: 86 })
      .toBuffer();
  } catch {
    throw new BadRequestException(
      'This image could not be read. Choose a still JPEG, PNG or WebP image',
    );
  }
}
