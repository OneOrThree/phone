#!/usr/bin/env python3

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).with_name("write-compose-env.py")
SPEC = importlib.util.spec_from_file_location("write_compose_env", SCRIPT)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def secret(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {key: f"value-{key}" for key in MODULE.LEGACY_REQUIRED_KEYS}
    base.update(overrides)
    return base


class WriteComposeEnvTest(unittest.TestCase):
    def test_commerce_worker_flag_only_reaches_business(self) -> None:
        baseline = {key: f"fixture-{key}" for keys in MODULE.SERVICE_REQUIRED_KEYS.values() for key in keys}
        baseline.update({key: f"fixture-{key}" for key in MODULE.TRANSITION_KEYS})
        baseline["SVC_TOKEN_CONSOLE_TO_NOTI"] = "member-1:console"
        baseline["COMMERCE_OPERATIONS_ENABLED"] = "true"
        for service in ("data-api", "business-api", "notification"):
            rendered = MODULE.render(baseline, f"example/{service}:1", service)
            self.assertEqual("COMMERCE_OPERATIONS_ENABLED='true'" in rendered, service == "business-api")

    def test_data_console_tokens_are_optional_and_isolated(self) -> None:
        keys = tuple(f"SVC_TOKEN_CONSOLE_MEMBER_{number}_TO_DATA" for number in range(1, 4))
        base = {key: f"value-{key}" for key in
                MODULE.SERVICE_REQUIRED_KEYS["data-api"] + MODULE.TRANSITION_KEYS}
        supplied = {key: f"console-token-{number}" for number, key in enumerate(keys, 1)}
        for phase in ("transition", "final"):
            with_tokens = MODULE.render({**base, **supplied}, "example/data:1", "data-api", phase=phase)
            without_tokens = MODULE.render(base, "example/data:1", "data-api", phase=phase)
            for key in keys:
                self.assertIn(f"{key}='{supplied[key]}'", with_tokens)
                self.assertNotIn(f"{key}=", without_tokens)
        for service in ("business-api", "notification", "legacy"):
            self.assertTrue(set(keys).isdisjoint(MODULE.allowed_keys(service)))


    def test_Business_bridge_비밀번호는_전환시에만_필수이며_다른_서비스에_노출되지_않는다(self) -> None:
        baseline = {key: f"fixture-{key}" for keys in MODULE.SERVICE_REQUIRED_KEYS.values() for key in keys}
        baseline.update({key: f"fixture-{key}" for key in MODULE.TRANSITION_KEYS})
        baseline["SVC_TOKEN_CONSOLE_TO_NOTI"] = "member-1:console"
        for environment in ("dev", "prod"):
            for invalid in (None, "", "  "):
                with self.subTest(environment=environment, password=invalid):
                    with self.assertRaisesRegex(ValueError, "BUSINESS_REDIS_LEGACY_PASSWORD"):
                        MODULE.render({**baseline, "LINK_PROXY_SECRET": "fixture-proxy",
                                       "BUSINESS_REDIS_LEGACY_HOST": "business-redis",
                                       "BUSINESS_REDIS_LEGACY_PASSWORD": invalid},
                                      "example/business:1", "business-api", "final", environment)
        baseline.update(BUSINESS_REDIS_LEGACY_HOST="business-redis", BUSINESS_REDIS_LEGACY_PASSWORD="old-password")
        for service in ("data-api", "business-api", "notification"):
            rendered = MODULE.render(baseline, f"example/{service}:1", service)
            self.assertEqual("BUSINESS_REDIS_LEGACY_PASSWORD='old-password'" in rendered, service == "business-api")

    def test_live_activity_키는_compose와_data_api에_전달되고_다른_서비스에는_없다(self) -> None:
        keys = ("FOCUS_LIVE_ACTIVITY_APNS_TEAM_ID", "FOCUS_LIVE_ACTIVITY_APNS_KEY_ID",
                "FOCUS_LIVE_ACTIVITY_APNS_KEY_BASE64")
        values = {key: f"test-{key}" for key in keys}
        for service in ("legacy", "data-api"):
            required = (MODULE.LEGACY_REQUIRED_KEYS if service == "legacy"
                        else MODULE.SERVICE_REQUIRED_KEYS[service])
            base = secret(**{key: f"test-{key}" for key in required})
            rendered = MODULE.render({**base, **values}, "example/data:1", service)
            without = MODULE.render(base, "example/data:1", service)
            for key in keys:
                self.assertIn(f"{key}='test-{key}'", rendered)
                self.assertNotIn(f"{key}=", without)
        for service in ("business-api", "notification"):
            self.assertTrue(set(keys).isdisjoint(MODULE.allowed_keys(service)))

    def test_Grafana_관리자_비밀번호는_시크릿에_있을_때만_쓰고_기본_admin_을_채우지_않는다(self) -> None:
        # GROMO-2193: 값이 없을 때 admin 을 채우면 호스트에 열린 Grafana(3000)가 admin/admin 으로 뜬다.
        # 없을 때의 실패는 관측 overlay 의 ${GRAFANA_ADMIN_PASSWORD:?} 몫이다. 필수 키로 올리면 관측과 무관한 dev 배포까지 막힌다.
        self.assertNotIn("GRAFANA_ADMIN_PASSWORD", MODULE.LEGACY_REQUIRED_KEYS)
        without = MODULE.render(secret(), "example/data:1")
        self.assertNotIn("GRAFANA_ADMIN_PASSWORD", without)
        self.assertIn("GRAFANA_ADMIN_USER='admin'", without)
        given = MODULE.render(secret(GRAFANA_ADMIN_PASSWORD="fixture-grafana"), "example/data:1")
        self.assertIn("GRAFANA_ADMIN_PASSWORD='fixture-grafana'", given)

    def test_관측_overlay는_Grafana_비밀번호가_비면_compose_가_멈춘다(self) -> None:
        # writer 가 실제로 쓴 dev.env 와 실제 관측 overlay 를 그대로 물려, 기본값 없이 :? 가 막는지 본다 (GROMO-2193).
        scripts = SCRIPT.parents[2] / "server" / "scripts"
        hermetic = {key: value for key, value in os.environ.items() if not key.startswith("GRAFANA_")}
        with tempfile.TemporaryDirectory() as directory:
            def config(**overrides: object) -> subprocess.CompletedProcess[str]:
                env_file = Path(directory) / "dev.env"
                subprocess.run([sys.executable, str(SCRIPT), "--output", str(env_file), "--app-image", "example/app@sha256:abc"],
                               input=json.dumps(secret(**overrides)), text=True, check=True)
                return subprocess.run(["docker", "compose", "--env-file", str(env_file),
                                       "-f", str(scripts / "docker-compose.dev.yml"),
                                       "-f", str(scripts / "docker-compose.observability.yml"),
                                       "config", "--format", "json"],
                                      env=hermetic, text=True, capture_output=True)

            for overrides in ({}, {"GRAFANA_ADMIN_PASSWORD": ""}):
                with self.subTest(overrides=overrides):
                    failed = config(**overrides)
                    self.assertNotEqual(failed.returncode, 0)
                    self.assertIn("GRAFANA_ADMIN_PASSWORD", failed.stderr)
            rendered = config(GRAFANA_ADMIN_PASSWORD="fixture-grafana")
            self.assertEqual(rendered.returncode, 0, rendered.stderr)
            grafana = json.loads(rendered.stdout)["services"]["grafana"]["environment"]
            self.assertEqual(grafana["GF_SECURITY_ADMIN_PASSWORD"], "fixture-grafana")

    def test_compose가_메타문자와_줄바꿈을_원문으로_복원한다(self) -> None:
        password = "p$WORD # literal\\path'quote\nnext"
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            env_file = root / "runtime" / "dev.env"
            compose_file = root / "compose.yml"
            compose_file.write_text(
                "services:\n"
                "  app:\n"
                "    image: ${APP_IMAGE}\n"
                "    environment:\n"
                "      PASSWORD: ${POSTGRES_PASSWORD}\n",
                encoding="utf-8",
            )
            subprocess.run(
                [
                    sys.executable,
                    str(SCRIPT),
                    "--output",
                    str(env_file),
                    "--app-image",
                    "example/app@sha256:abc",
                ],
                input=json.dumps(secret(POSTGRES_PASSWORD=password)),
                text=True,
                check=True,
            )

            configured = subprocess.run(
                [
                    "docker",
                    "compose",
                    "--env-file",
                    str(env_file),
                    "-f",
                    str(compose_file),
                    "config",
                    "--format",
                    "json",
                ],
                text=True,
                check=True,
                capture_output=True,
            )
            parsed = json.loads(configured.stdout)
            # compose config는 literal $를 재직렬화할 때 $$로 표시한다. 컨테이너 보간 단계에서는
            # 다시 단일 $가 되며, 나머지 메타문자·실제 줄바꿈은 원문 그대로여야 한다.
            self.assertEqual(
                parsed["services"]["app"]["environment"]["PASSWORD"],
                password.replace("$", "$$"),
            )
            self.assertEqual(env_file.stat().st_mode & 0o777, 0o600)
            self.assertEqual(env_file.parent.stat().st_mode & 0o777, 0o700)

    def test_필수_시크릿이_없으면_기존_파일을_덮어쓰지_않는다(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            env_file = Path(directory) / "dev.env"
            env_file.write_text("previous", encoding="utf-8")
            incomplete = secret()
            incomplete.pop("JWT_SECRET")

            result = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPT),
                    "--output",
                    str(env_file),
                    "--app-image",
                    "example/app:latest",
                ],
                input=json.dumps(incomplete),
                text=True,
                capture_output=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(env_file.read_text(encoding="utf-8"), "previous")

    def test_legacy_Origin_허용목록이_없거나_공백이면_출력_전에_실패한다(self) -> None:
        # GROMO-2224 — 비면 realtime 이 앱 접속까지 403 (GROMO-2175 사고). 배포 전에 막는다.
        for value in (None, "", "  "):
            with self.subTest(value=value):
                values = secret()
                if value is None:
                    values.pop("CHAT_WS_ALLOWED_ORIGINS")
                else:
                    values["CHAT_WS_ALLOWED_ORIGINS"] = value
                with self.assertRaisesRegex(ValueError, "CHAT_WS_ALLOWED_ORIGINS"):
                    MODULE.render(values, "example/app@sha256:abc")
        self.assertIn("CHAT_WS_ALLOWED_ORIGINS='value-CHAT_WS_ALLOWED_ORIGINS'",
                      MODULE.render(secret(), "example/app@sha256:abc"))

    def test_legacy_dev_렌더만_위성_기동_유예_240초와_연속_실패_6회를_준다(self) -> None:
        # GROMO-2452 — 위성 dev 실측 14일 p95 195s·max 295s(정지 사건 제외 208s)라 120s(판정 ≈170s)로는 정상 기동이 unhealthy 로 찍힌다.
        dev = MODULE.render(secret(), "example/app@sha256:abc")
        self.assertIn("APP_HEALTH_START_PERIOD='240s'", dev)
        self.assertIn("APP_HEALTH_RETRIES='6'", dev)
        prod = MODULE.render(secret(), "example/app@sha256:abc", "legacy", "transition", "prod")
        self.assertNotIn("APP_HEALTH_START_PERIOD", prod)
        self.assertNotIn("APP_HEALTH_RETRIES", prod)

    def test_허용목록에_금지_키가_섞이면_출력_전에_실패한다(self) -> None:
        # GROMO-2224 — 허용목록을 실수로 넓혀도 다른 서버 자격은 못 나가게 하는 2차 방어선
        baseline = {key: f"value-{key}" for key in MODULE.SERVICE_REQUIRED_KEYS["notification"]}
        baseline["SVC_TOKEN_CONSOLE_TO_NOTI"] = "member-1:console"
        original = MODULE.SERVICE_OPTIONAL_KEYS["notification"]
        MODULE.SERVICE_OPTIONAL_KEYS["notification"] = original + ("JWT_SECRET",)
        try:
            with self.assertRaisesRegex(ValueError, "JWT_SECRET"):
                MODULE.render({**baseline, "JWT_SECRET": "leak"}, "noti:test", "notification")
        finally:
            MODULE.SERVICE_OPTIONAL_KEYS["notification"] = original

    def test_Data_프로파일이_환경과_어긋나면_실패한다(self) -> None:
        # GROMO-2224 — dev 배포에 prod 프로파일이 섞이면 운영 설정으로 뜬다
        baseline = {key: f"value-{key}" for key in MODULE.SERVICE_REQUIRED_KEYS["data-api"] + MODULE.TRANSITION_KEYS}
        for profiles in ("prod,satellites", "dev,satellites,prod", "satellites"):
            with self.subTest(profiles=profiles), self.assertRaisesRegex(ValueError, "프로파일"):
                MODULE.render(baseline, "example/data:1", "data-api", "transition", "dev", data_profiles=profiles)
        self.assertIn("SPRING_PROFILES_ACTIVE='dev,satellites,realtime-authorization'",
                      MODULE.render({**baseline, "SVC_TOKEN_REALTIME_TO_DATA": "t"}, "example/data:1", "data-api",
                                    "transition", "dev", data_profiles="dev,satellites,realtime-authorization"))

    def test_Data_기본_프로파일과_서비스_자격은_dev_prod_모두_필수다(self) -> None:
        baseline = {key: f"value-{key}" for key in MODULE.SERVICE_REQUIRED_KEYS["data-api"] + MODULE.TRANSITION_KEYS}
        for environment in ("dev", "prod"):
            with self.subTest(environment=environment):
                rendered = MODULE.render(baseline, "x", "data-api", "final", environment)
                self.assertIn(f"SPRING_PROFILES_ACTIVE='{environment},satellites,realtime-authorization'", rendered)
                self.assertEqual(rendered.count("SVC_TOKEN_REALTIME_TO_DATA="), 1)
                for invalid in (None, "", "  "):
                    with self.subTest(token=invalid), self.assertRaisesRegex(ValueError, "SVC_TOKEN_REALTIME_TO_DATA"):
                        MODULE.render({**baseline, "SVC_TOKEN_REALTIME_TO_DATA": invalid},
                                      "x", "data-api", "final", environment)
                with self.assertRaisesRegex(ValueError, "realtime-authorization"):
                    MODULE.render(baseline, "x", "data-api", "final", environment,
                                  data_profiles=f"{environment},satellites")

    def test_공유_dev_env도_Realtime_서비스_자격이_필수다(self) -> None:
        for invalid in (None, "", "  "):
            with self.subTest(token=invalid), self.assertRaisesRegex(ValueError, "SVC_TOKEN_REALTIME_TO_DATA"):
                MODULE.render(secret(SVC_TOKEN_REALTIME_TO_DATA=invalid), "x")

    def test_어느_허용목록에도_없는_SM_키만_이름으로_보고한다(self) -> None:
        unused = MODULE.unused_secret_keys({**secret(), "Team_ID": "x", "JWT_SECRET": "y", "STALE_KEY": "z"})
        self.assertEqual(unused, ["STALE_KEY", "Team_ID"])

    def test_check_모드는_파일을_쓰지_않고_빠진_키를_잡는다(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            env_file = Path(directory) / "never.env"
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--check", "--output", str(env_file), "--app-image", "x@sha256:abc"],
                input=json.dumps(secret()), text=True, capture_output=True)
            self.assertNotEqual(result.returncode, 0, "서비스 필수 키가 없으면 실패해야 함")
            self.assertFalse(env_file.exists())

    def test_공유_secret의_서비스별_자격이_실제_compose에서_격리된다(self) -> None:
        combined = secret(
            API_DB_URL="jdbc:postgresql://db:5432/gromo",
            API_DB_USERNAME="gromo_data", API_DB_PASSWORD="data-only",
            NOTI_DB_URL="jdbc:postgresql://db:5432/gromo_notification",
            NOTI_DB_USERNAME="gromo_notification", NOTI_DB_PASSWORD="noti-only",
            NOTIFICATION_GENERATION_REQUIRED="true", NOTIFICATION_LEGACY_DEVICE_REGISTRATION="false",
            SVC_TOKEN_BIZ_TO_DATA="biz-data", SVC_TOKEN_BIZ_TO_NOTI="biz-noti",
            BUSINESS_REDIS_PASSWORD="redis-only-password",
            BUSINESS_CURSOR_KEY_V1="cursor-only",
            SVC_TOKEN_DATA_TO_NOTI="data-noti",
            SVC_TOKEN_NOTI_TO_DATA="noti-data",
            SVC_TOKEN_CONSOLE_TO_NOTI="member-1:console-noti",
            DD_API_KEY="agent-only", CONSOLE_SUDO_PASSWORD_HASH="console-only",
            DATA_API_BASE_URL="http://app:8080", NOTIFICATION_BASE_URL="http://notification:8082",
            LINK_BASE_URL="https://link.example.test", KAFKA_BOOTSTRAP_SERVERS="kafka:9092",
            REALTIME_BASE_URL="http://realtime:8081", SVC_TOKEN_BIZ_TO_REALTIME="biz-realtime",
            FCM_SERVICE_ACCOUNT_JSON={"project_id": "test", "private_key": "fake$'\\\nkey"},
            LOGIN_ATTEMPT_DIGEST_SECRET="digest-only-secret", LINK_PROXY_SECRET="proxy-proof",
        )
        retired_keys = ("SVC_TOKEN_BIZ_TO_LINK", "SVC_TOKEN_DATA_TO_LINK", "LINK_CAPABILITY_KEY",
                        "LINK_IP_SALT", "COMPAT_MATCH_HANDLER_ENABLED", "COMPAT_IMPORT_CONTRACT_READY",
                        "COMPAT_MIGRATION_ID", "BUSINESS_COMPAT_CLAIM_QUEUE_REPLAY_ENABLED",
                        # GROMO-2682 링크 미리보기와 함께 걷은 Drive 키 — 시크릿에 남아 있어도 어느 서비스에도 나가지 않는다.
                        "GOOGLE_DRIVE_API_KEY")
        combined.update({key: "retired-secret" for key in retired_keys})
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            paths = {}
            for service in ("data-api", "business-api", "notification"):
                path = root / service / "service.env"
                subprocess.run(
                    [sys.executable, str(SCRIPT), "--output", str(path), "--service", service,
                     "--image", f"example/{service}:test", "--environment", "dev"],
                    input=json.dumps(combined), text=True, check=True, capture_output=True,
                )
                paths[service] = path
                rendered_keys = {line.split("=", 1)[0] for line in path.read_text().splitlines()}
                self.assertTrue(set(retired_keys).isdisjoint(rendered_keys), service)
                if service == "data-api":
                    self.assertIn("LINK_BASE_URL", rendered_keys)
                    self.assertNotIn("LINK_PROXY_SECRET", rendered_keys)
            compose = SCRIPT.parents[2] / "server/scripts/docker-compose.satellites.yml"
            interpolation = root / "compose.env"
            interpolation.write_text(
                f"BUSINESS_API_IMAGE=example/business-api:test\n"
                f"NOTIFICATION_IMAGE=example/notification:test\n"
                f"BUSINESS_API_ENV_FILE={paths['business-api']}\n"
                f"NOTIFICATION_ENV_FILE={paths['notification']}\n"
                f"BUSINESS_REDIS_ACL_FILE={root / 'business.acl'}\n",
            )
            shared = root / "shared.yml"
            shared.write_text("services:\n  redis:\n    image: redis:7.4.11-alpine\n    networks: [app-network]\n")
            result = subprocess.run(
                ["docker", "compose", "--env-file", str(interpolation), "-f", str(shared), "-f", str(compose),
                 "config", "--format", "json"], check=True, capture_output=True, text=True,
            )
            services = json.loads(result.stdout)["services"]
            biz = services["business-api"]["environment"]
            noti = services["notification"]["environment"]
            self.assertEqual(biz["SVC_TOKEN_BIZ_TO_DATA"], "biz-data")
            self.assertNotIn("SVC_TOKEN_BIZ_TO_LINK", biz)
            self.assertEqual(biz["JWT_SECRET"], combined["JWT_SECRET"])
            self.assertEqual(biz["LINK_PROXY_SECRET"], "proxy-proof")
            self.assertNotIn("LINK_BASE_URL", biz)
            self.assertEqual(biz["BUSINESS_REDIS_PASSWORD"], "redis-only-password")
            self.assertEqual(biz["LOGIN_ATTEMPT_DIGEST_SECRET"], "digest-only-secret")
            self.assertEqual(biz["BUSINESS_CURSOR_KEY_V1"], "cursor-only")
            self.assertEqual(biz["BUSINESS_REDIS_USERNAME"], "business")
            self.assertEqual(biz["SVC_TOKEN_BIZ_TO_REALTIME"], "biz-realtime")
            self.assertEqual(biz["REALTIME_BASE_URL"], "http://realtime:8081")
            self.assertNotIn("SVC_TOKEN_BIZ_TO_REALTIME", noti)
            self.assertNotIn("business-redis", services)
            self.assertEqual(biz["BUSINESS_REDIS_HOST"], "redis")
            self.assertIn("redis", services["business-api"]["depends_on"])
            self.assertEqual(noti["NOTI_DB_PASSWORD"], "noti-only")
            self.assertEqual(noti["NOTIFICATION_GENERATION_REQUIRED"], "true")
            self.assertEqual(noti["NOTIFICATION_LEGACY_DEVICE_REGISTRATION"], "false")
            self.assertNotIn("NOTIFICATION_LEGACY_DEVICE_REGISTRATION", biz)
            self.assertEqual(noti["SVC_TOKEN_DATA_TO_NOTI"], "data-noti")
            self.assertEqual(noti["SVC_TOKEN_CONSOLE_TO_NOTI"], "member-1:console-noti")
            self.assertEqual(noti["KAFKA_BOOTSTRAP_SERVERS"], "kafka:9092")
            for key in ("FCM_SERVICE_ACCOUNT_JSON", "NOTI_DB_PASSWORD", "API_DB_PASSWORD",
                        "SVC_TOKEN_CONSOLE_TO_NOTI", "SVC_TOKEN_DATA_TO_LINK"):
                self.assertNotIn(key, biz)
            for key in ("JWT_SECRET", "API_DB_PASSWORD", "SVC_TOKEN_BIZ_TO_LINK", "LINK_CAPABILITY_KEY", "BUSINESS_REDIS_PASSWORD",
                        "LOGIN_ATTEMPT_DIGEST_SECRET", "BUSINESS_CURSOR_KEY_V1"):
                self.assertNotIn(key, noti)
            for environment in (biz, noti):
                self.assertNotIn("DD_API_KEY", environment)
                self.assertNotIn("CONSOLE_SUDO_PASSWORD_HASH", environment)
            self.assertNotIn("ports", services["business-api"])
            self.assertNotIn("ports", services["notification"])

    def test_전환용_Data는_구_기동_자격을_보존하고_final은_회수한다(self) -> None:
        combined = secret(
            API_DB_URL="jdbc:postgresql://db/gromo", API_DB_USERNAME="data", API_DB_PASSWORD="pw",
            SVC_TOKEN_BIZ_TO_DATA="bd", SVC_TOKEN_NOTI_TO_DATA="nd",
            SVC_TOKEN_DATA_TO_NOTI="dn",
            LINK_BASE_URL="https://links.example.test",
            NOTIFICATION_BASE_URL="http://notification:8082", KAFKA_BOOTSTRAP_SERVERS="kafka:9092",
            REALTIME_BASE_URL="http://realtime:8081", SVC_TOKEN_DATA_TO_REALTIME="data-realtime",
        )
        transition = MODULE.render(combined, "example/data:1", "data-api")
        final = MODULE.render(combined, "example/data:2", "data-api", "final", "prod")
        for key in ("JWT_SECRET", "GOOGLE_CLIENT_ID", "APPLE_CLIENT_ID"):
            self.assertIn(f"{key}=", transition)
            self.assertNotIn(f"{key}=", final)
        for key in ("FCM_PROJECT_ID", "FCM_SERVICE_ACCOUNT_JSON"):
            self.assertIn(f"{key}=", transition)
            self.assertIn(f"{key}=", final)
        self.assertNotIn("SVC_TOKEN_DATA_TO_LINK=", final)
        # GROMO-1954 — Data relay 의 REALTIME HTTP 목적지·전용 토큰
        self.assertIn("SVC_TOKEN_DATA_TO_REALTIME='data-realtime'", final)
        self.assertIn("REALTIME_BASE_URL='http://realtime:8081'", final)
        self.assertIn("SPRING_PROFILES_ACTIVE='prod,satellites,realtime-authorization'", final)

    def test_Realtime_서비스_자격은_realtime_authorization_프로파일의_Data_env에_나간다(self) -> None:
        # GROMO-2182 — realtime-authorization 프로필이 읽는 realtime caller 자격.
        combined = secret(
            API_DB_URL="jdbc:postgresql://db/gromo", API_DB_USERNAME="data", API_DB_PASSWORD="pw",
            SVC_TOKEN_BIZ_TO_DATA="bd", SVC_TOKEN_NOTI_TO_DATA="nd",
            SVC_TOKEN_DATA_TO_NOTI="dn",
            LINK_BASE_URL="https://links.example.test",
            NOTIFICATION_BASE_URL="http://notification:8082", KAFKA_BOOTSTRAP_SERVERS="kafka:9092",
            SVC_TOKEN_REALTIME_TO_DATA="rt-data",
        )
        rendered = MODULE.render(combined, "example/data:1", "data-api", "final", "dev",
                                 data_profiles="dev,satellites,realtime-authorization")
        self.assertIn("SVC_TOKEN_REALTIME_TO_DATA='rt-data'", rendered)
        self.assertIn("SPRING_PROFILES_ACTIVE='dev,satellites,realtime-authorization'", rendered)

    def test_ops_caller_토큰은_data_api에만_선택으로_전달된다(self) -> None:
        # GROMO-2280 — SM 에 없으면 env 에 안 나오고 Data 는 ops caller 없이 뜬다. 다른 서비스로는 새지 않는다.
        self._assert_optional_data_api_switch("SVC_TOKEN_OPS_TO_DATA")
        for service in ("business-api", "notification"):
            self.assertNotIn("SVC_TOKEN_OPS_TO_DATA", MODULE.allowed_keys(service))

    def _assert_optional_data_api_switch(self, key: str) -> None:
        combined = secret(
            API_DB_URL="jdbc:postgresql://db/gromo", API_DB_USERNAME="data", API_DB_PASSWORD="pw",
            SVC_TOKEN_BIZ_TO_DATA="bd", SVC_TOKEN_NOTI_TO_DATA="nd",
            SVC_TOKEN_DATA_TO_NOTI="dn", SVC_TOKEN_DATA_TO_LINK="dl", LINK_CAPABILITY_KEY="key",
            LINK_IP_SALT="existing-salt", LINK_BASE_URL="https://links.example.test",
            NOTIFICATION_BASE_URL="http://notification:8082", KAFKA_BOOTSTRAP_SERVERS="kafka:9092",
        )
        without = MODULE.render(combined, "example/data:1", "data-api", "final", "dev")
        self.assertNotIn(f"{key}=", without)

        rendered = MODULE.render({**combined, key: "true"}, "example/data:1", "data-api", "final", "dev")
        self.assertIn(f"{key}='true'", rendered)

        business = {name: "synthetic-value" for name in MODULE.SERVICE_REQUIRED_KEYS["business-api"]}
        self.assertNotIn(f"{key}=", MODULE.render({**business, key: "true"}, "example/biz:1", "business-api"))

    def test_prod_Business의_프록시_시크릿_누락은_출력_전에_차단한다(self) -> None:
        baseline = {key: "synthetic-value" for key in MODULE.SERVICE_REQUIRED_KEYS["business-api"]}
        baseline.pop("LINK_PROXY_SECRET", None)
        for missing in ({}, {"LINK_PROXY_SECRET": None}, {"LINK_PROXY_SECRET": ""},
                        {"LINK_PROXY_SECRET": "  "}):
            with self.subTest(missing=missing):
                with self.assertRaisesRegex(ValueError, "LINK_PROXY_SECRET"):
                    MODULE.render({**baseline, **missing}, "example/biz:1", "business-api", "final", "prod")
        rendered = MODULE.render({**baseline, "LINK_PROXY_SECRET": "synthetic-proxy"},
                                 "example/biz:1", "business-api", "final", "prod")
        self.assertIn("LINK_PROXY_SECRET='synthetic-proxy'", rendered)
        self.assertNotIn("LINK_PROXY_SECRET=", MODULE.render(baseline, "example/biz:1", "business-api"))

    def test_신규_서비스의_필수값_누락_null_공백은_실패한다(self) -> None:
        baseline = {
            "JWT_SECRET": "jwt", "SVC_TOKEN_BIZ_TO_DATA": "bd",
            "SVC_TOKEN_BIZ_TO_NOTI": "bn", "SVC_TOKEN_BIZ_TO_REALTIME": "br",
        }
        for key in baseline:
            for value in (None, "", "  "):
                with self.subTest(key=key, value=value):
                    with self.assertRaisesRegex(ValueError, key):
                        MODULE.render({**baseline, key: value}, "example/biz:1", "business-api")

    def test_Business_커서_서명키_누락은_배포_전에_실패한다(self) -> None:
        # GROMO-1759: 이 키가 없으면 Business 는 부팅에서 fail-fast 한다(티켓 2535 — 커서 서명기가 항상 있다).
        # 그래서 env 생성 단계가 먼저 막아 배포 «전에» 실패하게 한다.
        baseline = {key: "synthetic-value" for key in MODULE.SERVICE_REQUIRED_KEYS["business-api"]}
        for key in ("BUSINESS_CURSOR_KEY_V1",):
            for value in (None, "", "  "):
                with self.subTest(key=key, value=value):
                    with self.assertRaisesRegex(ValueError, key):
                        MODULE.render({**baseline, key: value}, "example/biz:1", "business-api")
        rendered = MODULE.render({**baseline, "BUSINESS_CURSOR_ACTIVE_KEY": "v2"},
                                 "example/biz:1", "business-api")
        self.assertIn("BUSINESS_CURSOR_KEY_V1='synthetic-value'", rendered)
        self.assertIn("BUSINESS_CURSOR_ACTIVE_KEY='v2'", rendered)
        # 회전 키는 선택값 — 없으면 출력하지 않고 yml 기본값(v1)에 맡긴다.
        self.assertNotIn("BUSINESS_CURSOR_ACTIVE_KEY=", MODULE.render(baseline, "example/biz:1", "business-api"))

    def test_알림_콘솔_형식과_중복은_실제_소비자_규칙으로_거부한다(self) -> None:
        baseline = {key: f"value-{key}" for key in MODULE.SERVICE_REQUIRED_KEYS["notification"]}
        invalid = ("console-noti", ":secret", "member-4:secret", "member-01:secret",
                   "member-1:", "member-1: \t", "member-1:\u2028", ",, ,",
                   "\u2028member-1:secret", "member-1:secret,member-2: secret ",
                   "member-1:secret,member-1:secret", "${UNRESOLVED}",
                   {"member-1": "secret"})
        for console in invalid:
            with self.subTest(console=console), self.assertRaisesRegex(ValueError, "SVC_TOKEN_CONSOLE_TO_NOTI"):
                MODULE.render({**baseline, "SVC_TOKEN_CONSOLE_TO_NOTI": console}, "noti:test", "notification")
        for key in ("SVC_TOKEN_BIZ_TO_NOTI", "SVC_TOKEN_DATA_TO_NOTI"):
            with self.subTest(collision=key), self.assertRaises(ValueError):
                MODULE.render({**baseline, "SVC_TOKEN_CONSOLE_TO_NOTI": "member-1: " + baseline[key]},
                              "noti:test", "notification")
        with self.assertRaises(ValueError):
            MODULE.render({**baseline, "SVC_TOKEN_CONSOLE_TO_NOTI": "member-1:console",
                           "SVC_TOKEN_BIZ_TO_NOTI": "same", "SVC_TOKEN_DATA_TO_NOTI": "same"},
                          "noti:test", "notification")

    def test_정상_행위자별_토큰은_회전과_구분자_원문을_보존한다(self) -> None:
        baseline = {key: f"value-{key}" for key in MODULE.SERVICE_REQUIRED_KEYS["notification"]}
        # 같은 actor에 다른 토큰은 회전용으로 허용한다. Java trim은 NBSP를 제거하지 않는다.
        for console in ("member-1:console", " member-1 : one ,member-2:two,member-3:three,",
                        ",member-1:old, ,member-1:new", "member-1:token:with:colons",
                        "member-1:\u00a0token,member-2:token", "member-1:\u00a0"):
            with self.subTest(console=console):
                rendered = MODULE.render({**baseline, "SVC_TOKEN_CONSOLE_TO_NOTI": console},
                                         "noti:test", "notification")
                self.assertIn("SVC_TOKEN_CONSOLE_TO_NOTI=" + MODULE.dotenv_quote(console), rendered)

    def test_잘못된_콘솔_토큰은_기존_env를_덮어쓰지_않는다(self) -> None:
        payload = {key: f"value-{key}" for key in MODULE.SERVICE_REQUIRED_KEYS["notification"]}
        payload["SVC_TOKEN_CONSOLE_TO_NOTI"] = "private-invalid-console-token"
        with tempfile.TemporaryDirectory() as directory:
            env_file = Path(directory) / "notification.env"
            env_file.write_text("previous")
            result = subprocess.run([sys.executable, str(SCRIPT), "--output", str(env_file),
                                     "--service", "notification", "--image", "noti:test"],
                                    input=json.dumps(payload), text=True, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(env_file.read_text(), "previous")
            self.assertNotIn(payload["SVC_TOKEN_CONSOLE_TO_NOTI"], result.stdout + result.stderr)

    def test_legacy_dev_env의_선택값이_실제_dev_realtime_compose로_전달된다(self) -> None:
        # GROMO-1957 — 전에는 legacy 가 9개 키만 써서 realtime 오버레이의 SVC_TOKEN_DATA_TO_REALTIME 이 dev 에서
        # 늘 비었다(Data relay 의 REALTIME 전달이 401). 값이 있으면 옮기고, 없으면 compose 기본값이 남는다.
        scripts = Path(__file__).resolve().parents[2] / "server" / "scripts"
        for present in (True, False):
            with self.subTest(present=present), tempfile.TemporaryDirectory() as directory:
                env_file = Path(directory) / "dev.env"
                values = secret(SVC_TOKEN_REALTIME_TO_DATA="rt-data")
                if present:
                    values.update(SVC_TOKEN_REALTIME_TO_DATA="rt-data",
                                  REALTIME_AUTHORIZATION_DATA_URL="http://app:8080",
                                  REALTIME_BLOCKS_FILTER_ENABLED=True)
                    values.update(SVC_TOKEN_DATA_TO_REALTIME="data-rt", SVC_TOKEN_BIZ_TO_REALTIME="biz-rt")
                subprocess.run([sys.executable, str(SCRIPT), "--output", str(env_file), "--app-image",
                                "example/app@sha256:abc"], input=json.dumps(values), text=True, check=True)
                configured = subprocess.run(
                    ["docker", "compose", "--env-file", str(env_file),
                     "-f", str(scripts / "docker-compose.dev.yml"), "-f", str(scripts / "docker-compose.realtime.yml"),
                     "config", "--format", "json"], text=True, check=True, capture_output=True,
                    env={**{k: v for k, v in os.environ.items() if k != "APP_IMAGE"},  # 셸 APP_IMAGE 가 env 파일 덮지 않게
                         "REALTIME_IMAGE": "example/realtime@sha256:def"})  # realtime-cd 처럼 셸 env 로
                services = json.loads(configured.stdout)["services"]
                realtime, app = services["realtime"]["environment"], services["data-api"]["environment"]
                self.assertEqual(realtime["SVC_TOKEN_DATA_TO_REALTIME"], "data-rt" if present else "")
                self.assertEqual(realtime["SVC_TOKEN_BIZ_TO_REALTIME"], "biz-rt" if present else "")
                # GROMO-2182 — Realtime → Data 조회 대상·자격과 차단 필터 스위치도 컨테이너까지 와야 한다.
                self.assertEqual(realtime["SVC_TOKEN_REALTIME_TO_DATA"], "rt-data")
                self.assertEqual(realtime["REALTIME_AUTHORIZATION_DATA_URL"], "http://app:8080" if present else "")
                self.assertEqual(realtime["REALTIME_BLOCKS_FILTER_ENABLED"], "True" if present else "false")
                self.assertNotIn("SVC_TOKEN_DATA_TO_REALTIME", app, "legacy Data 는 satellites 프로파일이 없어 읽지 않는다")
                for service in services.values():
                    self.assertEqual(service["logging"]["driver"], "json-file")


    def test_앱_이미지_변수가_비면_compose가_latest로_뜨지_않고_실패한다(self) -> None:
        # 기본값(옛 ci-cache :latest) 제거 회귀 방지 — 비면 옛 이미지·VM 캐시로 조용히 떴음
        scripts = Path(__file__).resolve().parents[2] / "server" / "scripts"
        base = {k: v for k, v in os.environ.items() if k not in ("APP_IMAGE", "REALTIME_IMAGE")}
        base.update(REDIS_DATA_PASSWORD="test-data", REDIS_REALTIME_PASSWORD="test-realtime")
        cases = (("APP_IMAGE", "", ["docker-compose.dev.yml"]),
                 ("REALTIME_IMAGE", "APP_IMAGE=example/app@sha256:abc\n"
                  "SVC_TOKEN_REALTIME_TO_DATA=synthetic-realtime-data-token\n",
                  ["docker-compose.dev.yml", "docker-compose.realtime.yml"]))
        for variable, content, files in cases:
            with self.subTest(variable=variable), tempfile.TemporaryDirectory() as directory:
                env_file = Path(directory) / "dev.env"
                env_file.write_text(content, encoding="utf-8")
                argv = ["docker", "compose", "--env-file", str(env_file)]
                for name in files:
                    argv += ["-f", str(scripts / name)]
                result = subprocess.run([*argv, "config", "--quiet"], text=True, capture_output=True, env=base)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(variable, result.stderr)

    def test_Realtime_내부_API_토큰이_비면_실제_compose도_실패한다(self) -> None:
        scripts = SCRIPT.parents[2] / "server" / "scripts"
        environment = {key: value for key, value in os.environ.items()
                       if key not in ("SVC_TOKEN_REALTIME_TO_DATA", "APP_IMAGE", "REALTIME_IMAGE")}
        for value in (None, ""):
            with self.subTest(token=value), tempfile.TemporaryDirectory() as directory:
                text = MODULE.render(secret(), "example/data:1")
                text = "\n".join(line for line in text.splitlines()
                                 if not line.startswith("SVC_TOKEN_REALTIME_TO_DATA=")) + "\n"
                if value is not None:
                    text += "SVC_TOKEN_REALTIME_TO_DATA=''\n"
                env_file = Path(directory) / "dev.env"
                env_file.write_text(text + "REALTIME_IMAGE='example/realtime:1'\n")
                result = subprocess.run([
                    "docker", "compose", "--env-file", str(env_file),
                    "-f", str(scripts / "docker-compose.dev.yml"),
                    "-f", str(scripts / "docker-compose.realtime.yml"), "config", "--quiet"],
                    text=True, capture_output=True, env=environment)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("SVC_TOKEN_REALTIME_TO_DATA", result.stderr)

    def test_Realtime_caller_토큰이_같으면_모든_모드에서_출력_전에_실패한다(self) -> None:
        same = secret(SVC_TOKEN_DATA_TO_REALTIME="same-token", SVC_TOKEN_BIZ_TO_REALTIME="same-token")
        for service in ("legacy", "business-api"):
            with self.subTest(service=service), self.assertRaisesRegex(ValueError, "서로 달라야") as raised:
                MODULE.render(same, "example/app@sha256:abc", service)
            self.assertNotIn("same-token", str(raised.exception))


if __name__ == "__main__":
    unittest.main()
