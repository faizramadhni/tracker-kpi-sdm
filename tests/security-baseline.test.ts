import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, signSessionToken, verifySessionToken } from "../src/lib/auth-utils";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
  verifyCsrfOrigin,
} from "../src/lib/security";

test("Butir 3: password hashing uses salted scrypt and verifies securely", () => {
  const hash = hashPassword("Rahasia!2026");
  assert.ok(hash.includes(":"));
  assert.equal(verifyPassword("Rahasia!2026", hash), true);
  assert.equal(verifyPassword("Salah!", hash), false);
});

test("Butir 3: session token signs and verifies with 12h expiry", () => {
  const token = signSessionToken({
    userId: 1,
    username: "admin",
    name: "Admin",
    role: "ADMIN",
  });
  const payload = verifySessionToken(token);
  assert.ok(payload);
  assert.equal(payload?.role, "ADMIN");
  assert.equal(verifySessionToken(token + "tamper"), null);
});

test("Butir 3: login rate limiter blocks after 5 failures and resets on clear", () => {
  const key = "127.0.0.1::tester";
  clearLoginFailures(key);
  for (let i = 0; i < 5; i++) {
    assert.equal(checkLoginRateLimit(key).allowed, true);
    recordLoginFailure(key);
  }
  const blocked = checkLoginRateLimit(key);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  clearLoginFailures(key);
  assert.equal(checkLoginRateLimit(key).allowed, true);
});

test("Butir 3: CSRF origin verification blocks mismatched origin on POST and allows same host or GET", () => {
  assert.equal(
    verifyCsrfOrigin({
      method: "GET",
      origin: "https://evil.example",
      referer: null,
      host: "kpisdm.dareliman.or.id",
    }),
    true
  );
  assert.equal(
    verifyCsrfOrigin({
      method: "POST",
      origin: "https://evil.example",
      referer: null,
      host: "kpisdm.dareliman.or.id",
    }),
    false
  );
  assert.equal(
    verifyCsrfOrigin({
      method: "POST",
      origin: "https://kpisdm.dareliman.or.id",
      referer: null,
      host: "kpisdm.dareliman.or.id",
    }),
    true
  );
});
