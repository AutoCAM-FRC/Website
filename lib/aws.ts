import { S3Client } from "@aws-sdk/client-s3";

// Local S3 stand-ins (scripts/test-env.sh) need path-style URLs so the bucket
// name stays out of the hostname. Real AWS keeps the SDK default.
export const client = new S3Client({
  forcePathStyle: process.env.AWS_S3_FORCE_PATH_STYLE === "true",
});
