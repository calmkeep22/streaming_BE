package com.example.streaming.Dto;

import org.springframework.data.domain.Page;

import java.util.List;

public record PaymentReviewPageResponse(
        List<PaymentReviewResponse> content,
        int page,
        int size,
        long totalElements,
        int totalPages,
        boolean hasNext
) {
    public static PaymentReviewPageResponse from(Page<PaymentReviewResponse> result) {
        return new PaymentReviewPageResponse(result.getContent(), result.getNumber(), result.getSize(),
                result.getTotalElements(), result.getTotalPages(), result.hasNext());
    }
}
