package com.oneorthree.business.upstream.data;

import com.oneorthree.business.common.http.Deadline;
import com.oneorthree.business.common.http.InternalCall;
import com.oneorthree.business.common.http.InternalHttpClient;
import lombok.RequiredArgsConstructor;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpMethod;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RequiredArgsConstructor
public class DataRewardsClient {
    private final InternalHttpClient http;

    public record Board(LocalDate day, List<Integer> slots, int count, boolean attended, boolean watched,
            int stored, int adFish, boolean viewed, boolean attendanceEnabled, boolean adsEnabled,
            int adCount, int adLimit, long nextAdAt, List<String> items, List<String> noAds,
            int attendanceBonus, int bonusPaid, Integer christmasAds) { }

    public record Attempt(UUID id, String status, int amount) { }

    public record Order(UUID id, String title, int amount, boolean paid, boolean owned, String paymentKey) { }

    public Board board(UUID user, Deadline deadline) {
        return http.exchange(InternalCall.to(HttpMethod.GET, "/internal/rewards").onBehalfOf(user).build(),
                deadline, new ParameterizedTypeReference<Board>() { });
    }

    public boolean viewed(UUID user, LocalDate day, Deadline deadline) {
        return Boolean.TRUE.equals(http.exchange(InternalCall.to(HttpMethod.POST, "/internal/rewards/viewed")
                .onBehalfOf(user).body(day).build(), deadline, new ParameterizedTypeReference<Boolean>() { }));
    }

    public Board claim(UUID user, UUID key, LocalDate watchedOn, Deadline deadline) {
        return claim(user, key, watchedOn, false, deadline);
    }

    public Board claim(UUID user, UUID key, LocalDate watchedOn, boolean bonus, Deadline deadline) {
        String path = watchedOn == null ? "/internal/rewards/attendance"
                : bonus ? "/internal/rewards/ad-bonus" : "/internal/rewards/ad";
        return http.exchange(InternalCall.to(HttpMethod.POST, path).onBehalfOf(user)
                .idempotencyKey(key.toString()).body(watchedOn).idempotentCommand().build(),
                deadline, new ParameterizedTypeReference<Board>() { });
    }

    public record Watch(UUID id, String action, boolean bonus, int expected) { }

    public Attempt attempt(UUID user, Watch watch, Deadline deadline) {
        return http.exchange(InternalCall.to(HttpMethod.POST, "/internal/rewards/attempt")
                .onBehalfOf(user).body(watch).build(), deadline, new ParameterizedTypeReference<Attempt>() { });
    }

    public record AdEvent(UUID id, String unit, String platform, String currency, long micros, boolean failed) { }

    public boolean adEvent(UUID user, AdEvent event, Deadline deadline) {
        return Boolean.TRUE.equals(http.exchange(InternalCall.to(HttpMethod.POST, "/internal/rewards/ad-event")
                .onBehalfOf(user).body(event).build(), deadline, new ParameterizedTypeReference<Boolean>() { }));
    }

    public Attempt verify(UUID user, UUID transaction, UUID id, Deadline deadline) {
        return http.exchange(InternalCall.to(HttpMethod.POST, "/internal/rewards/verify").onBehalfOf(user)
                .idempotencyKey(transaction.toString()).body(id).idempotentCommand().build(),
                deadline, new ParameterizedTypeReference<Attempt>() { });
    }

    public record StoreOffer(UUID token, int amount) { }

    public StoreOffer storeOffer(UUID user, String product, UUID reservation, boolean cancel, Deadline deadline) {
        return http.exchange(InternalCall.to(HttpMethod.POST, "/internal/store/offer")
                .onBehalfOf(user).body(reservation == null ? Map.of("product", product, "cancel", cancel)
                        : Map.of("product", product, "reservation", reservation, "cancel", cancel)).build(), deadline,
                new ParameterizedTypeReference<StoreOffer>() { });
    }

    public boolean grantStore(UUID user, Map<String, Object> receipt, Deadline deadline) {
        return Boolean.TRUE.equals(http.exchange(InternalCall.to(HttpMethod.POST, "/internal/store/grant")
                .onBehalfOf(user).body(receipt).build(), deadline, new ParameterizedTypeReference<Boolean>() { }));
    }

    public boolean refundStore(String platform, String hash, Deadline deadline) {
        return Boolean.TRUE.equals(http.exchange(InternalCall.to(HttpMethod.POST, "/internal/store/refund")
                .body(Map.of("platform", platform, "hash", hash)).build(), deadline,
                new ParameterizedTypeReference<Boolean>() { }));
    }

    public List<String> pending(UUID user, Deadline deadline) {
        return http.exchange(InternalCall.to(HttpMethod.GET, "/internal/web-orders/pending")
                .onBehalfOf(user).build(), deadline, new ParameterizedTypeReference<List<String>>() { });
    }

    public record Offer(String product, int amount, UUID orderId, String paymentKey) { }

    public Order prepare(UUID user, Offer offer, Deadline deadline) {
        return http.exchange(InternalCall.to(HttpMethod.POST, "/internal/web-orders").onBehalfOf(user)
                .body(offer).build(),
                deadline, new ParameterizedTypeReference<Order>() { });
    }

    public record Operation(UUID id, UUID user, UUID orderId, String action, String reason,
            String paymentKey, int amount) { }

    public List<Operation> lease(Deadline deadline) {
        return http.exchange(InternalCall.to(HttpMethod.POST, "/internal/web-orders/operations").build(),
                deadline, new ParameterizedTypeReference<List<Operation>>() { });
    }

    public void finish(Operation op, boolean verified, Deadline deadline) {
        http.exchange(InternalCall.to(HttpMethod.POST, "/internal/web-orders/operations/finish")
                .onBehalfOf(op.user()).body(Map.of("id", op.id(), "verified", verified)).build(),
                deadline, new ParameterizedTypeReference<Boolean>() { });
    }

    public boolean complete(UUID user, Order order, String key, Deadline deadline) {
        return Boolean.TRUE.equals(http.exchange(InternalCall.to(HttpMethod.POST, "/internal/web-orders/complete")
                .onBehalfOf(user).body(Map.of("id", order.id(), "paymentKey", key, "amount", order.amount()))
                .build(), deadline, new ParameterizedTypeReference<Boolean>() { }));
    }
}
