package com.oneorthree.phone.internal.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.HashSet;
import java.util.List;

public record CommercePolicy(boolean attendance, List<Integer> slots, List<String> items,
        String starts, String ends, boolean ads, int adFish, int limit, int cooldown, List<Product> products) {
    private static final ObjectMapper JSON = new ObjectMapper();

    public record Product(String id, int fish, int won, int discount, int rank, boolean ad,
            boolean hidden, String starts, String ends) {
        public boolean visible(Instant now) {
            return !hidden && within(now, starts, ends);
        }

        public int sale(int amount) {
            return amount == 0 ? 0 : Math.max(1, (int) ((long) amount * (100 - discount) / 100));
        }
    }

    public static CommercePolicy parse(String document) {
        try {
            CommercePolicy p = JSON.readValue(document, CommercePolicy.class);
            check(p.slots.size() == 7 && p.items.size() == 7 && p.slots.stream().allMatch(v -> v >= 1 && v <= 100));
            check(p.adFish >= 1 && p.adFish <= 100 && p.limit >= 1 && p.limit <= 30);
            check(p.cooldown >= 0 && p.cooldown <= 1440 && p.products.size() <= 500);
            within(Instant.now(), p.starts, p.ends);
            var ids = new HashSet<String>();
            for (Product row : p.products) {
                within(Instant.now(), row.starts, row.ends);
                check(ids.add(row.id) && row.id.matches("[a-z0-9._-]{1,80}"));
                check(row.fish >= 0 && row.fish <= 1000000 && row.won >= 0 && row.won <= 10000000);
                check(row.discount >= 0 && row.discount <= 99 && row.rank >= 1 && row.rank <= 1000000);
            }
            return p;
        } catch (JsonProcessingException | RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "잘못된 보상 정책입니다.");
        }
    }

    public static void check(boolean valid) {
        if (!valid) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "승인 내용 또는 현재 버전을 확인하세요.");
        }
    }

    public boolean active(Instant now) {
        return attendance && within(now, starts, ends);
    }

    private static boolean within(Instant now, String starts, String ends) {
        Instant start = starts.isEmpty() ? Instant.MIN : Instant.parse(starts);
        Instant end = ends.isEmpty() ? Instant.MAX : Instant.parse(ends);
        check(start.isBefore(end));
        return !now.isBefore(start) && now.isBefore(end);
    }

    public boolean visible(String id, Instant now) {
        Product row = product(id);
        return row == null || row.visible(now);
    }

    public Product product(String id) {
        return products.stream().filter(p -> p.id.equals(id)).findFirst().orElse(null);
    }
}
