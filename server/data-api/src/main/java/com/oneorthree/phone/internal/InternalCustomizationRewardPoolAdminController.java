package com.oneorthree.phone.internal;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.oneorthree.phone.content.service.CommerceAdminService;
import org.springframework.web.bind.annotation.RequestParam;

import com.oneorthree.phone.common.db.DatabaseEnvironmentMarker;
import com.oneorthree.phone.internal.service.CustomizationRewardPoolAdminService;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.Arrays;
import java.util.UUID;

/** 관리 토큰의 실제 actor와 요청 환경을 검증한 뒤 꾸미기 아이템 현황과 추첨 풀 승인·발행만 노출한다. */
@RestController
@RequiredArgsConstructor
@RequestMapping("/internal/admin/customization")
public class InternalCustomizationRewardPoolAdminController {
    private final CustomizationRewardPoolAdminService pool;
    private final Environment environment;
    private final JdbcTemplate jdbc;

    @GetMapping("/items")
    public CustomizationRewardPoolAdminService.ItemsView items(HttpServletRequest request) {
        requireEnvironment(request);
        return pool.items();
    }

    @GetMapping("/reward-pool")
    public CustomizationRewardPoolAdminService.View current(HttpServletRequest request) {
        requireEnvironment(request);
        return pool.get();
    }

    @PostMapping("/reward-pool/approvals/{approvalId}")
    public CustomizationRewardPoolAdminService.Approval approve(@PathVariable UUID approvalId,
            @RequestBody CustomizationRewardPoolAdminService.ApproveRequest body, HttpServletRequest request) {
        requireEnvironment(request);
        return pool.approve(approvalId, body, (String) request.getAttribute("content.actor"));
    }

    @DeleteMapping("/reward-pool/approvals/{approvalId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@PathVariable UUID approvalId, HttpServletRequest request) {
        requireEnvironment(request);
        pool.revoke(approvalId, (String) request.getAttribute("content.actor"));
    }

    @PutMapping("/reward-pool/publications/{publicationId}")
    public CustomizationRewardPoolAdminService.Publication publish(@PathVariable UUID publicationId,
            @RequestBody CustomizationRewardPoolAdminService.PublishRequest body, HttpServletRequest request) {
        requireEnvironment(request);
        return pool.publish(publicationId, body, (String) request.getAttribute("content.actor"));
    }

    private final CommerceAdminService commerce;

    public record AdSignal(UUID id, long at, String platform, String currency, Long micros, int fish) { }

    @GetMapping("/commerce/ad-events")
    public java.util.List<AdSignal> signals(@RequestParam long since, @RequestParam UUID cursor,
            HttpServletRequest request) {
        requireEnvironment(request);
        return jdbc.query("""
                select id, ad_event_at, ad_platform, ad_currency, ad_micros, amount from reward_attempts
                where (ad_event_at,id) > (?,?) and ad_event_at >= now() - interval '48 hours'
                  and ((ad_micros is not null and status='credited') or ad_micros is null)
                order by ad_event_at,id limit 250
                """, (rs, n) -> new AdSignal(rs.getObject(1, UUID.class),
                rs.getTimestamp(2).toInstant().getEpochSecond() * 1000000L + rs.getTimestamp(2).getNanos() / 1000,
                rs.getString(3), rs.getString(4), rs.getObject(5, Long.class), rs.getInt(6)),
                java.sql.Timestamp.from(java.time.Instant.ofEpochSecond(0, since * 1000)), cursor);
    }

    public record PaymentSignal(String id, long at, String title, int amount, boolean refund, boolean compensation) { }

    @GetMapping("/commerce/payment-events")
    public java.util.List<PaymentSignal> payments(@RequestParam long since, @RequestParam String cursor,
            HttpServletRequest request) {
        requireEnvironment(request);
        // 승인과 환불을 각각 조회해야 조회 간격 안에 두 상태를 모두 거친 주문도 유실되지 않는다.
        return jdbc.query("""
                with events as (
                    select 'paid-' || id as event_id, paid_at as occurred, product_id, amount,
                           false as refund, compensation_required from web_orders where paid_at is not null
                    union all
                    select 'refund-' || id, refunded_at, product_id, amount,
                           true, compensation_required from web_orders where refunded_at is not null
                    union all
                    select p.platform || '-' || p.id, p.paid_at, o.product_id, o.amount, false,
                           not exists(select 1 from owned_products g where g.user_id=o.user_id
                               and g.product_id=o.product_id and g.granted_ref='store:' || p.id)
                           and not exists(select 1 from store_refunds f where f.platform=p.platform
                               and f.receipt_hash=p.receipt_hash)
                    from store_purchases p join store_offers o on o.id=p.offer_id where not p.sandbox
                    union all
                    select p.platform || '-refund-' || p.id, f.refunded_at, o.product_id, o.amount, true, false
                    from store_refunds f join store_purchases p using(platform,receipt_hash)
                    join store_offers o on o.id=p.offer_id where not p.sandbox
                )
                select e.event_id, e.occurred, coalesce(a.title,e.product_id), e.amount, e.refund,
                       e.compensation_required
                from events e left join catalog_assets a using(product_id)
                where (e.occurred,e.event_id) > (?,?) and e.occurred >= now() - interval '48 hours'
                order by e.occurred,e.event_id limit 250
                """, (rs, n) -> new PaymentSignal(rs.getString(1),
                rs.getTimestamp(2).toInstant().getEpochSecond() * 1000000L + rs.getTimestamp(2).getNanos() / 1000,
                rs.getString(3), rs.getInt(4), rs.getBoolean(5), rs.getBoolean(6)),
                java.sql.Timestamp.from(java.time.Instant.ofEpochSecond(0, since * 1000)), cursor);
    }

    @GetMapping("/commerce")
    public java.util.Map<String, Object> commerce(@RequestParam(required = false) UUID user,
            HttpServletRequest request) {
        requireEnvironment(request);
        return commerce.view(user);
    }

    @PostMapping("/commerce/approvals/{id}")
    public CommerceAdminService.Approval approveCommerce(@PathVariable UUID id,
            @RequestBody CommerceAdminService.Change body, HttpServletRequest request) throws JsonProcessingException {
        requireEnvironment(request);
        return commerce.approve(id, body, (String) request.getAttribute("content.actor"));
    }

    @DeleteMapping("/commerce/approvals/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeCommerce(@PathVariable UUID id, HttpServletRequest request) {
        requireEnvironment(request);
        commerce.revoke(id);
    }

    @PutMapping("/commerce/publications/{id}")
    public CommerceAdminService.Receipt publishCommerce(@PathVariable UUID id,
            @RequestBody CommerceAdminService.Change body, HttpServletRequest request) throws JsonProcessingException {
        requireEnvironment(request);
        return commerce.publish(id, body, (String) request.getAttribute("content.actor"));
    }

    private void requireEnvironment(HttpServletRequest request) {
        var profiles = Arrays.asList(environment.getActiveProfiles());
        if (profiles.contains("dev") || profiles.contains("prod")) {
            boolean dev = profiles.contains("dev");
            boolean prod = profiles.contains("prod");
            if (dev == prod) {
                throw new IllegalStateException("Data 환경 프로파일이 하나로 결정되지 않았습니다.");
            }
            String expected = dev ? "dev" : "prod";
            if (!DatabaseEnvironmentMarker.matches(jdbc, expected)
                    || request == null || !expected.equals(request.getHeader("X-Backoffice-Environment"))) {
                throw new IllegalStateException("백오피스 요청 환경과 Data DB 환경이 다릅니다.");
            }
        }
    }
}
