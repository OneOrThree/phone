package com.oneorthree.business.usecase;

import com.apple.itunes.storekit.client.AppStoreServerAPIClient;
import com.apple.itunes.storekit.model.Environment;
import com.apple.itunes.storekit.model.InAppOwnershipType;
import com.apple.itunes.storekit.model.JWSTransactionDecodedPayload;
import com.apple.itunes.storekit.model.Type;
import com.apple.itunes.storekit.model.NotificationTypeV2;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.gson.GsonFactory;
import com.apple.itunes.storekit.verification.SignedDataVerifier;
import com.google.auth.oauth2.GoogleCredentials;
import com.google.auth.oauth2.ServiceAccountCredentials;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class StoreVerifier {
    private static final String APP = "com.oneorthree.gromo";
    private final AppStoreServerAPIClient apple;
    private final SignedDataVerifier verifier;
    private final GoogleCredentials google;
    private final Map<String, String> products;
    private final boolean sandbox;
    private final String pushAccount;
    private final GoogleIdTokenVerifier pushVerifier;
    private final RestClient play = AdMobVerifier.client().baseUrl(
            "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/" + APP).build();

    public StoreVerifier(@Value("${IAP_PRODUCTS:}") String enabled,
            @Value("${IAP_MODE:off}") String mode, @Value("${IAP_APPLE_KEY_B64:}") String key,
            @Value("${IAP_APPLE_KEY_ID:}") String keyId, @Value("${IAP_APPLE_ISSUER:}") String issuer,
            @Value("${IAP_GOOGLE_CREDENTIALS_B64:}") String account,
            org.springframework.core.env.Environment profiles) throws Exception {
        pushAccount = profiles.getProperty("IAP_PLAY_PUSH_ACCOUNT", "");
        String audience = profiles.getProperty("IAP_PLAY_PUSH_AUDIENCE", "");
        pushVerifier = audience.isBlank() || pushAccount.isBlank() ? null :
                new GoogleIdTokenVerifier.Builder(new NetHttpTransport(), GsonFactory.getDefaultInstance())
                        .setAudience(Set.of(audience)).build();
        sandbox = "sandbox".equals(mode);
        boolean active = "production".equals(mode) || (sandbox && !profiles.matchesProfiles("prod"));
        products = Arrays.stream(enabled.split(",")).map(String::trim)
                .filter(id -> id.matches("[a-z0-9._-]{1,80}"))
                .collect(Collectors.toUnmodifiableMap(StoreVerifier::sku, id -> id));
        if (active && !key.isBlank() && !keyId.isBlank() && !issuer.isBlank()) {
            var env = sandbox ? Environment.SANDBOX : Environment.PRODUCTION;
            var pem = new String(Base64.getDecoder().decode(key), StandardCharsets.UTF_8);
            apple = new AppStoreServerAPIClient(pem, keyId, issuer, APP, env);
            try (var root = StoreVerifier.class.getResourceAsStream("/store/AppleRootCA-G3.cer")) {
                verifier = new SignedDataVerifier(Set.of(root), APP, 6774498679L, env, !sandbox);
            }
        } else {
            apple = null;
            verifier = null;
        }
        google = active && !account.isBlank()
                ? ServiceAccountCredentials.fromStream(new ByteArrayInputStream(Base64.getDecoder().decode(account)))
                .createScoped("https://www.googleapis.com/auth/androidpublisher") : null;
    }

    static String sku(String product) {
        return "cattus." + product.replace("_", "__").replace("-", "_h");
    }

    public String product(String platform, String sku) {
        boolean ready = "ios".equals(platform) && apple != null || "android".equals(platform) && google != null;
        return ready && sku != null ? products.get(sku) : null;
    }

    public String available(String platform, String id) {
        return id != null && id.equals(product(platform, sku(id))) ? sku(id) : null;
    }

    public record Proof(String platform, String sku, String receipt) { }

    public record Verified(UUID token, String product, String platform, String hash, boolean sandbox) { }

    public Verified verify(Proof input) {
        String product = product(input.platform(), input.sku());
        String receipt = input.receipt();
        if (product == null || receipt == null || receipt.isBlank() || receipt.length() > 2048) {
            return null;
        }
        try {
            UUID token;
            String unique;
            if ("ios".equals(input.platform())) {
                if (!receipt.matches("[0-9]{1,30}")) {
                    return null;
                }
                var response = apple.getTransactionInfo(receipt);
                var tx = verifier.verifyAndDecodeTransaction(response.getSignedTransactionInfo());
                token = appleToken(tx, input.sku(), receipt);
                unique = tx.getOriginalTransactionId();
            } else {
                if (!receipt.matches("[a-zA-Z0-9._-]+")) {
                    return null;
                }
                var tx = playPurchase(receipt);
                token = googleToken(tx, input.sku(), sandbox);
                unique = receipt;
            }
            if (token == null || unique == null || unique.isBlank()) {
                return null;
            }
            return new Verified(token, product, input.platform(), digest(unique), sandbox);
        } catch (Exception ignored) {
            // 외부 응답이나 구매 토큰을 로그에 남기지 않는다. 앱에서 미완료 거래를 복구한다.
            return null;
        }
    }

    private static String digest(String value) throws java.security.NoSuchAlgorithmException {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(value.getBytes(StandardCharsets.UTF_8)));
    }

    private JsonNode playPurchase(String receipt) throws java.io.IOException {
        google.refreshIfExpired();
        return play.get().uri("/purchases/productsv2/tokens/{token}", receipt)
                .headers(h -> h.setBearerAuth(google.getAccessToken().getTokenValue()))
                .retrieve().body(JsonNode.class);
    }

    // null은 인증된 알림 중 처리할 환불이 없는 경우다. 검증 실패는 수신 확인하지 않는다.
    public String appleRefund(String signed) throws Exception {
        if (verifier == null || signed == null) {
            throw new IllegalArgumentException();
        }
        var event = verifier.verifyAndDecodeNotification(signed);
        if (event.getNotificationType() != NotificationTypeV2.REFUND) {
            return null;
        }
        var tx = verifier.verifyAndDecodeTransaction(event.getData().getSignedTransactionInfo());
        if (tx.getType() != Type.NON_CONSUMABLE || tx.getRevocationDate() == null) {
            return null;
        }
        return digest(tx.getOriginalTransactionId());
    }

    public String playRefund(String auth, String encoded) throws Exception {
        if (google == null || pushVerifier == null || auth == null || !auth.startsWith("Bearer ")) {
            throw new IllegalArgumentException();
        }
        var jwt = pushVerifier.verify(auth.substring(7));
        if (jwt == null || !Boolean.TRUE.equals(jwt.getPayload().getEmailVerified())
                || !pushAccount.equals(jwt.getPayload().getEmail())) {
            throw new IllegalArgumentException();
        }
        var event = new tools.jackson.databind.ObjectMapper().readTree(Base64.getDecoder().decode(encoded));
        String token = voidedToken(event);
        if (token == null) {
            return null;
        }
        var state = playPurchase(token);
        if (!"CANCELLED".equals(state.path("purchaseStateContext").path("purchaseState").asString(""))) {
            throw new IllegalStateException();
        }
        return state.hasNonNull("testPurchaseContext") == sandbox ? digest(token) : null;
    }

    static String voidedToken(JsonNode event) {
        var refund = event.path("voidedPurchaseNotification");
        String token = refund.path("purchaseToken").asString("");
        return APP.equals(event.path("packageName").asString("")) && refund.path("productType").asInt(0) == 2
                && refund.path("refundType").asInt(0) == 1 && token.matches("[a-zA-Z0-9._-]{1,2048}")
                ? token : null;
    }

    static UUID appleToken(JWSTransactionDecodedPayload tx, String sku, String receipt) {
        return sku.equals(tx.getProductId()) && receipt.equals(tx.getTransactionId())
                && tx.getType() == Type.NON_CONSUMABLE && tx.getRevocationDate() == null
                && tx.getInAppOwnershipType() == InAppOwnershipType.PURCHASED ? tx.getAppAccountToken() : null;
    }

    static UUID googleToken(JsonNode tx, String sku, boolean sandbox) {
        var lines = tx.path("productLineItem");
        if (!"PURCHASED".equals(tx.path("purchaseStateContext").path("purchaseState").asString(""))
                || tx.hasNonNull("testPurchaseContext") != sandbox || !lines.isArray() || lines.size() != 1
                || !sku.equals(lines.get(0).path("productId").asString(""))
                || lines.get(0).path("quantity").asInt(1) != 1) {
            return null;
        }
        return UUID.fromString(tx.path("obfuscatedExternalAccountId").asString(""));
    }
}
