import { describe, expect, it } from "vitest";
import { createFailure, passwordSchema, SERVER_PROBLEM, signInFailure, WRONG_CREDENTIALS } from "./auth-messages";

describe("signInFailure", () => {
  it("gives one generic message for every credential problem", () => {
    for (const status of [400, 401, 403, 422, 429]) expect(signInFailure({ status })).toBe(WRONG_CREDENTIALS);
  });
  it("gives a separate message for server or database errors", () => {
    expect(signInFailure({ status: 500 })).toBe(SERVER_PROBLEM);
    expect(signInFailure({ status: 503 })).toBe(SERVER_PROBLEM);
    expect(signInFailure({})).toBe(SERVER_PROBLEM); // network failure: no status
    expect(signInFailure(null)).toBe(SERVER_PROBLEM);
  });
});

describe("createFailure", () => {
  it("tells an existing email to sign in", () => {
    expect(createFailure({ code: "email_exists", status: 422 })).toMatch(/already exists/);
    expect(createFailure({ code: "user_already_exists" })).toMatch(/already exists/);
  });
  it("reports anything else as a server problem", () => {
    expect(createFailure({ status: 500 })).toBe(SERVER_PROBLEM);
  });
});

describe("passwordSchema", () => {
  it("needs 8 to 72 characters", () => {
    expect(passwordSchema.safeParse("1234567").success).toBe(false);
    expect(passwordSchema.safeParse("12345678").success).toBe(true);
    expect(passwordSchema.safeParse("x".repeat(72)).success).toBe(true);
    expect(passwordSchema.safeParse("x".repeat(73)).success).toBe(false);
  });
});
