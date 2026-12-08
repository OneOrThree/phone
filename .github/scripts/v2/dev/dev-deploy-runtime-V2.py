#!/usr/bin/env python3
"""고정된 main 산출물을 dev V2의 해당 런타임 VM에 적용한다."""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import tarfile
import time

ROOT = Path(__file__).resolve().parents[4]
BUCKET = 'gs://catus-dev-v2-deploy-201721380114'


class CommandError(RuntimeError):
    """종료 코드를 싣는 RuntimeError. ssh()가 255만 재시도하는 근거다."""

    def __init__(self, message, returncode):
        super().__init__(message)
        self.returncode = returncode


# dev_secret()이 돌려준 값과 생성한 env 값. 실패 메시지에서 가린다.
secret_values = set()


def secret_parts(text):
    """여러 줄 값은 stderr에 줄 조각으로 나온다. 줄 전체, KEY=VALUE의 값, 따옴표를 벗긴 값을 모두 후보로 삼는다."""
    parts = set()
    for line in text.splitlines():
        value = line.strip().partition('=')[2]
        parts |= {line.strip(), value, value.strip('\'"')}
    return parts


def remember_env_secrets(envs):
    """앱 payload는 JSON 한 줄이라 stdin 가리기가 값 단위로 닿지 않는다. 생성한 env 값을 미리 등록한다."""
    for text in envs.values(): secret_values.update(secret_parts(text))


def mask(text, data):
    """실패 메시지에서 시크릿 값과 이 호출의 stdin을 가린다."""
    # tar 묶음에는 시크릿이 없다. 줄을 후보로 삼으면 원격 오류의 경로까지 가려진다.
    stdin = b'' if not data or b'\0' in data else data
    candidates = secret_values | secret_parts(stdin.decode(errors='replace'))
    # 긴 값부터 가려야 일부만 남지 않는다. 4자 미만은 흔한 토큰이라 가리면 오탐이 더 크다.
    # 인코딩·이스케이프로 바뀐 값은 못 가린다.
    for value in sorted(candidates, key=len, reverse=True):
        if len(value) >= 4: text = text.replace(value, '***')
    return text


def command(args, *, data=None):
    result = subprocess.run(args, input=data, capture_output=True, check=False)
    if result.returncode:
        # 인자와 stdout에는 비밀이 섞일 수 있어 싣지 않는다. stderr 마지막 줄만, 비밀을 가려 남긴다.
        # ssh 자체가 실패하면 gcloud가 Recommendation 안내와 래퍼 오류를 덧붙인다. 원인은 그 앞줄이다.
        last = result.stderr.decode(errors='replace').partition('\nRecommendation:')[0].strip().splitlines()[-1:]
        detail = mask(last[0].strip(), data)[:300] if last else ''
        raise CommandError(f'dev V2 명령 실패: {args[0]} (종료 {result.returncode})' + (': ' + detail if detail else ''),
                           result.returncode)
    return result.stdout


# dev 비밀값 두 묶음 — GitHub 환경 dev-v2 의 시크릿(JSON 객체)이다. 워크플로가 환경 변수로 넘긴다.
# 2026-12-08 AWS Secrets Manager 에서 옮겼다(AWS 를 더 쓰지 않는다).
DEV_SECRETS = {'env-v2': 'DEV_V2_ENV_JSON', 'cicd-v2': 'DEV_V2_CICD_JSON'}


def dev_secret(name):
    if name not in DEV_SECRETS:
        raise ValueError('허용되지 않은 시크릿')
    raw = os.environ.get(DEV_SECRETS[name], '')
    if not raw.strip():
        raise ValueError(f'{DEV_SECRETS[name]} 환경 변수가 비어 있습니다(GitHub 환경 dev-v2 시크릿)')
    result = json.loads(raw)
    if not isinstance(result, dict): raise ValueError('시크릿이 JSON 객체가 아닙니다')
    for value in result.values():
        if isinstance(value, str): secret_values.update(secret_parts(value))
    return result


def validate_manifest(role, uri, manifest, archive):
    match = re.fullmatch(re.escape(BUCKET) + r'/releases/' + role + r'/([0-9a-f]{40}-[0-9]+-[0-9]+)/manifest\.json', uri)
    if not match or manifest.get('release_id') != match.group(1): raise ValueError('v2 릴리스 URI 오류')
    if manifest.get('environment') != 'dev-v2' or manifest.get('project') != 'project-cd783bdb-e03f-4e17-b74' or manifest.get('role') != role:
        raise ValueError('v2 대상이 아닙니다')
    revision = match.group(1).split('-')[0]
    if manifest.get('revision') != revision or manifest.get('archive_uri') != uri.rsplit('/', 1)[0] + '/runtime.tar':
        raise ValueError('릴리스 주소와 내용이 다릅니다')
    if hashlib.sha256(archive).hexdigest() != manifest.get('archive_sha256'):
        raise ValueError('런타임 묶음 해시 불일치')
    ancestor = subprocess.run(['git', 'merge-base', '--is-ancestor', revision, 'HEAD'], cwd=ROOT, capture_output=True)
    if ancestor.returncode: raise ValueError('현재 main에 포함된 릴리스가 아닙니다')
    expected = manifest.get('files')
    if not isinstance(expected, dict) or not expected: raise ValueError('파일 해시가 없습니다')
    tracked = command(['git', '-C', str(ROOT), 'ls-tree', '-r', '--name-only', revision, '--',
                       f'server/scripts/v2/dev/{role}/', 'server/scripts/v2/dev/common/',
                       '.github/scripts/v2/dev/dev-publish-runtime-V2.py']).decode().splitlines()
    if set(tracked) != set(expected): raise ValueError('main에 포함된 런타임 파일 목록과 다릅니다')
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:') as tar:
        members = tar.getmembers()
        if len(members) != len(expected) or len({m.name for m in members}) != len(members):
            raise ValueError('런타임 파일 목록이 다릅니다')
        for member in members:
            name = member.name
            allowed = name.startswith(f'server/scripts/v2/dev/{role}/') or name.startswith('server/scripts/v2/dev/common/') or name == '.github/scripts/v2/dev/dev-publish-runtime-V2.py'
            if not allowed or not member.isfile() or '..' in Path(name).parts or name not in expected or member.size > 5_000_000:
                raise ValueError('허용되지 않은 런타임 파일')
            data = tar.extractfile(member).read()
            if hashlib.sha256(data).hexdigest() != expected[name]: raise ValueError('파일 해시 불일치')
            tracked = command(['git', '-C', str(ROOT), 'show', revision + ':' + name])
            if hashlib.sha256(tracked).hexdigest() != expected[name]: raise ValueError('main 소스와 파일이 다릅니다')
    return revision, match.group(1)


ssh_key_ready = False
SSH_ATTEMPTS, SSH_RETRY_SECONDS = 3, 10


def ssh(host, remote, data=None):
    global ssh_key_ready
    args = ['gcloud', 'compute', 'ssh', host, '--project=project-cd783bdb-e03f-4e17-b74', '--zone=asia-northeast3-a',
            '--tunnel-through-iap', '--ssh-key-expire-after=1h', '--quiet', '--command']
    for attempt in range(1, SSH_ATTEMPTS + 1):
        try:
            if not ssh_key_ready:
                # 새 러너 첫 호출은 키 생성 출력이 stdout에 섞임. 먼저 소비.
                command(args + ['true'])
                ssh_key_ready = True
            return command(args + [remote], data=data)
        except CommandError as error:
            # 255는 ssh 연결·인증·IAP 실패나 접속 후 끊김이다. 저장소의 원격 스크립트는 1·2만 쓴다.
            # 원격 명령의 실패는 같은 명령을 한 번 더 돌리지 않도록 바로 올린다.
            if error.returncode != 255 or attempt == SSH_ATTEMPTS: raise
            print(f'{error} — {SSH_RETRY_SECONDS}초 뒤 재시도 ({attempt}/{SSH_ATTEMPTS})', flush=True)
            time.sleep(SSH_RETRY_SECONDS)


def redis_changes(previous_files, current_files):
    if previous_files is None: return {'shared', 'business'}
    changed = {name for name in set(previous_files) | set(current_files)
               if previous_files.get(name) != current_files.get(name)}
    prefix = 'server/scripts/v2/dev/redis/'
    roles = set()
    for name in changed:
        if name == prefix + 'shared.yml': roles.add('shared')
        elif name == prefix + 'business.yml': roles.add('business')
        else: return {'shared', 'business'}
    return roles


def deploy(role, uri, selection):
    if os.environ.get('GITHUB_REF') != 'refs/heads/main': raise ValueError('main 배포만 허용합니다')
    if role not in ('kafka', 'redis', 'postgres'): raise ValueError('허용되지 않은 런타임')
    if not re.fullmatch(re.escape(BUCKET) + '/releases/' + role + r'/[0-9a-f]{40}-[0-9]+-[0-9]+/manifest\.json', uri):
        raise ValueError('허용되지 않은 manifest 주소')
    manifest = json.loads(command(['gcloud', 'storage', 'cat', uri]))
    archive_uri = uri.rsplit('/', 1)[0] + '/runtime.tar'
    if manifest.get('archive_uri') != archive_uri: raise ValueError('런타임 묶음 주소가 다릅니다')
    archive = command(['gcloud', 'storage', 'cat', archive_uri])
    if len(archive) > 20_000_000: raise ValueError('런타임 묶음이 너무 큽니다')
    revision, release = validate_manifest(role, uri, manifest, archive)
    state_spec = importlib.util.spec_from_file_location('dev_state_v2', ROOT/'.github/scripts/v2/dev/dev-state-V2.py')
    state_store = importlib.util.module_from_spec(state_spec); state_spec.loader.exec_module(state_store)
    state_store.URI = f'{BUCKET}/deployments/{role}/current.json'
    previous, generation = state_store.read()
    if previous:
        if previous.get('role') != role or not re.fullmatch(r'[0-9a-f]{40}', previous.get('revision', '')):
            raise ValueError('기존 dev V2 성공 상태가 올바르지 않습니다')
        if subprocess.run(['git','merge-base','--is-ancestor',previous['revision'],revision],cwd=ROOT,capture_output=True).returncode:
            raise ValueError('오래된 런타임 릴리스는 적용할 수 없습니다')
    if role == 'redis':
        required = redis_changes(previous.get('files') if previous else None, manifest['files'])
        selected = {'shared','business'} if selection == 'all' else {selection}
        if not required.issubset(selected):
            raise ValueError('선택한 Redis에 누적 변경이 모두 포함되지 않습니다')
    config = dev_secret('cicd-v2')
    if config.get('environment') != 'dev-v2' or config.get('project') != 'project-cd783bdb-e03f-4e17-b74' or config.get('zone') != 'asia-northeast3-a':
        raise ValueError('dev V2 설정이 아닙니다')
    host_role = 'redis' if role == 'redis' else 'data'
    host = config['hosts'][host_role]
    expected_name = 'catus-dev-v2-' + host_role
    if host.get('name') != expected_name or not re.fullmatch(r'10\.30\.0\.[0-9]{1,3}', host.get('private_ip', '')):
        raise ValueError('대상 VM 정보가 다릅니다')
    actual = command(['gcloud', 'compute', 'instances', 'describe', expected_name, '--project=project-cd783bdb-e03f-4e17-b74',
                      '--zone=asia-northeast3-a', '--format=value(id)']).decode().strip()
    if actual != str(host['id']): raise ValueError('대상 VM ID가 다릅니다')
    # 이미지 버전 변경은 Kafka/DB 데이터 호환성 검토 없이 수행하지 않는다.
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:') as tar:
        if role == 'redis':
            image_files = [(name, f'server/scripts/v2/dev/redis/{name}.yml')
                           for name in ('shared', 'business')]
        else:
            image_files = [(role, f'server/scripts/v2/dev/{role}/compose.yml')]
        for name, file in image_files:
            config_text = tar.extractfile(file).read().decode()
            found = re.findall(r'(?m)^\s*image:\s*([^\s#]+)\s*$', config_text)
            if len(found) != 1: raise ValueError('런타임 이미지가 확정되지 않았습니다')
            container = {'kafka':'catus-dev-kafka-v2-kafka-1', 'postgres':'catus-dev-postgres-v2-postgres-1',
                         'shared':'catus-dev-redis-v2-shared-1', 'business':'catus-dev-redis-v2-business-1'}[name]
            cmd = ("if sudo docker inspect --format '{{.Config.Image}}' " + container +
                   ' 2>/dev/null; then :; else sudo docker info >/dev/null && echo __ABSENT__; fi')
            actual_image = ssh(expected_name, cmd).decode().strip()
            if actual_image != '__ABSENT__' and actual_image != found[0]:
                raise ValueError('런타임 이미지 변경은 별도 데이터 호환 계획이 필요합니다')
    destination = f'/opt/catus-dev-v2/releases/{role}/{release}'
    # tar는 위에서 경로·파일 타입·원본 SHA를 검증했다.
    ssh(expected_name, f'sudo install -d -m 700 {destination} && sudo tar -xf - -C {destination}', archive)
    root = destination + '/server/scripts/v2/dev'
    variables = {'HOST_PRIVATE_IP':host['private_ip']}
    if role == 'kafka':
        variables['KAFKA_HEALTHCHECK_FILE'] = root + '/kafka/healthcheck.sh'
        target = 'kafka'
    else:
        secret = dev_secret('env-v2')
        spec = importlib.util.spec_from_file_location('writer', ROOT/'.github/scripts/write-compose-env.py')
        w = importlib.util.module_from_spec(spec); spec.loader.exec_module(w)
        if role == 'redis':
            if selection not in ('shared', 'business', 'all'): raise ValueError('Redis 대상 오류')
            for name, content in (('shared', w.shared_redis_acl(secret)), ('business', w.business_redis_acl(secret))):
                # 실행별 경로. 같은 산출물 재배포도 마운트 변경으로 컨테이너 재생성, 새 ACL 적용.
                path = f"{destination}/{name}-{os.environ['GITHUB_RUN_ID']}-{os.environ['GITHUB_RUN_ATTEMPT']}.acl"
                ssh(expected_name, f'sudo install -m 600 -o 999 -g 999 /dev/stdin {path}', content.encode())
                variables[name.upper() + '_ACL_FILE'] = path
            target = 'redis-' + selection
        else:
            keys = ('POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD')
            w.require(secret, keys)
            content = ''.join(f'{k}={w.dotenv_quote(secret[k])}\n' for k in keys)
            env_path = f'{destination}/postgres.env'
            ssh(expected_name, f'sudo install -m 600 /dev/stdin {env_path}', content.encode())
            variables['POSTGRES_ENV_FILE'] = env_path
            target = 'postgres'
    env_args = ' '.join(shlex.quote(k + '=' + v) for k, v in sorted(variables.items()))
    try:
        ssh(expected_name, f'sudo env {env_args} {root}/common/apply.sh {target}')
        if role == 'kafka':
            ssh(expected_name, f'sudo {root}/kafka/prepare-topics.sh')
            ssh(expected_name, f'sudo {root}/kafka/verify.sh')
        elif role == 'postgres':
            ssh(expected_name, f'sudo {root}/postgres/verify.sh')
        else:
            selected = ('shared', 'business') if selection == 'all' else (selection,)
            for name in selected:
                password = secret['REDIS_REALTIME_PASSWORD' if name == 'shared' else 'BUSINESS_REDIS_PASSWORD']
                if not isinstance(password, str) or '\n' in password or '\r' in password:
                    raise ValueError('Redis 비밀번호 형식 오류')
                ssh(expected_name, f'sudo {root}/redis/verify.sh {name}', (password + '\n').encode())
    finally:
        if role == 'postgres': ssh(expected_name, f'sudo python3 -c "from pathlib import Path; Path(\'{destination}/postgres.env\').unlink(missing_ok=True)"')
    result = {'environment':'dev-v2','project':'project-cd783bdb-e03f-4e17-b74','role':role,'release_id':release,
              'revision':revision,'host_id':actual,'result':'healthy','files':manifest['files'],
              'selection':selection if role == 'redis' else role}
    # 성공 상태는 검증을 마친 뒤에만 기록하며, 다른 실행이 먼저 기록하면 덮어쓰지 않는다.
    state_store.write(result, generation)
    print(json.dumps({k:v for k,v in result.items() if k != 'files'}))


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--role', choices=['kafka','redis','postgres'], required=True)
    parser.add_argument('--manifest-uri', required=True)
    parser.add_argument('--selection', choices=['shared','business','all'], default='all')
    args = parser.parse_args()
    deploy(args.role, args.manifest_uri, args.selection)
