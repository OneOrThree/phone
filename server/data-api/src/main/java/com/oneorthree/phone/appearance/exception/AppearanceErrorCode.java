package com.oneorthree.phone.appearance.exception;

import com.oneorthree.phone.common.exception.ErrorCode;
import lombok.Getter;
import org.springframework.http.HttpStatus;

/**
 * 외양 도메인의 실패 코드 — island-appearance LLD §5 오류표를 따른다. 앱이 {@code code} 문자열로
 * 분기하므로 상수 이름은 계약이다. Business 가 공개 봉투로 옮길 때 같은 이름을 쓴다.
 *
 * <p>비주민·비방장 거절은 외양 코드를 새로 만들지 않고 {@code GroupErrorCode#MEMBER_ONLY}/{@code NOT_OWNER}
 * 를 그대로 쓴다 — 공개 계약상 어차피 같은 403 FORBIDDEN 이며, 이미 Business 가 매핑하는 이름이다.
 */
@Getter
public enum AppearanceErrorCode implements ErrorCode {

    /** fields/values 캐리어 형식 위반 — 알 수 없는 필드·키 불일치·빈 PATCH·타입 오류·expectedVersion 누락. */
    INVALID_REQUEST(HttpStatus.BAD_REQUEST, "요청 형식이 올바르지 않습니다."),

    /** ownerType=user 인 상품을 보유하지 않은 개인 슬롯 적용, 또는 공동 상품 미보유 적용. */
    FORBIDDEN(HttpStatus.FORBIDDEN, "이 작업을 수행할 권한이 없습니다."),

    /** 없는 productId — null 을 허용하지 않는 슬롯의 null 은 OUT_OF_RANGE 다. */
    PRODUCT_NOT_FOUND(HttpStatus.NOT_FOUND, "상품을 찾을 수 없습니다."),

    /** 등록됐지만 종류·소유자·적용 대상이 맞지 않거나, null 불가 필드에 null, 미등록 건물 키. */
    OUT_OF_RANGE(HttpStatus.UNPROCESSABLE_ENTITY, "지원하지 않는 값입니다."),

    /** expectedVersion 이 현재 공동 외양 버전과 다르다. */
    VERSION_CONFLICT(HttpStatus.CONFLICT, "다른 변경이 먼저 반영됐습니다."),

    /**
     * 섬 테마 받기(V18) — 등록된 섬 테마지만 지금 무료로 받을 수 없다(시즌 밖·시즌 행 없음·섬 공동 테마).
     * Business 가 공개 STATE_CONFLICT 로 옮긴다. 없는 테마는 PRODUCT_NOT_FOUND 다.
     */
    THEME_NOT_CLAIMABLE(HttpStatus.CONFLICT, "지금은 받을 수 없는 테마예요."),

    /** 공용 음악(GROMO-1779) — 선택된 곡 없이 재생을 요청했다. 서버가 임의 곡을 고르지 않는다. */
    STATE_CONFLICT(HttpStatus.CONFLICT, "재생할 곡을 먼저 골라 주세요."),

    /**
     * 공용 음악(GROMO-1779) — 방송기(gram) 미완공. GET·PATCH 모두. Business 가 공개 FACILITY_LOCKED 로
     * 옮긴다(BOARD_LOCKED·MAILBOX_LOCKED 와 같은 결). enforce 가 꺼져 있으면(기본) 나가지 않는다.
     */
    GRAM_LOCKED(HttpStatus.FORBIDDEN, "방송기를 지으면 음악을 함께 들을 수 있어요");

    private final HttpStatus status;
    private final String message;

    AppearanceErrorCode(HttpStatus status, String message) {
        this.status = status;
        this.message = message;
    }
}
