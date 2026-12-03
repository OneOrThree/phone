package com.oneorthree.phone.appearance.repository;

import com.oneorthree.phone.appearance.repository.domain.SeasonalIslandTheme;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;

/** 시즌 섬 테마 조회 — 행은 마이그레이션·운영 SQL 이 넣고 이 도메인은 읽기만 한다. */
public interface SeasonalIslandThemeRepository extends JpaRepository<SeasonalIslandTheme, String> {

    /** 지금 받을 수 있는 테마 — 상품 ID 오름차순. */
    @Query("SELECT s FROM SeasonalIslandTheme s WHERE s.claimUntil > :now ORDER BY s.productId")
    List<SeasonalIslandTheme> findClaimableAt(@Param("now") Instant now);
}
