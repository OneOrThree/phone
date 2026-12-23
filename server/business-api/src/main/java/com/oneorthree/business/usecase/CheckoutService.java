package com.oneorthree.business.usecase;

import com.oneorthree.business.common.api.ApiErrorCode;
import com.oneorthree.business.common.api.PublicApiException;
import com.oneorthree.business.config.UpstreamConfigProperties;
import com.oneorthree.business.upstream.data.DataRewardsClient;
import com.oneorthree.business.upstream.data.DataRewardsClient.Order;
import com.oneorthree.business.upstream.data.DataRewardsClient.Offer;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import tools.jackson.databind.JsonNode;

import java.util.Map;
import java.util.UUID;

@Service
public class CheckoutService {
    private final DataRewardsClient data;
    private final UpstreamConfigProperties properties;
    private final String product;
    private final String clientKey;
    private final int price;
    private final RestClient toss;
    private final boolean enabled;

    @Autowired
    public CheckoutService(DataRewardsClient data, UpstreamConfigProperties properties,
            @Value("${TOSS_CLIENT_KEY:}") String clientKey, @Value("${TOSS_SECRET_KEY:}") String secret,
            @Value("${TOSS_PRODUCT_ID:}") String product, @Value("${TOSS_AMOUNT:0}") int price) {
        this(data, properties, clientKey, secret, product, price, client());
    }

    CheckoutService(DataRewardsClient data, UpstreamConfigProperties properties, String clientKey,
            String secret, String product, int price, RestClient.Builder builder) {
        this.data = data;
        this.properties = properties;
        this.product = product;
        this.price = price;
        this.clientKey = clientKey;
        this.enabled = !clientKey.isBlank() && !secret.isBlank();
        this.toss = builder.baseUrl("https://api.tosspayments.com/v1/payments")
                .defaultHeaders(headers -> headers.setBasicAuth(secret, "")).build();
    }

    private static RestClient.Builder client() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(3000);
        factory.setReadTimeout(15000);
        return RestClient.builder().requestFactory(factory);
    }

    public record Checkout(String clientKey, Summary order) { }

    public record Summary(UUID id, String productId, String title, int amount, boolean paid, boolean owned,
            boolean pending) { }

    public record Confirmation(UUID orderId, String paymentKey, String productId) {
        public Confirmation(UUID orderId, String paymentKey) {
            this(orderId, paymentKey, null);
        }
    }

    public Checkout prepare(UUID user) {
        return prepare(user, null);
    }

    public Checkout prepare(UUID user, String requested) {
        String id = requested == null ? product : requested;
        if (!enabled || !id.matches("[a-zA-Z0-9._-]{1,80}")) {
            return new Checkout("", null);
        }
        Order order = data.prepare(user, new Offer(id, id.equals(product) ? price : 0, null, null),
                properties.deadline());
        if (order.id() == null) {
            return new Checkout("", null);
        }
        return new Checkout(clientKey, new Summary(order.id(), id, order.title(), order.amount(),
                order.paid(),
                order.owned(), order.paymentKey() != null && !order.paid()));
    }

    public boolean confirm(UUID user, Confirmation input) {
        String id = input.productId() == null ? product : input.productId();
        if (!enabled || !id.matches("[a-zA-Z0-9._-]{1,80}") || input.orderId() == null || (input.paymentKey() != null
                && !input.paymentKey().matches("[a-zA-Z0-9_-]{1,200}"))) {
            throw new PublicApiException(ApiErrorCode.INVALID_PARAMETER, "orderId");
        }
        Offer offer = new Offer(id, id.equals(product) ? price : 0, input.orderId(), input.paymentKey());
        Order order = data.prepare(user, offer, properties.deadline());
        if (!input.orderId().equals(order.id()) || order.paymentKey() == null
                || (input.paymentKey() != null && !order.paymentKey().equals(input.paymentKey()))) {
            throw new PublicApiException(ApiErrorCode.STATE_CONFLICT, "orderId");
        }
        if (order.paid()) {
            return true;
        }
        JsonNode payment;
        if (order.owned() || input.paymentKey() == null) {
            payment = toss.get().uri("/orders/{orderId}", order.id()).retrieve().body(JsonNode.class);
        } else {
            try {
                payment = toss.post().uri("/confirm").header("Idempotency-Key", order.id().toString())
                        .body(Map.of("paymentKey", order.paymentKey(), "orderId", order.id(), "amount", order.amount()))
                        .retrieve().body(JsonNode.class);
            } catch (RestClientResponseException ex) {
                // 승인 뒤 지급 응답을 잃은 경우 같은 주문의 PG 원장을 다시 확인한다.
                payment = toss.get().uri("/orders/{orderId}", order.id()).retrieve().body(JsonNode.class);
            }
        }
        if (!matches(payment, order, order.paymentKey())) {
            throw new PublicApiException(ApiErrorCode.STATE_CONFLICT, "payment");
        }
        return data.complete(user, order, order.paymentKey(), properties.deadline());
    }

    void processOperations() {
        if (!enabled) {
            return;
        }
        for (var op : data.lease(properties.deadline())) {
            try {
                data.finish(op, verifyOperation(op), properties.deadline());
            } catch (RestClientResponseException ex) {
                if (ex.getStatusCode().is4xxClientError() && ex.getStatusCode().value() != 429) {
                    data.finish(op, false, properties.deadline());
                }
            }
        }
    }

    private boolean verifyOperation(DataRewardsClient.Operation op) {
        Order order = new Order(op.orderId(), "", op.amount(), false, false, op.paymentKey());
        JsonNode payment = toss.get().uri("/orders/{id}", op.orderId()).retrieve().body(JsonNode.class);
        if ("retry".equals(op.action())) {
            return matches(payment, order, op.paymentKey());
        }
        if (!"refund".equals(op.action())) {
            return false;
        }
        if (matches(payment, order, op.paymentKey())) {
            payment = toss.post().uri("/{key}/cancel", op.paymentKey())
                    .header("Idempotency-Key", op.id().toString())
                    .body(Map.of("cancelReason", op.reason())).retrieve().body(JsonNode.class);
        }
        return payment != null && "CANCELED".equals(payment.path("status").asString())
                && "KRW".equals(payment.path("currency").asString())
                && op.orderId().toString().equals(payment.path("orderId").asString())
                && op.paymentKey().equals(payment.path("paymentKey").asString())
                && payment.path("totalAmount").asInt(-1) == op.amount()
                && payment.path("balanceAmount").asInt(-1) == 0;
    }

    static boolean matches(JsonNode payment, Order order, String key) {
        return payment != null && "DONE".equals(payment.path("status").asString())
                && "KRW".equals(payment.path("currency").asString())
                && order.id().toString().equals(payment.path("orderId").asString())
                && key.equals(payment.path("paymentKey").asString())
                && payment.path("totalAmount").asInt(-1) == order.amount()
                && payment.path("balanceAmount").asInt(-1) == order.amount();
    }
}
