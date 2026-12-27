package com.example.streaming.Dto;

import com.example.streaming.Entity.PaymentEntity;
import com.example.streaming.Entity.PaymentStatus;

import java.time.LocalDateTime;

// 관리자가 결제사 기록과 대조할 때 필요한 값. 결제사 결제 키는 관리자에게만 보여준다
public record PaymentReviewResponse(
        Long paymentId,
        String orderId,
        Long userId,
        Long seatId,
        Long reservationId,
        Long amount,
        String currency,
        PaymentStatus status,
        String provider,
        String providerPaymentKey,
        String failureCode,
        String failureMessage,
        LocalDateTime requestedAt,
        LocalDateTime processingStartedAt
) {
    public static PaymentReviewResponse from(PaymentEntity payment) {
        return new PaymentReviewResponse(
                payment.getId(),
                payment.getOrderId(),
                payment.getUser().getId(),
                payment.getSeat().getId(),
                payment.getReservation() == null ? null : payment.getReservation().getId(),
                payment.getAmount(),
                payment.getCurrency(),
                payment.getStatus(),
                payment.getProvider(),
                payment.getProviderPaymentKey(),
                payment.getFailureCode(),
                payment.getFailureMessage(),
                payment.getRequestedAt(),
                payment.getProcessingStartedAt()
        );
    }
}
