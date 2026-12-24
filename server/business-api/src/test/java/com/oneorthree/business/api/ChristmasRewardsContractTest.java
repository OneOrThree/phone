package com.oneorthree.business.api;

import com.oneorthree.business.support.MockUpstream;
import com.oneorthree.business.support.Tokens;
import com.oneorthree.business.support.UpstreamTestBase;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ChristmasRewardsContractTest extends UpstreamTestBase {
    private final UUID user = UUID.randomUUID();
    private final String bearer = "Bearer " + Tokens.accessWithSession(user, 3, UUID.randomUUID());

    @Test
    void boardForwardsWinterProgressSeparatelyFromDailyCount() throws Exception {
        stubActiveUser(user);
        DATA.on("GET /internal/rewards", request -> new MockUpstream.Response(200, """
                {"day":"2026-12-24","slots":[],"count":0,"attended":false,"watched":false,"stored":0,
                 "adFish":30,"viewed":false,"attendanceEnabled":true,"adsEnabled":true,"adCount":3,
                 "adLimit":5,"nextAdAt":0,"items":[],"noAds":[],"attendanceBonus":0,"bonusPaid":0,
                 "christmasAds":1}
                """));
        mockMvc.perform(get("/me/rewards").header("Authorization", bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.board.christmasAds").value(1))
                .andExpect(jsonPath("$.data.board.adCount").value(3));
    }

    @ParameterizedTest
    @ValueSource(strings = {"christmas-1", "christmas-2"})
    void forwardsTheRequestedStepAndSessionUser(String step) throws Exception {
        stubActiveUser(user);
        String route = "POST /internal/rewards/attempt";
        UUID id = UUID.randomUUID();
        DATA.on(route, request -> new MockUpstream.Response(200, """
                {"id":"%s","status":"pending","amount":30}
                """.formatted(id)));
        mockMvc.perform(post("/me/rewards/attempt").header("Authorization", bearer)
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"id":"%s","action":"%s","bonus":false,"expected":30}
                                """.formatted(id, step)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"));
        var forwarded = DATA.receivedFor(route).get(0);
        assertThat(forwarded.header("X-User-Id")).isEqualTo(user.toString());
        assertThat(forwarded.body()).contains("\"action\":\"" + step + "\"");
    }
}
