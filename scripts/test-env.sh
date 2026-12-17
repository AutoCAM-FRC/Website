#!/usr/bin/env bash
# Local AutoCAM test environment.
#
#   scripts/test-env.sh up      start Postgres, S3 mock and mail catcher; create the schema
#   scripts/test-env.sh dev     run the app on http://localhost:3100 against them (foreground)
#   scripts/test-env.sh seed    create a verified test account (app must be running)
#   scripts/test-env.sh down    stop the containers, keep the data
#   scripts/test-env.sh reset   stop and wipe all data
#   scripts/test-env.sh status  show what is running
#
# Everything here is a throwaway local value; nothing touches .env.local or any
# real service. Sent emails show up at http://localhost:8125.
set -euo pipefail
cd "$(dirname "$0")/.."

APP_PORT=3100
TEST_EMAIL="tester@autocam.test"
TEST_PASSWORD="autocam-test-1"

export DATABASE_URL="postgres://autocam:autocam@localhost:5433/autocam_test"
export ADMIN_DB_URL="$DATABASE_URL"
export BASE_URL="http://localhost:${APP_PORT}"
export BETTER_AUTH_SECRET="test-env-secret-not-for-production-0123456789"
export API_KEY_DIGEST_SECRET="test-env-digest-secret-0123456789"
export SMTP_HOST="127.0.0.1" SMTP_PORT="1125" SMTP_SENDER="AutoCAM <noreply@autocam.test>"
export AUTOCAM_BUCKET="autocam-test" AWS_REGION="us-east-1"
export AWS_ACCESS_KEY_ID="test" AWS_SECRET_ACCESS_KEY="test"
export AWS_ENDPOINT_URL_S3="http://localhost:9100" AWS_S3_FORCE_PATH_STYLE="true"

compose() { docker compose -f docker-compose.test.yml "$@"; }

up() {
  compose up -d --wait
  # Next.js loads .env.local without overriding variables already set above.
  npx drizzle-kit push --force >/dev/null
  echo "Ready. Run: scripts/test-env.sh dev   (then, in another terminal: scripts/test-env.sh seed)"
}

seed() {
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "${BASE_URL}/api/auth/sign-up/email" \
    -H 'content-type: application/json' -H "origin: ${BASE_URL}" \
    -d "{\"name\":\"Test User\",\"email\":\"${TEST_EMAIL}\",\"password\":\"${TEST_PASSWORD}\"}") || true
  if [ "$code" != "200" ]; then
    echo "Sign-up returned HTTP ${code}; the account may already exist, or the app is not running on ${BASE_URL}." >&2
  fi
  compose exec -T postgres psql -U autocam -d autocam_test -q \
    -c "UPDATE \"user\" SET email_verified = true WHERE email = '${TEST_EMAIL}';"
  echo "Test account: ${TEST_EMAIL} / ${TEST_PASSWORD}  (verified)"
}

case "${1:-}" in
  up) up ;;
  dev) exec npm run dev -- -p "$APP_PORT" ;;
  seed) seed ;;
  down) compose down ;;
  reset) compose down -v ;;
  status) compose ps ;;
  *) sed -n '2,12p' "$0"; exit 1 ;;
esac
