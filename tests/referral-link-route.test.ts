import { test } from "node:test"
import assert from "node:assert/strict"
import { NextRequest } from "next/server"
import { GET } from "../src/app/r/[code]/route"

function call(code: string) {
  const req = new NextRequest(`https://www.grademax.org/r/${encodeURIComponent(code)}`, { headers: { host: "www.grademax.org" } })
  return GET(req, { params: Promise.resolve({ code }) })
}

test("a valid code sets an httpOnly cookie and goes to sign-up on our own site", async () => {
  const res = await call("abcd2345")
  assert.equal(res.status, 307)
  const location = new URL(res.headers.get("location") as string)
  assert.equal(location.origin, "https://www.grademax.org")
  assert.equal(location.pathname, "/login")
  assert.equal(location.searchParams.get("mode"), "signup")
  assert.equal(location.searchParams.get("ref"), "ABCD2345")
  const cookie = res.headers.get("set-cookie") ?? ""
  assert.match(cookie, /gm_ref=ABCD2345/)
  assert.match(cookie, /HttpOnly/i)
  assert.match(cookie, /SameSite=lax/i)
  assert.match(cookie, /Max-Age=2592000/)
  assert.equal(res.headers.get("cache-control"), "no-store")
})

test("a malformed code sets no cookie and still lands on sign-up", async () => {
  for (const bad of ["x", "ABCD234I", "../../etc", "ABCD2345EXTRA", "%0d%0aSet-Cookie:a=b"]) {
    const res = await call(bad)
    const location = new URL(res.headers.get("location") as string)
    assert.equal(location.pathname, "/login", bad)
    assert.equal(location.searchParams.get("ref"), null, bad)
    assert.equal(res.headers.get("set-cookie"), null, bad)
  }
})

test("a forged Host header can never send the visitor off-site", async () => {
  const req = new NextRequest("https://evil.example/r/abcd2345", { headers: { host: "evil.example", "x-forwarded-host": "evil.example" } })
  const res = await GET(req, { params: Promise.resolve({ code: "abcd2345" }) })
  assert.equal(new URL(res.headers.get("location") as string).hostname, "www.grademax.org")
})
