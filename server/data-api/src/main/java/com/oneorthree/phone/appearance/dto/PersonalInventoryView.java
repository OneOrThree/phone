package com.oneorthree.phone.appearance.dto;

import java.time.Instant;
import java.util.List;

/**
 * GET /me/inventory 내부 응답 — clothes·decor·head·neck·shoes 는 ownerType=user 인 소유 상품을 productId 로 정렬해
 * 돌려주고, hulls 는 소유가 아닌 상수 집합 ["raft"] 다(유료 선체 폐지 — GROMO-1851). inventoryVersion 은
 * 개인 인벤토리 변경이 발행하는 USER_INVENTORY 축의 마지막 버전이다.
 *
 * @param islandThemes         개인 보유 섬 테마 ID(V18) — 속한 어느 섬에서나 켤 수 있다
 * @param seasonalIslandThemes 현재 판매 또는 배포 중인 섬 테마 — 보유 여부와 무관하게 시즌 중이면 싣는다. 비면 받기 길이 없다
 */
public record PersonalInventoryView(
        List<String> clothes,
        List<String> decor,
        List<String> head,
        List<String> neck,
        List<String> shoes,
        List<String> hulls,
        List<String> islandThemes,
        List<SeasonalIslandThemeView> seasonalIslandThemes,
        long inventoryVersion,
        PersonalAppearanceView equipped) {

    /** 시즌 섬 테마 1건 — {@code claimUntil} 전까지 받을 수 있다. */
    public record SeasonalIslandThemeView(String themeId, Instant claimUntil, boolean paid) {
    }
}
