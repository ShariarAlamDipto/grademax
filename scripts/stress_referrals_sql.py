"""Scale, logic and stress test for supabase/migrations/50_referrals.sql (throwaway Postgres only).

Three phases, all against the real migration in a temporary Postgres (pixeltable-pgserver wheel):

  A. LOGIC AT SCALE. A simulated rollout over many weeks: thousands of students,
     genuine signups, farmers (bursts, shared networks, catch-all domains),
     replays, re-registrations, loop and self-referral attempts, wrong codes,
     junk emails, teachers and suspended referrers, plus admin actions (release,
     reject, void, suspend, reinstate, promote). Time is moved forward by shifting
     every stored timestamp back. EVERY call is compared with an independent
     Python model of the rules (status, days, reason and the referrer's pro_until).
  B. CONCURRENCY. Many threads hammer a few hot referrers and fight over the same
     new accounts and email hashes. Checks: no errors or deadlocks, one row per
     person, caps and velocity never exceeded, no lost pro_until updates.
  C. PERFORMANCE. Loads a large referrals table and times referral_record and
     the velocity queries (EXPLAIN must use the indexes).

Then global invariants over everything: one reward per person, no cycles, every
referred account newer than its referrer, ceiling never passed, caps held.

Setup (once):  pip install --target <libs> pixeltable-pgserver psycopg2-binary
Run:           python scripts/stress_referrals_sql.py <libs> [--days 120] [--seed 7] [--perf-rows 300000]
Nothing here touches the live database.
"""
import argparse, collections, datetime as dt, math, random, statistics, sys, tempfile, threading, time, uuid

ap = argparse.ArgumentParser()
ap.add_argument("libs")
ap.add_argument("--migration", action="append", help="repeatable; default 50, 51 and 52")
ap.add_argument("--days", type=int, default=120)
ap.add_argument("--step-hours", type=int, default=6)
ap.add_argument("--students", type=int, default=3000)
ap.add_argument("--seed", type=int, default=7)
ap.add_argument("--threads", type=int, default=48)
ap.add_argument("--perf-rows", type=int, default=300_000)
args = ap.parse_args()
sys.path.insert(0, args.libs)
import pixeltable_pgserver, psycopg2, psycopg2.extras  # noqa: E402

rng = random.Random(args.seed)
UTC = dt.timezone.utc
DAY = dt.timedelta(days=1)
H24 = dt.timedelta(hours=24)
RULES = {"member": (3, 10, 5), "ambassador": (5, 30, 15)}   # days, month cap, velocity (migration 51, 9 Dec 2026)
IP_VELOCITY, DOMAIN_LIMIT, CEILING_DAYS = 5, 2, 180
PROGRAM_START = dt.datetime(2026, 12, 5, tzinfo=UTC)
NEW_ACCOUNT_WINDOW, SIGNUP_WINDOW = dt.timedelta(days=7), dt.timedelta(minutes=60)

data_dir = tempfile.mkdtemp(prefix="pgstress_")
srv = pixeltable_pgserver.get_server(data_dir, cleanup_mode="stop")
URI = srv.get_uri()

def connect():
    c = psycopg2.connect(URI); c.autocommit = True; return c

db = connect(); cur = db.cursor()
cur.execute("""
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), email_confirmed_at timestamptz);
create function auth.role() returns text language sql as $$ select 'service_role' $$;
create table public.profiles (id uuid primary key references auth.users(id), email text, role text default 'student', pro_until timestamptz, full_name text);
""")
MIGRATIONS = args.migration or ["supabase/migrations/50_referrals.sql", "supabase/migrations/51_referral_days.sql", "supabase/migrations/52_referral_friend_bonus_and_claims.sql"]
# Migration 52: the referred friend also gets days (rewarded, or capped for the referrer's limits).
FRIEND_DAYS = 3 if any(m.endswith("52_referral_friend_bonus_and_claims.sql") for m in MIGRATIONS) else 0
for migration in MIGRATIONS:
    cur.execute(open(migration, encoding="utf8").read())
cur.execute("alter system set max_connections = 200")
print("migration applied")
# Phase C (bulk-*) and the month-boundary test (mb-*) plant rows that bypass the function on purpose; invariants ignore them.
cur.execute("create view real_referrals as select * from referrals where referred_email_hash not like 'bulk-%' and referred_email_hash not like 'mb-%'")

fails = []
def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {detail}"))
    if not cond: fails.append(name)

def dhaka_month_start(t):
    local = t + dt.timedelta(hours=6)
    return dt.datetime(local.year, local.month, 1, tzinfo=UTC) - dt.timedelta(hours=6)

# ============================================================================ A
print(f"\n=== A. logic at scale: {args.days} days, {args.students} students, seed {args.seed} ===")

class Model:
    """Independent re-statement of the rules. Timestamps are mirrored from the DB."""
    def __init__(self):
        self.users = {}       # id -> dict(created, role, pro)
        self.prof = {}        # id -> dict(code, tier, status)
        self.rows = {}        # referral id -> dict
        self.by_referred, self.by_hash = {}, {}
        self.by_referrer = collections.defaultdict(list)
        self.by_ip = collections.defaultdict(list)

    def add(self, row):
        self.rows[row["id"]] = row
        self.by_referred[row["referred"]] = row["id"]; self.by_hash[row["hash"]] = row["id"]
        self.by_referrer[row["referrer"]].append(row)
        if row["ip"] is not None: self.by_ip[row["ip"]].append(row)

    def shift(self, delta):
        for u in self.users.values():
            u["created"] -= delta
            if u["confirmed"] is not None: u["confirmed"] -= delta
            if u["pro"] is not None: u["pro"] -= delta
        for r in self.rows.values():
            r["created"] -= delta
            if r["decided"] is not None: r["decided"] -= delta

    def existing(self, referred, h):
        rid = self.by_referred.get(referred) or self.by_hash.get(h)
        return self.rows[rid] if rid else None

    @staticmethod
    def live(rows, now, pred=lambda r: True):
        return sum(1 for r in rows
                   if r["status"] in ("rewarded", "held", "capped") and r["created"] > now - H24 and pred(r))

    def decide(self, referrer, referred, code, h, ip, precheck, domain, now):
        """(insert?, status_before_award, reason). insert=False -> idempotent answer."""
        if referrer == referred: return (False, "rejected", "self_referral", None)
        ex = self.existing(referred, h)
        if ex: return (False, ex["status"], ex["reason"], ex)
        nu = self.users.get(referred)   # only a fresh sign-up can be referred; no row is written otherwise
        if (nu is None or nu["confirmed"] is None or nu["created"] < PROGRAM_START
                or nu["created"] < now - NEW_ACCOUNT_WINDOW or nu["confirmed"] < now - SIGNUP_WINDOW
                or nu["confirmed"] > now + dt.timedelta(minutes=1)):
            return (False, "rejected", "not_new_signup", None)
        if referrer not in self.users: return (False, "rejected", "referrer_missing", None)
        p = self.prof.get(referrer); u = self.users[referrer]; ru = self.users.get(referred)
        tier = p["tier"] if p else "member"
        vel = RULES[tier][2]
        if precheck: return (True, "rejected", precheck, None)
        if p is None or p["code"] != code: return (True, "rejected", "invalid_code", None)
        if p["status"] != "active": return (True, "rejected", "referrer_suspended", None)
        if (u["role"] or "student") != "student": return (True, "rejected", "referrer_not_student", None)
        if ru is None or u["created"] >= ru["created"]: return (True, "rejected", "referrer_not_older", None)
        if self.live(self.by_referrer[referrer], now) >= vel: return (True, "held", "velocity_referrer", None)
        if ip is not None and self.live(self.by_ip[ip], now) >= IP_VELOCITY: return (True, "held", "velocity_network", None)
        if domain is not None and self.live(self.by_referrer[referrer], now, lambda r: r["domain"] == domain) >= DOMAIN_LIMIT:
            return (True, "held", "velocity_domain", None)
        return (True, "pay", None, None)

    def award(self, row, now):
        """_referral_award on a held row. Mutates row + referrer pro."""
        p = self.prof.get(row["referrer"]); tier = p["tier"] if p else "member"
        days, cap, _ = RULES[tier]
        ms = dhaka_month_start(now)
        paid = sum(1 for r in self.by_referrer[row["referrer"]]
                   if r["status"] == "rewarded" and r["decided"] is not None and r["decided"] >= ms)
        row["tier"] = tier
        if paid >= cap:
            row.update(status="capped", reason="monthly_cap", decided=now); self.friend(row, now); return
        u = self.users[row["referrer"]]
        base = max(u["pro"] if u["pro"] is not None else now, now)
        grant = min(days, math.floor((now + CEILING_DAYS * DAY - base).total_seconds() / 86400))
        if grant <= 0:
            row.update(status="capped", reason="ceiling", decided=now); self.friend(row, now); return
        u["pro"] = base + dt.timedelta(days=grant)
        row.update(status="rewarded", reason=None, days=grant, decided=now)
        self.friend(row, now)

    def friend(self, row, now):
        """_referral_friend_bonus (migration 52): pay the referred friend once."""
        fu = self.users.get(row["referred"])
        if not FRIEND_DAYS or fu is None or row.get("fdays", 0) > 0: return
        base = max(fu["pro"] if fu["pro"] is not None else now, now)
        grant = min(FRIEND_DAYS, math.floor((now + CEILING_DAYS * DAY - base).total_seconds() / 86400))
        if grant <= 0: return
        fu["pro"] = base + dt.timedelta(days=grant)
        row["fdays"] = grant

M = Model()
codes_used = set()
def new_code():
    while True:
        c = "".join(rng.choice("23456789ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(8))
        if c not in codes_used: codes_used.add(c); return c

def db_now():
    cur.execute("select now()"); return cur.fetchone()[0]

def make_user(age_hours=0.0, role="student", pro_days=None):
    uid = str(uuid.uuid4())
    cur.execute("""insert into auth.users(id, created_at, email_confirmed_at)
                   values (%s, now() - make_interval(secs => %s), now() - make_interval(secs => %s)) returning created_at""",
                (uid, age_hours * 3600, age_hours * 3600)); created = cur.fetchone()[0]
    pro = None
    if pro_days is not None:
        cur.execute("select now() + make_interval(secs => %s)", (pro_days * 86400,)); pro = cur.fetchone()[0]
    cur.execute("insert into profiles(id, email, role, pro_until) values (%s,%s,%s,%s)", (uid, uid[:8] + "@x.com", role, pro))
    M.users[uid] = {"created": created, "confirmed": created, "role": role, "pro": pro}
    return uid

def make_profile(uid, tier="member", status="active"):
    code = new_code()
    cur.execute("insert into referral_profiles(user_id, code, tier, status, ambassador_since) values (%s,%s,%s,%s, case when %s='ambassador' then now() end)",
                (uid, code, tier, status, tier))
    M.prof[uid] = {"code": code, "tier": tier, "status": status}
    return code

mismatches = []
calls = collections.Counter()
def call(referrer, referred, code, h, ip=None, precheck=None, domain=None, kind="?"):
    calls[kind] += 1
    cur.execute("select * from referral_record(%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (referrer, referred, code, h, ip, "ua", precheck, domain, IP_VELOCITY))
    rid, status, days, reason = cur.fetchone()[:4]
    # The function's now() is the new row's created_at (one transaction): read it back.
    new_row = None
    if rid is not None and rid not in M.rows:
        cur.execute("select created_at from referrals where id=%s", (rid,)); new_row = cur.fetchone()[0]
    now = new_row or db_now()
    ins, verdict, why, ex = M.decide(referrer, referred, code, h, ip, precheck, domain, now)
    if ins != (new_row is not None):
        mismatches.append((kind, "insert", ins, new_row is not None, verdict, why, status, reason)); return status
    if ins:
        row = {"id": rid, "referrer": referrer, "referred": referred, "hash": h, "ip": ip, "domain": domain,
               "status": "held" if verdict in ("held", "pay") else verdict, "reason": why if verdict != "pay" else None,
               "days": 0, "created": now, "decided": now if verdict == "rejected" else None, "tier": None}
        M.add(row)
        if verdict == "pay": M.award(row, now)
        exp = (row["status"], row["days"], row["reason"])
    else:
        exp = (ex["status"], ex["days"], ex["reason"]) if ex else (verdict, 0, why)
    if exp != (status, days, reason):
        mismatches.append((kind, exp, (status, days, reason)))
    if ins and referrer in M.users:
        cur.execute("select pro_until from profiles where id=%s", (referrer,)); got = cur.fetchone()[0]
        want = M.users[referrer]["pro"]
        if (got is None) != (want is None) or (got and abs((got - want).total_seconds()) > 0.001):
            mismatches.append((kind, "pro_until", want, got))
        if status == "rewarded" and got > now + CEILING_DAYS * DAY + dt.timedelta(milliseconds=1):
            mismatches.append((kind, "ceiling passed", got, now))
    if ins and referred in M.users:
        cur.execute("select pro_until, (select friend_days_awarded from referrals where id=%s) from profiles where id=%s", (rid, referred)) if FRIEND_DAYS else cur.execute("select pro_until, 0 from profiles where id=%s", (referred,))
        got, fdays = cur.fetchone()
        want = M.users[referred]["pro"]
        if (got is None) != (want is None) or (got and abs((got - want).total_seconds()) > 0.001):
            mismatches.append((kind, "friend pro_until", want, got))
        if fdays != M.rows[rid].get("fdays", 0):
            mismatches.append((kind, "friend days", M.rows[rid].get("fdays", 0), fdays))
    return status

def admin(fn, rid, *extra):
    """Run an admin function and mirror it in the model. Returns the DB answer."""
    row = M.rows.get(rid)
    if fn == "release":
        cur.execute("select * from referral_release(%s)", (rid,)); out = cur.fetchone()
        cur.execute("select decided_at from referrals where id=%s", (rid,)); now = cur.fetchone()[0] or db_now()
        if row["status"] == "held":
            p = M.prof.get(row["referrer"])
            if row["referrer"] is None or row["referred"] is None or not p or p["status"] != "active":
                row.update(status="rejected", reason="not_releasable", decided=now)
            else:
                M.award(row, now)
        exp = (row["status"], row["days"], row["reason"])
        if exp != tuple(out): mismatches.append(("release", exp, out))
    elif fn == "reject":
        cur.execute("select referral_reject(%s,%s)", (rid, "farmed")); out = cur.fetchone()[0]
        exp = row["status"] == "held"
        if exp:
            cur.execute("select decided_at from referrals where id=%s", (rid,))
            row.update(status="rejected", reason="farmed", decided=cur.fetchone()[0])
        if out != exp: mismatches.append(("reject", exp, out))
    elif fn == "void":
        cur.execute("select referral_void(%s,%s)", (rid, "fraud")); out = cur.fetchone()[0]
        exp = row["status"] in ("rewarded", "held", "capped")
        if exp:
            cur.execute("select decided_at from referrals where id=%s", (rid,)); now = cur.fetchone()[0]
            u = M.users.get(row["referrer"])
            if row["status"] == "rewarded" and u and row["days"] > 0 and u["pro"] is not None and u["pro"] > now:
                u["pro"] = max(now, u["pro"] - dt.timedelta(days=row["days"]))
            fu = M.users.get(row["referred"])
            if fu and row.get("fdays", 0) > 0 and fu["pro"] is not None and fu["pro"] > now:
                fu["pro"] = max(now, fu["pro"] - dt.timedelta(days=row["fdays"]))
            row.update(status="voided", reason="fraud", decided=now)
        if out != exp: mismatches.append(("void", exp, out))
        if row["referrer"] in M.users:
            cur.execute("select pro_until from profiles where id=%s", (row["referrer"],)); got = cur.fetchone()[0]
            want = M.users[row["referrer"]]["pro"]
            if (got is None) != (want is None) or (got and abs((got - want).total_seconds()) > 0.001):
                mismatches.append(("void", "pro_until", want, got))

def shift(hours):
    d = dt.timedelta(hours=hours)
    cur.execute("""
      update auth.users set created_at = created_at - %(d)s, email_confirmed_at = email_confirmed_at - %(d)s;
      update profiles set pro_until = pro_until - %(d)s where pro_until is not null;
      update referrals set created_at = created_at - %(d)s, decided_at = decided_at - %(d)s;
      update referral_profiles set created_at = created_at - %(d)s, ambassador_since = ambassador_since - %(d)s;
    """, {"d": d})
    M.shift(d)

# --- population ---------------------------------------------------------------
t0 = time.time()
students = []
for i in range(args.students):
    pd = rng.choice([None, None, None, rng.uniform(0, 30), rng.uniform(150, 200)])   # some already near/over the ceiling
    u = make_user(age_hours=rng.uniform(24, 400 * 24), pro_days=pd)
    make_profile(u)
    students.append(u)
ambassadors = rng.sample(students, 120)
for a in ambassadors:
    cur.execute("update referral_profiles set tier='ambassador', ambassador_since=now() where user_id=%s", (a,))
    M.prof[a]["tier"] = "ambassador"
teachers = [make_user(age_hours=rng.uniform(24, 9000), role="teacher") for _ in range(40)]
for t in teachers: make_profile(t)
suspended = rng.sample([s for s in students if s not in ambassadors], 30)
for s in suspended:
    cur.execute("update referral_profiles set status='suspended' where user_id=%s", (s,)); M.prof[s]["status"] = "suspended"
farmers = rng.sample([s for s in students if s not in suspended], 25)
popular = rng.sample(students, 60)       # a few referrers bring most real signups (power law)
print(f"population ready in {time.time()-t0:.1f}s")

referred_pool = []          # (user id, email hash) of accounts that came in via a link
nets = [f"net{i}" for i in range(2500)]
steps = args.days * 24 // args.step_hours
t0 = time.time()
for step in range(steps):
    n_events = rng.randint(15, 60)
    for _ in range(n_events):
        x = rng.random()
        if x < 0.55:      # genuine signup
            ref = rng.choice(popular) if rng.random() < 0.6 else rng.choice(students)
            n = make_user(); h = "h-" + n
            dom = rng.choice([None] * 9 + [rng.choice(["school1.edu.bd", "dhakacollege.edu", "myschool.org"])])
            call(ref, n, M.prof[ref]["code"], h, ip=rng.choice(nets), domain=dom, kind="genuine")
            referred_pool.append((n, h))
            if rng.random() < 0.15:               # some newcomers start referring too (chains)
                make_profile(n); students.append(n)
        elif x < 0.63:    # farmer burst: one network, a catch-all domain
            f = rng.choice(farmers); ip = f"farm-{f[:6]}"
            for _ in range(rng.randint(3, 12)):
                n = make_user(); call(f, n, M.prof[f]["code"], "h-" + n, ip=ip, domain=f"catchall-{f[:4]}.xyz", kind="farm")
        elif x < 0.70 and referred_pool:   # replay of an earlier sign-in
            n, h = rng.choice(referred_pool); ref = rng.choice(students)
            call(ref, n, M.prof[ref]["code"], h, ip=rng.choice(nets), kind="replay")
        elif x < 0.75 and referred_pool:   # same person, new account (same email hash)
            _, h = rng.choice(referred_pool); ref = rng.choice(students); n = make_user()
            call(ref, n, M.prof[ref]["code"], h, ip=rng.choice(nets), kind="reregister")
        elif x < 0.77:    # an EXISTING account signs in through someone's link: never counted, no row
            ref = rng.choice(students); old = rng.choice(students)
            if old != ref:
                call(ref, old, M.prof[ref]["code"], "h-existing-" + old + str(step), ip=rng.choice(nets), kind="existing")
        elif x < 0.80:    # loop / reverse edge: a newer referrer tries an older account
            a, b = rng.sample(students, 2)
            older, newer = (a, b) if M.users[a]["created"] < M.users[b]["created"] else (b, a)
            call(newer, older, M.prof[newer]["code"], "h-" + older + str(step), ip=rng.choice(nets), kind="loop")
        elif x < 0.83:
            s = rng.choice(students); call(s, s, M.prof[s]["code"], "h-self-" + s, kind="self")
        elif x < 0.86:    # someone else's code / garbage code
            ref = rng.choice(students); n = make_user()
            call(ref, n, rng.choice([new_code(), M.prof[rng.choice(students)]["code"]]), "h-" + n, ip=rng.choice(nets), kind="wrongcode")
        elif x < 0.91:    # junk email decided in the app
            ref = rng.choice(students); n = make_user()
            call(ref, n, M.prof[ref]["code"], "h-" + n, ip=rng.choice(["junk-net", rng.choice(nets)]),
                 precheck=rng.choice(["disposable_email", "invalid_email", "self_referral"]), kind="junk")
        elif x < 0.94:    # teacher or suspended referrer
            ref = rng.choice(teachers + suspended); n = make_user()
            call(ref, n, M.prof[ref]["code"], "h-" + n, ip=rng.choice(nets), kind="ineligible")
        elif x < 0.95:    # referrer that does not exist
            n = make_user(); call(str(uuid.uuid4()), n, new_code(), "h-" + n, kind="ghost")
        else:             # admin work
            held = [r for r in M.rows.values() if r["status"] == "held"]
            y = rng.random()
            if held and y < 0.5: admin("release", rng.choice(held)["id"])
            elif held and y < 0.7: admin("reject", rng.choice(held)["id"])
            elif y < 0.85 and M.rows: admin("void", rng.choice(list(M.rows)))
            elif y < 0.93:
                s = rng.choice(students); st = "active" if M.prof[s]["status"] == "suspended" else "suspended"
                cur.execute("update referral_profiles set status=%s where user_id=%s", (st, s)); M.prof[s]["status"] = st
            else:
                s = rng.choice(students)
                if M.prof[s]["tier"] == "member":
                    cur.execute("update referral_profiles set tier='ambassador', ambassador_since=now() where user_id=%s", (s,))
                    M.prof[s]["tier"] = "ambassador"
    shift(args.step_hours)
    if step % (steps // 10 or 1) == 0:
        print(f"  day {step*args.step_hours//24:>4}: {sum(calls.values()):>6} calls, {len(M.rows):>6} rows, "
              f"{len(mismatches)} mismatches, {time.time()-t0:.0f}s")

total_calls = sum(calls.values())
st = collections.Counter(r["status"] for r in M.rows.values())
rs = collections.Counter(r["reason"] for r in M.rows.values() if r["reason"])
print(f"calls by kind: {dict(calls)}")
print(f"rows by status: {dict(st)}")
print(f"reasons: {dict(rs)}")
check(f"A: every one of {total_calls} calls matched the reference model", not mismatches, mismatches[:5])

# ============================================================================ global invariants
def invariants(label):
    q = lambda s, params=None: (cur.execute(s, params), cur.fetchall())[1]
    check(f"{label}: one row per referred account and per email",
          q("select count(*) - count(distinct referred_id) - count(*) filter (where referred_id is null) from real_referrals")[0][0] == 0
          and q("select count(*) - count(distinct referred_email_hash) from real_referrals")[0][0] == 0)
    bad = q("""select count(*) from real_referrals r join auth.users a on a.id=r.referrer_id join auth.users b on b.id=r.referred_id
               where r.status <> 'rejected' and a.created_at >= b.created_at""")[0][0]
    check(f"{label}: every accepted edge goes older -> newer (no loops possible)", bad == 0, bad)
    late = q("""select count(*) from real_referrals r join auth.users b on b.id = r.referred_id
                where b.email_confirmed_at is null or b.email_confirmed_at < r.created_at - interval '60 minutes'
                   or b.created_at < r.created_at - interval '7 days'""")[0][0]
    check(f"{label}: every recorded referral was made at sign-up (no existing account)", late == 0, late)
    edges = collections.defaultdict(list)
    for a, b in q("select referrer_id, referred_id from real_referrals where status <> 'rejected' and referrer_id is not null and referred_id is not null"):
        edges[a].append(b)
    color = {}; cyc = False
    for s0 in list(edges):
        if s0 in color: continue
        stack = [(s0, iter(edges[s0]))]; color[s0] = 1
        while stack and not cyc:
            node, it = stack[-1]
            nxt = next(it, None)
            if nxt is None: color[node] = 2; stack.pop(); continue
            c = color.get(nxt)
            if c == 1: cyc = True
            elif c is None: color[nxt] = 1; stack.append((nxt, iter(edges.get(nxt, []))))
    check(f"{label}: referral graph has no cycle ({sum(map(len, edges.values()))} edges)", not cyc)
    check(f"{label}: no self edge", q("select count(*) from real_referrals where referrer_id = referred_id")[0][0] == 0)
    check(f"{label}: days only on rewarded rows, within the tier",
          q("""select count(*) from real_referrals where (status <> 'rewarded' and days_awarded <> 0 and status <> 'voided')
               or (status = 'rewarded' and (days_awarded < 1 or days_awarded > case tier_at_signup when 'ambassador' then %s else %s end))""", (RULES["ambassador"][0], RULES["member"][0]))[0][0] == 0)
    # Rows only ever move back in time here (the simulation shifts them), so the count
    # since this real Dhaka month's start can only shrink after each decision.
    over = q("""select count(*) from (
                  select r.referrer_id, count(*) c, max(case rp.tier when 'ambassador' then 30 else 10 end) cap
                  from real_referrals r left join referral_profiles rp on rp.user_id = r.referrer_id
                  where r.status = 'rewarded'
                    and r.decided_at >= date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
                  group by 1) x where c > cap""")[0][0]
    check(f"{label}: no referrer paid over the monthly cap this Dhaka month", over == 0, over)
    hold = q("""select count(*) from real_referrals r join profiles p on p.id = r.referrer_id
                where r.status = 'rewarded' and p.role <> 'student'""")[0][0]
    check(f"{label}: no teacher was ever paid", hold == 0, hold)


# --- the real Dhaka calendar-month boundary, tested directly ---------------------
cur.execute("select date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka', now()")
ms, nowdb = cur.fetchone()
check("A: SQL month start = Python Dhaka month start (18:00 UTC the day before the 1st)",
      ms == dhaka_month_start(nowdb) and ms.astimezone(UTC).hour == 18, (ms, dhaka_month_start(nowdb)))
MB = make_user(age_hours=2000); mbc = make_profile(MB); seeded = []
for i in range(10):
    n = make_user(age_hours=0)
    cur.execute("""insert into referrals(referrer_id, referred_id, code, referred_email_hash, status, days_awarded, created_at, decided_at)
                   values (%s,%s,%s,%s,'rewarded',2, now() - interval '3 days', %s) returning id""",
                (MB, n, mbc, "mb-" + n, ms - dt.timedelta(seconds=1)))
    seeded.append(cur.fetchone()[0])
n = make_user(age_hours=0)
cur.execute("select status, reason from referral_record(%s,%s,%s,%s,%s,%s,%s,%s,%s)", (MB, n, mbc, "mb-" + n, "mbnet1", "ua", None, None, IP_VELOCITY))
check("A: 10 rewards one second BEFORE the month start do not count towards this month", cur.fetchone() == ("rewarded", None))
cur.execute("update referrals set decided_at = %s where id = any(%s::uuid[])", (ms + dt.timedelta(seconds=1), seeded))
n = make_user(age_hours=0)
cur.execute("select status, reason from referral_record(%s,%s,%s,%s,%s,%s,%s,%s,%s)", (MB, n, mbc, "mb-" + n, "mbnet2", "ua", None, None, IP_VELOCITY))
check("A: the same rewards one second AFTER the month start fill the cap", cur.fetchone() == ("capped", "monthly_cap"))
invariants("A")
cur.execute("""select count(*) from profiles p where pro_until > now() + interval '180 days 1 second'
               and exists (select 1 from referrals r where r.referrer_id = p.id and r.status = 'rewarded'
                           and r.decided_at > now() - interval '1 day')""")
check("A: nobody paid in the last day sits beyond 180 days", cur.fetchone()[0] == 0)

# ============================================================================ B
print(f"\n=== B. concurrency: {args.threads} threads ===")
hot = [make_user(age_hours=500) for _ in range(6)]
hot_codes = {h: make_profile(h, tier="ambassador" if i % 2 else "member") for i, h in enumerate(hot)}
newbies = [make_user(age_hours=0) for _ in range(1500)]
lock = threading.Lock(); errors = []; lat = []
work = []
for i, n in enumerate(newbies):
    for _ in range(rng.randint(1, 4)):   # each newcomer is fought over by 1-4 referrers at once
        r = rng.choice(hot); work.append((r, n, "hb-" + n if rng.random() < 0.85 else f"hb-shared{i % 300}", f"bnet{rng.randint(0, 40)}"))
rng.shuffle(work)
idx = [0]
def worker():
    c = connect(); k = c.cursor()
    try:
        while True:
            with lock:
                if idx[0] >= len(work): return
                job = work[idx[0]]; idx[0] += 1
            r, n, h, ip = job
            t = time.perf_counter()
            try:
                k.execute("select * from referral_record(%s,%s,%s,%s,%s,%s,%s,%s,%s)", (r, n, hot_codes[r], h, ip, "ua", None, None, IP_VELOCITY))
                k.fetchone()
            except Exception as e:
                with lock: errors.append(str(e)[:120])
            with lock: lat.append(time.perf_counter() - t)
    finally:
        c.close()
t0 = time.time()
ts = [threading.Thread(target=worker) for _ in range(args.threads)]
[t.start() for t in ts]; [t.join() for t in ts]
el = time.time() - t0
lat.sort()
print(f"{len(work)} calls in {el:.1f}s = {len(work)/el:.0f}/s; latency p50 {lat[len(lat)//2]*1000:.1f} ms, "
      f"p95 {lat[int(len(lat)*.95)]*1000:.1f} ms, max {lat[-1]*1000:.0f} ms")
check("B: no errors or deadlocks under contention", not errors, errors[:3])
cur.execute("select count(*), count(distinct referred_id), count(distinct referred_email_hash) from referrals where referrer_id = any(%s::uuid[])", (hot,))
a, b, c = cur.fetchone()
check("B: one row per newcomer and per email hash", a == b == c, (a, b, c))
for h in hot:
    tier = "ambassador" if hot.index(h) % 2 else "member"
    days, cap, vel = RULES[tier]
    cur.execute("select count(*) filter (where status='rewarded'), coalesce(sum(days_awarded) filter (where status='rewarded'),0), count(*) filter (where status in ('rewarded','capped')) from referrals where referrer_id=%s", (h,))
    paid, dsum, passed = cur.fetchone()
    cur.execute("select pro_until - (select min(decided_at) from referrals where referrer_id=%s and status='rewarded') from profiles where id=%s", (h, h))
    span = cur.fetchone()[0]
    check(f"B: hot {tier} {h[:6]}: passed velocity {passed} <= {vel}, paid {paid} <= {cap}, days {dsum}",
          passed <= vel and paid <= cap and dsum == paid * days)
    if paid:
        check(f"B: hot {h[:6]} pro_until = first award + {dsum} days (no lost update)",
              abs(span.total_seconds() - dsum * 86400) < 60, span)
cur.execute("""select ip_hash, count(*) from referrals where referrer_id = any(%s::uuid[]) and status in ('rewarded','capped')
               group by 1 having count(*) > %s""", (hot, IP_VELOCITY))
check("B: no network passed its 24 h limit", not cur.fetchall())
invariants("B")

# ============================================================================ C
print(f"\n=== C. performance with {args.perf_rows:,} extra referral rows ===")
t0 = time.time()
cur.execute("""
  create temp table bulk_users as select gen_random_uuid() id, now() - (random()*400 || ' days')::interval created_at
  from generate_series(1, %(n)s);
  insert into auth.users(id, created_at) select id, created_at from bulk_users;
  insert into profiles(id, email, role) select id, left(id::text, 8)||'@b.com', 'student' from bulk_users;
""", {"n": args.perf_rows})
cur.execute("""
  insert into referrals(referrer_id, referred_id, code, referred_email_hash, status, ip_hash, email_domain, created_at, decided_at, days_awarded)
  select refs.a[1 + g % 2000],
         b.id, 'AAAAAAAA', 'bulk-' || b.id, (array['rewarded','capped','rejected','held'])[1 + g % 4],
         'bulkip' || (g % 50000), case when g % 10 = 0 then 'd' || (g % 500) || '.org' end,
         now() - ((g % 2000) || ' hours')::interval, now() - ((g % 2000) || ' hours')::interval,
         case when g % 4 = 0 then 2 else 0 end
  from (select id, row_number() over () g from bulk_users) b,
       (select array_agg(id) a from (select id from auth.users where id not in (select id from bulk_users)
                                      order by created_at limit 2000) s) refs
  where not exists (select 1 from referrals r where r.referred_id = b.id);
  analyze;
""")
cur.execute("select count(*) from referrals"); total_rows = cur.fetchone()[0]
print(f"loaded in {time.time()-t0:.0f}s; referrals table = {total_rows:,} rows")
big = students[0]
plans = {}
for name, sql in {
    "referrer velocity": "select count(*) from referrals rf where rf.referrer_id = %s and rf.created_at > now() - interval '24 hours' and rf.status in ('rewarded','held','capped')",
    "network velocity": "select count(*) from referrals rf where rf.ip_hash = 'bulkip7' and rf.created_at > now() - interval '24 hours' and rf.status in ('rewarded','held','capped') and %s is not null",
    "month cap": "select count(*) from referrals where referrer_id = %s and status = 'rewarded' and decided_at >= now() - interval '30 days'",
    "idempotency": "select * from referrals where referred_id = %s or referred_email_hash = 'x' limit 1",
}.items():
    cur.execute("explain " + sql, (big,)); plan = "\n".join(r[0] for r in cur.fetchall())
    plans[name] = plan
    check(f"C: {name} uses an index (no full scan of {total_rows:,} rows)", "Seq Scan on referrals" not in plan, plan)
ref_pool = [s for s in students if M.prof[s]["status"] == "active" and M.users[s]["role"] == "student"]
lat = []
for i in range(2000):
    r = rng.choice(ref_pool); n = make_user()
    t = time.perf_counter()
    cur.execute("select * from referral_record(%s,%s,%s,%s,%s,%s,%s,%s,%s)", (r, n, M.prof[r]["code"], "perf-" + n, f"pnet{i}", "ua", None, None, IP_VELOCITY))
    cur.fetchone(); lat.append(time.perf_counter() - t)
lat.sort()
p50, p95 = lat[1000] * 1000, lat[1900] * 1000
print(f"referral_record on a {total_rows:,}-row table: p50 {p50:.2f} ms, p95 {p95:.2f} ms, max {lat[-1]*1000:.1f} ms")
check("C: referral_record p95 under 25 ms at this size", p95 < 25, p95)
invariants("C")

print("\nFAILED:", fails if fails else "none")
srv.cleanup() if hasattr(srv, "cleanup") else None
sys.exit(1 if fails else 0)
