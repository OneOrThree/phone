package com.oneorthree.business.upstream.data.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

import java.util.Map;
import java.util.UUID;

/**
 * 공동 외양 전체 맵 스냅샷 (GROMO-1783) — GET inventory 의 appearance 와 PATCH 의 data 가
 * 공유한다. buildingThemes 는 「완공 건물 → ThemeId|default」의 전체 맵이다.
 *
 * <p>{@code islandThemeAppliedBy} 는 개인 보유 섬 테마를 켠 사람이다(Data V18). default·섬 공동 테마면 null 이고,
 * 옛 Data 응답에는 키가 없으므로(롤링 배포) 필수로 걸지 않는다.
 */
public record IslandAppearanceState(
        @JsonProperty(required = true) @JsonSetter(nulls = Nulls.FAIL) String islandThemeId,
        UUID islandThemeAppliedBy,
        @JsonProperty(required = true) @JsonSetter(nulls = Nulls.FAIL) Map<String, String> buildingThemes,
        @JsonProperty(required = true) @JsonSetter(nulls = Nulls.FAIL) long version) {
}
