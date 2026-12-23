package com.oneorthree.phone.internal;

import com.oneorthree.phone.appearance.dto.AppearanceCommandView;
import com.oneorthree.phone.appearance.dto.IslandAppearanceView;
import com.oneorthree.phone.appearance.dto.PersonalInventoryView;
import com.oneorthree.phone.appearance.exception.AppearanceErrorCode;
import com.oneorthree.phone.appearance.exception.AppearanceException;
import com.oneorthree.phone.appearance.service.AppearanceService;
import com.oneorthree.phone.construction.scheduler.IslandConstructionScheduler;
import com.oneorthree.phone.group.repository.GroupMemberRepository;
import com.oneorthree.phone.group.repository.GroupRepository;
import com.oneorthree.phone.group.repository.domain.Group;
import com.oneorthree.phone.group.repository.domain.GroupMember;
import com.oneorthree.phone.group.repository.domain.GroupMemberRole;
import com.oneorthree.phone.group.service.GroupMemberService;
import com.oneorthree.phone.internal.service.IslandMembershipService;
import com.oneorthree.phone.outbox.support.OutboxTestPostgres;
import com.oneorthree.phone.user.repository.UserRepository;
import com.oneorthree.phone.user.repository.domain.User;
import com.oneorthree.phone.withdrawal.service.AccountWithdrawalService;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 개인 보유 섬 테마(V18) — 시즌 받기·개인 보유로 켜기·켠 사람 기록·떠나면 그 섬만 되돌리기·섬 요약의 테마.
 *
 * <p>운영 Flyway 배선이라 V18 마이그레이션과 엔티티의 일치({@code ddl-auto=validate})도 함께 검증한다. 테스트용 테마는
 * 시각에 기대지 않게 매번 새 ID 와 「지금 기준」 마감 시각으로 심는다 — 마이그레이션이 넣은 christmas 의 실제 마감은
 * 값만 확인한다.
 */
@SpringBootTest
class PersonalIslandThemeIntegrationTest {

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        OutboxTestPostgres.applyProductionMigrationWiring(registry);
    }

    @Autowired
    AppearanceService appearance;
    @Autowired
    GroupMemberService groupMembers;
    @Autowired
    AccountWithdrawalService withdrawal;
    @Autowired
    IslandMembershipService islandViews;
    @Autowired
    IslandConstructionScheduler constructionScheduler;
    @Autowired
    UserRepository users;
    @Autowired
    GroupRepository groups;
    @Autowired
    GroupMemberRepository members;
    @Autowired
    JdbcTemplate jdbc;

    // ---------------------------------------------------------------- 마이그레이션

    @Test
    @DisplayName("크리스마스 테마는 2027-01-20 KST까지 개인이 물고기 1,800마리로 구매한다")
    void migrationRegistersChristmas() {
        Map<String, Object> asset = jdbc.queryForMap(
                "SELECT kind, owner_type, target_building FROM catalog_assets WHERE product_id = 'christmas'");
        assertThat(asset).containsEntry("kind", "island_theme").containsEntry("owner_type", "user")
                .containsEntry("target_building", null);
        Timestamp until = jdbc.queryForObject(
                "SELECT claim_until FROM seasonal_island_themes WHERE product_id = 'christmas'", Timestamp.class);
        assertThat(until.toInstant()).isEqualTo(Instant.parse("2027-01-20T15:00:00Z"));
        assertThat(jdbc.queryForObject(
                "SELECT paid FROM seasonal_island_themes WHERE product_id = 'christmas'", Boolean.class)).isTrue();
        assertThat(jdbc.queryForObject("""
                SELECT r.price FROM shop_catalog_active_publication a
                JOIN shop_catalog_publication_entries e USING (publication_version)
                JOIN shop_product_revisions r ON r.product_id = e.product_id AND r.revision = e.product_revision
                WHERE e.product_id = 'christmas'
                """, Integer.class)).isEqualTo(1800);
    }

    // ---------------------------------------------------------------- 받기

    @Test
    @DisplayName("섬장이 아닌 주민도 시즌 테마를 받는다 — 같은 키는 재생, 새 키도 이미 가졌으면 지급 없이 성공")
    void claimIsOpenToAnyoneAndIdempotent() {
        Island island = islandWithHost();
        UUID member = join(island.id);
        String theme = seasonalTheme(Instant.now().plus(1, ChronoUnit.DAYS));

        PersonalInventoryView before = appearance.myInventory(member);
        assertThat(before.islandThemes()).doesNotContain(theme);
        assertThat(before.seasonalIslandThemes())
                .extracting(PersonalInventoryView.SeasonalIslandThemeView::themeId).contains(theme);

        UUID key = UUID.randomUUID();
        AppearanceCommandView<PersonalInventoryView> claimed = appearance.claimIslandTheme(member, theme, key);
        assertThat(claimed.data().islandThemes()).containsExactly(theme);
        assertThat(claimed.data().inventoryVersion()).isEqualTo(before.inventoryVersion() + 1);
        assertThat(claimed.events()).hasSize(1);
        assertThat(claimed.events().get(0).get("type")).isEqualTo("inventory.updated");

        AppearanceCommandView<PersonalInventoryView> replayed = appearance.claimIslandTheme(member, theme, key);
        assertThat(replayed.data()).isEqualTo(claimed.data());
        assertThat(replayed.events().get(0).get("eventId")).isEqualTo(claimed.events().get(0).get("eventId"));

        AppearanceCommandView<PersonalInventoryView> again = appearance.claimIslandTheme(member, theme,
                UUID.randomUUID());
        assertThat(again.data().islandThemes()).containsExactly(theme);
        assertThat(again.data().inventoryVersion()).isEqualTo(claimed.data().inventoryVersion());
        assertThat(again.events()).isEmpty();
        assertThat(count("SELECT COUNT(*) FROM owned_products WHERE user_id = ? AND product_id = ?", member, theme))
                .isEqualTo(1);
        assertThat(appearance.myInventory(member).islandThemes()).containsExactly(theme);
    }

    @Test
    @DisplayName("받기 거절 — 없는 테마·섬 테마가 아닌 상품 404, 시즌 밖·시즌 행 없음·섬 공동 테마 409. 이미 가졌으면 시즌 밖이어도 성공")
    void claimRejections() {
        UUID user = newUser();
        String expired = seasonalTheme(Instant.now().minus(1, ChronoUnit.MINUTES));
        String unseasoned = product("island_theme", "user");
        String shared = product("island_theme", "island");
        String clothes = product("clothes", "user");

        assertCode(() -> appearance.claimIslandTheme(user, "no-such-" + UUID.randomUUID(), UUID.randomUUID()),
                AppearanceErrorCode.PRODUCT_NOT_FOUND);
        assertCode(() -> appearance.claimIslandTheme(user, clothes, UUID.randomUUID()),
                AppearanceErrorCode.PRODUCT_NOT_FOUND);
        assertCode(() -> appearance.claimIslandTheme(user, "christmas", UUID.randomUUID()),
                AppearanceErrorCode.THEME_NOT_CLAIMABLE);
        assertCode(() -> appearance.claimIslandTheme(user, expired, UUID.randomUUID()),
                AppearanceErrorCode.THEME_NOT_CLAIMABLE);
        assertCode(() -> appearance.claimIslandTheme(user, unseasoned, UUID.randomUUID()),
                AppearanceErrorCode.THEME_NOT_CLAIMABLE);
        assertCode(() -> appearance.claimIslandTheme(user, shared, UUID.randomUUID()),
                AppearanceErrorCode.THEME_NOT_CLAIMABLE);
        assertThat(count("SELECT COUNT(*) FROM owned_products WHERE user_id = ?", user)).isZero();
        assertThat(appearance.myInventory(user).seasonalIslandThemes())
                .extracting(PersonalInventoryView.SeasonalIslandThemeView::themeId)
                .doesNotContain(expired, unseasoned, shared);

        grantPersonal(user, expired);
        AppearanceCommandView<PersonalInventoryView> owned = appearance.claimIslandTheme(user, expired,
                UUID.randomUUID());
        assertThat(owned.data().islandThemes()).containsExactly(expired);
        assertThat(owned.events()).isEmpty();
    }

    // ---------------------------------------------------------------- 켜기

    @Test
    @DisplayName("받은 사람은 속한 섬마다 켠다 — 켠 사람이 남고, 안 가진 주민은 403. 주민·구경 온 사람 모두 섬 요약에서 그 테마를 본다")
    void ownerAppliesOnEveryIslandAndEveryoneSeesIt() {
        Island first = islandWithHost();
        Island second = islandWithHost();
        UUID member = join(first.id);
        joinExisting(second.id, member);
        UUID neighbour = join(first.id);
        UUID visitor = newUser();
        String theme = claimedBy(member);

        AppearanceCommandView<IslandAppearanceView> onFirst = applyTheme(first.id, member, theme);
        assertThat(onFirst.data().islandThemeId()).isEqualTo(theme);
        assertThat(onFirst.data().islandThemeAppliedBy()).isEqualTo(member);
        assertThat(onFirst.events()).hasSize(1);
        @SuppressWarnings("unchecked")
        Map<String, Object> params = (Map<String, Object>) onFirst.events().get(0).get("params");
        assertThat(params).containsEntry("islandThemeId", theme)
                .containsEntry("islandThemeAppliedBy", member.toString());
        assertThat(applyTheme(second.id, member, theme).data().islandThemeAppliedBy()).isEqualTo(member);

        // 안 가진 주민은 켜지 못한다 — 남이 켠 것과 같은 테마를 다시 보내도 그 사람 보유를 빌려 쓰지 않는다.
        assertCode(() -> applyTheme(first.id, neighbour, theme), AppearanceErrorCode.FORBIDDEN);
        assertCode(() -> applyTheme(first.id, first.hostId, theme), AppearanceErrorCode.FORBIDDEN);

        assertThat(islandViews.view(first.id, neighbour).member().themeId()).isEqualTo(theme);
        assertThat(islandViews.view(first.id, visitor).visitor().themeId()).isEqualTo(theme);
        assertThat(islandViews.myIslands(member).items())
                .allSatisfy(summary -> assertThat(summary.themeId()).isEqualTo(theme));
        // 아무도 켜지 않은 섬은 default 다.
        assertThat(islandViews.view(islandWithHost().id, visitor).visitor().themeId()).isEqualTo("default");
    }

    @Test
    @DisplayName("남이 켠 테마는 다른 주민이 default 나 자기 테마로 바꾼다 — 건물만 바꾸는 주민은 그 테마가 없어도 된다")
    void residentsReplaceSomeoneElsesTheme() {
        Island island = islandWithHost();
        UUID owner = join(island.id);
        UUID other = join(island.id);
        String theme = claimedBy(owner);
        String otherTheme = claimedBy(other);
        completeBuilding(island.id, "hall", island.hostId);
        applyTheme(island.id, owner, theme);

        // 건물 테마만 제출 — 남이 켠 개인 테마는 켠 사람 보유로 재검증하고 그대로 유지한다.
        long version = currentVersion(island.id, island.hostId);
        AppearanceCommandView<IslandAppearanceView> building = appearance.patchIsland(island.id, island.hostId,
                UUID.randomUUID(), List.of("buildingThemes"), Map.of("buildingThemes", Map.of("hall", "default")),
                version);
        assertThat(building.data().islandThemeId()).isEqualTo(theme);
        assertThat(building.data().islandThemeAppliedBy()).isEqualTo(owner);

        AppearanceCommandView<IslandAppearanceView> replaced = applyTheme(island.id, other, otherTheme);
        assertThat(replaced.data().islandThemeId()).isEqualTo(otherTheme);
        assertThat(replaced.data().islandThemeAppliedBy()).isEqualTo(other);

        AppearanceCommandView<IslandAppearanceView> cleared = applyTheme(island.id, island.hostId, "default");
        assertThat(cleared.data().islandThemeId()).isEqualTo("default");
        assertThat(cleared.data().islandThemeAppliedBy()).isNull();
        assertThat(appearance.islandInventory(island.id, owner).appearance().islandThemeAppliedBy()).isNull();
    }

    // ---------------------------------------------------------------- 떠나면 되돌리기

    @Test
    @DisplayName("켠 사람이 스스로 나가면 그 섬만 default 로 돌아가고 버전·사건이 오른다 — 그 사람이 켠 다른 섬은 그대로")
    void leavingRevertsOnlyThatIsland() {
        Island left = islandWithHost();
        Island stayed = islandWithHost();
        UUID member = join(left.id);
        joinExisting(stayed.id, member);
        String theme = claimedBy(member);
        applyTheme(left.id, member, theme);
        applyTheme(stayed.id, member, theme);
        long version = currentVersion(left.id, left.hostId);
        long events = appearanceEvents(left.id);

        groupMembers.withdrawGroup(left.id, member);

        assertReverted(left, version, events);
        assertStillApplied(stayed, theme, member);
    }

    @Test
    @DisplayName("켠 사람이 마지막 주민으로 나가 섬이 닫혀도 나가기는 성공하고 외양 행은 섬 정리로 지워진다")
    void lastResidentLeavingClosesIslandCleanly() {
        Island solo = islandWithHost();
        String theme = claimedBy(solo.hostId);
        applyTheme(solo.id, solo.hostId, theme);

        groupMembers.withdrawGroup(solo.id, solo.hostId);

        assertThat(jdbc.queryForObject("SELECT status FROM islands WHERE id = ?", String.class, solo.id))
                .isEqualTo("ENDED");
        assertThat(count("SELECT COUNT(*) FROM island_appearances WHERE island_id = ?", solo.id)).isZero();
        // 개인 보유품은 섬이 닫혀도 남는다 — 다른 섬에서 다시 켤 수 있다.
        assertThat(appearance.myInventory(solo.hostId).islandThemes()).containsExactly(theme);
    }

    @Test
    @DisplayName("켠 사람이 강퇴되면 그 섬만 default 로 돌아간다 — 그 사람이 켠 다른 섬은 그대로")
    void kickRevertsOnlyThatIsland() {
        Island kickedFrom = islandWithHost();
        Island stayed = islandWithHost();
        UUID member = join(kickedFrom.id);
        joinExisting(stayed.id, member);
        String theme = claimedBy(member);
        applyTheme(kickedFrom.id, member, theme);
        applyTheme(stayed.id, member, theme);
        long version = currentVersion(kickedFrom.id, kickedFrom.hostId);
        long events = appearanceEvents(kickedFrom.id);

        groupMembers.kickMember(kickedFrom.id, member, kickedFrom.hostId);

        assertReverted(kickedFrom, version, events);
        assertStillApplied(stayed, theme, member);
    }

    @Test
    @DisplayName("켠 사람이 계정을 탈퇴하면 켠 섬들이 default 로 돌아가고, 같은 섬이라도 남이 켠 테마는 그대로다")
    void accountWithdrawalRevertsOnlyWhatTheyApplied() {
        Island applied = islandWithHost();
        Island othersTheme = islandWithHost();
        UUID leaver = join(applied.id);
        joinExisting(othersTheme.id, leaver);
        UUID neighbour = join(othersTheme.id);
        String theme = claimedBy(leaver);
        String neighbourTheme = claimedBy(neighbour);
        applyTheme(applied.id, leaver, theme);
        applyTheme(othersTheme.id, neighbour, neighbourTheme);
        long version = currentVersion(applied.id, applied.hostId);
        long events = appearanceEvents(applied.id);
        long othersEvents = appearanceEvents(othersTheme.id);

        withdrawal.withdraw(leaver);

        assertReverted(applied, version, events);
        assertStillApplied(othersTheme, neighbourTheme, neighbour);
        assertThat(appearanceEvents(othersTheme.id)).isEqualTo(othersEvents);
    }

    // ---------------------------------------------------------------- 도구

    private void assertReverted(Island island, long versionBefore, long eventsBefore) {
        IslandAppearanceView view = appearance.islandInventory(island.id, island.hostId).appearance();
        assertThat(view.islandThemeId()).isEqualTo("default");
        assertThat(view.islandThemeAppliedBy()).isNull();
        assertThat(view.version()).isEqualTo(versionBefore + 1);
        assertThat(appearanceEvents(island.id)).isEqualTo(eventsBefore + 1);
        assertThat(jdbc.queryForObject("SELECT params->>'islandThemeId' FROM event_outbox "
                + "WHERE type = 'island.appearance.updated' AND aggregate_id = ? ORDER BY version DESC LIMIT 1",
                String.class, island.id.toString())).isEqualTo("default");
    }

    private void assertStillApplied(Island island, String theme, UUID appliedBy) {
        IslandAppearanceView view = appearance.islandInventory(island.id, island.hostId).appearance();
        assertThat(view.islandThemeId()).isEqualTo(theme);
        assertThat(view.islandThemeAppliedBy()).isEqualTo(appliedBy);
    }

    private AppearanceCommandView<IslandAppearanceView> applyTheme(UUID islandId, UUID userId, String theme) {
        return appearance.patchIsland(islandId, userId, UUID.randomUUID(), List.of("islandThemeId"),
                Map.of("islandThemeId", theme), currentVersion(islandId, userId));
    }

    private long currentVersion(UUID islandId, UUID residentId) {
        return appearance.islandInventory(islandId, residentId).appearance().version();
    }

    /** 시즌 중인 새 개인 테마를 이 사람이 받는다 — 받기 경로 그대로. */
    private String claimedBy(UUID userId) {
        String theme = seasonalTheme(Instant.now().plus(1, ChronoUnit.DAYS));
        appearance.claimIslandTheme(userId, theme, UUID.randomUUID());
        return theme;
    }

    /** 개인 보유 섬 테마와 그 시즌 행 — 운영이 넣을 모양 그대로다. */
    private String seasonalTheme(Instant claimUntil) {
        String theme = product("island_theme", "user");
        jdbc.update("INSERT INTO seasonal_island_themes (product_id, claim_until) VALUES (?, ?)",
                theme, Timestamp.from(claimUntil));
        return theme;
    }

    private String product(String kind, String ownerType) {
        String id = "test-" + kind + "-" + UUID.randomUUID().toString().substring(0, 8);
        jdbc.update("INSERT INTO catalog_assets (product_id, title, kind, owner_type, target_building, created_at) "
                + "VALUES (?, ?, ?, ?, NULL, now())", id, id + "-title", kind, ownerType);
        return id;
    }

    private void grantPersonal(UUID userId, String productId) {
        jdbc.update("INSERT INTO owned_products (id, owner_type, user_id, product_id, granted_ref, granted_at) "
                + "VALUES (gen_random_uuid(), 'user', ?, ?, 'test-grant', now())", userId, productId);
    }

    /** 완공 시설 행을 심고 스케줄러 완공 경로를 돌린다 — 외양 맵의 건물 키는 완공 TX 가 시드한다. */
    private void completeBuilding(UUID islandId, String buildingId, UUID starterId) {
        jdbc.update("INSERT INTO island_facilities (island_id, building_id, status, cost, cost_revision, "
                        + "started_by, started_at, completes_at) VALUES (?, ?, 'BUILDING', 0, 1, ?, now(), ?)",
                islandId, buildingId, starterId, Timestamp.from(Instant.now().minus(1, ChronoUnit.MINUTES)));
        constructionScheduler.completeDueFacilities();
    }

    private long appearanceEvents(UUID islandId) {
        return count("SELECT COUNT(*) FROM event_outbox WHERE type = 'island.appearance.updated' "
                + "AND aggregate_id = ?", islandId.toString());
    }

    private long count(String sql, Object... args) {
        Long n = jdbc.queryForObject(sql, Long.class, args);
        return n == null ? 0 : n;
    }

    private UUID newUser() {
        return users.save(User.builder().nickname("u-" + UUID.randomUUID().toString().substring(0, 8)).build())
                .getId();
    }

    private Island islandWithHost() {
        User host = users.save(User.builder().nickname("h-" + UUID.randomUUID().toString().substring(0, 8)).build());
        Group island = groups.save(Group.builder().name("섬").maxMembers(10).build());
        members.save(GroupMember.builder().user(host).group(island).role(GroupMemberRole.OWNER).build());
        return new Island(island.getId(), host.getId());
    }

    private UUID join(UUID islandId) {
        UUID userId = newUser();
        joinExisting(islandId, userId);
        return userId;
    }

    private void joinExisting(UUID islandId, UUID userId) {
        members.save(GroupMember.builder().user(users.getReferenceById(userId))
                .group(groups.getReferenceById(islandId)).role(GroupMemberRole.MEMBER).build());
    }

    private static void assertCode(ThrowingCallable call, AppearanceErrorCode code) {
        assertThatThrownBy(call).isInstanceOfSatisfying(AppearanceException.class,
                e -> assertThat(e.getErrorCode()).isEqualTo(code));
    }

    private record Island(UUID id, UUID hostId) {
    }
}
