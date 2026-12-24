package com.oneorthree.phone.internal.service;

import com.oneorthree.phone.content.service.CommerceAdminService;

import com.oneorthree.phone.appearance.service.CustomizationCatalogService;
import com.oneorthree.phone.user.repository.UserQueryService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@RequiredArgsConstructor
public class WebOrderService {
    private final JdbcTemplate jdbc;
    private final com.oneorthree.phone.appearance.service.AppearanceEvents inventory;
    private final com.oneorthree.phone.appearance.service.AppearanceService appearances;
    private final UserQueryService users;
    private final GuestAccountGuards guests;
    private final CustomizationCatalogService catalog;
    private final CommerceAdminService commerce;
    private final java.time.Clock clock;

    public record Offer(String product, int amount, UUID orderId, String paymentKey) { }

    public record Order(UUID id, String title, int amount, boolean paid, boolean owned, String paymentKey) { }

    public record Receipt(UUID id, String paymentKey, int amount) { }

    @Transactional
    public Order prepare(UUID user, Offer offer) {
        users.getCallerForUpdate(user);
        guests.requireMember(user);
        var row = commerce.current().policy().product(offer.product());
        int amount = row == null ? offer.amount() : row.sale(row.won());
        if (row != null && !row.visible(clock.instant())) {
            amount = 0;
        }
        var existing = jdbc.queryForList("""
                select amount, refunded_at, payment_key, compensation_required from web_orders
                where user_id=? and product_id=? for update
                """, user, offer.product());
        if (!existing.isEmpty() && existing.get(0).get("payment_key") != null) {
            var previous = existing.get(0);
            amount = previous.get("refunded_at") == null && !Boolean.TRUE.equals(previous.get("compensation_required"))
                    ? (int) previous.get("amount") : 0;
        }
        if (("christmas".equals(offer.product()) || offer.product().startsWith("winter."))
                && (existing.isEmpty() || existing.get(0).get("payment_key") == null)) {
            return new Order(null, "", 0, false, false, null);
        }
        if (amount <= 0 || ((existing.isEmpty() || existing.get(0).get("payment_key") == null)
                && commerce.paymentPending(user, offer.product()))) {
            return new Order(null, "", 0, false, false, null);
        }
        // 시즌 마감 뒤에는 새 결제 키를 받지 않고 마감 전 고정한 주문의 승인 결과만 복구한다.
        boolean seasonal = Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from seasonal_island_themes s join catalog_assets a using(product_id)
                  where s.product_id=? and s.paid and a.kind='island_theme' and a.owner_type='user'
                    and (s.claim_until > clock_timestamp() or exists(
                      select 1 from web_orders w where w.product_id=s.product_id
                        and w.user_id=? and w.payment_key is not null)))
                """, Boolean.class, offer.product(), user));
        if (!seasonal && (existing.isEmpty() || existing.get(0).get("payment_key") == null)
                && catalog.catalog().stream().noneMatch(item -> item.productId().equals(offer.product())
                && item.retiredAt() == null)) {
            throw new IllegalArgumentException("표시할 수 없는 상품입니다.");
        }
        jdbc.update("""
                insert into web_orders(id,user_id,product_id,amount)
                select ?, ?, a.product_id, ? from catalog_assets a
                left join customization_asset_meta m using(product_id)
                where a.product_id=? and a.owner_type='user' and m.retired_at is null
                on conflict (user_id,product_id) do update set id=excluded.id,amount=excluded.amount,created_at=now()
                where web_orders.payment_key is null and web_orders.amount<>excluded.amount
                """, UUID.randomUUID(), user, amount, offer.product());
        // 승인 직전 키를 먼저 고정한다. 연결이 끊겨도 다른 키로 같은 주문을 다시 결제하지 않는다.
        if (offer.paymentKey() != null && offer.orderId() != null) {
            jdbc.update("""
                    update web_orders w set payment_key=?, reserved_until=now()+interval '10 minutes'
                    where id=? and user_id=? and product_id=? and payment_key is null
                    and not exists(select 1 from owned_products p
                                   where p.user_id=w.user_id and p.product_id=w.product_id)
                    """, offer.paymentKey(), offer.orderId(), user, offer.product());
        }
        return jdbc.queryForObject("""
                select w.id, a.title, w.amount, w.paid_at is not null,
                       exists(select 1 from owned_products p where p.user_id=w.user_id and p.product_id=w.product_id),
                       w.payment_key
                from web_orders w join catalog_assets a using(product_id)
                where w.user_id=? and w.product_id=?
                """, (rs, n) -> new Order(rs.getObject(1, UUID.class), rs.getString(2),
                rs.getInt(3), rs.getBoolean(4), rs.getBoolean(5), rs.getString(6)), user, offer.product());
    }

    public record StoreOffer(UUID token, int amount) { }

    @Transactional
    public StoreOffer storeOffer(UUID user, String product) {
        return storeOffer(user, product, null, false);
    }

    @Transactional
    public StoreOffer storeOffer(UUID user, String product, UUID reservation, boolean cancel) {
        users.getCallerForUpdate(user);
        guests.requireMember(user);
        if (cancel) {
            jdbc.update("""
                    update store_offers set reservation_id=null, reserved_until=null
                    where user_id=? and product_id=? and reservation_id=?
                    """, user, product, reservation);
            return new StoreOffer(null, 0);
        }
        if (reservation != null && commerce.paymentPending(user, product)) {
            return new StoreOffer(null, 0);
        }
        var row = commerce.current().policy().product(product);
        if ("christmas".equals(product) || product.startsWith("winter.")
                || row == null || !row.visible(clock.instant()) || row.won() <= 0) {
            return new StoreOffer(null, 0);
        }
        int amount = row.sale(row.won());
        StoreOffer offer = jdbc.query("""
                insert into store_offers(id,user_id,product_id,amount)
                select ?,?,a.product_id,? from catalog_assets a
                where a.product_id=? and a.owner_type='user'
                  and not exists(select 1 from owned_products where user_id=? and product_id=a.product_id)
                  and not exists(select 1 from web_orders where user_id=? and product_id=a.product_id
                      and payment_key is not null and refunded_at is null)
                  and not exists(select 1 from customization_asset_meta where product_id=a.product_id
                      and retired_at is not null)
                  and (exists(select 1 from seasonal_island_themes where product_id=a.product_id
                          and paid and claim_until>clock_timestamp())
                      or (a.kind<>'island_theme' and exists(select 1 from shop_catalog_active_publication v
                          join shop_catalog_publication_entries e using(publication_version)
                          where e.product_id=a.product_id and e.category='personal')))
                on conflict(user_id,product_id,amount) do update set amount=excluded.amount
                returning id,amount
                """, (rs, n) -> new StoreOffer(rs.getObject(1, UUID.class), rs.getInt(2)),
                UUID.randomUUID(), user, amount, product, user, user)
                .stream().findFirst().orElse(new StoreOffer(null, 0));
        if (reservation != null && offer.token() != null) {
            jdbc.update("""
                    update store_offers set reservation_id=?, reserved_until=now()+interval '10 minutes'
                    where id=?
                    """, reservation, offer.token());
        }
        return offer;
    }

    public record StoreReceipt(UUID token, String product, String platform, String hash, boolean sandbox) { }

    @Transactional
    public boolean grantStore(UUID user, StoreReceipt receipt) {
        lockReceipt(receipt.platform(), receipt.hash());
        if (Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from store_refunds where platform=? and receipt_hash=?)
                """, Boolean.class, receipt.platform(), receipt.hash()))) {
            return false;
        }
        users.getCallerForUpdate(user);
        guests.requireMember(user);
        UUID id = UUID.randomUUID();
        int inserted = jdbc.update("""
                insert into store_purchases(id,offer_id,platform,receipt_hash,sandbox)
                select ?,id,?,?,? from store_offers where id=? and user_id=? and product_id=?
                on conflict do nothing
                """, id, receipt.platform(), receipt.hash(), receipt.sandbox(),
                receipt.token(), user, receipt.product());
        if (inserted == 0) {
            return Boolean.TRUE.equals(jdbc.queryForObject("""
                    select exists(select 1 from store_purchases p join store_offers o on p.offer_id=o.id
                    join owned_products g on g.user_id=o.user_id and g.product_id=o.product_id
                        and g.granted_ref='store:' || p.id
                    where p.platform=? and p.receipt_hash=? and o.id=? and o.user_id=? and o.product_id=?)
                    """, Boolean.class, receipt.platform(), receipt.hash(), receipt.token(), user, receipt.product()));
        }
        int granted = jdbc.update("""
                insert into owned_products(id,owner_type,user_id,product_id,granted_ref)
                values (?,'user',?,?,?) on conflict do nothing
                """, UUID.randomUUID(), user, receipt.product(), "store:" + id);
        if (granted == 0) {
            // 결제 도중 다른 경로로 소유권을 얻은 경우 영수증은 환불 대조용으로 보존한다.
            // 이 거래를 완료 처리하거나 기존 지급 출처를 덮어쓰지 않는다.
            return false;
        }
        jdbc.update("update store_offers set reservation_id=null, reserved_until=null where id=?", receipt.token());
        inventory.inventoryChanged("user", user, user, receipt.product());
        return true;
    }

    private void lockReceipt(String platform, String hash) {
        jdbc.queryForObject("select pg_advisory_xact_lock(hashtextextended(?, 0))",
                Object.class, platform + ":" + hash);
    }

    @Transactional
    public boolean refundStore(String platform, String hash) {
        lockReceipt(platform, hash);
        if (jdbc.update("""
                insert into store_refunds(platform,receipt_hash) values (?,?) on conflict do nothing
                """, platform, hash) == 0) {
            return true;
        }
        for (var row : jdbc.queryForList("""
                select p.id,o.user_id,o.product_id from store_purchases p join store_offers o on o.id=p.offer_id
                where p.platform=? and p.receipt_hash=?
                """, platform, hash)) {
            UUID user = (UUID) row.get("user_id");
            lockAccount(user);
            removeGrant(user, (String) row.get("product_id"), "store:" + row.get("id"));
        }
        return true;
    }

    public record Operation(UUID id, UUID user, UUID orderId, String action, String reason,
            String paymentKey, int amount) { }

    @Transactional
    public java.util.List<Operation> lease() {
        return jdbc.query("""
                with next_op as (
                    select id from commerce_operations where finished_at is null
                    and (lease_until is null or lease_until<now()) order by created_at limit 1 for update skip locked
                )
                update commerce_operations o set lease_until=now()+interval '90 seconds'
                from web_orders w where o.order_id=w.id and o.id in (select id from next_op)
                returning o.id,w.user_id,w.id,o.action,o.reason,w.payment_key,w.amount
                """, (rs, n) -> new Operation(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                rs.getObject(3, UUID.class), rs.getString(4), rs.getString(5), rs.getString(6), rs.getInt(7)));
    }

    public record Result(UUID id, boolean verified) { }

    @Transactional
    public boolean finish(UUID user, Result result) {
        lockAccount(user);
        var rows = jdbc.query("""
                select o.id,w.user_id,w.id,o.action,o.reason,w.payment_key,w.amount
                from commerce_operations o join web_orders w on o.order_id=w.id
                where o.id=? and w.user_id=? and o.finished_at is null and o.lease_until is not null for update
                """, (rs, n) -> new Operation(rs.getObject(1, UUID.class), user, rs.getObject(3, UUID.class),
                rs.getString(4), rs.getString(5), rs.getString(6), rs.getInt(7)), result.id(), user);
        if (rows.isEmpty()) {
            return false;
        }
        Operation op = rows.get(0);
        if (result.verified()) {
            if ("retry".equals(op.action())) {
                if (!complete(user, new Receipt(op.orderId(), op.paymentKey(), op.amount()))) {
                    return true;
                }
            } else {
                refund(user, op.orderId());
            }
        }
        jdbc.update("update commerce_operations set status=?,finished_at=now() where id=?",
                result.verified() ? "completed" : "failed", op.id());
        return true;
    }

    private void refund(UUID user, UUID id) {
        String item = jdbc.queryForObject("""
                update web_orders set refunded_at=now() where id=? and paid_at is not null returning product_id
                """, String.class, id);
        removeGrant(user, item, "toss:" + id);
    }

    private void removeGrant(UUID user, String item, String reference) {
        int removed = jdbc.update("""
                delete from owned_products where user_id=? and product_id=? and granted_ref=?
                """, user, item, reference);
        if (removed != 0) {
            inventory.inventoryChanged("user", user, user, item);
            appearances.revokeProduct(user, item, jdbc.queryForList("""
                    select island_id from island_appearances where applied_by=? and island_theme_id=? order by island_id
                    """, UUID.class, user, item));
        }
    }

    private boolean lockAccount(UUID user) {
        return Boolean.TRUE.equals(jdbc.queryForObject("select not is_deleted from users where id=? for update",
                Boolean.class, user));
    }

    public java.util.List<String> pending(UUID user) {
        users.getCaller(user);
        return jdbc.queryForList("""
                select product_id from web_orders where user_id=? and payment_key is not null and paid_at is null
                order by created_at
                """, String.class, user);
    }

    @Transactional
    public boolean complete(UUID user, Receipt receipt) {
        boolean active = lockAccount(user);
        int updated = jdbc.update("""
                update web_orders set paid_at=now()
                where payment_key=? and id=? and user_id=? and amount=? and paid_at is null
                """, receipt.paymentKey(), receipt.id(), user, receipt.amount());
        if (updated == 0) {
            return Boolean.TRUE.equals(jdbc.queryForObject("""
                    select exists(select 1 from web_orders where id=? and user_id=? and payment_key=? and amount=?
                        and refunded_at is null and not compensation_required)
                    """, Boolean.class, receipt.id(), user, receipt.paymentKey(), receipt.amount()));
        }
        var grants = jdbc.queryForList("""
                insert into owned_products(id,owner_type,user_id,product_id,granted_ref)
                select ?, 'user', user_id, product_id, ? from web_orders where id=? and ? on conflict do nothing
                returning product_id
                """, String.class, UUID.randomUUID(), "toss:" + receipt.id(), receipt.id(), active);
        if (grants.isEmpty()) {
            // 승인 후 다른 경로로 이미 지급됐거나 탈퇴한 경우에만 중복 대가를 되돌린다.
            jdbc.update("update web_orders set compensation_required=true where id=?", receipt.id());
            jdbc.update("""
                    update commerce_operations set status='failed',finished_at=now()
                    where order_id=? and finished_at is null and action='retry'
                    """, receipt.id());
            jdbc.update("""
                    insert into commerce_operations(id,order_id,action,reason) values (?,?,'refund',?)
                    on conflict do nothing
                    """, UUID.randomUUID(), receipt.id(), "승인 후 중복 소유 또는 탈퇴로 상품 지급 불가");
            return false;
        }
        inventory.inventoryChanged("user", user, user, grants.get(0));
        return true;
    }
}
