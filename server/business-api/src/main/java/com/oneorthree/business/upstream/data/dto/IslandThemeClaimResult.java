package com.oneorthree.business.upstream.data.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import tools.jackson.databind.JsonNode;

/**
 * 시즌 섬 테마 받기 내부 결과 (Data V18) — {@code data} 는 갱신된 개인 인벤토리로 공개 응답 본문이고,
 * {@code events} 는 Data 가 같은 TX 에 outbox 에 적은 전송용 봉투다(실시간 전달은 relay 가 한다).
 */
public record IslandThemeClaimResult(
        @JsonProperty(required = true) @JsonSetter(nulls = Nulls.FAIL) PersonalInventory data,
        @JsonProperty(required = true) @JsonSetter(nulls = Nulls.FAIL) JsonNode events) {
}
