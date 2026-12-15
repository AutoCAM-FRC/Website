import { S3Client } from "@aws-sdk/client-s3";

// Local S3 stand-ins (scripts/test-env.sh) need path-style URLs so the bucket
// name stays out of the hostname. Real AWS keeps the SDK default.
export const client = new S3Client({
  forcePathStyle: process.env.AWS_S3_FORCE_PATH_STYLE === "true",
});

/** True when S3 says the object isn't there: GET gives NoSuchKey, HEAD only a bare 404. */
export function isMissingObject(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
  return error.name === "NoSuchKey" || error.name === "NotFound" || status === 404;
}
