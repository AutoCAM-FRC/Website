-- Profile pictures: the Valor SSO (Authentik) picture and the S3 key of an
-- uploaded picture. Both nullable; with neither, the app draws initials.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS sso_image text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS avatar_key text;
