package com.oneorthree.phone.internal.service;

import com.oneorthree.phone.content.service.CommerceAdminService;
import com.oneorthree.phone.content.service.CommercePolicy;

import com.oneorthree.phone.construction.repository.domain.IslandWalletTransactionType;
import com.oneorthree.phone.construction.service.IslandWalletEvents;
import com.oneorthree.phone.construction.service.IslandWalletService;
import com.oneorthree.phone.group.repository.GroupMemberRepository;
import com.oneorthree.phone.group.repository.GroupRepository;
import com.oneorthree.phone.group.repository.UserIslandContextRepository;
import com.oneorthree.phone.group.repository.domain.UserIslandContext;
import com.oneorthree.phone.ranking.support.RankingWeek;
import com.oneorthree.phone.user.repository.UserQueryService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class DailyRewardService {
    private final CommerceAdminService commerce;
    private final Clock clock;
    private final UserQueryService users;
    private final UserIslandContextRepository contexts;
    private final GroupRepository groups;
    private final GroupMemberRepository members;
    private final IslandWalletService wallets;
    private final IslandWalletEvents events;
    private final JdbcTemplate jdbc;
    private final com.oneorthree.phone.appearance.service.AppearanceEvents inventory;

    public record Board(LocalDate day, List<Integer> slots, int count, boolean attended, boolean watched,
            int stored, int adFish, boolean viewed, boolean attendanceEnabled, boolean adsEnabled,
            int adCount, int adLimit, long nextAdAt, List<String> items, List<String> noAds,
            int attendanceBonus, int bonusPaid, int christmasAds) { }

    public record Attempt(UUID id, String status, int amount) { }

    @Transactional
    public Board board(UUID user) {
        users.getCaller(user);
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        jdbc.update("insert into reward_visits(day,user_id) values (?,?) on conflict do nothing", today, user);
        return read(user, today, commerce.current().policy());
    }

    @Transactional
    public boolean viewed(UUID user, LocalDate day) {
        users.getCallerForUpdate(user);
        if (!LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC).equals(day)) {
            return false;
        }
        jdbc.update("""
                insert into attendance_views(user_id, viewed_day) values (?, ?)
                on conflict (user_id) do update set viewed_day=excluded.viewed_day
                """, user, day);
        return true;
    }

    private Board read(UUID user, LocalDate day, CommercePolicy policy) {
        LocalDate start = RankingWeek.weekStart(day.atStartOfDay().toInstant(ZoneOffset.UTC));
        var slots = new java.util.ArrayList<>(policy.slots());
        var items = new java.util.ArrayList<>(policy.items());
        jdbc.query("""
                select amount,coalesce(item_id,'') from daily_rewards
                where user_id=? and source='ATTENDANCE' and reward_day between ? and ? order by reward_day
                """, (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
                    int index = rs.getRow() - 1;
                    slots.set(index, rs.getInt(1));
                    items.set(index, rs.getString(2));
                }, user, start, day);
        return jdbc.queryForObject("""
                select count(*) filter (where source='ATTENDANCE' and reward_day between ? and ?),
                       count(*) filter (where source='ATTENDANCE' and reward_day=?),
                       count(*) filter (where source='AD' and reward_day=?),
                       coalesce(sum(amount) filter (where credited_island is null), 0),
                       exists(select 1 from attendance_views where user_id=? and viewed_day=?),
                       coalesce(extract(epoch from max(received_at) filter (where source='AD'
                           and reward_day=?))*1000,0),
                       case when count(*) filter (where attendance_bonus and reward_day=?)=0
                            then coalesce(max(amount) filter (where source='ATTENDANCE' and reward_day=?),0)
                            else 0 end,
                       coalesce(max(amount) filter (where attendance_bonus and reward_day=?),0),
                       (select count(*) from reward_attempts
                        where user_id=? and christmas and status='credited')
                from daily_rewards where user_id=?
                """, (rs, n) -> new Board(day, slots, rs.getInt(1), rs.getInt(2) > 0,
                rs.getInt(3) >= policy.limit(), rs.getInt(4), policy.adFish(), rs.getBoolean(5),
                policy.active(clock.instant()), policy.ads(), rs.getInt(3), policy.limit(),
                rs.getLong(6) + policy.cooldown() * 60000L, items,
                policy.products().stream().filter(p -> !p.ad()).map(CommercePolicy.Product::id).toList(),
                rs.getInt(7) == 0 ? 0 : Math.max(rs.getInt(7), policy.adFish()), rs.getInt(8), rs.getInt(9)),
                start, day, day, day, user, day, day, day, day, day, user, user);
    }

    @Transactional
    public Board claim(UUID user, UUID key, boolean ad, LocalDate watchedOn) {
        return claim(user, key, ad, watchedOn, false);
    }

    @Transactional
    public Board claim(UUID user, UUID key, boolean ad, LocalDate watchedOn, boolean bonus) {
        return settle(user, key, ad, watchedOn, bonus, null);
    }

    private void expire(UUID user) {
        jdbc.update("""
                update reward_attempts set status='expired' where user_id=? and status='pending' and expires_at<=?
                """, user, java.sql.Timestamp.from(clock.instant()));
    }

    private Attempt lookup(UUID user, UUID id) {
        return jdbc.query("""
                select id,status,amount from reward_attempts where user_id=? and id=?
                """, (rs, n) -> new Attempt(id, rs.getString(2), rs.getInt(3)), user, id)
                .stream().findFirst().orElse(new Attempt(id, "rejected", 0));
    }

    @Transactional
    public Attempt attempt(UUID user, UUID id, String action, boolean bonus, int expected) {
        users.getCallerForUpdate(user);
        expire(user);
        if ("cancel".equals(action)) {
            jdbc.update("update reward_attempts set status='rejected' where user_id=? and id=? and status='pending'",
                    user, id);
        } else if ("start".equals(action) || "christmas-1".equals(action) || "christmas-2".equals(action)) {
            boolean christmas = !"start".equals(action);
            var current = commerce.current();
            LocalDate day = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
            Board b = read(user, day, current.policy());
            if (christmas && (bonus || !action.equals("christmas-" + (b.christmasAds() + 1))
                    || !commerce.seasonSelling("christmas", clock.instant())
                    || b.noAds().contains("christmas") || commerce.paymentPending(user, "christmas")
                    || Boolean.TRUE.equals(jdbc.queryForObject("""
                    select exists(select 1 from owned_products where user_id=? and product_id='christmas')
                    """, Boolean.class, user)))) {
                return new Attempt(id, "rejected", 0);
            }
            int amount = bonus ? b.attendanceBonus() : b.adFish();
            if (b.adsEnabled() && !b.watched() && b.nextAdAt() <= clock.millis() && amount == expected
                    && amount > 0 && (!bonus || b.attendanceEnabled())) {
                jdbc.update("""
                        insert into reward_attempts(id,user_id,reward_day,amount,bonus,revision,
                                                    expires_at,status,christmas)
                        values (?,?,?,?,?,?,?,'pending',?) on conflict do nothing
                        """, id, user, day, amount, bonus, current.revision(),
                        java.sql.Timestamp.from(clock.instant().plusSeconds(600)), christmas);
            }
        }
        return lookup(user, id);
    }

    public record AdEvent(UUID id, String unit, String platform, String currency, long micros, boolean failed) { }

    // SDK 추정액은 지급 판단에 쓰지 않는다. SSV가 먼저 도착해도 한 번만 기록한다.
    public boolean recordEvent(UUID user, AdEvent event) {
        if (!("ios".equals(event.platform()) || "android".equals(event.platform()))
                || (!event.failed() && !("USD".equals(event.currency()) || "KRW".equals(event.currency())))
                || event.micros() < 0 || event.micros() > ("USD".equals(event.currency()) ? 10000000L : 10000000000L)) {
            return false;
        }
        return jdbc.update("""
                update reward_attempts set ad_platform=?, ad_currency=?, ad_micros=?, ad_event_at=clock_timestamp()
                where user_id=? and id=? and ad_event_at is null and expires_at>?
                  and (status='pending' or status=?)
                """, event.platform(), event.failed() ? null : event.currency(), event.failed() ? null : event.micros(),
                user, event.id(), java.sql.Timestamp.from(clock.instant()),
                event.failed() ? "rejected" : "credited") == 1;
    }

    @Transactional
    public Attempt verify(UUID user, UUID id, UUID transaction) {
        users.getCallerForUpdate(user);
        expire(user);
        var attempt = lookup(user, id);
        if ("pending".equals(attempt.status())) {
            var row = jdbc.queryForMap("select * from reward_attempts where id=?", id);
            settle(user, transaction, true, ((java.sql.Date) row.get("reward_day")).toLocalDate(),
                    (boolean) row.get("bonus"), row);
        }
        return lookup(user, id);
    }

    private Board settle(UUID user, UUID key, boolean ad, LocalDate watchedOn, boolean bonus,
            java.util.Map<String, Object> reservation) {
        users.getCallerForUpdate(user);
        LocalDate day = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        var current = commerce.current();
        var policy = current.policy();
        Board before = read(user, day, policy);
        if (reservation != null) {
            day = watchedOn;
        } else if (ad) {
            expire(user);
            if (!policy.ads() || before.nextAdAt() > clock.millis() || before.watched()
                    || !day.equals(watchedOn) || (bonus && (before.attendanceBonus() == 0
                    || !before.attendanceEnabled())) || Boolean.TRUE.equals(jdbc.queryForObject(
                    "select exists(select 1 from reward_attempts where user_id=? and status='pending')",
                    Boolean.class, user))) {
                return before;
            }
        } else if (!before.attendanceEnabled() || before.attended() || before.count() >= 7 || bonus) {
            return before;
        }
        if (ad) {
            jdbc.update("insert into reward_visits(day,user_id) values (?,?) on conflict do nothing", day, user);
        }
        int amount = reservation != null ? (int) reservation.get("amount")
                : ad ? (bonus ? before.attendanceBonus() : before.adFish()) : before.slots().get(before.count());
        boolean christmas = reservation != null && Boolean.TRUE.equals(reservation.get("christmas"));
        String item = ad ? "" : policy.items().get(before.count());
        if (christmas && before.christmasAds() == 1) {
            item = "christmas";
        }
        int inserted = jdbc.update("""
                insert into daily_rewards(user_id, reward_day, source, request_id, amount,
                                          item_id, policy_revision, received_at, attendance_bonus)
                values (?, ?, ?, ?, ?, nullif(?,''), ?, ?, ?) on conflict do nothing
                """, user, day, ad ? "AD" : "ATTENDANCE", key, amount, item,
                reservation == null ? current.revision() : reservation.get("revision"),
                java.sql.Timestamp.from(clock.instant()), bonus);
        if (reservation != null) {
            jdbc.update("""
                    update reward_attempts set status=?,
                      ad_event_at=case when ad_micros is not null then clock_timestamp() else ad_event_at end
                    where id=?
                    """,
                    inserted == 1 ? "credited" : "rejected", reservation.get("id"));
        }
        if (inserted == 0) {
            return before;
        }
        if (!item.isEmpty()) {
            int granted = jdbc.update("""
                    insert into owned_products(id,owner_type,user_id,product_id,granted_ref)
                    values (?, 'user', ?, ?, ?) on conflict do nothing
                    """, UUID.randomUUID(), user, item, "daily:" + key);
            if (granted > 0) {
                inventory.inventoryChanged("user", user, user, item);
            }
        }
        contexts.findById(user).map(UserIslandContext::getCurrentIslandId)
                .flatMap(groups::findByIdForUpdate).filter(IslandMovementGuards::isAlive)
                .map(group -> group.getId())
                .filter(id -> members.findActiveByUserIdAndGroupIdForShare(user, id).isPresent())
                .ifPresent(id -> {
                    IslandWalletTransactionType type = ad ? IslandWalletTransactionType.REWARDED_AD
                            : IslandWalletTransactionType.ATTENDANCE;
                    wallets.creditReward(id, ad ? amount : amount + before.stored(),
                            "daily:" + user + ":" + key, type);
                    jdbc.update("""
                            update daily_rewards set credited_island=? where user_id=? and credited_island is null
                            and (not ? or (source='AD' and request_id=?))
                            """, id, user, ad, key);
                    events.changed(id, user, type.name());
                });
        return read(user, day, policy);
    }
}
