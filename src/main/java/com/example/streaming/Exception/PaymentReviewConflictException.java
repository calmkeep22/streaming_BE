package com.example.streaming.Exception;

public class PaymentReviewConflictException extends RuntimeException {
    public PaymentReviewConflictException() {
        super("수동 확인이 필요한 상태의 결제가 아닙니다.");
    }
}
