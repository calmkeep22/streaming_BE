package com.example.streaming.Controller;

import com.example.streaming.Config.SecurityConfig;
import com.example.streaming.Dto.PaymentReviewPageResponse;
import com.example.streaming.Dto.PaymentReviewResponse;
import com.example.streaming.Entity.PaymentStatus;
import com.example.streaming.Exception.PaymentReviewConflictException;
import com.example.streaming.Service.CustomUserDetailService;
import com.example.streaming.Service.PaymentReviewService;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.time.LocalDateTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(AdminPaymentController.class)
@Import({SecurityConfig.class, AdminPaymentControllerTest.MetricsConfig.class})
class AdminPaymentControllerTest {

    @TestConfiguration(proxyBeanMethods = false)
    static class MetricsConfig {
        @Bean
        MeterRegistry meterRegistry() {
            return new SimpleMeterRegistry();
        }
    }

    @Autowired
    MockMvc mockMvc;

    @MockitoBean
    PaymentReviewService paymentReviewService;
    @MockitoBean
    CustomUserDetailService customUserDetailService;

    @Test
    @DisplayName("관리자는 수동 확인이 필요한 결제 목록을 조회한다")
    void needsReview() throws Exception {
        given(paymentReviewService.findNeedsReview(0, 20))
                .willReturn(new PaymentReviewPageResponse(List.of(response(PaymentStatus.NEEDS_REVIEW)), 0, 20, 1, 1, false));

        mockMvc.perform(get("/admin/payments/needs-review").with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].paymentId").value(10))
                .andExpect(jsonPath("$.content[0].status").value("NEEDS_REVIEW"));
    }

    @Test
    @DisplayName("재처리하면 처리된 뒤의 결제 상태를 반환한다")
    void retry() throws Exception {
        given(paymentReviewService.retry(eq(10L), eq(1L), any())).willReturn(response(PaymentStatus.FAILED));

        mockMvc.perform(post("/admin/payments/{paymentId}/retry", 10L).with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FAILED"));
    }

    @Test
    @DisplayName("NEEDS_REVIEW가 아닌 결제를 재처리하면 409를 반환한다")
    void retryConflict() throws Exception {
        given(paymentReviewService.retry(eq(10L), eq(1L), any())).willThrow(new PaymentReviewConflictException());

        mockMvc.perform(post("/admin/payments/{paymentId}/retry", 10L).with(admin()))
                .andExpect(status().isConflict());
    }

    @Test
    @DisplayName("페이지 크기가 범위를 벗어나면 400을 반환한다")
    void invalidPageSize() throws Exception {
        mockMvc.perform(get("/admin/payments/needs-review").param("size", "101").with(admin()))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(paymentReviewService);
    }

    @Test
    @DisplayName("일반 사용자는 403, 토큰이 없으면 401을 반환한다")
    void onlyAdmin() throws Exception {
        mockMvc.perform(get("/admin/payments/needs-review").with(jwt()))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/admin/payments/{paymentId}/retry", 10L).with(jwt()))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/admin/payments/needs-review"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(paymentReviewService);
    }

    private RequestPostProcessor admin() {
        return jwt().jwt(token -> token.subject("1")).authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
    }

    private PaymentReviewResponse response(PaymentStatus status) {
        return new PaymentReviewResponse(10L, "order-1", 7L, 100L, null, 50_000L, "KRW", status,
                "FAKE", "key-1", "RESERVATION_FAILED", "예약 확정 실패", LocalDateTime.now(), LocalDateTime.now());
    }
}
