package com.oneorthree.phone.internal;

import com.oneorthree.phone.auth.service.AuthService;
import com.oneorthree.phone.auth.support.JwtProvider;
import com.oneorthree.phone.group.repository.GroupMemberRepository;
import com.oneorthree.phone.group.repository.GroupRepository;
import com.oneorthree.phone.group.repository.domain.Group;
import com.oneorthree.phone.group.repository.domain.GroupMember;
import com.oneorthree.phone.group.repository.domain.GroupMemberRole;
import com.oneorthree.phone.content.service.CommerceAdminService;
import com.oneorthree.phone.content.service.CommercePolicy;
import com.oneorthree.phone.internal.service.DailyRewardService;
import com.oneorthree.phone.internal.service.WebOrderService;
import com.oneorthree.phone.outbox.support.OutboxTestPostgres;
import com.oneorthree.phone.user.repository.UserQueryService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
class RewardsIntegrationTest {
    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        OutboxTestPostgres.applyProductionMigrationWiring(registry);
    }

    @Autowired
    jakarta.persistence.EntityManager entityManager;
    @Autowired
    InternalCustomizationRewardPoolAdminController admin;
    @Autowired
    DailyRewardService rewards;
    @Autowired
    WebOrderService orders;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    AuthService auth;
    @Autowired
    JwtProvider jwt;
    @Autowired
    UserQueryService users;
    @Autowired
    GroupRepository groups;
    @Autowired
    GroupMemberRepository members;

    @Autowired
    CommerceAdminService commerce;

    @Test
    @org.springframework.transaction.annotation.Transactional
    void publicationControlsPricesAndRewards() throws Exception {
        UUID user = member();
        String item = "cust.head.bear";
        var policy = new CommercePolicy(true, java.util.List.of(12,10,15,15,20,20,30),
                java.util.List.of(item,"","","","","",""), "", "", true, 7, 2, 0,
                java.util.List.of(new CommercePolicy.Product(item, 60, 1500, 10, 1, true, false, "", "")));
        var command = new CommerceAdminService.Command(policy, "2027-01-20T15:00:00Z",
                ((Number) commerce.view(null).get("catalogVersion")).longValue(), "policy", null, null);
        UUID id = UUID.randomUUID();
        UUID publication = UUID.randomUUID();
        var change = new CommerceAdminService.Change(1,
                new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(command), id);
        commerce.approve(id, change, "member-1");
        assertThat(commerce.current().revision()).isOne();
        commerce.publish(publication, change, "member-2");
        commerce.publish(publication, change, "member-2");
        assertThat(commerce.current().revision()).isEqualTo(2);
        assertThat(orders.prepare(user, new WebOrderService.Offer(item, 0, null, null)).amount()).isEqualTo(1350);
        assertThat(jdbc.queryForObject("""
                select price from shop_product_revisions where product_id=? order by revision desc limit 1
                """, Integer.class, item)).isEqualTo(54);
        var board = rewards.claim(user, UUID.randomUUID(), false, null);
        assertThat(board.stored()).isEqualTo(12);
        assertThat(orders.prepare(user, new WebOrderService.Offer(item, 0, null, null)).owned()).isTrue();
        rewards.claim(user, UUID.randomUUID(), true, board.day());
        assertThat(rewards.claim(user, UUID.randomUUID(), true, board.day()).adCount()).isEqualTo(2);
        assertThat(rewards.claim(user, UUID.randomUUID(), true, board.day()).stored()).isEqualTo(26);
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void reprocessThenRefundOnlyOnce() throws Exception {
        UUID user = member();
        String item = "cust.head.bear";
        var order = orders.prepare(user, new WebOrderService.Offer(item, 900, null, null));
        String key = UUID.randomUUID().toString();
        orders.prepare(user, new WebOrderService.Offer(item, 900, order.id(), key));
        assertThat(admin.payments(0, "0", null)).noneMatch(e -> e.id().endsWith(order.id().toString()));
        for (String action : java.util.List.of("retry", "refund")) {
            var command = new CommerceAdminService.Command(null, null, 0, action, order.id().toString(), "test");
            UUID id = UUID.randomUUID();
            var change = new CommerceAdminService.Change(1,
                    new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(command), id);
            commerce.approve(id, change, "member-1");
            commerce.publish(UUID.randomUUID(), change, "member-2");
            var op = orders.lease().get(0);
            assertThat(orders.lease()).isEmpty();
            if ("refund".equals(action)) {
                jdbc.update("""
                        insert into personal_appearances(user_id,head) values (?,?)
                        on conflict(user_id) do update set head=excluded.head
                        """, user, item);
            }
            var result = new WebOrderService.Result(op.id(), true);
            assertThat(orders.finish(user, result)).isTrue();
            assertThat(orders.finish(user, result)).isFalse();
            var events = admin.payments(0, "0", null).stream()
                    .filter(e -> e.id().endsWith(order.id().toString())).toList();
            assertThat(events).hasSize("refund".equals(action) ? 2 : 1);
            assertThat(events.get(0).refund()).isFalse();
            assertThat(events.get(0).amount()).isEqualTo(order.amount());
            if ("refund".equals(action)) {
                var paid = events.get(0);
                assertThat(admin.payments(paid.at(), paid.id(), null)).contains(events.get(1)).doesNotContain(paid);
                assertThat(events.get(1).refund()).isTrue();
            }
            assertThat(jdbc.queryForObject("select count(*) from owned_products where user_id=? and product_id=?",
                    Integer.class, user, item)).isEqualTo(action.equals("retry") ? 1 : 0);
        }
        assertThat(orders.complete(user, new WebOrderService.Receipt(order.id(), key, 2900))).isFalse();
        entityManager.flush();
        assertThat(jdbc.queryForObject("select head is null from personal_appearances where user_id=?",
                Boolean.class, user)).isTrue();
        assertThat(jdbc.queryForObject("""
                select count(*) from event_outbox where user_id=? and type='member.appearance.updated'
                and version=1
                """, Integer.class, user)).isOne();
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void concurrentGrantKeepsOtherItemAndRefundsOnceAfterWithdrawal() {
        UUID user = member();
        String item = "cust.head.bear";
        var order = orders.prepare(user, new WebOrderService.Offer(item, 900, null, null));
        String key = UUID.randomUUID().toString();
        orders.prepare(user, new WebOrderService.Offer(item, 900, order.id(), key));
        assertThat(commerce.paymentPending(user, item)).isTrue();
        jdbc.update("""
                insert into owned_products(id,owner_type,user_id,product_id,granted_ref)
                values (?, 'user', ?, ?, 'daily:other')
                """, UUID.randomUUID(), user, item);
        var receipt = new WebOrderService.Receipt(order.id(), key, order.amount());
        assertThat(orders.complete(user, receipt)).isFalse();
        assertThat(orders.complete(user, receipt)).isFalse();
        assertThat(orders.prepare(user, new WebOrderService.Offer(item, 900, null, null)).id()).isNull();
        var op = orders.lease().get(0);
        assertThat(op.action()).isEqualTo("refund");
        jdbc.update("update users set is_deleted=true where id=?", user);
        assertThat(orders.finish(user, new WebOrderService.Result(op.id(), true))).isTrue();
        assertThat(orders.lease()).isEmpty();
        assertThat(jdbc.queryForObject("select refunded_at is not null from web_orders where id=?",
                Boolean.class, order.id())).isTrue();
        assertThat(jdbc.queryForObject("select granted_ref from owned_products where product_id=? and user_id=?",
                String.class, item, user)).isEqualTo("daily:other");
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void themeRefundRevertsIslandAndPublishesNewVersion() {
        UUID user = member();
        Group island = groups.saveAndFlush(Group.builder().name("겨울").maxMembers(10).build());
        jdbc.update("update seasonal_island_themes set claim_until=now()+interval '1 day' where product_id='christmas'");
        String key = UUID.randomUUID().toString();
        UUID order = legacyThemeOrder(user, key);
        orders.complete(user, new WebOrderService.Receipt(order, key, 7900));
        jdbc.update("""
                insert into island_appearances(island_id,island_theme_id,applied_by) values (?,'christmas',?)
                """, island.getId(), user);
        jdbc.update("""
                insert into commerce_operations(id,order_id,action,reason) values (?,?,'refund','테마 환불')
                """, UUID.randomUUID(), order);
        var op = orders.lease().get(0);
        orders.finish(user, new WebOrderService.Result(op.id(), true));
        entityManager.flush();
        assertThat(jdbc.queryForObject("""
                select island_theme_id='default' and applied_by is null and version=1
                from island_appearances where island_id=?
                """, Boolean.class, island.getId())).isTrue();
        assertThat(jdbc.queryForObject("""
                select count(*) from event_outbox where type='island.appearance.updated'
                and aggregate_id=? and version=1
                """, Integer.class, island.getId().toString())).isOne();
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void existingPublicationAddsMissingChristmas() throws Exception {
        jdbc.update("delete from shop_catalog_publication_entries where product_id='christmas'");
        var policy = commerce.current().policy();
        var command = new CommerceAdminService.Command(policy, "2027-01-20T15:00:00Z",
                ((Number) commerce.view(null).get("catalogVersion")).longValue(), "policy", null, null);
        UUID id = UUID.randomUUID();
        var change = new CommerceAdminService.Change(1,
                new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(command), id);
        commerce.approve(id, change, "member-1");
        commerce.publish(UUID.randomUUID(), change, "member-2");
        assertThat(jdbc.queryForObject("""
                select r.price from shop_catalog_active_publication join shop_catalog_publication_entries e
                using(publication_version) join shop_product_revisions r on r.product_id=e.product_id
                and r.revision=e.product_revision where e.product_id='christmas'
                """, Integer.class)).isEqualTo(1800);
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void expiredReservationCannotPayAndHistoryKeepsOldAmounts() {
        UUID user = member();
        rewards.claim(user, UUID.randomUUID(), false, null);
        jdbc.update("update commerce_policy set document=jsonb_set(document::jsonb,'{slots,0}','90')::text");
        assertThat(rewards.board(user).slots().get(0)).isEqualTo(20);
        UUID id = UUID.randomUUID();
        rewards.attempt(user, id, "start", true, 30);
        jdbc.update("update reward_attempts set expires_at=now()-interval '1 minute' where id=?", id);
        assertThat(rewards.verify(user, id, UUID.randomUUID()).status()).isEqualTo("expired");
        assertThat(rewards.board(user).adCount()).isZero();
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void reservedWatchUsesItsOwnReceiptAndFrozenReward() {
        UUID user = member();
        UUID id = UUID.randomUUID();
        assertThat(rewards.attempt(user, id, "start", false, 30).status()).isEqualTo("pending");
        assertThat(rewards.attempt(user, UUID.randomUUID(), "start", false, 30).status()).isEqualTo("rejected");
        jdbc.update("update commerce_policy set document=jsonb_set(document::jsonb,'{adFish}','9')::text");
        var signal = new DailyRewardService.AdEvent(id, "123", "ios", "USD", 12000, false);
        assertThat(rewards.recordEvent(UUID.randomUUID(), signal)).isFalse();
        assertThat(rewards.recordEvent(user, signal)).isTrue();
        assertThat(rewards.recordEvent(user, signal)).isFalse();
        UUID first = new UUID(0, 0);
        assertThat(admin.signals(0, first, null)).noneMatch(row -> row.id().equals(id));
        assertThat(rewards.board(user).adCount()).isZero();
        assertThat(rewards.verify(user, id, UUID.randomUUID()).status()).isEqualTo("credited");
        var event = admin.signals(0, first, null).stream().filter(row -> row.id().equals(id)).findFirst().orElseThrow();
        assertThat(event.micros()).isEqualTo(12000L);
        assertThat(event.fish()).isEqualTo(30);
        assertThat(admin.signals(event.at(), id, null)).noneMatch(row -> row.id().equals(id));
        assertThat(rewards.verify(user, id, UUID.randomUUID()).status()).isEqualTo("credited");
        assertThat(rewards.board(user).stored()).isEqualTo(30);
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void oneAttendanceBonusSharesCooldownAndLimit() {
        UUID user = member();
        var today = rewards.board(user).day();
        assertThat(rewards.claim(user, UUID.randomUUID(), true, today, true).stored()).isZero();
        assertThat(rewards.claim(user, UUID.randomUUID(), false, null).attendanceBonus()).isEqualTo(30);
        assertThat(rewards.claim(user, UUID.randomUUID(), true, today, true).stored()).isEqualTo(50);
        assertThat(rewards.claim(user, UUID.randomUUID(), true, today).adCount()).isOne();
        for (int i = 0; i < 5; i++) {
            jdbc.update("update daily_rewards set received_at=now()-interval '6 minutes' where user_id=?", user);
            assertThat(rewards.claim(user, UUID.randomUUID(), true, today, true).attendanceBonus()).isZero();
            rewards.claim(user, UUID.randomUUID(), true, today);
        }
        assertThat(rewards.board(user).adCount()).isEqualTo(5);
        assertThat(rewards.board(user).stored()).isEqualTo(170);
        assertThat(rewards.board(user).watched()).isTrue();
    }

    private UUID member() {
        UUID user = jwt.extractUserId(auth.guestSession(UUID.randomUUID().toString()).accessToken());
        jdbc.update("update users set is_guest=false where id=?", user);
        return user;
    }

    @Test
    void attendanceAndVerifiedAdCreditOnceEach() {
        UUID user = member();
        Group island = groups.save(Group.builder().name("출석").maxMembers(10).build());
        members.save(GroupMember.builder().user(users.getCaller(user)).group(island)
                .role(GroupMemberRole.OWNER).build());
        jdbc.update("""
                insert into user_island_contexts(user_id,current_island_id) values (?,?)
                on conflict(user_id) do update set current_island_id=excluded.current_island_id
                """, user, island.getId());
        UUID oldKey = UUID.randomUUID();
        jdbc.update("""
                insert into daily_rewards(user_id, reward_day, source, request_id, amount)
                values (?, ?, 'ATTENDANCE', ?, 30)
                """, user, rewards.board(user).day().minusDays(8), oldKey);
        assertThat(rewards.claim(user, oldKey, false, null).attended()).isFalse();
        DailyRewardService.Board board = rewards.claim(user, UUID.randomUUID(), false, null);
        assertThat(board.attended()).isTrue();
        assertThat(board.adFish()).isEqualTo(30);
        assertThat(board.stored()).isZero();
        assertThat(rewards.claim(user, UUID.randomUUID(), false, null).count()).isOne();
        assertThat(rewards.claim(user, UUID.randomUUID(), true, board.day().minusDays(1)).watched()).isFalse();
        rewards.claim(user, UUID.randomUUID(), true, board.day());
        assertThat(rewards.claim(user, UUID.randomUUID(), true, board.day()).adCount()).isOne();
        assertThat(board.adLimit()).isEqualTo(5);
        assertThat(jdbc.queryForObject("select balance from island_wallets where island_id=?",
                Integer.class, island.getId())).isEqualTo(80);
    }

    @Test
    void viewingIsPerAccountAndDoesNotClaim() {
        UUID user = member();
        var today = rewards.board(user).day();
        assertThat(rewards.viewed(user, today.plusDays(1))).isFalse();
        assertThat(rewards.board(user).viewed()).isFalse();
        assertThat(rewards.viewed(user, today)).isTrue();
        assertThat(rewards.board(user).viewed()).isTrue();
        assertThat(rewards.board(user).attended()).isFalse();
        assertThat(rewards.board(member()).viewed()).isFalse();
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void nativePurchaseChecksOwnershipAndCannotBeReplayed() {
        UUID user = member();
        UUID other = member();
        String item = "cust.head.bear";
        var offer = orders.storeOffer(user, item);
        assertThat(offer.token()).isNotNull();
        assertThat(orders.storeOffer(user, item)).isEqualTo(offer);
        var receipt = new WebOrderService.StoreReceipt(offer.token(), item, "ios", "a".repeat(64), false);
        assertThat(orders.grantStore(other, receipt)).isFalse();
        assertThat(orders.grantStore(user, new WebOrderService.StoreReceipt(
                offer.token(), "christmas", "ios", receipt.hash(), false))).isFalse();
        assertThat(orders.grantStore(user, receipt)).isTrue();
        assertThat(orders.grantStore(user, receipt)).isTrue();
        assertThat(orders.storeOffer(user, item).token()).isNull();
        assertThat(jdbc.queryForObject("select count(*) from owned_products where user_id=? and product_id=?",
                Integer.class, user, item)).isOne();
        assertThat(admin.payments(0, "0", null)).filteredOn(r -> r.id().startsWith("ios-")).hasSize(1);
        var second = orders.storeOffer(other, item);
        assertThat(orders.grantStore(other, new WebOrderService.StoreReceipt(
                second.token(), item, "ios", receipt.hash(), false))).isFalse();
        assertThat(orders.grantStore(other, new WebOrderService.StoreReceipt(
                second.token(), item, "android", "b".repeat(64), true))).isTrue();
        assertThat(admin.payments(0, "0", null)).noneMatch(r -> r.id().startsWith("android-"));
        assertThat(orders.refundStore("ios", receipt.hash())).isTrue();
        assertThat(orders.refundStore("ios", receipt.hash())).isTrue();
        assertThat(orders.grantStore(user, receipt)).isFalse();
        assertThat(orders.storeOffer(user, item).token()).isNotNull();
        assertThat(admin.payments(0, "0", null)).filteredOn(r -> r.id().startsWith("ios-refund-")).hasSize(1);
        assertThat(orders.refundStore("ios", "d".repeat(64))).isTrue();
        assertThat(orders.grantStore(user, new WebOrderService.StoreReceipt(
                offer.token(), item, "ios", "d".repeat(64), false))).isFalse();
        jdbc.update("update owned_products set granted_ref='daily:other' where user_id=?", other);
        assertThat(orders.refundStore("android", "b".repeat(64))).isTrue();
        assertThat(jdbc.queryForObject("select granted_ref from owned_products where user_id=? and product_id=?",
                String.class, other, item)).isEqualTo("daily:other");
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void onlyAnActiveStoreCheckoutReservesTheItem() {
        UUID user = member();
        String item = "cust.head.bear";
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        var price = orders.storeOffer(user, item);
        assertThat(price.token()).isNotNull();
        assertThat(commerce.paymentPending(user, item)).isFalse();
        assertThat(orders.storeOffer(user, item, first, false)).isEqualTo(price);
        assertThat(orders.storeOffer(user, item, second, false).token()).isNull();
        assertThat(orders.prepare(user, new WebOrderService.Offer(item, 900, null, null)).id()).isNull();
        orders.storeOffer(user, item, second, true);
        assertThat(commerce.paymentPending(user, item)).isTrue();
        orders.storeOffer(user, item, first, true);
        assertThat(commerce.paymentPending(user, item)).isFalse();

        assertThat(orders.storeOffer(user, item, second, false)).isEqualTo(price);
        jdbc.update("update store_offers set reserved_until=now()-interval '1 second' where id=?", price.token());
        assertThat(commerce.paymentPending(user, item)).isFalse();
        assertThat(orders.storeOffer(user, item, first, false)).isEqualTo(price);
        assertThat(orders.grantStore(user, new WebOrderService.StoreReceipt(
                price.token(), item, "ios", "f".repeat(64), true))).isTrue();
        assertThat(commerce.paymentPending(user, item)).isFalse();
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void lateStoreReceiptDoesNotConfirmOrRevokeAnExistingFishPurchase() {
        UUID user = member();
        String item = "cust.head.bear";
        var offer = orders.storeOffer(user, item);
        var receipt = new WebOrderService.StoreReceipt(offer.token(), item, "ios", "e".repeat(64), false);
        jdbc.update("""
                insert into owned_products(id,owner_type,user_id,product_id,granted_ref)
                values (?,'user',?,?,'shop:existing')
                """, UUID.randomUUID(), user, item);

        assertThat(orders.grantStore(user, receipt)).isFalse();
        assertThat(orders.grantStore(user, receipt)).isFalse();
        assertThat(admin.payments(0, "0", null)).filteredOn(r -> r.id().startsWith("ios-"))
                .singleElement().satisfies(r -> assertThat(r.compensation()).isTrue());
        assertThat(orders.refundStore("ios", receipt.hash())).isTrue();
        assertThat(orders.grantStore(user, receipt)).isFalse();
        assertThat(jdbc.queryForObject("select granted_ref from owned_products where user_id=? and product_id=?",
                String.class, user, item)).isEqualTo("shop:existing");
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void nativeSeasonalSaleEndsButOutstandingPaymentStillWorks() {
        UUID user = member();
        jdbc.update("update seasonal_island_themes set claim_until=now()+interval '1 day' where product_id='christmas'");
        assertThat(orders.storeOffer(user, "christmas").token()).isNull();
        UUID legacy = UUID.randomUUID();
        jdbc.update("insert into store_offers(id,user_id,product_id,amount) values (?,?,'christmas',7900)",
                legacy, user);
        jdbc.update("update seasonal_island_themes set claim_until=now()-interval '1 day' where product_id='christmas'");
        assertThat(orders.storeOffer(user, "christmas").token()).isNull();
        assertThat(orders.grantStore(user, new WebOrderService.StoreReceipt(
                legacy, "christmas", "ios", "c".repeat(64), true))).isTrue();
    }

    @Test
    void noIslandKeepsFish() {
        UUID user = member();
        assertThat(rewards.claim(user, UUID.randomUUID(), false, null).stored()).isEqualTo(20);
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void paidThemeRequiresPaymentAndPreservesOwnershipAfterSeason() {
        UUID user = member();
        jdbc.update("update seasonal_island_themes set claim_until=now()+interval '1 day' where product_id='christmas'");
        WebOrderService.Offer offer = new WebOrderService.Offer("christmas", 4500, null, null);
        assertThat(orders.prepare(user, offer).id()).isNull();
        String key = UUID.randomUUID().toString();
        UUID order = legacyThemeOrder(user, key);
        jdbc.update("update seasonal_island_themes set claim_until=now()-interval '1 day' where product_id='christmas'");
        assertThat(orders.pending(user)).containsExactly("christmas");
        assertThat(orders.complete(user, new WebOrderService.Receipt(order, key, 7900))).isTrue();
        assertThat(orders.pending(user)).isEmpty();
        assertThat(orders.prepare(user, offer).owned()).isTrue();
        UUID late = member();
        assertThat(orders.prepare(late, offer).id()).isNull();
    }

    private UUID legacyThemeOrder(UUID user, String key) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                insert into web_orders(id,user_id,product_id,amount,payment_key) values (?,?,'christmas',7900,?)
                """, id, user, key);
        return id;
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void twoConfirmedChristmasAdsGrantOnce() {
        UUID user = member();
        jdbc.update("update seasonal_island_themes set claim_until=now()+interval '1 day' where product_id='christmas'");
        int fish = rewards.board(user).adFish();
        assertThat(rewards.attempt(user, UUID.randomUUID(), "christmas-2", false, fish).status())
                .isEqualTo("rejected");
        assertThat(rewards.attempt(user, UUID.randomUUID(), "christmas", false, fish).status())
                .isEqualTo("rejected");
        UUID first = UUID.randomUUID();
        assertThat(rewards.attempt(user, first, "christmas-1", false, fish).status()).isEqualTo("pending");
        rewards.attempt(user, first, "cancel", false, fish);
        assertThat(rewards.verify(user, first, UUID.randomUUID()).status()).isEqualTo("rejected");
        UUID id = UUID.randomUUID();
        assertThat(rewards.attempt(user, id, "christmas-1", false, fish).status()).isEqualTo("pending");
        assertThat(themeCount(user)).isZero();
        assertThat(rewards.verify(member(), id, UUID.randomUUID()).status()).isEqualTo("rejected");
        UUID tx = UUID.randomUUID();
        assertThat(rewards.verify(user, id, tx).status()).isEqualTo("credited");
        assertThat(rewards.verify(user, id, tx).status()).isEqualTo("credited");
        assertThat(themeCount(user)).isZero();
        assertThat(rewards.board(user).christmasAds()).isOne();
        assertThat(rewards.board(user).stored()).isEqualTo(fish);
        assertThat(rewards.attempt(user, UUID.randomUUID(), "christmas-2", false, fish).status())
                .isEqualTo("rejected");
        nextRewardDay(user);
        assertThat(rewards.board(user).christmasAds()).isOne();
        assertThat(rewards.attempt(user, UUID.randomUUID(), "christmas-1", false, fish).status())
                .isEqualTo("rejected");
        UUID cancelled = UUID.randomUUID();
        assertThat(rewards.attempt(user, cancelled, "christmas-2", false, fish).status()).isEqualTo("pending");
        rewards.attempt(user, cancelled, "cancel", false, fish);
        assertThat(rewards.verify(user, cancelled, UUID.randomUUID()).status()).isEqualTo("rejected");
        assertThat(rewards.board(user).christmasAds()).isOne();
        assertThat(themeCount(user)).isZero();
        UUID replay = UUID.randomUUID();
        assertThat(rewards.attempt(user, replay, "christmas-2", false, fish).status()).isEqualTo("pending");
        assertThat(rewards.verify(user, replay, tx).status()).isEqualTo("rejected");
        assertThat(rewards.board(user).christmasAds()).isOne();
        UUID second = UUID.randomUUID();
        assertThat(rewards.attempt(user, second, "christmas-2", false, fish).status()).isEqualTo("pending");
        assertThat(rewards.verify(user, second, UUID.randomUUID()).status()).isEqualTo("credited");
        assertThat(rewards.verify(user, second, UUID.randomUUID()).status()).isEqualTo("credited");
        assertThat(rewards.board(user).christmasAds()).isEqualTo(2);
        assertThat(rewards.board(user).stored()).isEqualTo(2 * fish);
        assertThat(themeCount(user)).isOne();
        UUID regular = member();
        UUID other = UUID.randomUUID();
        rewards.attempt(regular, other, "start", false, fish);
        rewards.verify(regular, other, UUID.randomUUID());
        assertThat(themeCount(regular)).isZero();
        assertThat(rewards.board(regular).christmasAds()).isZero();
        jdbc.update("update seasonal_island_themes set claim_until=now()-interval '1 day' where product_id='christmas'");
        assertThat(rewards.attempt(member(), UUID.randomUUID(), "christmas-1", false, fish).status())
                .isEqualTo("rejected");
        assertThat(themeCount(user)).isOne();
    }

    @Autowired
    com.oneorthree.phone.shop.service.ShopService shop;

    @Test
    @org.springframework.transaction.annotation.Transactional
    void winterDecorCostsFishAfterUnlock() {
        UUID user = member();
        var island = groups.saveAndFlush(Group.builder().name("장식").maxMembers(10).build());
        members.saveAndFlush(GroupMember.builder().user(users.getCaller(user)).group(island)
                .role(GroupMemberRole.OWNER).build());
        UUID id = island.getId();
        jdbc.update("update seasonal_island_themes set claim_until=now()+interval '1 day' where product_id='christmas'");
        jdbc.update("insert into island_wallets(island_id,balance) values (?,900) on conflict (island_id) "
                + "do update set balance=900", id);
        assertThat(shop.product(id, user, "winter.lantern").available()).isFalse();
        int fish = rewards.board(user).adFish();
        UUID ad = UUID.randomUUID();
        rewards.attempt(user, ad, "christmas-1", false, fish);
        rewards.verify(user, ad, UUID.randomUUID());
        assertThat(shop.product(id, user, "winter.lantern").available()).isFalse();
        jdbc.update("update daily_rewards set received_at=received_at-interval '6 minutes' where user_id=?", user);
        UUID second = UUID.randomUUID();
        rewards.attempt(user, second, "christmas-2", false, fish);
        rewards.verify(user, second, UUID.randomUUID());
        entityManager.flush();
        for (String item : java.util.List.of("winter.lantern", "winter.snowcat", "winter.gifts", "winter.tree")) {
            var detail = shop.product(id, user, item);
            assertThat(detail.available()).isTrue();
            var wallet = shop.wallets(id, user);
            shop.purchase(id, user, item, wallet.villagePointsVersion(), detail.productVersion(), UUID.randomUUID());
            entityManager.flush();
            assertThat(shop.product(id, user, item).owned()).isTrue();
        }
        assertThat(shop.wallets(id, user).villagePoints()).isZero();
    }

    private void nextRewardDay(UUID user) {
        jdbc.update("update daily_rewards set reward_day=reward_day-1 where user_id=?", user);
        jdbc.update("update reward_attempts set reward_day=reward_day-1 where user_id=?", user);
    }

    private int themeCount(UUID user) {
        return jdbc.queryForObject("select count(*) from owned_products where user_id=? and product_id='christmas'",
                Integer.class, user);
    }

    @Test
    void paidOrderHasOneOwnerAndOneGrant() {
        UUID user = member();
        String product = "cust.head.bear";
        WebOrderService.Offer offer = new WebOrderService.Offer(product, 1200, null, null);
        WebOrderService.Order order = orders.prepare(user, offer);
        WebOrderService.Receipt receipt = new WebOrderService.Receipt(order.id(), UUID.randomUUID().toString(), 2900);
        assertThat(orders.complete(user, receipt)).isFalse();
        orders.prepare(user, new WebOrderService.Offer(product, 1200, order.id(), receipt.paymentKey()));
        orders.prepare(user, new WebOrderService.Offer(product, 1200, order.id(), "another"));
        assertThat(orders.prepare(user, offer).paymentKey()).isEqualTo(receipt.paymentKey());
        assertThat(orders.complete(member(), receipt)).isFalse();
        assertThat(orders.complete(user, receipt)).isTrue();
        assertThat(orders.complete(user, receipt)).isTrue();
        assertThat(orders.prepare(user, offer).owned()).isTrue();
    }
}
