"""Attack test for supabase/migrations/50_referrals.sql, run against a throwaway real Postgres.

Starts a temporary Postgres (pixeltable-pgserver wheel), stubs the few Supabase
objects the migration needs (auth.users, auth.role(), profiles, roles), applies
the migration and tries to break it: replays, re-registering, loops, velocity,
caps, the 180-day ceiling, void, privileges and real concurrent races.

Setup (once):  pip install --target <libs> pixeltable-pgserver psycopg2-binary
Run:           python scripts/test_referrals_sql.py <libs> [migration.sql ...]   (default: 50, 51 and 52)
Nothing here touches the live database.
"""
import sys, os, threading, uuid, datetime, shutil, tempfile
libs = sys.argv[1]
migrations = sys.argv[2:] or ["supabase/migrations/50_referrals.sql", "supabase/migrations/51_referral_days.sql", "supabase/migrations/52_referral_friend_bonus_and_claims.sql"]
MEMBER_DAYS, AMBASSADOR_DAYS = 3, 5   # migration 51 (9 Dec 2026); were 2 and 3
sys.path.insert(0, libs)
import pixeltable_pgserver, psycopg2

data = tempfile.mkdtemp(prefix="pgref_")
srv = pixeltable_pgserver.get_server(data, cleanup_mode="stop")
uri = srv.get_uri()

def conn():
    c = psycopg2.connect(uri); c.autocommit = True; return c
db = conn(); cur = db.cursor()

cur.execute("""
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), email_confirmed_at timestamptz);
create function auth.role() returns text language sql as $$ select 'service_role' $$;
create table public.profiles (id uuid primary key references auth.users(id), email text, role text default 'student', pro_until timestamptz, full_name text);
""")
for migration in migrations:
    cur.execute(open(migration, encoding="utf8").read())
print("migrations applied OK:", ", ".join(m.rsplit("/", 1)[-1] for m in migrations))

now = datetime.datetime.now(datetime.timezone.utc)
def mkuser(age_days=30, role="student", email=None, pro_until=None, confirmed_age_days=None):
    """age_days may be fractional. The email is confirmed at creation unless confirmed_age_days says otherwise."""
    uid = str(uuid.uuid4())
    conf = age_days if confirmed_age_days is None else confirmed_age_days
    cur.execute("insert into auth.users(id, created_at, email_confirmed_at) values (%s, now() - make_interval(secs => %s), now() - make_interval(secs => %s))",
                (uid, age_days * 86400, conf * 86400))
    cur.execute("insert into public.profiles(id, email, role, pro_until) values (%s,%s,%s,%s)", (uid, email or uid[:8]+"@x.com", role, pro_until))
    return uid
def mkcode(uid, tier="member", status="active"):
    code = "".join(__import__("random").choice("23456789ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(8))
    cur.execute("insert into referral_profiles(user_id, code, tier, status, ambassador_since) values (%s,%s,%s,%s, case when %s='ambassador' then now() end)", (uid, code, tier, status, tier))
    return code
_created = {}
def created(uid):
    if uid not in _created:
        cur.execute("select created_at from auth.users where id=%s", (uid,)); _created[uid] = cur.fetchone()[0]
    return _created[uid]
def record(referrer, code, referred, email_hash=None, ip="ip1", precheck=None, c=None, domain=None):
    c = c or cur
    c.execute("select * from referral_record(%s,%s,%s,%s,%s,%s,%s,%s,%s)",
              (referrer, referred, code, email_hash or "h-"+referred, ip, "ua", precheck, domain, 5))
    return c.fetchone()   # (referral_id, status, days_awarded, reason)
def pro(uid):
    cur.execute("select pro_until from profiles where id=%s", (uid,)); return cur.fetchone()[0]
def days_from_now(ts):
    return (ts - datetime.datetime.now(datetime.timezone.utc)).total_seconds()/86400

fails = []
def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (("  -> " + str(detail)) if not cond else ""))
    if not cond: fails.append(name)

# 1 basic reward
A = mkuser(30); ca = mkcode(A); B = mkuser(0)
r = record(A, ca, B)
check(f"member gets {MEMBER_DAYS} days", r[1]=="rewarded" and r[2]==MEMBER_DAYS, r)
check(f"pro_until moved ~{MEMBER_DAYS} days", abs(days_from_now(pro(A))-MEMBER_DAYS) < 0.01, pro(A))

# 2 idempotent
r2 = record(A, ca, B)
check("second call same account: same row, no extra days", r2[0]==r[0] and abs(days_from_now(pro(A))-MEMBER_DAYS) < 0.01, (r2, pro(A)))

# 3 same person re-registering (new account, same email hash)
B2 = mkuser(0)
r3 = record(A, ca, B2, email_hash="h-"+B)
check("same email hash on a new account is not paid twice", r3[0]==r[0] and abs(days_from_now(pro(A))-MEMBER_DAYS) < 0.01, r3)

# 4 self referral
r4 = record(A, ca, A)
check("self referral rejected", r4[1]=="rejected", r4)
C = mkuser(0); r4b = record(A, ca, C, precheck="self_referral")
check("app-side precheck becomes a rejection", r4b[1]=="rejected" and r4b[3]=="self_referral", r4b)

# 5 loops: referred must be newer than referrer
MIN = 1 / 1440
X = mkuser(2 * MIN); cx = mkcode(X); Y = mkuser(10 * MIN)      # Y OLDER than X (both brand new)
r5 = record(X, cx, Y)
check("older account cannot be referred by a newer one (no loops)", r5[1]=="rejected" and r5[3]=="referrer_not_older", r5)
# mutual: A referred B earlier; now B tries to refer A
cb = mkcode(B); r5b = record(B, cb, A)
check("A->B then B->A rejected", r5b[1]=="rejected", r5b)

# 6 velocity hold + release
V = mkuser(30); cv = mkcode(V); outs=[]
for i in range(6):
    n = mkuser(0); outs.append(record(V, cv, n, ip=f"ipv{i}"))
check("first 5 rewarded, 6th held", [o[1] for o in outs]==["rewarded"]*5+["held"], [o[1] for o in outs])
before = days_from_now(pro(V))
cur.execute("select * from referral_release(%s)", (outs[5][0],)); rel = cur.fetchone()
check("admin release pays held referral", rel[0]=="rewarded" and rel[1]==MEMBER_DAYS and abs(days_from_now(pro(V))-before-MEMBER_DAYS)<0.01, rel)
cur.execute("select * from referral_release(%s)", (outs[5][0],))
check("releasing twice does not pay twice", abs(days_from_now(pro(V))-before-MEMBER_DAYS)<0.01)

# 7 monthly cap (10 for member)
M = mkuser(30); cm = mkcode(M)
for i in range(10):
    n = mkuser(0); record(M, cm, n, ip=f"ipm{i}")
    cur.execute("update referrals set created_at = now() - interval '3 days' where referrer_id=%s", (M,))   # keep velocity out of the way
n = mkuser(0); r7 = record(M, cm, n, ip="ipm-last")
check("11th signup in the month is capped, no days", r7[1]=="capped" and r7[2]==0, r7)
check(f"member earned exactly {10*MEMBER_DAYS} days", abs(days_from_now(pro(M))-10*MEMBER_DAYS)<0.01, days_from_now(pro(M)))

# 8 ceiling 180 days
K = mkuser(30, pro_until=now+datetime.timedelta(days=178.5)); ck = mkcode(K); n = mkuser(0)
r8 = record(K, ck, n)
check("ceiling trims the grant to 1 whole day", r8[1]=="rewarded" and r8[2]==1 and days_from_now(pro(K))<=180.001, (r8, days_from_now(pro(K))))
n = mkuser(0); r8b = record(K, ck, n, ip="ipk2")
check("at the ceiling a signup is capped, days unchanged", r8b[1]=="capped" and r8b[3]=="ceiling" and days_from_now(pro(K))<=180.001, (r8b, days_from_now(pro(K))))

# 9 ambassador: AMBASSADOR_DAYS days, cap 30, velocity 15
AM = mkuser(30); cam = mkcode(AM, tier="ambassador")
o = [record(AM, cam, mkuser(0), ip=f"ipa{i}") for i in range(15)]
check(f"ambassador: 15 in a day all rewarded at {AMBASSADOR_DAYS} days", all(x[1]=="rewarded" and x[2]==AMBASSADOR_DAYS for x in o), [x[1:3] for x in o])
o16 = record(AM, cam, mkuser(0), ip="ipa16")
check("ambassador: 16th in a day is held", o16[1]=="held", o16)

# 10 void claws back
cur.execute("select id from referrals where referrer_id=%s and status='rewarded' limit 1", (A,)); rid = cur.fetchone()[0]
cur.execute("select referral_void(%s, 'fraud')", (rid,))
check("void takes the days back", days_from_now(pro(A)) < 0.01 or pro(A) is None or days_from_now(pro(A)) <= 0.05, days_from_now(pro(A)))
cur.execute("select status from referrals where id=%s", (rid,))
check("voided status recorded", cur.fetchone()[0]=="voided")

# 11 suspended / non student referrers
S = mkuser(30); cs = mkcode(S, status="suspended"); r11 = record(S, cs, mkuser(0))
check("suspended referrer earns nothing", r11[1]=="rejected" and r11[3]=="referrer_suspended", r11)
T = mkuser(30, role="teacher"); ct = mkcode(T); r11b = record(T, ct, mkuser(0))
check("teacher referrer earns nothing", r11b[1]=="rejected" and r11b[3]=="referrer_not_student", r11b)
r11c = record(A, "ZZZZ2222", mkuser(0))
check("wrong code for the referrer is invalid", r11c[1]=="rejected" and r11c[3]=="invalid_code", r11c)

# 12 network velocity across referrers (5 per ip)
outs=[]
for i in range(6):
    R = mkuser(30); cr = mkcode(R); outs.append(record(R, cr, mkuser(0), ip="shared-ip"))
check("6th referral from one network in 24h is held", [o[1] for o in outs]==["rewarded"]*5+["held"], [o[1] for o in outs])

# 13 concurrency: same newcomer + same email, 12 parallel calls from different referrers
P = [mkuser(30) for _ in range(12)]; pc = [mkcode(p) for p in P]; newbie = mkuser(0); created(newbie)
res = []; lock = threading.Lock()
def worker(i):
    c = conn(); k = c.cursor()
    try:
        out = record(P[i], pc[i], newbie, email_hash="h-race", ip=f"ipr{i}", c=k)
        with lock: res.append(out)
    except Exception as e:
        with lock: res.append(("ERR", str(e)))
    finally: c.close()
ts = [threading.Thread(target=worker, args=(i,)) for i in range(12)]
[t.start() for t in ts]; [t.join() for t in ts]
cur.execute("select count(*), count(*) filter (where status='rewarded') from referrals where referred_email_hash='h-race'")
tot, paid = cur.fetchone()
check("12 racing referrers: exactly one referral row and one reward", tot==1 and paid==1, (tot, paid, res[:3]))
check("no racing call errored", not any(x[0]=="ERR" for x in res), [x for x in res if x[0]=="ERR"][:2])

# 14 same referrer racing for the cap (member, 9 already paid, 5 parallel new signups): at most 10 paid
Q = mkuser(30); cq = mkcode(Q)
for i in range(9):
    record(Q, cq, mkuser(0), ip=f"ipq{i}")
    cur.execute("update referrals set created_at = now() - interval '3 days' where referrer_id=%s", (Q,))
news = [mkuser(0) for _ in range(5)]; [created(x) for x in news]; res=[]
def w2(i):
    c = conn(); k = c.cursor()
    try:
        out = record(Q, cq, news[i], ip=f"ipqq{i}", c=k)
        with lock: res.append(out)
    finally: c.close()
ts = [threading.Thread(target=w2, args=(i,)) for i in range(5)]
[t.start() for t in ts]; [t.join() for t in ts]
cur.execute("select count(*) from referrals where referrer_id=%s and status='rewarded'", (Q,))
check("racing signups cannot exceed the monthly cap of 10", cur.fetchone()[0]==10)
check(f"and total days = {10*MEMBER_DAYS}", abs(days_from_now(pro(Q))-10*MEMBER_DAYS)<0.01, days_from_now(pro(Q)))

# 15 ambassador approval
U = mkuser(30); cu = mkcode(U)
cur.execute("insert into ambassador_applications(user_id, institution_type, school, reason, social_consent) values (%s,'school','Dhaka College','I will tell my whole class about GradeMax', true) returning id", (U,))
aid = cur.fetchone()[0]
cur.execute("select ambassador_approve(%s, %s)", (aid, A)); ok = cur.fetchone()[0]
cur.execute("select tier, social_mention_ok from referral_profiles where user_id=%s", (U,))
check("approval makes an ambassador", ok is True and cur.fetchone()==("ambassador", True))
cur.execute("select ambassador_approve(%s, %s)", (aid, A))
check("approving twice is a no-op", cur.fetchone()[0] is False)
try:
    cur.execute("insert into ambassador_applications(user_id, institution_type, school, reason) values (%s,'school','X school','twenty characters or more here'), (%s,'school','X school','twenty characters or more here')", (A, A)); dup=False
except Exception: dup=True
check("only one pending application per student", dup)


# 17 junk signups cannot push a referrer into review (velocity ignores rejected rows)
J = mkuser(30); cj = mkcode(J)
for i in range(8):
    record(J, cj, mkuser(0), ip=f"ipj{i}", precheck="disposable_email")
rj = record(J, cj, mkuser(0), ip="ipj-real")
check("8 refused junk signups do not trigger the velocity hold", rj[1]=="rewarded", rj)
# the same for a shared network
for i in range(7):
    J2 = mkuser(30); record(J2, mkcode(J2), mkuser(0), ip="junk-net", precheck="disposable_email")
J3 = mkuser(30); rj3 = record(J3, mkcode(J3), mkuser(0), ip="junk-net")
check("refused junk from one network does not hold a real signup there", rj3[1]=="rewarded", rj3)

# 18 admin actions report no-ops and cannot rewrite a refusal
cur.execute("select id from referrals where status='rejected' limit 1"); rej_id = cur.fetchone()[0]
cur.execute("select referral_void(%s, 'x')", (rej_id,))
check("a refused referral cannot be voided", cur.fetchone()[0] is False)
cur.execute("select status from referrals where id=%s", (rej_id,))
check("and it stays rejected", cur.fetchone()[0]=="rejected")
cur.execute("select referral_reject(%s, 'x')", (rej_id,))
check("rejecting a non-held referral reports false", cur.fetchone()[0] is False)
cur.execute("select referral_void(%s, 'x')", (str(uuid.uuid4()),))
check("voiding an unknown id reports false", cur.fetchone()[0] is False)
cur.execute("select id from referrals where status='held' limit 1"); held_id = cur.fetchone()[0]
cur.execute("select referral_reject(%s, 'farmed')", (held_id,))
check("rejecting a held referral works", cur.fetchone()[0] is True)

# 19 releasing a held referral after the cap is full gives a capped answer, not extra days
W = mkuser(30); cw = mkcode(W)
for i in range(10):
    record(W, cw, mkuser(0), ip=f"ipw{i}")
    cur.execute("update referrals set created_at = now() - interval '3 days' where referrer_id=%s", (W,))
cur.execute("update referral_profiles set status='active' where user_id=%s", (W,))
# force a held row for W, then release it with the cap already full
nW = mkuser(0)
cur.execute("insert into referrals(referrer_id, referred_id, code, referred_email_hash, status, reason) values (%s,%s,%s,%s,'held','velocity_referrer') returning id", (W, nW, cw, "h-"+nW))
hid = cur.fetchone()[0]; before = pro(W)
cur.execute("select * from referral_release(%s)", (hid,)); rr = cur.fetchone()
check("release with a full month is capped and adds no days", rr[0]=="capped" and pro(W)==before, rr)

# 20 approving an application never lifts a suspension
Z = mkuser(30); cz = mkcode(Z, status="suspended")
cur.execute("insert into ambassador_applications(user_id, institution_type, school, reason) values (%s,'school','Notre Dame','I run the science club and will share it widely') returning id", (Z,))
zid = cur.fetchone()[0]
cur.execute("select ambassador_approve(%s, %s)", (zid, A))
cur.execute("select tier, status from referral_profiles where user_id=%s", (Z,))
check("approval keeps a suspended student suspended", cur.fetchone()==("ambassador","suspended"))
zn = mkuser(0); rz = record(Z, cz, zn)
check("a suspended ambassador still earns nothing", rz[1]=="rejected", rz)


# 21 catch-all farming: 3rd signup from one uncommon domain in a day is held
D = mkuser(30); cd = mkcode(D)
dd = [record(D, cd, mkuser(0), ip=f"ipd{i}", domain="catchall.xyz") for i in range(3)]
check("3rd signup from one uncommon domain is held", [x[1] for x in dd]==["rewarded","rewarded","held"], [x[1:4] for x in dd])
d2 = record(D, cd, mkuser(0), ip="ipd-gmail", domain=None)
check("a mainstream-provider signup is unaffected", d2[1]=="rewarded", d2)

# 22 the function reads the accounts' ages itself (the caller cannot lie about them)
OLD = mkuser(2 * MIN); NEWR = mkuser(40 * MIN); cn2 = mkcode(OLD)
rn = record(OLD, cn2, NEWR)
check("a referred account older than the referrer is refused (age read inside SQL)", rn[1]=="rejected" and rn[3]=="referrer_not_older", rn)

# 23 an application from a teacher cannot be approved
TT = mkuser(30, role="teacher"); mkcode(TT)
cur.execute("insert into ambassador_applications(user_id, institution_type, school, reason) values (%s,'coaching','Some Coaching','I teach and want the badge as well ok') returning id", (TT,))
tid = cur.fetchone()[0]
cur.execute("select ambassador_approve(%s, %s)", (tid, A))
check("a teacher cannot be approved as ambassador", cur.fetchone()[0] is False)

# 24 ambassadors must come from a school or a coaching centre (enforced by the table)
for bad_type in (None, "university", ""):
    try:
        cur.execute("insert into ambassador_applications(user_id, institution_type, school, reason) values (%s,%s,'Somewhere','twenty characters or more here')", (mkuser(30), bad_type)); ok_ins = True
    except Exception:
        ok_ins = False
    check(f"application with institution type {bad_type!r} is refused", not ok_ins)

# 25 a referral link only counts at sign-up: existing accounts signing in through it earn nobody anything
E = mkuser(30); ce = mkcode(E); before_e = pro(E)
def rows_for(uid):
    cur.execute("select count(*) from referrals where referred_id=%s", (uid,)); return cur.fetchone()[0]
old_login = mkuser(2)                                   # made and confirmed two days ago
r25 = record(E, ce, old_login)
check("existing account (2 days old) signing in via a link is refused", r25[1]=="rejected" and r25[3]=="not_new_signup", r25)
check("and no referral row is written for it", rows_for(old_login)==0)
week_old = mkuser(8, confirmed_age_days=0)              # confirmed now, but made 8 days ago
r25b = record(E, ce, week_old)
check("an account older than 7 days is refused even if confirmed now", r25b[3]=="not_new_signup", r25b)
hour_old = mkuser(61 * MIN)                             # just outside the 60-minute sign-up window
r25c = record(E, ce, hour_old)
check("confirmed 61 minutes ago is refused", r25c[3]=="not_new_signup", r25c)
unconf = mkuser(0); cur.execute("update auth.users set email_confirmed_at = null where id=%s", (unconf,))
r25d = record(E, ce, unconf)
check("an unconfirmed account is refused", r25d[3]=="not_new_signup", r25d)
late_conf = mkuser(300 * MIN, confirmed_age_days=5 * MIN)  # signed up 5 hours ago, confirmed the email just now
r25e = record(E, ce, late_conf)
check("signing up, then confirming hours later, still counts", r25e[1]=="rewarded" and r25e[2]==MEMBER_DAYS, r25e)
check("only that one paid", abs(days_from_now(pro(E)) - MEMBER_DAYS) < 0.01 and before_e is None, days_from_now(pro(E)))
cur.execute("update auth.users set email_confirmed_at = now() - interval '3 hours' where id=%s", (late_conf,))
r25f = record(E, ce, late_conf)
check("a later sign-in by that friend replays the first answer, nothing more", r25f[0]==r25e[0] and abs(days_from_now(pro(E)) - MEMBER_DAYS) < 0.01, r25f)
cur.execute("select * from referral_record(%s,%s,%s,%s,%s,%s,%s,%s,%s)", (E, str(uuid.uuid4()), ce, "h-ghost", "ipg", "ua", None, None, 5))
check("an account id that does not exist is refused", cur.fetchone()[3]=="not_new_signup")

# 16 privileges: nobody but service_role (the signature gains p_late_claim in migration 52)
cur.execute("select oid::regprocedure::text from pg_proc where proname = 'referral_record'")
sigs = [r[0] for r in cur.fetchall()]
check("exactly one referral_record exists", len(sigs) == 1, sigs)
sig = sigs[0]
cur.execute("select has_function_privilege('anon',%s,'execute'), has_function_privilege('authenticated',%s,'execute'), has_function_privilege('service_role',%s,'execute')", (sig, sig, sig))
check("only service_role can run referral_record", cur.fetchone()==(False, False, True))
cur.execute("select has_table_privilege('authenticated','referrals','select'), has_table_privilege('anon','referral_profiles','select')")
check("clients cannot read referral tables", cur.fetchone()==(False, False))

# 17 migration 52: the friend gets days too, and a code can be claimed after sign-up
if any(m.endswith("52_referral_friend_bonus_and_claims.sql") for m in migrations):
    FRIEND_DAYS = 3
    def friend_paid(rid):
        cur.execute("select friend_days_awarded from referrals where id=%s", (rid,)); return cur.fetchone()[0]
    def record_late(referrer, code, referred, late=True):
        cur.execute("select * from referral_record(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                    (referrer, referred, code, "h-"+referred, "ip-late-"+referred[:6], "ua", None, None, 5, late))
        return cur.fetchone()
    F = mkuser(60); cf = mkcode(F)
    pal = mkuser(0)
    rp = record(F, cf, pal, ip="ip-friend-1")
    check("52: rewarded referral pays the referrer", rp[1]=="rewarded" and rp[2]==MEMBER_DAYS, rp)
    check("52: and pays the friend 3 days", len(rp)==5 and rp[4]==FRIEND_DAYS and abs(days_from_now(pro(pal)) - FRIEND_DAYS) < 0.01, (rp, pro(pal)))
    rp2 = record(F, cf, pal, ip="ip-friend-1")
    check("52: a replay pays the friend nothing more", rp2[0]==rp[0] and abs(days_from_now(pro(pal)) - FRIEND_DAYS) < 0.01, rp2)
    wp = mkuser(0, pro_until=now + datetime.timedelta(days=7))   # friend already holds the 7-day welcome pack
    rw = record(F, cf, wp, ip="ip-friend-2")
    check("52: the friend's days stack on top of the welcome pack", abs(days_from_now(pro(wp)) - 7 - FRIEND_DAYS) < 0.01, days_from_now(pro(wp)))
    full = mkuser(0, pro_until=now + datetime.timedelta(days=179))
    rf = record(F, cf, full, ip="ip-friend-3")
    check("52: the friend's bonus respects the 180-day ceiling", rf[4]==1 and days_from_now(pro(full)) <= 180.01, (rf, days_from_now(pro(full))))
    cur.execute("select referral_void(%s, 'test')", (rw[0],))
    check("52: a void takes back the friend's bonus too", abs(days_from_now(pro(wp)) - 7) < 0.01, days_from_now(pro(wp)))
    junk = mkuser(0)
    rj = record(F, "WRONGCOD", junk, ip="ip-friend-4")
    check("52: a refused referral pays the friend nothing", rj[1]=="rejected" and rj[4]==0 and pro(junk) is None, rj)
    G = mkuser(60); cg = mkcode(G)
    held = []
    for i in range(6):
        u = mkuser(0); held.append((u, record(G, cg, u, ip="ip-held-%d" % i)))
    hu, hr = held[-1]
    check("52: the 6th signup in a day is held, friend unpaid", hr[1]=="held" and hr[4]==0 and pro(hu) is None, hr)
    cur.execute("select * from referral_release(%s)", (hr[0],))
    check("52: release pays the friend", friend_paid(hr[0])==FRIEND_DAYS and abs(days_from_now(pro(hu)) - FRIEND_DAYS) < 0.01, friend_paid(hr[0]))
    H = mkuser(60); ch = mkcode(H)
    late = mkuser(2)                                   # joined and confirmed 2 days ago, never attributed
    r_no = record(H, ch, late)
    check("52: without the late flag a 2-day-old account is still refused", r_no[3]=="not_new_signup", r_no)
    r_yes = record_late(H, ch, late)
    check("52: a late claim within 7 days is accepted and pays both", r_yes[1]=="rewarded" and r_yes[2]==MEMBER_DAYS and r_yes[4]==FRIEND_DAYS, r_yes)
    old8 = mkuser(8)
    r_old = record_late(H, ch, old8)
    check("52: a late claim for an account older than 7 days is refused", r_old[3]=="not_new_signup", r_old)
    pre = mkuser(1)
    cur.execute("update auth.users set created_at = timestamptz '2026-12-01', email_confirmed_at = timestamptz '2026-12-01' where id=%s", (pre,))
    r_pre = record_late(H, ch, pre)
    check("52: a late claim for a pre-launch account is refused", r_pre[3]=="not_new_signup", r_pre)
    unc = mkuser(1); cur.execute("update auth.users set email_confirmed_at = null where id=%s", (unc,))
    r_unc = record_late(H, ch, unc)
    check("52: a late claim for an unconfirmed account is refused", r_unc[3]=="not_new_signup", r_unc)
    newer_ref = mkuser(0.5); cn = mkcode(newer_ref)
    older_friend = mkuser(1)
    r_loop = record_late(newer_ref, cn, older_friend)
    check("52: a late claim still needs the referrer to be older", r_loop[3]=="referrer_not_older", r_loop)
    try_wrong = mkuser(1)
    r_w1 = record_late(newer_ref, cn, try_wrong)          # a code from an account newer than the student
    cur.execute("select count(*) from referrals where referred_id=%s", (try_wrong,)); n_w = cur.fetchone()[0]
    check("52: a refused late claim writes no row", r_w1[1]=="rejected" and r_w1[3]=="referrer_not_older" and n_w==0, (r_w1, n_w))
    r_w2 = record_late(H, ch, try_wrong)
    check("52: so the student can then use their real friend's code", r_w2[1]=="rewarded" and r_w2[4]==FRIEND_DAYS, r_w2)
    r_again = record_late(F, cf, late)
    check("52: an account already referred cannot claim a second code", r_again[0]==r_yes[0], r_again)
    for fn in ("referral_friend_days()", "_referral_friend_bonus(uuid)", "_referral_award(uuid)", "_referral_award_core(uuid)"):
        cur.execute("select has_function_privilege('anon',%s,'execute'), has_function_privilege('authenticated',%s,'execute')", (fn, fn))
        check("52: clients cannot run " + fn, cur.fetchone()==(False, False))

print("\nFAILED:", fails if fails else "none")
srv.cleanup() if hasattr(srv, "cleanup") else None
sys.exit(1 if fails else 0)
