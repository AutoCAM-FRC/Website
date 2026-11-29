import nodemailer from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";

const DEFAULT_SMTP_PORT = 587;
const IMPLICIT_TLS_PORT = 465;

type MailEnv = Partial<Record<string, string | undefined>>;

function parsePort(value: string | undefined): number {
  const port = Number.parseInt(value ?? "", 10);
  return Number.isInteger(port) && port > 0 ? port : DEFAULT_SMTP_PORT;
}

/**
 * SMTP settings from the environment. SMTP_PASSWORD is the documented name
 * (.env.example); SMTP_PASS is the older one and still works.
 */
export function buildTransportOptions(env: MailEnv): SMTPTransport.Options {
  const port = parsePort(env.SMTP_PORT);
  const user = env.SMTP_USER;
  return {
    host: env.SMTP_HOST,
    port,
    secure: port === IMPLICIT_TLS_PORT,
    ...(user ? { auth: { user, pass: env.SMTP_PASSWORD ?? env.SMTP_PASS } } : {}),
  };
}

export default nodemailer.createTransport(buildTransportOptions(process.env));
