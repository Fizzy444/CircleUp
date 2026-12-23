#!/bin/sh
set -eu

BUCKET="${MEDIA_BUCKET:-circleup-media}"
ENDPOINT="http://localhost:4566"

aws --endpoint-url="$ENDPOINT" s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1 || \
  aws --endpoint-url="$ENDPOINT" s3api create-bucket --bucket "$BUCKET"

aws --endpoint-url="$ENDPOINT" s3api put-bucket-lifecycle-configuration \
  --bucket "$BUCKET" \
  --lifecycle-configuration '{"Rules":[{"ID":"expire-staging","Status":"Enabled","Filter":{"Prefix":"staging/"},"Expiration":{"Days":1}}]}'

aws --endpoint-url="$ENDPOINT" s3api put-bucket-cors \
  --bucket "$BUCKET" \
  --cors-configuration '{"CORSRules":[{"AllowedOrigins":["http://localhost:3001","http://localhost:3002"],"AllowedMethods":["PUT","GET","HEAD"],"AllowedHeaders":["*"],"ExposeHeaders":["ETag"]}]}'
