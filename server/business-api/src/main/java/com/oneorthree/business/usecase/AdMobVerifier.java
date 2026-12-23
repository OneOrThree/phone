package com.oneorthree.business.usecase;

import com.oneorthree.business.common.api.ApiErrorCode;
import com.oneorthree.business.common.api.PublicApiException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

@Service
public class AdMobVerifier {
    private static final String KEYS = "https://www.gstatic.com/admob/reward/verifier-keys.json";
    private final List<String> units;
    private final Map<String, PublicKey> keys = new HashMap<>();
    private Instant retryAt = Instant.EPOCH;
    private Instant refreshAt = Instant.EPOCH;

    private final RestClient google;

    @Autowired
    public AdMobVerifier(@Value("${ADMOB_REWARDED_UNITS:}") String units) {
        this(units, client().build());
    }

    static RestClient.Builder client() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(3000);
        factory.setReadTimeout(10000);
        return RestClient.builder().requestFactory(factory);
    }

    AdMobVerifier(String units, RestClient google) {
        this.google = google;
        this.units = units.isBlank() ? List.of() : List.of(units.split(","));
    }

    public List<String> units() {
        return units;
    }

    public record Reward(UUID user, UUID transaction, LocalDate day, boolean bonus, UUID attempt) { }

    public Reward verify(String query) {
        try {
            int end = query == null ? -1 : query.indexOf("&signature=");
            if (end <= 0 || units.isEmpty()) {
                throw invalid();
            }
            String signed = query.substring(0, end);
            String[] trailer = query.substring(end + "&signature=".length()).split("&key_id=", -1);
            if (trailer.length != 2 || !trailer[1].matches("[0-9]{1,15}")) {
                throw invalid();
            }
            Signature verifier = Signature.getInstance("SHA256withECDSA");
            verifier.initVerify(key(trailer[1]));
            verifier.update(signed.getBytes(StandardCharsets.UTF_8));
            if (!verifier.verify(Base64.getUrlDecoder().decode(trailer[0]))) {
                throw invalid();
            }
            return parse(signed, Instant.now());
        } catch (IllegalArgumentException | GeneralSecurityException e) {
            throw invalid();
        }
    }

    Reward parse(String signed, Instant now) {
        Map<String, String> fields = new HashMap<>();
        for (String pair : signed.split("&")) {
            String[] parts = pair.split("=", 2);
            if (parts.length != 2
                    || fields.put(parts[0], URLDecoder.decode(parts[1], StandardCharsets.UTF_8)) != null) {
                throw invalid();
            }
        }
        String unit = fields.get("ad_unit");
        String transaction = fields.getOrDefault("transaction_id", "");
        if (transaction.isBlank() || unit == null || unit.isBlank()
                || !units.contains(unit)) {
            throw invalid();
        }
        long timestamp = Long.parseLong(fields.get("timestamp"));
        Instant watched = Instant.ofEpochMilli(timestamp > 100000000000000L ? timestamp / 1000 : timestamp);
        if (watched.isAfter(now.plusSeconds(60)) || watched.isBefore(now.minusSeconds(3600))) {
            throw invalid();
        }
        String custom = fields.getOrDefault("custom_data", "");
        UUID attempt = custom.startsWith("watch-") ? UUID.fromString(custom.substring(6)) : null;
        return new Reward(UUID.fromString(fields.getOrDefault("user_id", "")),
                UUID.nameUUIDFromBytes(transaction.getBytes(StandardCharsets.UTF_8)),
                LocalDate.ofInstant(watched, ZoneOffset.UTC), "attendance".equals(custom), attempt);
    }

    private synchronized PublicKey key(String id) throws GeneralSecurityException {
        Instant now = Instant.now();
        boolean expired = !now.isBefore(refreshAt);
        if (expired || !keys.containsKey(id)) {
            if (now.isBefore(retryAt)) {
                throw invalid();
            }
            retryAt = now.plusSeconds(30);
            JsonNode response = google.get().uri(KEYS).retrieve().body(JsonNode.class);
            Map<String, PublicKey> next = new HashMap<>();
            for (JsonNode entry : response.path("keys")) {
                byte[] bytes = Base64.getDecoder().decode(entry.path("base64").asString());
                next.put(entry.path("keyId").asString(),
                        KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(bytes)));
            }
            if (next.isEmpty()) {
                throw invalid();
            }
            if (expired) {
                retryAt = Instant.EPOCH;
            }
            keys.clear();
            keys.putAll(next);
            refreshAt = Instant.now().plusSeconds(3600);
        }
        if (!keys.containsKey(id)) {
            throw invalid();
        }
        return keys.get(id);
    }

    private static PublicApiException invalid() {
        return new PublicApiException(ApiErrorCode.INVALID_PARAMETER, "callback");
    }
}
