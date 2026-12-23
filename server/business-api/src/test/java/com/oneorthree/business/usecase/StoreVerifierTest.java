package com.oneorthree.business.usecase;

import com.apple.itunes.storekit.model.InAppOwnershipType;
import com.apple.itunes.storekit.model.JWSTransactionDecodedPayload;
import com.apple.itunes.storekit.model.Type;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.ObjectMapper;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class StoreVerifierTest {
    @Test
    void appleRejectsWrongProductTransactionAndRevokedPurchases() {
        var token = UUID.randomUUID();
        var tx = new JWSTransactionDecodedPayload().appAccountToken(token).productId("cattus.christmas")
                .transactionId("123").type(Type.NON_CONSUMABLE).inAppOwnershipType(InAppOwnershipType.PURCHASED);
        assertThat(StoreVerifier.appleToken(tx, "cattus.christmas", "123")).isEqualTo(token);
        assertThat(StoreVerifier.appleToken(tx, "cattus.christmas", "321")).isNull();
        assertThat(StoreVerifier.appleToken(tx, "cattus.bear", "123")).isNull();
        assertThat(StoreVerifier.appleToken(tx.revocationDate(1L), "cattus.christmas", "123")).isNull();
    }

    @Test
    void playRejectsPendingCancelledAndTestOrdersInProduction() {
        var mapper = new ObjectMapper();
        var token = UUID.randomUUID();
        var tx = mapper.readTree("""
                {"productLineItem":[{"productId":"cattus.christmas","quantity":1}],
                "purchaseStateContext":{"purchaseState":"PURCHASED"},"obfuscatedExternalAccountId":"%s"}
                """.formatted(token));
        assertThat(StoreVerifier.googleToken(tx, "cattus.christmas", false)).isEqualTo(token);
        assertThat(StoreVerifier.googleToken(tx, "cattus.bear", false)).isNull();
        assertThat(StoreVerifier.googleToken(tx, "cattus.christmas", true)).isNull();
        for (String state : new String[]{"PENDING", "CANCELLED"}) {
            var other = mapper.readTree(tx.toString().replace("PURCHASED", state));
            assertThat(StoreVerifier.googleToken(other, "cattus.christmas", false)).isNull();
        }
        var sample = mapper.readTree(tx.toString().replace("\"productLineItem\"", "\"testPurchaseContext\":{},\"productLineItem\""));
        assertThat(StoreVerifier.googleToken(sample, "cattus.christmas", false)).isNull();
        assertThat(StoreVerifier.googleToken(sample, "cattus.christmas", true)).isEqualTo(token);
    }

    @Test
    void onlyFullOneTimeRefundsForOurPackage() {
        var mapper = new ObjectMapper();
        String json = """
                {"packageName":"com.oneorthree.gromo","voidedPurchaseNotification":{
                  "productType":2,"refundType":1,"purchaseToken":"token"}}
                """;
        assertThat(StoreVerifier.voidedToken(mapper.readTree(json))).isEqualTo("token");
        assertThat(StoreVerifier.voidedToken(mapper.readTree(json.replace("gromo", "wrong")))).isNull();
        assertThat(StoreVerifier.voidedToken(mapper.readTree(json.replace(":1", ":2")))).isNull();
        assertThat(StoreVerifier.voidedToken(mapper.readTree(json.replace(":2", ":1")))).isNull();
    }

    @Test
    void noCredentialsOrSandboxOnProdMeansNoCheckout() throws Exception {
        var env = new MockEnvironment();
        env.setActiveProfiles("prod");
        var verifier = new StoreVerifier("christmas", "sandbox", "invalid", "id", "issuer", "invalid", env);
        assertThat(verifier.available("ios", "christmas")).isNull();
        assertThat(verifier.available("android", "christmas")).isNull();
        assertThat(verifier.verify(new StoreVerifier.Proof("ios", "cattus.christmas", "123"))).isNull();
        assertThat(StoreVerifier.sku("a-b")).isNotEqualTo(StoreVerifier.sku("a_hb"));
    }
}
