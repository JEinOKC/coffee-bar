// Drink photos (R1): the API hands out a short-lived presigned S3 PUT URL and the
// browser uploads straight to the photo bucket. CloudFront serves the bucket
// under /photos/, so a photo's key starts with "photos/".
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const PHOTO = {
  maxBytes: 5 * 1024 * 1024,
  expiresIn: 300,
  types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>,
  /** What a drink's photoKey must look like. */
  key: /^photos\/[A-Za-z0-9-]{1,40}\.(jpg|png|webp)$/,
};

export interface UploadRequest {
  key: string;
  contentType: string;
  /** Exact size in bytes; signed into the URL so S3 refuses any other size. */
  size: number;
  expiresIn: number;
}

export interface PhotoSigner {
  uploadUrl(req: UploadRequest): Promise<string>;
}

export class S3PhotoSigner implements PhotoSigner {
  constructor(
    private readonly bucket: string,
    private readonly s3: S3Client = new S3Client({}),
  ) {}

  uploadUrl(req: UploadRequest): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: req.key,
      ContentType: req.contentType,
      ContentLength: req.size,
    });
    return getSignedUrl(this.s3, command, {
      expiresIn: req.expiresIn,
      signableHeaders: new Set(['content-type', 'content-length']),
    });
  }
}
