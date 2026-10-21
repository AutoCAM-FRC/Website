-- Run using ADMIN_DB_URL against the existing AutoCAM database.
-- Draft autosave updates file metadata and editable fields after the first insert.
-- The application role already has SELECT, INSERT and DELETE on this table.
GRANT UPDATE ON TABLE public.drafts TO autocam;
