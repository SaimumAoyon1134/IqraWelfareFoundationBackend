import { describe, expect, it } from "vitest";
import { EnvValidationError, parseEnv } from "../src/config/env";

const valid = {
  NODE_ENV: "development",
  MONGODB_URI: "mongodb://127.0.0.1:27017/x",
  FRONTEND_URL: "http://localhost:5173",
  FIREBASE_PROJECT_ID: "iqra-test",
  FIREBASE_CLIENT_EMAIL: "svc@iqra-test.iam.gserviceaccount.com",
  FIREBASE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n",
};
const media = { CLOUDINARY_CLOUD_NAME: "demo", CLOUDINARY_API_KEY: "key", CLOUDINARY_API_SECRET: "secret" };

describe("parseEnv", () => {
  it("accepts a valid configuration and applies defaults", () => {
    const env = parseEnv(valid);
    expect(env.PORT).toBe(5000);
    expect(env.FRONTEND_URL).toEqual(["http://localhost:5173"]);
    expect(env.ENFORCE_MFA).toBe(false);
  });

  it("parses several comma-separated frontend origins", () => {
    expect(parseEnv({ ...valid, FRONTEND_URL: "https://a.org, https://www.a.org" }).FRONTEND_URL).toEqual(["https://a.org", "https://www.a.org"]);
  });

  it("does not echo secret values in error messages", () => {
    const secret = "not-a-key-SECRETVALUE";
    try {
      parseEnv({ ...valid, FIREBASE_PRIVATE_KEY: secret });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EnvValidationError);
      expect((err as Error).message).toContain("FIREBASE_PRIVATE_KEY");
      expect((err as Error).message).not.toContain("SECRETVALUE");
    }
  });

  it("requires service-account credentials unless the emulator is used", () => {
    const { FIREBASE_CLIENT_EMAIL: _e, FIREBASE_PRIVATE_KEY: _k, ...noCreds } = valid;
    expect(() => parseEnv(noCreds)).toThrow(/FIREBASE_CLIENT_EMAIL/);
    expect(() => parseEnv({ ...noCreds, FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099" })).not.toThrow();
  });

  it("treats empty strings as missing", () => {
    expect(() => parseEnv({ ...valid, MONGODB_URI: "" })).toThrow(/MONGODB_URI/);
  });

  describe("administrator policy settings", () => {
    it("defaults to no restriction and password sign-in allowed", () => {
      const e = parseEnv(valid);
      expect(e.ADMIN_ALLOWED_EMAILS).toEqual([]);
      expect(e.ADMIN_GOOGLE_ONLY).toBe(false);
    });
    it("turns the allowed emails into a clean lower-case list", () => {
      expect(parseEnv({ ...valid, ADMIN_ALLOWED_EMAILS: " Owner@Example.org , second@example.org ,, " }).ADMIN_ALLOWED_EMAILS).toEqual(["owner@example.org", "second@example.org"]);
    });
    it("rejects an entry that is not an email address, without printing it", () => {
      expect(() => parseEnv({ ...valid, ADMIN_ALLOWED_EMAILS: "owner@example.org, not-an-email" })).toThrow(/ADMIN_ALLOWED_EMAILS/);
      expect(() => parseEnv({ ...valid, ADMIN_ALLOWED_EMAILS: "secret-looking-value" })).not.toThrow(/secret-looking-value/);
    });
    it("understands true and false for Google-only, and refuses anything else", () => {
      expect(parseEnv({ ...valid, ADMIN_GOOGLE_ONLY: "true" }).ADMIN_GOOGLE_ONLY).toBe(true);
      expect(parseEnv({ ...valid, ADMIN_GOOGLE_ONLY: "false" }).ADMIN_GOOGLE_ONLY).toBe(false);
      expect(() => parseEnv({ ...valid, ADMIN_GOOGLE_ONLY: "maybe" })).toThrow(/ADMIN_GOOGLE_ONLY/);
    });
  });

  describe("payment gateway settings", () => {
    const gateway = { SSLCOMMERZ_STORE_ID: "store", SSLCOMMERZ_STORE_PASSWORD: "pass", API_PUBLIC_URL: "http://localhost:5000" };
    it("works without a gateway, and defaults to the sandbox", () => {
      expect(parseEnv(valid).SSLCOMMERZ_MODE).toBe("sandbox");
    });
    it("needs the store id, password and public API address together", () => {
      expect(parseEnv({ ...valid, ...gateway }).SSLCOMMERZ_STORE_ID).toBe("store");
      expect(() => parseEnv({ ...valid, SSLCOMMERZ_STORE_ID: "store" })).toThrow(/SSLCOMMERZ_STORE_PASSWORD/);
      const { API_PUBLIC_URL: _u, ...noUrl } = gateway;
      expect(() => parseEnv({ ...valid, ...noUrl })).toThrow(/API_PUBLIC_URL/);
    });
    it("rejects an API address with a path, and non-https in production", () => {
      expect(() => parseEnv({ ...valid, ...gateway, API_PUBLIC_URL: "http://localhost:5000/api" })).toThrow(/API_PUBLIC_URL/);
      const prod = { ...valid, ...gateway, CLOUDINARY_CLOUD_NAME: "d", CLOUDINARY_API_KEY: "k", CLOUDINARY_API_SECRET: "s", NODE_ENV: "production", FRONTEND_URL: "https://iqra.example" };
      expect(() => parseEnv(prod)).toThrow(/https/);
      expect(() => parseEnv({ ...prod, API_PUBLIC_URL: "https://api.iqra.example" })).not.toThrow();
    });
  });

  it("rejects origins with a path or trailing slash", () => {
    expect(() => parseEnv({ ...valid, FRONTEND_URL: "https://a.org/" })).toThrow(/FRONTEND_URL/);
  });

  describe("production", () => {
    const prod = { ...valid, ...media, NODE_ENV: "production", FRONTEND_URL: "https://iqra.example" };
    it("requires https frontend origins", () => {
      expect(() => parseEnv({ ...prod, FRONTEND_URL: "http://iqra.example" })).toThrow(/https/);
    });
    it("refuses the Firebase emulator", () => {
      expect(() => parseEnv({ ...prod, FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099" })).toThrow(/FIREBASE_AUTH_EMULATOR_HOST/);
    });
    it("requires the media storage credentials", () => {
      const { CLOUDINARY_API_SECRET: _s, ...incomplete } = prod;
      expect(() => parseEnv(incomplete)).toThrow(/CLOUDINARY_API_SECRET/);
    });
    it("enforces MFA by default but allows an explicit override", () => {
      expect(parseEnv(prod).ENFORCE_MFA).toBe(true);
      expect(parseEnv({ ...prod, ENFORCE_MFA: "false" }).ENFORCE_MFA).toBe(false);
    });
  });
});
