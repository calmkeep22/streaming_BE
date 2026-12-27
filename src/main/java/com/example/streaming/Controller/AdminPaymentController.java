package com.example.streaming.Controller;

import com.example.streaming.Dto.PaymentReviewPageResponse;
import com.example.streaming.Dto.PaymentReviewResponse;
import com.example.streaming.Service.PaymentReviewService;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.util.Objects;

// 관리자만 호출할 수 있다 (SecurityConfig의 /admin/**)
@RestController
@RequestMapping("/admin/payments")
public class AdminPaymentController {

    private final PaymentReviewService paymentReviewService;

    public AdminPaymentController(PaymentReviewService paymentReviewService) {
        this.paymentReviewService = paymentReviewService;
    }

    @GetMapping("/needs-review")
    public ResponseEntity<PaymentReviewPageResponse> needsReview(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(paymentReviewService.findNeedsReview(page, size));
    }

    // 결제사 상태를 다시 확인해 정리한다. 응답의 status가 처리 결과다
    @PostMapping("/{paymentId}/retry")
    public ResponseEntity<PaymentReviewResponse> retry(
            @PathVariable Long paymentId,
            @AuthenticationPrincipal Jwt jwt
    ) {
        Long adminId = Long.valueOf(Objects.requireNonNull(jwt.getSubject()));
        return ResponseEntity.ok(paymentReviewService.retry(paymentId, adminId, LocalDateTime.now()));
    }
}
