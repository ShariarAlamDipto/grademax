import { test } from "node:test"
import assert from "node:assert/strict"
import { authCallbackRescuePath, isMissingVerifierError } from "../src/lib/authCodeRescue"

const CODE = "3f1c2b9e-8a7d-4c6b-9e5f-0a1b2c3d4e5f"

test("a sign-in code that lands on the homepage is sent on to /auth/callback", () => {
  assert.equal(authCallbackRescuePath(new URL(`https://www.grademax.org/?code=${CODE}`)), `/auth/callback?code=${CODE}`)
})

test("anything else is left alone", () => {
  assert.equal(authCallbackRescuePath(new URL("https://www.grademax.org/")), null)
  assert.equal(authCallbackRescuePath(new URL("https://www.grademax.org/?code=")), null)
  assert.equal(authCallbackRescuePath(new URL("https://www.grademax.org/?code=not-a-code")), null)
  assert.equal(authCallbackRescuePath(new URL(`https://www.grademax.org/?code=${CODE}x`)), null)
  assert.equal(authCallbackRescuePath(new URL(`https://www.grademax.org/past-papers?code=${CODE}`)), null)
  assert.equal(authCallbackRescuePath(new URL(`https://www.grademax.org/auth/callback?code=${CODE}`)), null)
})

test("only the code is carried over: no other query value reaches the callback", () => {
  const out = authCallbackRescuePath(new URL(`https://www.grademax.org/?code=${CODE}&next=//evil.example`))
  assert.equal(out, `/auth/callback?code=${CODE}`)
})

test("a confirmation link opened on another device is recognised (no code verifier there)", () => {
  assert.equal(isMissingVerifierError("invalid request: both auth code and code verifier should be non-empty"), true)
  assert.equal(isMissingVerifierError("Code verifier missing"), true)
  assert.equal(isMissingVerifierError("Invalid login credentials"), false)
  assert.equal(isMissingVerifierError(undefined), false)
})
