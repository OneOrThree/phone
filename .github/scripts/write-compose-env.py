#!/usr/bin/env python3
"""Secrets Manager JSON을 Docker Compose용 dotenv 파일로 원자적으로 쓴다."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
from pathlib import Path
from typing import Any


REQUIRED_KEYS = (
    "REDIS_DATA_PASSWORD", "REDIS_REALTIME_PASSWORD",
    "POSTGRES_DB",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "JWT_SECRET",
    "GOOGLE_CLIENT_ID",
    "APPLE_CLIENT_ID",
    "FCM_PROJECT_ID",
    "FCM_SERVICE_ACCOUNT_JSON",
)

# legacy(data-api-cd 가 쓰는 공유 dev.env)가 «있으면 옮기는» 값. 이 파일은 컨테이너 env_file 이 아니라 compose 보간
# 입력이라 compose 가 ${...} 로 참조하는 키만 컨테이너에 닿는다(dev.yml·realtime.yml). 비어 있을 때의 동작은
# server/scripts/README.md 「시크릿·스위치」 표. 필수로 올리지 않는 이유: 넣기 전 배포가 막히면 안 된다.
LEGACY_OPTIONAL_KEYS = (
    "REDIS_DATA_PASSWORD", "REDIS_REALTIME_PASSWORD",
    "FOCUS_LIVE_ACTIVITY_APNS_TEAM_ID", "FOCUS_LIVE_ACTIVITY_APNS_KEY_ID",
    "FOCUS_LIVE_ACTIVITY_APNS_KEY_BASE64",
    "FOCUS_PRESENCE_ENABLED",
    # docker-compose.realtime.yml — GROMO-1954 Data 사건 수신 · GROMO-1775 우체통 · R-1 Kafka 입구
    "SVC_TOKEN_DATA_TO_REALTIME", "SVC_TOKEN_BIZ_TO_REALTIME",
    # GROMO-2182 Realtime → Data 내부 조회(응원 인가·받는 사람 기준 차단) 대상과 차단 필터 스위치.
    "REALTIME_AUTHORIZATION_DATA_URL", "REALTIME_BLOCKS_FILTER_ENABLED",
    "REALTIME_EVENTS_KAFKA_ENABLED", "KAFKA_BOOTSTRAP_SERVERS", "CHAT_POSTGRES_DB",
    # GROMO-2342 채팅 이력 인가 예산 — ON 모드 대기·허용 캐시 TTL, OFF 모드 GroupClient 동시 상한(전부 기본값 있음).
    "REALTIME_AUTHORIZATION_WAIT_TIMEOUT", "REALTIME_AUTHORIZATION_CACHE_TTL_SECONDS", "CHAT_DATA_API_MAX_CONCURRENCY",
    # GROMO-2341 STOMP heartbeat(서버 송신·클라이언트 기대 주기 ms). 기본 10000 — 앱 10s/10s 와 같아야 한다.
    "CHAT_WEBSOCKET_HEARTBEAT_SERVER_MS", "CHAT_WEBSOCKET_HEARTBEAT_CLIENT_MS",
    # GROMO-2339 섬 이동 다중 인스턴스 스위치 — 기본 ON(단일 인스턴스에서도 Redis 리스·채널을 탄다). 끄려면 false.
    "REALTIME_MOVEMENT_MULTI_INSTANCE_ENABLED",
    # GROMO-2193 Grafana 관리자 비밀번호 — 없으면 쓰지 않는다. 기본 admin 을 채우면 호스트에 열린 Grafana(3000)가 admin/admin 으로 뜬다.
    # 없을 때의 실패는 docker-compose.observability.yml 의 ${GRAFANA_ADMIN_PASSWORD:?} 가 맡아 관측 스택만 멈춘다.
    # 필수로 올리지 않는 이유: 올리면 관측과 무관한 dev 배포·secrets-check 가 전부 이 키 때문에 막힌다.
    "GRAFANA_ADMIN_PASSWORD",
)

# legacy(dev 전용) 에서 «비면 배포 차단» 으로 올린 값. GROMO-2224.
# CHAT_WS_ALLOWED_ORIGINS: 비면 realtime 이 앱 접속까지 403 (10/1 Origin 사고, GROMO-2175). dev SM 에 들어간 뒤 필수로 올림.
# Realtime 섬 멤버십 조회는 내부 API를 쓰므로 서비스 자격도 모든 배포에서 필요하다.
LEGACY_REQUIRED_KEYS = REQUIRED_KEYS + ("CHAT_WS_ALLOWED_ORIGINS", "SVC_TOKEN_REALTIME_TO_DATA")
DATA_REQUIRED_PROFILES = ("satellites", "realtime-authorization")

# legacy는 현재 data-api-cd 호출과 호환된다. 신규 서비스는 공유 SecretString을 받아도
# 자기 허용목록만 내보낸다. prod의 전체 env_file 주입을 새 서비스에 복제하지 않는다.
SERVICE_REQUIRED_KEYS = {
    "data-api": (
        "API_DB_URL", "API_DB_USERNAME", "API_DB_PASSWORD",
        "SVC_TOKEN_BIZ_TO_DATA", "SVC_TOKEN_NOTI_TO_DATA", "SVC_TOKEN_REALTIME_TO_DATA",
        "SVC_TOKEN_DATA_TO_NOTI",
        "LINK_BASE_URL", "NOTIFICATION_BASE_URL", "KAFKA_BOOTSTRAP_SERVERS",
    ),
    "business-api": (
        "JWT_SECRET", "SVC_TOKEN_BIZ_TO_DATA", "SVC_TOKEN_BIZ_TO_NOTI",
        "DATA_API_BASE_URL", "NOTIFICATION_BASE_URL",
        "BUSINESS_REDIS_PASSWORD",
        # GROMO-1775 우체통 — 실시간 서버 주소·전용 토큰(A22 ㊀: Data·알림 토큰과 분리). 빠지면
        # InternalHttpClient 가 부팅에서 fail-fast 하므로 env 생성 단계가 먼저 막는다.
        "REALTIME_BASE_URL", "SVC_TOKEN_BIZ_TO_REALTIME",
        # GROMO-1908 로그인 시도 자격 digest 비밀. JWT_SECRET 과 «다른 값»(계정 LLD §3).
        # 없으면 Business 가 부팅에서 fail-fast 한다(CredentialDigest).
        "LOGIN_ATTEMPT_DIGEST_SECRET",
        # GROMO-1759 목록 커서 서명키. 커서 서명기는 항상 있고(티켓 2535 — 켜는 스위치를 걷었다) 키가
        # 없거나 짧으면 Business 가 부팅에서 fail-fast 한다. 여기서 먼저 막으면 배포 «전에» 실패한다
        # (application-{dev,prod}.yml 의 자리표시자는 그래서 기본값이 없다).
        "BUSINESS_CURSOR_KEY_V1",
    ),
    "notification": (
        "NOTI_DB_URL", "NOTI_DB_USERNAME", "NOTI_DB_PASSWORD",
        "FCM_PROJECT_ID", "FCM_SERVICE_ACCOUNT_JSON", "SVC_TOKEN_BIZ_TO_NOTI",
        "SVC_TOKEN_DATA_TO_NOTI", "SVC_TOKEN_CONSOLE_TO_NOTI", "SVC_TOKEN_NOTI_TO_DATA",
        "DATA_API_BASE_URL", "KAFKA_BOOTSTRAP_SERVERS",
    ),
}
TRANSITION_KEYS = (
    "JWT_SECRET", "GOOGLE_CLIENT_ID", "APPLE_CLIENT_ID", "FCM_PROJECT_ID", "FCM_SERVICE_ACCOUNT_JSON",
)
ANALYTICS_KEYS = (
    "GA4_FIREBASE_APP_ID", "GA4_APP_API_SECRET", "GA4_WEB_MEASUREMENT_ID", "GA4_WEB_API_SECRET",
)
OBSERVABILITY_KEYS = (
    "DD_AGENT_HOST", "DD_ENV", "DD_SERVICE", "DD_VERSION", "DD_TRACE_SAMPLE_RATE",
    "DD_LOGS_INJECTION", "DD_RUNTIME_METRICS_ENABLED",
)
SERVICE_OPTIONAL_KEYS = {
    "data-api": ANALYTICS_KEYS + (
        # 집중 상태 FCM은 Data에서 발송하므로 final 단계에도 보존한다.
        "FCM_PROJECT_ID", "FCM_SERVICE_ACCOUNT_JSON",
        "FOCUS_LIVE_ACTIVITY_APNS_TEAM_ID", "FOCUS_LIVE_ACTIVITY_APNS_KEY_ID",
        "FOCUS_LIVE_ACTIVITY_APNS_KEY_BASE64",
        "FOCUS_PRESENCE_ENABLED",
        "REDIS_HOST", "REDIS_PORT", "REDIS_USERNAME", "REDIS_PASSWORD",
        "NOTIFICATION_BASE_URL", "LINK_BASE_URL", "KAFKA_BOOTSTRAP_SERVERS",
        "OUTBOX_RELAY_ENABLED", "OUTBOX_RELAY_BATCH_SIZE",
        "OUTBOX_RELAY_LEASE_DURATION", "OUTBOX_RELAY_POLL_INTERVAL", "OUTBOX_RELAY_INITIAL_BACKOFF",
        "OUTBOX_RELAY_MAX_BACKOFF", "OUTBOX_RELAY_WARNING_ATTEMPTS",
        # GROMO-2338 relay 처리량 손잡이 — yml 기본값(10 · 4 · PT5S)이 있어 비워도 된다.
        "OUTBOX_RELAY_RUN_LENGTH", "OUTBOX_RELAY_WORKER_THREADS", "OUTBOX_RELAY_TICK_BUDGET",
        # GROMO-1954 REALTIME 전달(HTTP 기본 · Kafka 선택). relay 를 켜면 필수다 — 비면 OutboxRelayProperties 가
        # 기동을 거부한다. relay 가 꺼진 지금 필수로 올리면 비밀을 넣기 전 배포가 막혀 선택으로 둔다.
        "REALTIME_BASE_URL", "SVC_TOKEN_DATA_TO_REALTIME", "OUTBOX_RELAY_REALTIME_KAFKA_ENABLED",
        # GROMO-2349 주간 섬 랭킹 분자 기동 재계산 스위치 — 기본 OFF, 한 번 돌린 뒤 다시 끈다.
        "RANKING_WEEKLY_FOCUS_RECOMPUTE_ON_STARTUP",
        # GROMO-2280 운영자 caller(ops) 토큰 — 비면 ops caller 비활성(기동은 막지 않는다). 섬별 7일 평균 수동 실행용.
        "SVC_TOKEN_OPS_TO_DATA",
        # 백오피스 운영자별 최소 권한 자격. 비면 관리 API를 열지 않는다.
        "SVC_TOKEN_CONSOLE_MEMBER_1_TO_DATA", "SVC_TOKEN_CONSOLE_MEMBER_2_TO_DATA",
        "SVC_TOKEN_CONSOLE_MEMBER_3_TO_DATA",
    ),
    "business-api": (
        "DATA_API_BASE_URL", "NOTIFICATION_BASE_URL",
        "COMMERCE_OPERATIONS_ENABLED", "ADMOB_REWARDED_UNITS", "TOSS_CLIENT_KEY", "TOSS_SECRET_KEY", "TOSS_PRODUCT_ID", "TOSS_AMOUNT",
        "IAP_MODE", "IAP_PRODUCTS", "IAP_APPLE_KEY_B64", "IAP_APPLE_KEY_ID",
        "IAP_APPLE_ISSUER", "IAP_GOOGLE_CREDENTIALS_B64",
        "IAP_PLAY_PUSH_ACCOUNT", "IAP_PLAY_PUSH_AUDIENCE",
        "GOOGLE_CLIENT_ID", "APPLE_CLIENT_ID", "LINK_PROXY_SECRET",
        "LINK_TRUSTED_IP_HEADERS",
        "BUSINESS_REDIS_LEGACY_HOST", "BUSINESS_REDIS_LEGACY_PORT",
        "BUSINESS_REDIS_LEGACY_USERNAME", "BUSINESS_REDIS_LEGACY_PASSWORD",
        # 커서 서명키 회전용 — 비우면 yml 기본값 v1. keys.v2 를 더한 뒤 이 값을 옮긴다(GROMO-1759).
        "BUSINESS_CURSOR_ACTIVE_KEY",
        # GROMO-2331 카탈로그 이미지 절대 URL 의 앞부분 — 비우면 상대 경로(/static/…)를 그대로 내린다.
        "STATIC_ASSETS_BASE_URL",
        # GROMO-2401 탈퇴 시 Apple 토큰 폐기(Sign in with Apple .p8 키) — 비우면 폐기를 건너뛰고 WARN.
        "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY",
        # GROMO-2711 폐기 요청의 client_id(앱 번들 id) — 비면 yml 기본값 com.oneorthree.focuscat. gromo 번들 출시 뒤엔 com.oneorthree.gromo.
        "APPLE_REVOKE_CLIENT_ID",
    ),
    "notification": (
        "NOTIFICATION_SCHEDULING_ENABLED", "NOTIFICATION_KAFKA_ENABLED", "NOTIFICATION_GENERATION_REQUIRED",
        "NOTIFICATION_LEGACY_DEVICE_REGISTRATION",
    ),
}
# 서비스별 금지 키 — 허용목록에 실수로 들어가도 출력 전에 막는 2차 방어선 (GROMO-2224).
# 서버 간 신뢰 경계: 다른 서버의 DB 자격·로그인 비밀·관리 키는 절대 그 서버로 가지 않음.
# prepare-satellite-deploy.py 의 FORBIDDEN_KEYS 와 같은 취지. 허용목록과 겹치면 모듈 로드 시 실패.
# legacy(dev.env)는 대상 아님: 컨테이너 env 가 아니라 공용 compose 보간 입력이고, GRAFANA_ADMIN_PASSWORD 는
# 관측 스택용으로 legacy 가 일부러 내보낸다.
FORBIDDEN_EVERYWHERE = ("DD_API_KEY", "GRAFANA_ADMIN_PASSWORD", "CONSOLE_ADMIN_PASSWORD",
                        "CONSOLE_BASIC_PASSWORD", "SUDO_PASSWORD")
SERVICE_FORBIDDEN_KEYS = {
    "data-api": ("NOTI_DB_URL", "NOTI_DB_USERNAME", "NOTI_DB_PASSWORD",
                 "BUSINESS_REDIS_PASSWORD", "LOGIN_ATTEMPT_DIGEST_SECRET", "BUSINESS_CURSOR_KEY_V1",
                 "SVC_TOKEN_CONSOLE_TO_NOTI", "POSTGRES_PASSWORD"),
    "business-api": ("API_DB_URL", "API_DB_USERNAME", "API_DB_PASSWORD",
                     "NOTI_DB_URL", "NOTI_DB_USERNAME", "NOTI_DB_PASSWORD",
                     "FCM_SERVICE_ACCOUNT_JSON", "OPENAI_API_KEY",
                     "POSTGRES_PASSWORD"),
    "notification": ("API_DB_URL", "API_DB_USERNAME", "API_DB_PASSWORD", "JWT_SECRET",
                     "OPENAI_API_KEY", "POSTGRES_PASSWORD",
                     "BUSINESS_REDIS_PASSWORD", "LOGIN_ATTEMPT_DIGEST_SECRET", "BUSINESS_CURSOR_KEY_V1"),
}


def allowed_keys(service: str) -> set[str]:
    """그 서비스 env 에 나갈 수 있는 키 전부(필수·선택·관측·전환)."""
    if service == "legacy":
        return set(LEGACY_REQUIRED_KEYS) | set(LEGACY_OPTIONAL_KEYS) | {"GRAFANA_ADMIN_USER"}
    keys = set(SERVICE_REQUIRED_KEYS[service]) | set(SERVICE_OPTIONAL_KEYS[service]) | set(OBSERVABILITY_KEYS)
    if service == "data-api":
        keys |= set(TRANSITION_KEYS)
    if service == "business-api":
        keys |= {"LINK_PROXY_SECRET"}
    return keys


def unused_secret_keys(secret: dict[str, Any]) -> list[str]:
    """어느 서비스·legacy 허용목록에도 없는 SM 키 이름. 값은 보지 않음 — 정리 대상 보고용."""
    known = set().union(*(allowed_keys(s) for s in ("legacy", *SERVICE_REQUIRED_KEYS)))
    return sorted(key for key in secret if key not in known)


# 프로파일을 켜면 필수가 되는 키. 켠 채로 비면 그 프로파일 설정의 ${KEY} 를 못 풀어 기동 실패 (GROMO-2224)
PROFILE_REQUIRED_KEYS = {
    "realtime-authorization": ("SVC_TOKEN_REALTIME_TO_DATA",),  # application-realtime-authorization.yml (GROMO-2182)
}

IMAGE_KEYS = {
    "data-api": "APP_IMAGE", "business-api": "BUSINESS_API_IMAGE", "notification": "NOTIFICATION_IMAGE",
}

# ServiceAuth의 String.trim()/isBlank()와 같은 집합이다. Python strip/isspace는 NBSP 등도 포함한다.
JAVA_TRIM_CHARACTERS = "".join(chr(code) for code in range(33))
JAVA_WHITESPACE = frozenset("\t\n\v\f\r\x1c\x1d\x1e\x1f \u1680\u2000\u2001\u2002\u2003"
                            "\u2004\u2005\u2006\u2008\u2009\u200a\u2028\u2029\u205f\u3000")


def validate_notification_tokens(secret: dict[str, Any]) -> None:
    """ServiceAuth와 같은 콘솔 파싱·caller 중복 검사. 검증만 하고 출력할 원문은 바꾸지 않는다."""
    console_key = "SVC_TOKEN_CONSOLE_TO_NOTI"
    business_key, data_key = "SVC_TOKEN_BIZ_TO_NOTI", "SVC_TOKEN_DATA_TO_NOTI"
    for key in (console_key, business_key, data_key):
        if not isinstance(secret[key], str) or "${" in secret[key]:
            raise ValueError(f"서비스 토큰 형식 오류: {key}")
    console_tokens: set[str] = set()
    for entry in secret[console_key].split(","):
        pair = entry.strip(JAVA_TRIM_CHARACTERS)
        if not pair:
            continue
        actor, separator, token = pair.partition(":")
        actor, token = actor.strip(JAVA_TRIM_CHARACTERS), token.strip(JAVA_TRIM_CHARACTERS)
        if not separator or not re.fullmatch(r"member-[1-3]", actor) or all(c in JAVA_WHITESPACE for c in token):
            raise ValueError(f"{console_key}는 member-1~3:토큰 목록이어야 합니다")
        if token in console_tokens:
            raise ValueError(f"{console_key}의 토큰은 서로 달라야 합니다")
        console_tokens.add(token)
    if not console_tokens:
        raise ValueError(f"필수 시크릿 누락: {console_key}")
    business, data = secret[business_key], secret[data_key]
    if business == data or business in console_tokens or data in console_tokens:
        raise ValueError("알림 caller 토큰은 서로 달라야 합니다: " + ", ".join((console_key, business_key, data_key)))


def validate_realtime_tokens(secret: dict[str, Any]) -> None:
    """Realtime 의 두 caller 토큰은 달라야 한다. 같으면 Data 자격으로 Business 전용 /internal/*(우체통)을
    X-User-Id 와 함께 부를 수 있다(A22 ㊀). 둘 다 있을 때만 비교하고 값은 출력하지 않는다."""
    data, business = secret.get("SVC_TOKEN_DATA_TO_REALTIME"), secret.get("SVC_TOKEN_BIZ_TO_REALTIME")
    if data and business and data == business:
        raise ValueError("Realtime caller 토큰은 서로 달라야 합니다: SVC_TOKEN_DATA_TO_REALTIME, SVC_TOKEN_BIZ_TO_REALTIME")


def require(secret: dict[str, Any], keys: tuple[str, ...]) -> None:
    """누락·null·빈 문자열을 값 노출 없이 실패시킨다."""
    missing = [key for key in keys if secret.get(key) is None or secret.get(key) == ""
               or isinstance(secret.get(key), str) and not secret[key].strip()]
    if missing:
        raise ValueError(f"필수 시크릿 누락: {', '.join(missing)}")


def dotenv_quote(value: Any) -> str:
    """Compose가 보간하지 않는 single-quoted dotenv 값으로 직렬화한다."""
    if isinstance(value, (dict, list)):
        text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    elif isinstance(value, str):
        text = value
    elif value is None:
        raise ValueError("null 값은 dotenv로 직렬화할 수 없습니다")
    else:
        text = str(value)
    if "\0" in text:
        raise ValueError("NUL 문자는 환경 변수에 사용할 수 없습니다")
    # Compose dotenv의 single quote는 $, #, 공백, 실제 줄바꿈을 literal로 유지한다.
    return "'" + text.replace("'", "\\'") + "'"


def render(secret: dict[str, Any], app_image: str, service: str = "legacy",
           phase: str = "transition", environment: str = "dev", *, data_profiles: str | None = None) -> str:
    validate_realtime_tokens(secret)
    if service != "legacy":
        return render_service(secret, app_image, service, phase, environment, data_profiles=data_profiles)
    if data_profiles is not None:
        raise ValueError("Data 프로파일은 data-api에만 지정할 수 있습니다")
    require(secret, LEGACY_REQUIRED_KEYS)

    values: list[tuple[str, Any]] = [("APP_IMAGE", app_image)]
    # 위성 두 서비스(business-api·notification)의 기동 정책은 dev 배포 입력에서만 지정하고, 공용 위성 Compose 의
    # 운영 기본값(30s·30회)은 유지한다. 시작 유예 240s 의 dev 실측 근거(GROMO-2452)는 server/scripts/README.md 기동 정책 문단.
    if environment == "dev":
        values.extend((("APP_HEALTH_START_PERIOD", "240s"), ("APP_HEALTH_RETRIES", "6")))
    values.extend((key, secret[key]) for key in LEGACY_REQUIRED_KEYS)
    values.append(("GRAFANA_ADMIN_USER", secret.get("GRAFANA_ADMIN_USER", "admin")))
    values.extend((key, secret[key]) for key in LEGACY_OPTIONAL_KEYS if secret.get(key) is not None)
    return "".join(f"{key}={dotenv_quote(value)}\n" for key, value in values)


def render_service(secret: dict[str, Any], image: str, service: str,
                   phase: str, environment: str, *, data_profiles: str | None = None) -> str:
    if service not in SERVICE_REQUIRED_KEYS:
        raise ValueError("알 수 없는 서비스")
    if phase not in ("transition", "final") or environment not in ("dev", "prod"):
        raise ValueError("지원하지 않는 배포 단계 또는 환경")
    if not image.strip():
        raise ValueError("서비스 이미지가 필요합니다")
    profiles = environment
    if service == "data-api":
        profiles = data_profiles if data_profiles is not None else f"{environment},satellites,realtime-authorization"
        items = {profile.strip() for profile in profiles.split(",")}
        for required_profile in DATA_REQUIRED_PROFILES:
            if required_profile not in items:
                raise ValueError(f"Data 프로파일에 {required_profile} 항목이 필요합니다")
        # 환경과 프로파일이 어긋나면 막음 — dev 에 prod 프로파일이 섞이면 운영 설정으로 뜬다 (옛 data-api CD 검사 이전)
        other = "prod" if environment == "dev" else "dev"
        if environment not in items or other in items:
            raise ValueError(f"Data 프로파일은 {environment} 를 포함하고 {other} 는 없어야 합니다: {profiles}")
    elif data_profiles is not None:
        raise ValueError("Data 프로파일은 data-api에만 지정할 수 있습니다")
    if service == "data-api" and "REDIS_DATA_PASSWORD" in secret:
        secret = dict(secret, REDIS_HOST="redis", REDIS_USERNAME="data", REDIS_PASSWORD=secret["REDIS_DATA_PASSWORD"])
    required = SERVICE_REQUIRED_KEYS[service]
    if service == "data-api" and phase == "transition":
        required += TRANSITION_KEYS
    if service == "data-api":
        for profile in sorted({item.strip() for item in profiles.split(",")}):
            required += tuple(key for key in PROFILE_REQUIRED_KEYS.get(profile, ()) if key not in required)
    if service == "business-api" and environment == "prod":
        required += ("LINK_PROXY_SECRET",)
    if service == "business-api" and secret.get("BUSINESS_REDIS_LEGACY_HOST"):
        required += ("BUSINESS_REDIS_LEGACY_PASSWORD",)
    require(secret, required)
    if service == "notification":
        validate_notification_tokens(secret)
    values: list[tuple[str, Any]] = [
        (IMAGE_KEYS[service], image), ("SPRING_PROFILES_ACTIVE", profiles),
    ]
    values.extend((key, secret[key]) for key in required)
    optional = SERVICE_OPTIONAL_KEYS[service] + OBSERVABILITY_KEYS
    values.extend((key, secret[key]) for key in optional if key not in required and key in secret and secret[key] is not None)
    intruders = sorted({key for key, _ in values} & set(SERVICE_FORBIDDEN_KEYS.get(service, ()) + FORBIDDEN_EVERYWHERE))
    if intruders:
        raise ValueError(f"{service}: 경계를 넘는 키가 env 에 들어감 — {', '.join(intruders)}")
    return "".join(f"{key}={dotenv_quote(value)}\n" for key, value in values)


def business_redis_acl(secret: dict[str, Any]) -> str:
    """Business 캐시만 허용한다. 비밀번호 원문은 Redis 설정·인자에 넣지 않는다."""
    require(secret, ("BUSINESS_REDIS_PASSWORD",))
    password = secret["BUSINESS_REDIS_PASSWORD"]
    if not isinstance(password, str):
        raise ValueError("BUSINESS_REDIS_PASSWORD는 문자열이어야 합니다")
    digest = hashlib.sha256(password.encode("utf-8")).hexdigest()
    # +incrby +expire +hget +hset +time +scan +del 은 링크 미리보기(GROMO-2682 에서 제거)가 쓰던 명령이다. 지금 앱은
    # get·set·eval 계열만 쓰지만 ACL 해시(ACL_REVISION)가 바뀌면 공유 Redis 를 다시 bootstrap 해야 해서 줄이지 않았다.
    return ("user default off\n"
            # 비밀번호 없는 계정이지만 business-cache 내부망에서만 접근 가능하고 키 명령은 전부 막힌다.
            # Datadog Redis check가 요구하는 읽기 전용 관리 명령만 허용한다.
            "user health on nopass +ping +info +config|get +slowlog|get\n"
            f"user business on #{digest} ~cache:business:* "
            "+get +set +incrby +expire +eval +evalsha +script|load +scan +del +hget +hset +time "
            "+ping +hello +info +select +client|setinfo +client|setname\n")


def shared_redis_acl(secret: dict[str, Any]) -> str:
    """공유 Redis: 서비스별 소유 키와 채널만 허용한다."""
    keys = ("REDIS_DATA_PASSWORD", "REDIS_REALTIME_PASSWORD", "BUSINESS_REDIS_PASSWORD")
    require(secret, keys)
    if len({secret[key] for key in keys}) != 3:
        raise ValueError("공유 Redis의 서비스별 비밀번호는 달라야 합니다")
    digest = lambda key: hashlib.sha256(secret[key].encode("utf-8")).hexdigest()
    base = business_redis_acl(secret)
    return (base
        + f"user data on #{digest('REDIS_DATA_PASSWORD')} ~presence:* "
          "+@read +@write +@scripting -@dangerous -@admin "
          "+ping +hello +info +select +time +client|setinfo +client|setname\n"
        + f"user realtime on #{digest('REDIS_REALTIME_PASSWORD')} "
          "~cache:chat:* ~lock:chat:* ~movement:owner:* ~movement:epoch ~movement:room:*:handoff "
          "~sea:user:* ~sea:room:*:members ~sea:rooms:open ~sea:adrift "
          "&chat:* +@read +@write +@scripting +@pubsub -@dangerous -@admin "
          "+ping +hello +info +select +time +client|setinfo +client|setname "
          "(%R~presence:* +get +exists)\n")


def write_atomic(output: Path, content: str, mode: int = 0o600) -> None:
    output.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(output.parent, 0o700)
    fd, temporary = tempfile.mkstemp(prefix=f".{output.name}.", dir=output.parent, text=True)
    try:
        os.fchmod(fd, mode)
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, output)
        os.chmod(output, mode)
    except BaseException:
        try:
            os.close(fd)
        except OSError:
            pass
        try:
            os.unlink(temporary)
        except FileNotFoundError:
            pass
        raise


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--app-image", "--image", dest="app_image", required=True)
    parser.add_argument("--service", choices=("legacy", *SERVICE_REQUIRED_KEYS), default="legacy")
    parser.add_argument("--phase", choices=("transition", "final"), default="transition")
    parser.add_argument("--environment", choices=("dev", "prod"), default="dev")
    parser.add_argument("--redis-acl-output", type=Path)
    parser.add_argument("--shared-redis-acl-output", type=Path)
    # data-api 전용. 두 내부 API 프로필은 기본값과 명시적 덮어쓰기 모두에 필요하다.
    parser.add_argument("--data-profiles")
    # 배포 전 점검: 파일을 쓰지 않고 legacy·전 서비스의 필수 키·금지 키·토큰 규칙만 검사 (GROMO-2224)
    parser.add_argument("--check", action="store_true")
    # 어느 허용목록에도 없는 SM 키 이름을 stderr 경고로 (실패 아님)
    parser.add_argument("--report-unused", action="store_true")
    args = parser.parse_args()

    secret = json.load(sys.stdin)
    if not isinstance(secret, dict):
        raise ValueError("SecretString은 JSON object여야 합니다")
    if args.report_unused:
        unused = unused_secret_keys(secret)
        if unused:
            print(f"::warning::어느 서비스도 안 쓰는 SM 키 {len(unused)}개: {', '.join(unused)}", file=sys.stderr)
    if args.check:
        render(secret, args.app_image, "legacy", args.phase, args.environment)
        for service in SERVICE_REQUIRED_KEYS:
            render(secret, args.app_image, service, args.phase, args.environment,
                   data_profiles=args.data_profiles if service == "data-api" else None)
        if args.environment == "dev":
            shared_redis_acl(secret)
        print("필수 키·금지 키·토큰 규칙 통과 (legacy + " + ", ".join(SERVICE_REQUIRED_KEYS) + ")")
        return
    rendered = render(secret, args.app_image, args.service, args.phase, args.environment,
                      data_profiles=args.data_profiles)
    if args.shared_redis_acl_output:
        acl = shared_redis_acl(secret)
        write_atomic(args.shared_redis_acl_output, acl, mode=0o644)
    if args.redis_acl_output:
        if args.service != "business-api" or args.redis_acl_output.resolve() == args.output.resolve():
            raise ValueError("Redis ACL은 business-api env와 다른 파일로 작성해야 합니다")
        acl = business_redis_acl(secret)
        # 부모 디렉터리는 0700. 컨테이너의 redis uid가 읽을 수 있게 해시 ACL 파일만 0644다.
        write_atomic(args.redis_acl_output, acl, mode=0o644)
    write_atomic(args.output, rendered)


for _service, _forbidden in SERVICE_FORBIDDEN_KEYS.items():
    _overlap = allowed_keys(_service) & set(_forbidden + FORBIDDEN_EVERYWHERE)
    if _overlap:
        raise RuntimeError(f"{_service} 허용목록에 금지 키: {', '.join(sorted(_overlap))}")


if __name__ == "__main__":
    main()
