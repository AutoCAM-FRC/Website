import { describe, expect, test } from "vitest";
import { buildTransportOptions } from "./mailer";

describe("buildTransportOptions", () => {
  test("defaults to port 587 with STARTTLS when SMTP_PORT is unset", () => {
    const options = buildTransportOptions({ SMTP_HOST: "smtp.example.com" });

    expect(options).toMatchObject({ host: "smtp.example.com", port: 587, secure: false });
  });

  test("uses SMTP_PORT so a local catcher on another port works", () => {
    const options = buildTransportOptions({ SMTP_HOST: "localhost", SMTP_PORT: "1125" });

    expect(options).toMatchObject({ port: 1125, secure: false });
  });

  test("uses implicit TLS on port 465", () => {
    const options = buildTransportOptions({ SMTP_HOST: "smtp.example.com", SMTP_PORT: "465" });

    expect(options).toMatchObject({ port: 465, secure: true });
  });

  test("accepts SMTP_PASSWORD, the name documented in .env.example", () => {
    const options = buildTransportOptions({ SMTP_USER: "u", SMTP_PASSWORD: "documented" });

    expect(options.auth).toEqual({ user: "u", pass: "documented" });
  });

  test("still accepts the older SMTP_PASS name", () => {
    const options = buildTransportOptions({ SMTP_USER: "u", SMTP_PASS: "legacy" });

    expect(options.auth).toEqual({ user: "u", pass: "legacy" });
  });

  test("prefers SMTP_PASSWORD when both are set", () => {
    const options = buildTransportOptions({ SMTP_USER: "u", SMTP_PASSWORD: "new", SMTP_PASS: "old" });

    expect(options.auth).toEqual({ user: "u", pass: "new" });
  });

  test("omits auth when no user is configured", () => {
    const options = buildTransportOptions({ SMTP_HOST: "localhost" });

    expect(options.auth).toBeUndefined();
  });

  test("falls back to 587 when SMTP_PORT is not a number", () => {
    const options = buildTransportOptions({ SMTP_HOST: "localhost", SMTP_PORT: "abc" });

    expect(options.port).toBe(587);
  });
});
