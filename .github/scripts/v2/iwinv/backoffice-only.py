"""iwinv의 현행 Compose 설정을 유지하고 백오피스 앱만 교체한다."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile

ROOT = Path('/opt/catus-V2')
RUNTIME = ROOT / 'runtime'
COMPOSE = ROOT / 'infra/data/compose-data.yml'
SERVICE = 'backoffice-app'
CONTAINER = 'catus-data-iwinv-backoffice-app-1'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def docker(*args):
    # Compose 오류에 환경 값이 포함될 수 있어 원문을 출력하지 않는다.
    return subprocess.run(['docker', *args], check=True, capture_output=True,
                          text=True, timeout=300).stdout.strip()


def inspect(field, name=None):
    return docker('inspect', '--format', field, name or CONTAINER)


def compose(env, *args):
    return docker('compose', '-p', 'catus-data-iwinv', '--env-file', str(env),
                  '-f', str(COMPOSE), '--profile', 'backoffice', *args)


def check_image(manifest, slot, archive):
    require(slot in ('a', 'b') and manifest['slot'] == slot and
            manifest['platform'] == 'linux/amd64', '슬롯 또는 플랫폼 불일치')
    item = manifest['archives']['backoffice']
    require(item['key'] == f'images/{slot}/backoffice.tar.gz' and
            re.fullmatch(r'cattus-iwinv/backoffice:[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}', item['image']),
            '백오피스 이미지 식별자 불일치')
    require(0 < archive.stat().st_size == item['bytes'] <= 512 * 1024 * 1024, '이미지 크기 오류')
    digest = hashlib.sha256()
    with archive.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            digest.update(block)
    require(digest.hexdigest() == item['sha256'], '백오피스 이미지 체크섬 불일치')
    return item['image']


def setting(text, key):
    values = [line for line in text.splitlines() if line.startswith(key + '=')]
    require(len(values) == 1, f'{key} 항목 누락 또는 중복')
    return shlex.split(values[0].split('=', 1)[1])[0]


def runtime_file(path):
    p = Path(path).resolve(strict=True)
    require(p.is_file() and RUNTIME in p.parents, '운영 환경 파일 경로 오류')
    return p


def current():
    require('ROLE=data' in Path('/etc/catus-host-role').read_text().splitlines(), 'data 호스트 필요')
    require(Path('/var/lib/catus-V2').is_mount(), '데이터 볼륨 마운트 누락')
    label = '{{index .Config.Labels "com.docker.compose.project.environment_file"}}'
    env = runtime_file(inspect(label))
    require(inspect('{{index .Config.Labels "com.docker.compose.project.config_files"}}') == str(COMPOSE),
            '실행 중인 백오피스의 Compose 경로가 다릅니다')
    require(inspect('{{.State.Health.Status}}') == 'healthy', '기존 백오피스 상태 확인 실패')
    config = env.read_text()
    image = setting(config, 'BACKOFFICE_IMAGE')
    require(image == inspect('{{.Config.Image}}') and
            docker('image', 'inspect', '--format', '{{.Id}}', image) == inspect('{{.Image}}'),
            '복구용 이미지 불일치')
    require(compose(env, 'config', '--hash', SERVICE).split() ==
            [SERVICE, inspect('{{index .Config.Labels "com.docker.compose.config-hash"}}')],
            '기존 설정과 컨테이너 불일치')
    return env, image


def prepare(old, image, webhook):
    require(not webhook or re.fullmatch(r'https://discord\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+', webhook),
            'Discord 설정 형식 오류')
    config = old.read_text()
    original = runtime_file(setting(config, 'BACKOFFICE_ENV_FILE')).read_text()
    # 기존 파일을 덮어쓰지 않는다. 웹훅 시크릿이 없으면 기존 값을 보존한다.
    if webhook:
        original = re.sub(r'^DISCORD_AD_WEBHOOK_URL=.*$', '', original, flags=re.M)
        original += f"\nDISCORD_AD_WEBHOOK_URL='{webhook}'\n"
    folder = Path(tempfile.mkdtemp(prefix='backoffice-', dir=RUNTIME))
    env = folder / 'backoffice-iwinv.env'
    env.write_text(original)
    new = folder / 'compose-data-iwinv.env'
    for key, value in [('BACKOFFICE_IMAGE', image), ('BACKOFFICE_ENV_FILE', env)]:
        config = re.sub(rf'^{key}=.*$', f"{key}='{value}'", config, flags=re.M)
    new.write_text(config)
    (folder / 'previous-compose').write_text(str(old) + '\n')
    return new


def activate(env):
    compose(env, 'up', '-d', '--no-deps', '--no-build', '--pull', 'never',
            '--wait', '--wait-timeout', '180', SERVICE)
    require(inspect('{{.State.Health.Status}}') == 'healthy' and
            inspect('{{.Config.Image}}') == setting(env.read_text(), 'BACKOFFICE_IMAGE'),
            '백오피스 이미지 또는 상태 확인 실패')


def deploy(slot):
    old, old_image = current()
    manifest = json.loads(Path('release-iwinv.json').read_text())
    archive = Path('backoffice.tar.gz')
    image = check_image(manifest, slot, archive)
    require(image != old_image, '이미 같은 이미지가 배포되어 있습니다')
    new = prepare(old, image, Path('webhook').read_text().strip())
    compose(new, 'config', '--quiet')
    loaded = docker('load', '--input', str(archive)).splitlines()
    require('Loaded image: ' + image in loaded, '이미지 이름 불일치')
    require(docker('image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', image) == 'linux/amd64',
            '백오피스 이미지 플랫폼 오류')
    require(current() == (old, old_image), '배포 준비 중 운영 상태가 변경되었습니다')
    try:
        activate(new)
    except Exception:
        print('백오피스 교체 실패. 기존 설정으로 복구를 시도합니다.', file=sys.stderr)
        activate(old)
        print('기존 백오피스 복구 확인 완료', file=sys.stderr)
        raise
    print(f'백오피스 배포 및 상태 검사 완료: {image}')


if __name__ == '__main__':
    os.umask(0o077)
    try:
        deploy(sys.argv[1])
    except ValueError as error:
        sys.exit(str(error))
    except Exception as error:
        sys.exit(f'백오피스 배포 실패: {type(error).__name__}')
