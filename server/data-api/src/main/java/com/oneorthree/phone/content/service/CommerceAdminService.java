package com.oneorthree.phone.content.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.oneorthree.phone.content.service.CommercePolicy.check;

@Service
@RequiredArgsConstructor
public class CommerceAdminService {
    private final JdbcTemplate jdbc;
    private static final ObjectMapper JSON = new ObjectMapper();

    public record Change(int expectedRevision, String document, UUID approvalId) { }

    public record Approval(UUID approvalId, String approvedBy, String document, Instant approvedAt) { }

    public record Receipt(UUID publicationId, int revision, UUID approvalId) { }

    public record Command(CommercePolicy policy, String until, long catalogVersion, String action,
            String orderId, String reason) { }

    public record Current(int revision, CommercePolicy policy) { }

    public Current current() {
        return jdbc.queryForObject("select revision,document from commerce_policy",
                (rs, n) -> new Current(rs.getInt(1), CommercePolicy.parse(rs.getString(2))));
    }

    @Transactional(readOnly = true)
    public Map<String, Object> view(UUID user) {
        Current value = current();
        return Map.of("revision", value.revision(), "policy", value.policy(),
                "until", jdbc.queryForObject("""
                        select claim_until from seasonal_island_themes where product_id='christmas'
                        """, Timestamp.class).toInstant(),
                "catalogVersion", version(), "catalog", catalog(),
                "purchasesBySize", jdbc.queryForList("""
                        with purchases as (
                            select island_id,count(*) as orders from shop_orders
                            where currency='village_points' and owner_type='user'
                            and created_at>=now()-interval '14 days'
                            group by island_id
                        ), sizes as (
                            select group_id,count(*) as residents from group_members
                            where not is_left group by group_id
                        )
                        select residents,count(*) as islands,coalesce(sum(orders),0) as orders
                        from sizes left join purchases on purchases.island_id=sizes.group_id
                        group by residents order by residents
                        """),
                "economy", jdbc.queryForList("""
                        with days as (select (now() at time zone 'UTC')::date-i as day from generate_series(0,13) i),
                        ledger as (select (created_at at time zone 'UTC')::date as day,
                          sum(amount) filter (where type in ('CONTRIBUTION','QUEST_SETTLEMENT','ATTENDANCE',
                          'REWARDED_AD','GOLDEN_FISH')) as earned,
                          sum(amount) filter (where type in ('CONSTRUCTION_DEBIT','SHOP_PURCHASE','PROMOTION_FEE'))
                          as spent from island_wallet_transactions
                          where created_at >= now()-interval '14 days' group by 1)
                        select d.day,coalesce(earned,0) as earned,coalesce(spent,0) as spent,
                        (select count(*) from reward_visits where day=d.day) as visits,
                        (select count(distinct r.user_id) from daily_rewards r join reward_visits v
                          on v.user_id=r.user_id and v.day=r.reward_day where reward_day=d.day and source='AD')
                        as viewers, (select count(*) from daily_rewards where reward_day=d.day and source='AD')
                        as grants from days d left join ledger using(day) order by d.day desc
                        """),
                "stats", jdbc.queryForList("""
                        select reward_day as day, source, count(*) as total, sum(amount) as fish,
                        count(distinct user_id) as users from daily_rewards
                        where reward_day >= (now() at time zone 'UTC')::date-13
                        group by reward_day,source order by reward_day desc
                        """),
                "history", jdbc.queryForList("""
                        select user_id, reward_day, source, amount, item_id, credited_island, policy_revision
                        from daily_rewards where (?::uuid is null or user_id=?) order by received_at desc limit 100
                        """, user, user),
                "orders", jdbc.queryForList("""
                        select w.id,w.user_id,w.product_id,w.amount,w.created_at,w.paid_at,w.refunded_at,
                        w.compensation_required,
                        w.payment_key is not null as authenticated, o.action,o.status
                        from web_orders w left join lateral (select action,status from commerce_operations
                        where order_id=w.id order by created_at desc limit 1) o on true
                        where (?::uuid is null or w.user_id=?) and w.payment_key is not null
                        order by w.created_at desc limit 100
                        """, user, user));
    }

    public boolean paymentPending(UUID user, String item) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from web_orders where user_id=? and product_id=?
                and payment_key is not null and paid_at is null and reserved_until > now())
                    or exists(select 1 from store_offers where user_id=? and product_id=?
                        and reserved_until > now())
                """, Boolean.class, user, item, user, item));
    }

    public boolean seasonSelling(String productId, Instant now) {
        return current().policy().visible(productId, now) && Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from seasonal_island_themes where product_id=? and paid and claim_until>?)
                """, Boolean.class, productId, Timestamp.from(now)));
    }

    private long version() {
        return jdbc.queryForObject("""
                select coalesce((select publication_version from shop_catalog_active_publication),0)
                """, Long.class);
    }

    private List<Map<String, Object>> catalog() {
        return jdbc.queryForList("""
                select a.product_id as id,a.title,a.kind,a.owner_type,r.price as fish,e.display_order as rank
                from shop_catalog_active_publication v join shop_catalog_publication_entries e
                using(publication_version) join shop_product_revisions r
                on r.product_id=e.product_id and r.revision=e.product_revision
                join catalog_assets a on e.product_id=a.product_id
                where a.product_id not in ('soda-theme','christmas') and e.category in ('island','personal')
                and (a.owner_type='island' or a.product_id like 'winter.%'
                or exists(select 1 from customization_asset_meta m
                where m.product_id=a.product_id) or exists(select 1 from customization_reward_items i
                where i.product_id=a.product_id and i.category in ('head','neck')))
                and not exists(select 1 from customization_asset_meta m
                where m.product_id=a.product_id and m.retired_at is not null)
                union all select product_id,title,kind,owner_type,0,1 from catalog_assets
                where product_id='christmas' order by rank,id
                """);
    }

    private Command validate(Change change) throws JsonProcessingException {
        Command c = JSON.readValue(change.document(), Command.class);
        if (!"policy".equals(c.action())) {
            check(List.of("retry", "refund").contains(c.action()) && !c.reason().isBlank()
                    && c.reason().length() <= 200);
            UUID.fromString(c.orderId());
            return c;
        }
        Instant.parse(c.until());
        CommercePolicy policy = CommercePolicy.parse(JSON.writeValueAsString(c.policy()));
        var catalog = catalog();
        for (String item : policy.items()) {
            check(item.isEmpty() || catalog.stream().anyMatch(r -> item.equals(r.get("id"))
                    && List.of("head", "neck").contains(r.get("kind"))));
        }
        for (var p : policy.products()) {
            check(catalog.stream().anyMatch(row -> p.id().equals(row.get("id"))
                    && (p.won() == 0 || "user".equals(row.get("owner_type")))));
        }
        check(c.catalogVersion() == version());
        return c;
    }

    @Transactional
    public Approval approve(UUID id, Change change, String actor) throws JsonProcessingException {
        check(id.equals(change.approvalId()) && actor != null);
        validate(change);
        jdbc.update("""
                insert into commerce_approvals(id,expected_revision,document,approved_by)
                values (?,?,?,?) on conflict do nothing
                """, id, change.expectedRevision(), change.document(), actor);
        return jdbc.queryForObject("""
                select approved_at,approved_by,document,expected_revision,revoked from commerce_approvals where id=?
                """, (rs, n) -> {
                check(!rs.getBoolean(5) && actor.equals(rs.getString(2)) && change.document().equals(rs.getString(3))
                        && change.expectedRevision() == rs.getInt(4));
                return new Approval(id, actor, change.document(), rs.getTimestamp(1).toInstant());
            }, id);
    }

    public void revoke(UUID id) {
        check(jdbc.update("update commerce_approvals set revoked=true where id=? and publication_id is null",
                id) == 1);
    }

    @Transactional(rollbackFor = Exception.class)
    public Receipt publish(UUID publication, Change change, String actor) throws JsonProcessingException {
        UUID id = change.approvalId();
        boolean replay = jdbc.queryForObject("select * from commerce_approvals where id=? for update", (rs, n) -> {
            check(actor != null && !actor.equals(rs.getString("approved_by")) && !rs.getBoolean("revoked")
                    && change.expectedRevision() == rs.getInt("expected_revision")
                    && change.document().equals(rs.getString("document")));
            if (rs.getObject("publication_id") == null) {
                return false;
            }
            check(publication.equals(rs.getObject("publication_id")) && actor.equals(rs.getString("published_by")));
            return true;
        }, id);
        if (!replay) {
            int revision = jdbc.queryForObject("select revision from commerce_policy for update", Integer.class);
            Command c = validate(change);
            if ("policy".equals(c.action())) {
                check(revision == change.expectedRevision());
                if (!c.policy().products().equals(current().policy().products())
                        || (c.policy().product("christmas") != null && missingChristmas())) {
                    publishShop(c);
                }
                jdbc.update("update commerce_policy set revision=revision+1, document=?",
                        JSON.writeValueAsString(c.policy()));
                jdbc.update("update seasonal_island_themes set claim_until=? where product_id='christmas'",
                        Timestamp.from(Instant.parse(c.until())));
            } else {
                check(jdbc.update("""
                        insert into commerce_operations(id,order_id,action,reason)
                        select ?,id,?,? from web_orders where id=? and refunded_at is null
                        and payment_key is not null and (paid_at is not null)=?
                        """, publication, c.action(), c.reason(), UUID.fromString(c.orderId()),
                        "refund".equals(c.action())) == 1);
            }
            jdbc.update("""
                    update commerce_approvals set published_by=?,publication_id=?,published_at=now() where id=?
                    """, actor, publication, id);
        }
        return new Receipt(publication, change.expectedRevision() + 1, id);
    }

    private boolean missingChristmas() {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select not exists(select 1 from shop_catalog_active_publication
                join shop_catalog_publication_entries using(publication_version) where product_id='christmas')
                """, Boolean.class));
    }

    private void publishShop(Command c) {
        long old = jdbc.queryForObject("""
                select publication_version from shop_catalog_active_publication for update
                """, Long.class);
        check(old == c.catalogVersion());
        long next = jdbc.queryForObject("select max(version)+1 from shop_catalog_publications", Long.class);
        jdbc.update("insert into shop_catalog_publications(version) values (?)", next);
        for (var p : c.policy().products()) {
            jdbc.update("""
                    insert into shop_product_revisions(product_id,revision,price,required_building,
                    required_product_id,preview_media_key)
                    select r.product_id,(select max(revision)+1 from shop_product_revisions
                    where product_id=r.product_id),nullif(?,0),r.required_building,r.required_product_id,
                    r.preview_media_key from shop_product_revisions r join shop_catalog_publication_entries e
                    on e.product_id=r.product_id and e.product_revision=r.revision
                    where e.publication_version=? and r.product_id=?
                    """, p.sale(p.fish()), old, p.id());
        }
        jdbc.update("""
                insert into shop_catalog_publication_entries(publication_version,product_id,
                product_revision,category,display_order)
                select ?,e.product_id,coalesce(r.revision,e.product_revision),e.category,
                row_number() over(partition by category order by coalesce(p.rank,e.display_order),e.display_order)
                from shop_catalog_publication_entries e left join jsonb_to_recordset(?::jsonb)
                p(id text,rank int) on p.id=e.product_id left join lateral
                (select max(revision) as revision from shop_product_revisions where product_id=p.id) r on true
                where e.publication_version=?
                """, next, productsJson(c), old);
        var christmas = c.policy().product("christmas");
        if (christmas != null && missingChristmas()) {
            int revision = jdbc.queryForObject("""
                    insert into shop_product_revisions(product_id,revision,price)
                    select 'christmas',coalesce(max(revision),0)+1,nullif(?,0)
                    from shop_product_revisions where product_id='christmas' returning revision
                    """, Integer.class, christmas.sale(christmas.fish()));
            jdbc.update("""
                    insert into shop_catalog_publication_entries(publication_version,product_id,
                    product_revision,category,display_order)
                    select ?,'christmas',?,'island',coalesce(max(display_order),0)+1
                    from shop_catalog_publication_entries where publication_version=? and category='island'
                    """, next, revision, next);
        }
        jdbc.update("update shop_catalog_publications set retired_at=now() where version=?", old);
        jdbc.update("update shop_catalog_active_publication set publication_version=?,activated_at=now()", next);
    }

    private String productsJson(Command c) {
        try {
            return JSON.writeValueAsString(c.policy().products());
        } catch (JsonProcessingException ex) {
            throw new IllegalArgumentException(ex);
        }
    }
}
