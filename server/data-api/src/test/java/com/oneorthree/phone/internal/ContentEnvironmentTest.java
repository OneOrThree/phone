package com.oneorthree.phone.internal;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.oneorthree.phone.content.service.DeveloperNoticeService;
import com.oneorthree.phone.internal.service.ContentHistoryService;
import com.oneorthree.phone.internal.service.MagazineReviewService;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.env.MockEnvironment;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ContentEnvironmentTest {
    private final Logger controllerLog = (Logger) LoggerFactory.getLogger(InternalContentAdminController.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();

    @BeforeEach
    void captureLogs() {
        logs.start();
        controllerLog.addAppender(logs);
    }

    @AfterEach
    void releaseLogs() {
        controllerLog.detachAppender(logs);
        logs.stop();
    }

    @Test
    void RDS에서_데이터베이스_설명_표식을_검증한다() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("prod");
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(String.class))).thenReturn(List.of());
        when(jdbc.queryForObject(anyString(), eq(String.class))).thenReturn("gromo.environment=prod");
        var controller = new InternalContentAdminController(mock(DeveloperNoticeService.class),
                mock(ContentHistoryService.class), mock(MagazineReviewService.class),
                mock(com.oneorthree.phone.internal.service.ConstructionPolicyAdminService.class), environment, jdbc, org.mockito.Mockito.mock(com.oneorthree.phone.report.service.ReportService.class));

        org.assertj.core.api.Assertions.assertThat(controller.environment().get("environment")).isEqualTo("prod");
        when(jdbc.queryForObject(anyString(), eq(String.class))).thenReturn("gromo.environment=dev");
        assertThatThrownBy(controller::environment).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Data DB 환경");
    }
    @Test
    void 다른_환경의_이력은_조회하지_않는다() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("prod");
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(String.class))).thenReturn(List.of("prod"));
        var history = mock(ContentHistoryService.class);
        var request = mock(HttpServletRequest.class);
        when(request.getHeader("X-Backoffice-Environment")).thenReturn("dev");
        var controller = new InternalContentAdminController(mock(DeveloperNoticeService.class), history,
                mock(MagazineReviewService.class), mock(com.oneorthree.phone.internal.service.ConstructionPolicyAdminService.class), environment, jdbc, org.mockito.Mockito.mock(com.oneorthree.phone.report.service.ReportService.class));

        assertThatThrownBy(() -> controller.noticeHistory(null, 50, request))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("요청 환경");
        verifyNoInteractions(history);
    }

    @Test
    void dev프로파일로_prod_DB에_연결하면_공지_게시는_실행되지_않는다() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("dev");
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(String.class))).thenReturn(List.of("prod"));
        var notices = mock(DeveloperNoticeService.class);
        var controller = new InternalContentAdminController(notices, mock(ContentHistoryService.class), mock(MagazineReviewService.class),
                mock(com.oneorthree.phone.internal.service.ConstructionPolicyAdminService.class),
                environment, jdbc, org.mockito.Mockito.mock(com.oneorthree.phone.report.service.ReportService.class));

        assertThatThrownBy(() -> controller.publishNotice(UUID.randomUUID(), null, null))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("DB 환경");
        verifyNoInteractions(notices);
    }

    @Test
    void 요청_환경이_실제_DB와_다르면_공지_게시는_실행되지_않는다() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("dev");
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(String.class))).thenReturn(List.of("dev"));
        var notices = mock(DeveloperNoticeService.class);
        var request = mock(HttpServletRequest.class);
        when(request.getHeader("X-Backoffice-Environment")).thenReturn("prod");
        var controller = new InternalContentAdminController(notices, mock(ContentHistoryService.class), mock(MagazineReviewService.class),
                mock(com.oneorthree.phone.internal.service.ConstructionPolicyAdminService.class),
                environment, jdbc, org.mockito.Mockito.mock(com.oneorthree.phone.report.service.ReportService.class));

        assertThatThrownBy(() -> controller.publishNotice(UUID.randomUUID(), null, request))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("요청 환경");
        verifyNoInteractions(notices);
    }
    @Test
    void 건설_정책도_환경_불일치에서는_적용하지_않는다() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("dev");
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(String.class))).thenReturn(List.of("prod"));
        var policies = mock(com.oneorthree.phone.internal.service.ConstructionPolicyAdminService.class);
        var controller = new InternalContentAdminController(mock(DeveloperNoticeService.class),
                mock(ContentHistoryService.class), mock(MagazineReviewService.class), policies, environment, jdbc, org.mockito.Mockito.mock(com.oneorthree.phone.report.service.ReportService.class));
        assertThatThrownBy(() -> controller.applyConstructionPolicy(UUID.randomUUID(), null, null))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("DB 환경");
        verifyNoInteractions(policies);
    }


    @Test
    void 환경_응답은_검증된_환경과_지원_API_계약을_함께_반환한다() throws Exception {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("prod");
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(String.class))).thenReturn(List.of("prod"));
        var controller = new InternalContentAdminController(mock(DeveloperNoticeService.class),
                mock(ContentHistoryService.class), mock(MagazineReviewService.class),
                mock(com.oneorthree.phone.internal.service.ConstructionPolicyAdminService.class), environment, jdbc, org.mockito.Mockito.mock(com.oneorthree.phone.report.service.ReportService.class));
        var http = org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(controller).build();
        http.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(
                        "/internal/admin/content/environment"))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath(
                        "$.environment").value("prod"))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath(
                        "$.contractVersion").value("1"))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath(
                        "$.capabilities").value(org.hamcrest.Matchers.contains("customization.grant.v1", "content.publication.v1",
                                "content.history.v1", "content.notice.withdraw.v1",
                                    "content.app-requirements.v1",
                                "construction.policy.v1", "focus.policy.v1", "content.magazine-read.v1",
                                "customization.reward-pool.v1", "commerce.policy.v1",
                        "content.notice.platform.v1")));
    }

    private org.springframework.test.web.servlet.ResultActions environmentResponse(String obsVersion,
            boolean historyTable) throws Exception {
        return environmentResponse(obsVersion, historyTable, j -> when(j.queryForList(
                argThat(sql -> sql != null && sql.contains("flyway_schema_history")), eq(String.class)))
                .thenReturn(List.of("7")));
    }

    private org.springframework.test.web.servlet.ResultActions environmentResponse(String obsVersion,
            boolean historyTable, java.util.function.Consumer<JdbcTemplate> flyway) throws Exception {
        return org.springframework.test.web.servlet.setup.MockMvcBuilders
                .standaloneSetup(controller(obsVersion, historyTable, flyway)).build()
                .perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(
                        "/internal/admin/content/environment"));
    }

    private InternalContentAdminController controller(String obsVersion, boolean historyTable,
            java.util.function.Consumer<JdbcTemplate> flyway) {
        return controller(obsVersion, null, historyTable, flyway);
    }

    /** 호출마다 새로 만든다 — 같은 인스턴스를 여러 번 부르는 테스트는 이 결과를 변수에 담아 쓴다. */
    private InternalContentAdminController controller(String obsVersion, String infraRevision,
            boolean historyTable, java.util.function.Consumer<JdbcTemplate> flyway) {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("prod");
        if (obsVersion != null) {
            environment.setProperty("OBS_VERSION", obsVersion);
        }
        if (infraRevision != null) {
            environment.setProperty("OBS_INFRA_REVISION", infraRevision);
        }
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(argThat(sql -> sql != null && !sql.contains("flyway_schema_history")),
                eq(String.class))).thenReturn(List.of("prod"));
        flyway.accept(jdbc);
        when(jdbc.queryForObject(anyString(), eq(Boolean.class))).thenReturn(historyTable);
        return new InternalContentAdminController(mock(DeveloperNoticeService.class),
                mock(ContentHistoryService.class), mock(MagazineReviewService.class),
                mock(com.oneorthree.phone.internal.service.ConstructionPolicyAdminService.class), environment, jdbc, org.mockito.Mockito.mock(com.oneorthree.phone.report.service.ReportService.class));
    }

    @Test
    void OBS_VERSION이_있으면_서버_버전으로_반환한다() throws Exception {
        environmentResponse(" abc123 ", true)
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath(
                        "$.serverVersion").value("abc123"));
    }

    @Test
    void OBS_VERSION이_없거나_비어_있으면_unknown이다() throws Exception {
        environmentResponse(null, true).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers
                .jsonPath("$.serverVersion").value("unknown"));
        environmentResponse("  ", true).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers
                .jsonPath("$.serverVersion").value("unknown"));
    }

    private org.springframework.test.web.servlet.ResultActions infraRevisionResponse(String obsVersion,
            String infraRevision) throws Exception {
        return org.springframework.test.web.servlet.setup.MockMvcBuilders
                .standaloneSetup(controller(obsVersion, infraRevision, true, j -> { })).build()
                .perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(
                        "/internal/admin/content/environment"));
    }

    @Test
    void OBS_INFRA_REVISION이_있으면_서버_버전과_따로_Infra_구성_커밋으로_반환한다() throws Exception {
        var infra = "0123456789abcdef0123456789abcdef01234567";
        infraRevisionResponse("abc123", " " + infra + " ")
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath(
                        "$.infraRevision").value(infra))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath(
                        "$.serverVersion").value("abc123"));
    }

    @Test
    void OBS_INFRA_REVISION이_없거나_비어_있으면_서버_버전으로_채우지_않고_unknown이다() throws Exception {
        infraRevisionResponse("abc123", null)
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath(
                        "$.infraRevision").value("unknown"));
        infraRevisionResponse("abc123", "  ")
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath(
                        "$.infraRevision").value("unknown"));
    }

    @Test
    void Flyway_이력_테이블이_없어도_200이고_스키마_버전은_unknown이다() throws Exception {
        environmentResponse(null, false)
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath(
                        "$.schemaVersion").value("unknown"));
    }

    @Test
    void Flyway_버전이_정상이면_그_값이고_비었거나_null이거나_조회가_실패하면_unknown이다() throws Exception {
        environmentResponse(null, true).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.schemaVersion").value("7"));
        environmentResponse(null, true, j -> when(j.queryForList(argThat(sql -> sql != null
                && sql.contains("flyway_schema_history")), eq(String.class))).thenReturn(List.of()))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.schemaVersion").value("unknown"));
        environmentResponse(null, true, j -> when(j.queryForList(argThat(sql -> sql != null
                && sql.contains("flyway_schema_history")), eq(String.class)))
                .thenReturn(java.util.Collections.singletonList(null)))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.schemaVersion").value("unknown"));
        environmentResponse(null, true, j -> when(j.queryForList(argThat(sql -> sql != null
                && sql.contains("flyway_schema_history")), eq(String.class)))
                .thenThrow(new org.springframework.dao.DataAccessResourceFailureException("x")))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.schemaVersion").value("unknown"));
    }

    @Test
    void Flyway_이력_조회가_반복해서_실패해도_WARN은_프로세스당_한_번이다() {
        var controller = controller(null, true, j -> when(j.queryForList(argThat(sql -> sql != null
                && sql.contains("flyway_schema_history")), eq(String.class)))
                .thenThrow(new DataAccessResourceFailureException("x")));

        for (int i = 0; i < 3; i++) {
            assertThat(controller.environment()).containsEntry("schemaVersion", "unknown");
        }

        assertThat(logs.list).filteredOn(event -> event.getLevel() == Level.WARN).singleElement()
                .satisfies(event -> assertThat(event.getThrowableProxy().getClassName())
                        .isEqualTo(DataAccessResourceFailureException.class.getName()));
    }

    @Test
    void Flyway_이력_조회가_실패하지_않으면_WARN이_없다() {
        var applied = controller(null, true, j -> when(j.queryForList(argThat(sql -> sql != null
                && sql.contains("flyway_schema_history")), eq(String.class))).thenReturn(List.of("7")));
        var noTable = controller(null, false, j -> { });

        assertThat(applied.environment()).containsEntry("schemaVersion", "7");
        assertThat(noTable.environment()).containsEntry("schemaVersion", "unknown");
        assertThat(logs.list).noneMatch(event -> event.getLevel() == Level.WARN);
    }

    @Test
    void 환경_표식이_다르면_Flyway_이력은_조회하지_않는다() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("prod");
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(argThat(sql -> sql != null && !sql.contains("flyway_schema_history")),
                eq(String.class))).thenReturn(List.of("dev"));
        var controller = new InternalContentAdminController(mock(DeveloperNoticeService.class),
                mock(ContentHistoryService.class), mock(MagazineReviewService.class),
                mock(com.oneorthree.phone.internal.service.ConstructionPolicyAdminService.class), environment, jdbc, org.mockito.Mockito.mock(com.oneorthree.phone.report.service.ReportService.class));

        assertThatThrownBy(controller::environment).isInstanceOf(IllegalStateException.class);
        verify(jdbc, never()).queryForList(argThat(sql -> sql != null && sql.contains("flyway_schema_history")),
                eq(String.class));
        verify(jdbc, never()).queryForObject(anyString(), eq(Boolean.class));
    }
}
