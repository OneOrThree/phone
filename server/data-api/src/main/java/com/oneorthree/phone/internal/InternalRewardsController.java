package com.oneorthree.phone.internal;

import com.oneorthree.phone.internal.service.DailyRewardService;
import com.oneorthree.phone.internal.service.DailyRewardService.Board;
import com.oneorthree.phone.internal.service.WebOrderService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
public class InternalRewardsController {
    private final DailyRewardService rewards;
    private final WebOrderService orders;

    @GetMapping("/internal/rewards")
    public Board board(@RequestHeader("X-User-Id") UUID user) {
        return rewards.board(user);
    }

    @PostMapping("/internal/rewards/viewed")
    public boolean viewed(@RequestHeader("X-User-Id") UUID user, @RequestBody LocalDate day) {
        return rewards.viewed(user, day);
    }

    @PostMapping("/internal/rewards/attendance")
    public Board attendance(@RequestHeader("X-User-Id") UUID user, @RequestHeader("Idempotency-Key") UUID key) {
        return rewards.claim(user, key, false, null);
    }

    @PostMapping("/internal/rewards/ad")
    public Board ad(@RequestHeader("X-User-Id") UUID user, @RequestHeader("Idempotency-Key") UUID key,
            @RequestBody LocalDate day) {
        return rewards.claim(user, key, true, day);
    }

    @PostMapping("/internal/rewards/ad-bonus")
    public Board bonus(@RequestHeader("X-User-Id") UUID user, @RequestHeader("Idempotency-Key") UUID key,
            @RequestBody LocalDate day) {
        return rewards.claim(user, key, true, day, true);
    }

    public record Watch(UUID id, String action, boolean bonus, int expected) { }

    @PostMapping("/internal/rewards/attempt")
    public DailyRewardService.Attempt attempt(@RequestHeader("X-User-Id") UUID user, @RequestBody Watch watch) {
        return rewards.attempt(user, watch.id(), watch.action(), watch.bonus(), watch.expected());
    }

    @PostMapping("/internal/rewards/ad-event")
    public boolean adEvent(@RequestHeader("X-User-Id") UUID user, @RequestBody DailyRewardService.AdEvent event) {
        return rewards.recordEvent(user, event);
    }

    @PostMapping("/internal/rewards/verify")
    public DailyRewardService.Attempt verify(@RequestHeader("X-User-Id") UUID user,
            @RequestHeader("Idempotency-Key") UUID transaction, @RequestBody UUID id) {
        return rewards.verify(user, id, transaction);
    }

    @PostMapping("/internal/store/offer")
    public WebOrderService.StoreOffer storeOffer(@RequestHeader("X-User-Id") UUID user, @RequestBody Selection input) {
        return orders.storeOffer(user, input.product(), input.reservation(), Boolean.TRUE.equals(input.cancel()));
    }

    public record Selection(String product, UUID reservation, Boolean cancel) { }

    @PostMapping("/internal/store/grant")
    public boolean storeGrant(@RequestHeader("X-User-Id") UUID user, @RequestBody WebOrderService.StoreReceipt input) {
        return orders.grantStore(user, input);
    }

    public record Refund(String platform, String hash) { }

    @PostMapping("/internal/store/refund")
    public boolean storeRefund(@RequestBody Refund input) {
        return orders.refundStore(input.platform(), input.hash());
    }

    @GetMapping("/internal/web-orders/pending")
    public java.util.List<String> pending(@RequestHeader("X-User-Id") UUID user) {
        return orders.pending(user);
    }

    @PostMapping("/internal/web-orders")
    public WebOrderService.Order prepare(@RequestHeader("X-User-Id") UUID user,
            @RequestBody WebOrderService.Offer offer) {
        return orders.prepare(user, offer);
    }

    @PostMapping("/internal/web-orders/operations")
    public java.util.List<WebOrderService.Operation> operations() {
        return orders.lease();
    }

    @PostMapping("/internal/web-orders/operations/finish")
    public boolean finish(@RequestHeader("X-User-Id") UUID user, @RequestBody WebOrderService.Result result) {
        return orders.finish(user, result);
    }

    @PostMapping("/internal/web-orders/complete")
    public boolean complete(@RequestHeader("X-User-Id") UUID user, @RequestBody WebOrderService.Receipt receipt) {
        return orders.complete(user, receipt);
    }
}
