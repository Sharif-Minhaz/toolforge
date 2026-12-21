#!/usr/bin/env bash
# Moves the ToolForge Supabase database (Prisma tables + auth users) from the
# old Supabase account's project to a new project in another account.
# Supabase Storage and Realtime are not used, so the database is all there is.
#
# Usage:  scripts/migrate-supabase.sh dump | restore | verify
#
# Needs: the supabase CLI (v3: `--remote=<url>`) and a running Docker that
# your user can reach. No `supabase login` is needed: every command connects
# with a database URL, never through an account.
#
# ── Runbook: which account, when ────────────────────────────────────────────
# Use two browser profiles (or one private window) so both Supabase accounts
# stay signed in at once; step 2 copies settings from one to the other.
#
# 1. NEW account (browser)
#    - Create the project. Region: South Asia (Mumbai), ap-south-1.
#      Set a database password and save it.
#    - Connect → "Session pooler" URI (…pooler.supabase.com:5432/postgres).
#      That is NEW_DB_URL. Not the 6543 transaction pooler, and not the
#      db.<ref>.supabase.co direct host: it is IPv6-only.
#
# 2. OLD account → NEW account (browser, side by side). The dump does not
#    carry project settings, so copy them by hand:
#    - Authentication → URL Configuration: Site URL, redirect URLs.
#    - Authentication → Providers → Google: reuse the same Google client ID
#      and secret, then in Google Cloud Console add
#      https://<new-ref>.supabase.co/auth/v1/callback to that client.
#    - Authentication → OAuth Server: enable it with the same settings.
#    - Email templates and SMTP, if customised.
#
# 3. OLD account: nothing to open. OLD_DB_URL is the DIRECT_URL already in
#    .env (session pooler, 5432). Do NOT reset the old database password:
#    the live site uses it until step 6.
#
# 4. Terminal, at a quiet hour. Rows written to the old project after the
#    dump are not copied.
#      export OLD_DB_URL='postgresql://postgres.<old-ref>:<pw>@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres'
#      export NEW_DB_URL='postgresql://postgres.<new-ref>:<pw>@aws-?-ap-south-1.pooler.supabase.com:5432/postgres'
#      scripts/migrate-supabase.sh dump
#      scripts/migrate-supabase.sh restore
#      scripts/migrate-supabase.sh verify
#    (Unset variables are asked for without echoing.)
#
# 5. NEW account (browser): Project Settings → API Keys. Copy the URL, the
#    publishable key and a secret key.
#
# 6. Vercel: set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
#    SUPABASE_SECRET_KEY, DATABASE_URL (6543, ?pgbouncer=true) and DIRECT_URL
#    (5432) to the new project's values, and deploy them together with
#    vercel.json's "bom1" region. Keep every salt and key in .env unchanged:
#    stored hashes only match those values. Update your local .env the same.
#    Then run `verify` again: a mismatch now means rows written to the old
#    project after the dump.
#
# 7. Users sign in again (new JWT secret); MCP connectors re-authorise (new
#    OAuth issuer). OLD account: pause the old project once the site has run
#    cleanly for a while; delete it later.
#
# The dump files hold every user's email and password hash. They are written
# to $MIGRATION_DIR (default ~/supabase-migration, mode 700), outside the
# repository. Delete that folder once the move is verified.
set -euo pipefail

DIR="${MIGRATION_DIR:-$HOME/supabase-migration}"
PG_IMAGE="postgres:17-alpine"

die() { printf 'error: %s\n' "$*" >&2; exit 1; }
say() { printf '\n== %s\n' "$*"; }

preflight() {
  command -v supabase >/dev/null || die "supabase CLI not found"
  command -v docker >/dev/null || die "docker not found"
  docker info >/dev/null 2>&1 ||
    die "Docker not reachable. Start it, or: sudo usermod -aG docker \$USER, then log out and back in"
}

# $1 = variable name, $2 = prompt label. Asks silently when unset.
need_url() {
  local name=$1
  if [[ -z "${!name:-}" ]]; then
    read -rsp "$2 session pooler URI: " "${name?}"
    echo
  fi
  export "${name?}"
  [[ "${!name}" == *pooler.supabase.com:5432/* ]] ||
    die "$name must be the Session pooler URI (…pooler.supabase.com:5432/postgres)"
}

# $1 = variable holding the URL; the rest goes to psql. The URL travels in the
# environment, not in argv, so it stays out of `ps`.
psql_on() {
  local name=$1
  shift
  PGURL="${!name}" docker run --rm -i --network host -e PGURL \
    -v "$DIR:/dump:ro" "$PG_IMAGE" \
    sh -c 'exec psql "$PGURL" -v ON_ERROR_STOP=1 "$@"' psql "$@"
}

project_ref() { local ref=${1#*://postgres.}; printf '%s' "${ref%%:*}"; }

cmd_dump() {
  need_url OLD_DB_URL "OLD project"
  mkdir -p "$DIR"
  chmod 700 "$DIR"
  say "Dumping $(project_ref "$OLD_DB_URL") into $DIR (read-only on the old project)"
  # No --role-only dump: ToolForge creates no roles of its own, and replaying the
  # platform roles' settings fails ("supabase_admin" is a reserved role).
  supabase db dump --remote="$OLD_DB_URL" -f "$DIR/schema.sql"
  # Data from public and auth only: storage is unused (every table empty), and
  # its platform tables refuse writes ("permission denied for table buckets_vectors").
  supabase db dump --remote="$OLD_DB_URL" -f "$DIR/data.sql" --use-copy --data-only --schema public,auth
  ls -lh "$DIR"
}

cmd_restore() {
  need_url NEW_DB_URL "NEW project"
  for f in schema data; do
    [[ -s "$DIR/$f.sql" ]] || die "$DIR/$f.sql missing: run dump first"
  done
  [[ "${OLD_DB_URL:-}" != "$NEW_DB_URL" ]] || die "OLD_DB_URL and NEW_DB_URL are the same"

  # Refuses a second run, and refuses the old project, which already has it.
  local has_schema
  has_schema=$(psql_on NEW_DB_URL -At -c "select to_regclass('public._prisma_migrations') is not null")
  [[ "$has_schema" == f ]] ||
    die "target already has the ToolForge schema; restore runs once, into an empty project"

  local ref
  ref=$(project_ref "$NEW_DB_URL")
  read -rp "Restore into ${NEW_DB_URL#*@}? Type the project ref '$ref' (not the project name) to continue: " answer
  [[ "$answer" == "$ref" ]] || die "cancelled"

  say "Restoring (one transaction: any error rolls everything back)"
  psql_on NEW_DB_URL --single-transaction \
    -f /dump/schema.sql \
    -c 'SET session_replication_role = replica' \
    -f /dump/data.sql
  say "Restored. Next: scripts/migrate-supabase.sh verify"
}

cmd_verify() {
  need_url OLD_DB_URL "OLD project"
  need_url NEW_DB_URL "NEW project"
  # One count query over every public and auth table of the old project, run
  # unchanged on both sides.
  local gen="select string_agg(format('select %L, count(*) from %I.%I', schemaname || '.' || tablename, schemaname, tablename), ' union all ' order by schemaname, tablename) from pg_tables where schemaname in ('public', 'auth')"
  local sql old new
  sql="$(psql_on OLD_DB_URL -At -c "$gen") order by 1"
  old=$(psql_on OLD_DB_URL -At -F ' ' -c "$sql")
  new=$(psql_on NEW_DB_URL -At -F ' ' -c "$sql")
  if diff <(echo "$old") <(echo "$new"); then
    say "Row counts match for all $(wc -l <<<"$old") tables"
  else
    die "row counts differ (< old, > new)"
  fi
}

case "${1:-}" in
  dump) preflight; cmd_dump ;;
  restore) preflight; cmd_restore ;;
  verify) preflight; cmd_verify ;;
  *) die "usage: $0 dump | restore | verify" ;;
esac
