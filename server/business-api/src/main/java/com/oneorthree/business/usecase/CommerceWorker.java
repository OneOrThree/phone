package com.oneorthree.business.usecase;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
@ConditionalOnProperty(name = "commerce.operations.enabled", havingValue = "true")
public class CommerceWorker {
    private final CheckoutService checkout;

    @Scheduled(fixedDelay = 15000)
    public void process() {
        try {
            checkout.processOperations();
        } catch (RuntimeException ex) {
            log.warn("주문 처리 결과 확인 대기 ({})", ex.getClass().getSimpleName());
        }
    }
}
