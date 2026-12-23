package com.oneorthree.phone.appearance.repository.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;

/**
 * 시즌 동안 구매하거나 받을 수 있는 개인 섬 테마 (V18). 행이 있고 {@code claimUntil} 전이면 받기가 열린다 —
 * 시즌 종료 시각의 정본은 이 값 하나다. 시즌이 끝나도 이미 받은 보유 행은 그대로 남는다.
 */
@Entity
@Table(name = "seasonal_island_themes")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class SeasonalIslandTheme {

    @Id
    @Column(name = "product_id", length = 80)
    private String productId;

    @Column(name = "claim_until", nullable = false)
    private Instant claimUntil;

    @Column(nullable = false)
    private boolean paid;

    /** {@code now} 에 받을 수 있는가 — 종료 시각 그 순간부터는 닫힌다. */
    public boolean claimableAt(Instant now) {
        return now.isBefore(claimUntil);
    }
}
