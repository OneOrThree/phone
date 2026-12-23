package com.oneorthree.business.usecase;

import com.oneorthree.business.common.api.PublicApiException;
import com.oneorthree.business.config.UpstreamConfigProperties;
import com.oneorthree.business.upstream.data.DataRewardsClient;
import com.oneorthree.business.upstream.data.DataRewardsClient.Order;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withBadRequest;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class RewardsTest {
    @Test
    void priceLookupAcceptsTheOriginalBodyWithoutReservationOrCancel() {
        var input = new ObjectMapper().readValue("""
                {"product":"christmas","platform":"ios"}
                """, com.oneorthree.business.api.RewardsController.StoreRequest.class);
        assertThat(input.product()).isEqualTo("christmas");
        assertThat(input.reservation()).isNull();
        assertThat(Boolean.TRUE.equals(input.cancel())).isFalse();
    }

    @Test
    void verifiesRawQueryBeforeTrustingFields() throws Exception {
        var keys = KeyPairGenerator.getInstance("EC").generateKeyPair();
        String encoded = Base64.getEncoder().encodeToString(keys.getPublic().getEncoded());
        RestClient.Builder builder = RestClient.builder();
        var google = MockRestServiceServer.bindTo(builder).build();
        google.expect(requestTo("https://www.gstatic.com/admob/reward/verifier-keys.json"))
                .andRespond(withSuccess("""
                        {"keys":[{"keyId":3335741209,"base64":"%s"}]}
                        """.formatted(encoded), MediaType.APPLICATION_JSON));
        google.expect(requestTo("https://www.gstatic.com/admob/reward/verifier-keys.json"))
                .andRespond(withSuccess("""
                        {"keys":[{"keyId":3335741209,"base64":"%s"},{"keyId":456,"base64":"%s"}]}
                        """.formatted(encoded, encoded), MediaType.APPLICATION_JSON));
        var verifier = new AdMobVerifier("123", builder.build());
        UUID user = UUID.randomUUID();
        String raw = "ad_unit=123&custom_data=attendance&reward_item=fish%20bonus&timestamp=" + Instant.now().toEpochMilli()
                + "&transaction_id=abc&user_id=" + user;
        var signer = Signature.getInstance("SHA256withECDSA");
        signer.initSign(keys.getPrivate());
        signer.update(raw.getBytes(StandardCharsets.UTF_8));
        String query = raw + "&signature=" + Base64.getUrlEncoder().withoutPadding().encodeToString(signer.sign())
                + "&key_id=3335741209";
        assertThat(verifier.verify(query).user()).isEqualTo(user);
        assertThat(verifier.verify(query).bonus()).isTrue();
        assertThat(verifier.verify(query.replace("3335741209", "456")).user()).isEqualTo(user);
        assertThatThrownBy(() -> verifier.verify(query.replace("3335741209", "789")))
                .isInstanceOf(PublicApiException.class);
        assertThat(verifier.verify(query).user()).isEqualTo(user);
        assertThatThrownBy(() -> verifier.verify(query.replace("abc", "def")))
                .isInstanceOf(PublicApiException.class);
        google.verify();
    }

    @Test
    void refundChecksOrderBeforeCancelAndVerifiesResult() {
        var op = new DataRewardsClient.Operation(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                "refund", "사용자 요청", "key", 1200);
        var data = mock(DataRewardsClient.class);
        when(data.lease(any())).thenReturn(java.util.List.of(op));
        var builder = RestClient.builder();
        var toss = MockRestServiceServer.bindTo(builder).build();
        String payment = """
                {"orderId":"%s","paymentKey":"key","status":"DONE","currency":"KRW",
                 "totalAmount":1200,"balanceAmount":1200}
                """.formatted(op.orderId());
        toss.expect(requestTo("https://api.tosspayments.com/v1/payments/orders/" + op.orderId()))
                .andRespond(withSuccess(payment, MediaType.APPLICATION_JSON));
        toss.expect(requestTo("https://api.tosspayments.com/v1/payments/key/cancel"))
                .andExpect(header("Idempotency-Key", op.id().toString()))
                .andRespond(withSuccess(payment.replace("DONE", "CANCELED").replace(":1200}", ":0}"),
                        MediaType.APPLICATION_JSON));
        new CheckoutService(data, new UpstreamConfigProperties(), "test", "test", "", 0, builder)
                .processOperations();
        org.mockito.Mockito.verify(data).finish(eq(op), eq(true), any());
        toss.verify();
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(booleans = {true, false})
    void paymentRecoversUsingApprovedOrder(boolean initialConfirmation) {
        UUID user = UUID.randomUUID();
        Order order = new Order(UUID.randomUUID(), "모자", 1200, false, false, "key");
        var data = mock(DataRewardsClient.class);
        when(data.prepare(eq(user), any(), any())).thenReturn(order);
        when(data.complete(eq(user), eq(order), eq("key"), any())).thenReturn(true);
        var builder = RestClient.builder();
        var toss = MockRestServiceServer.bindTo(builder).build();
        if (initialConfirmation) {
            toss.expect(requestTo("https://api.tosspayments.com/v1/payments/confirm"))
                    .andExpect(header("Idempotency-Key", order.id().toString()))
                    .andRespond(withBadRequest());
        }
        toss.expect(requestTo("https://api.tosspayments.com/v1/payments/orders/" + order.id()))
                .andRespond(withSuccess("""
                        {"orderId":"%s","paymentKey":"key","status":"DONE","currency":"KRW",
                         "totalAmount":1200,"balanceAmount":1200}
                        """.formatted(order.id()), MediaType.APPLICATION_JSON));
        var checkout = new CheckoutService(data, new UpstreamConfigProperties(), "test", "test",
                "cust.head.bear", 1200, builder);
        assertThat(checkout.confirm(user, new CheckoutService.Confirmation(order.id(), initialConfirmation ? "key" : null))).isTrue();
        toss.verify();
    }

    @Test
    void paymentMustBeFullyPaidForThisOrder() {
        Order order = new Order(UUID.randomUUID(), "모자", 1200, false, false, null);
        var result = new ObjectMapper().createObjectNode().put("orderId", order.id().toString())
                .put("paymentKey", "key").put("currency", "KRW").put("status", "DONE")
                .put("totalAmount", 1200).put("balanceAmount", 1200);
        assertThat(CheckoutService.matches(result, order, "key")).isTrue();
        assertThat(CheckoutService.matches(result, order, "other")).isFalse();
        assertThat(CheckoutService.matches(result.put("totalAmount", 1), order, "key")).isFalse();
        assertThat(CheckoutService.matches(result.put("totalAmount", 1200).put("status", "CANCELED"),
                order, "key")).isFalse();
    }

    @Test
    void callbackRequiresSignatureAllowedUnitAndRecentTimestamp() {
        var verifier = new AdMobVerifier("123");
        Instant now = Instant.parse("2026-12-20T00:00:00Z");
        UUID user = UUID.randomUUID();
        String fields = "ad_unit=123&user_id=" + user + "&timestamp=" + now.toEpochMilli() + "&transaction_id=abc";
        assertThat(verifier.parse(fields, now).user()).isEqualTo(user);
        UUID watch = UUID.randomUUID();
        assertThat(verifier.parse(fields + "&custom_data=watch-" + watch, now).attempt()).isEqualTo(watch);
        assertThatThrownBy(() -> verifier.verify(fields)).isInstanceOf(PublicApiException.class);
        assertThatThrownBy(() -> verifier.parse(fields + "&ad_unit=123", now)).isInstanceOf(PublicApiException.class);
        assertThatThrownBy(() -> verifier.parse(fields, now.plusSeconds(3601))).isInstanceOf(PublicApiException.class);
        assertThatThrownBy(() -> verifier.parse(fields.replace("unit=123", "unit=456"), now))
                .isInstanceOf(PublicApiException.class);
    }
}
