package com.oneorthree.business.api;

import com.oneorthree.business.common.request.CommandKeys;
import com.oneorthree.business.config.UpstreamConfigProperties;
import com.oneorthree.business.upstream.data.DataRewardsClient;
import com.oneorthree.business.upstream.data.DataRewardsClient.Board;
import com.oneorthree.business.usecase.AdMobVerifier;
import com.oneorthree.business.usecase.CheckoutService;
import com.oneorthree.business.usecase.SettingsSessionGuard;
import com.oneorthree.business.usecase.StoreVerifier;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import tools.jackson.databind.JsonNode;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequiredArgsConstructor
public class RewardsController {
    private final SettingsSessionGuard sessions;
    private final UpstreamConfigProperties properties;
    private final DataRewardsClient data;
    private final AdMobVerifier ads;
    private final CheckoutService checkout;

    public record Status(Board board, List<String> adUnits) { }

    @GetMapping("/me/rewards")
    public Status board(HttpServletRequest request) {
        return new Status(data.board(sessions.requireSession(request).userId(), properties.deadline()), ads.units());
    }

    public record Viewed(LocalDate day) { }

    @PostMapping("/me/rewards/viewed")
    public boolean viewed(HttpServletRequest request, @RequestBody Viewed input) {
        return data.viewed(sessions.requireSession(request).userId(), input.day(), properties.deadline());
    }

    @PostMapping("/me/rewards/attendance")
    public Board attendance(HttpServletRequest request) {
        return data.claim(sessions.requireSession(request).userId(), CommandKeys.required(request),
                null, properties.deadline());
    }

    @GetMapping("/callbacks/admob")
    public void callback(HttpServletRequest request) {
        AdMobVerifier.Reward reward = ads.verify(request.getQueryString());
        if (reward.attempt() != null) {
            data.verify(reward.user(), reward.transaction(), reward.attempt(), properties.deadline());
        } else {
            data.claim(reward.user(), reward.transaction(), reward.day(), reward.bonus(), properties.deadline());
        }
    }

    @PostMapping("/me/rewards/attempt")
    public DataRewardsClient.Attempt attempt(HttpServletRequest request, @RequestBody DataRewardsClient.Watch watch) {
        return data.attempt(sessions.requireSession(request).userId(), watch, properties.deadline());
    }

    @PostMapping("/me/rewards/ad-event")
    public boolean adEvent(HttpServletRequest request, @RequestBody DataRewardsClient.AdEvent event) {
        var user = sessions.requireSession(request).userId();
        return ads.units().contains(event.unit()) && data.adEvent(user, event, properties.deadline());
    }

    private final StoreVerifier stores;

    public record StoreRequest(String product, String platform) { }

    public record StoreOption(String sku, java.util.UUID token, int amount) { }

    @PostMapping("/me/store/offer")
    public StoreOption storeOffer(HttpServletRequest request, @RequestBody StoreRequest input) {
        var user = sessions.requireSession(request).userId();
        var sku = stores.available(input.platform(), input.product());
        var offer = sku == null ? null : data.storeOffer(user, input.product(), properties.deadline());
        return offer == null || offer.token() == null ? new StoreOption(null, null, 0)
                : new StoreOption(sku, offer.token(), offer.amount());
    }

    @PostMapping("/me/store/confirm")
    public boolean storeConfirm(HttpServletRequest request, @RequestBody StoreVerifier.Proof input) {
        var user = sessions.requireSession(request).userId();
        var receipt = stores.verify(input);
        return receipt != null && data.grantStore(user, java.util.Map.of("token", receipt.token(),
                "product", receipt.product(), "platform", receipt.platform(), "hash", receipt.hash(),
                "sandbox", receipt.sandbox()), properties.deadline());
    }

    @PostMapping({"/callbacks/store/apple", "/callbacks/store/google"})
    public ResponseEntity<Void> refund(HttpServletRequest request, @RequestBody JsonNode body) {
        boolean ios = "/callbacks/store/apple".equals(request.getRequestURI());
        try {
            var hash = ios ? stores.appleRefund(body.path("signedPayload").asString(null))
                    : stores.playRefund(request.getHeader("Authorization"), body.path("message").path("data")
                            .asString(null));
            if (hash != null && !data.refundStore(ios ? "ios" : "android", hash, properties.deadline())) {
                return ResponseEntity.status(503).build();
            }
            return ResponseEntity.noContent().build();
        } catch (IllegalArgumentException invalid) {
            return ResponseEntity.badRequest().build();
        } catch (Exception unavailable) {
            return ResponseEntity.status(503).build();
        }
    }

    @GetMapping("/me/web-orders/pending")
    public List<String> pending(HttpServletRequest request) {
        return data.pending(sessions.requireSession(request).userId(), properties.deadline());
    }

    public record Selection(String productId) { }

    @PostMapping("/me/web-orders")
    public CheckoutService.Checkout prepare(HttpServletRequest request,
            @RequestBody(required = false) Selection selection) {
        return checkout.prepare(sessions.requireSession(request).userId(),
                selection == null ? null : selection.productId());
    }

    @PostMapping("/me/web-orders/confirm")
    public boolean confirm(HttpServletRequest request, @RequestBody CheckoutService.Confirmation input) {
        return checkout.confirm(sessions.requireSession(request).userId(), input);
    }
}
