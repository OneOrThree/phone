#!/usr/bin/env bash
# iwinv 호스트의 infra(976e65b)는 유지하고 이번 실행의 복사본에만 변경을 적용한다.
set -euo pipefail
bundle="$(cd "$(dirname "$0")" && pwd)"
source_dir="${1:?infra 경로 필요}"
dest="${2:?배포용 임시 경로 필요}"
mkdir "$dest"
mkdir "$dest/scripts" "$dest/templates"
cp "$source_dir/scripts/deploy-iwinv.py" "$dest/scripts/"
cp "$source_dir/templates/"{env_writer-V2.py,gateway-V2.conf,nginx.conf-V2.template,backoffice-nginx-V2.conf} "$dest/templates/"
cd "$dest"
if ! shasum -a 256 -c "$bundle/commerce.sha256" >/dev/null 2>&1; then
  shasum -a 256 -c "$bundle/base.sha256"
  patch -f -F 0 -p1 < "$bundle/commerce.patch"
fi
shasum -a 256 -c "$bundle/commerce.sha256"
