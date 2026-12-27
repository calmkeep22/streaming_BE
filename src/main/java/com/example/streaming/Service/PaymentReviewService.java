package com.example.streaming.Service;

import com.example.streaming.Dto.PaymentReviewPageResponse;
import com.example.streaming.Dto.PaymentReviewResponse;
import com.example.streaming.Entity.PaymentEntity;
import com.example.streaming.Entity.PaymentStatus;
import com.example.streaming.Exception.PaymentNotFoundException;
import com.example.streaming.Exception.PaymentReviewConflictException;
import com.example.streaming.Repository.PaymentRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.util.Objects;

/**
 * 자동 복구를 포기한 결제(NEEDS_REVIEW)를 관리자가 조회하고 다시 처리한다.
 * 관리자가 결과를 직접 정하게 하지 않는다. 결제사 상태가 기준이므로 복구 작업을 다시 태우기만 한다.
 */
@Service
public class PaymentReviewService {

    private static final Logger log = LoggerFactory.getLogger(PaymentReviewService.class);

    private final PaymentRepository paymentRepository;
    private final PaymentRecoveryService paymentRecoveryService;
    private final TransactionTemplate transactionTemplate;

    public PaymentReviewService(PaymentRepository paymentRepository, PaymentRecoveryService paymentRecoveryService,
                                TransactionTemplate transactionTemplate) {
        this.paymentRepository = paymentRepository;
        this.paymentRecoveryService = paymentRecoveryService;
        this.transactionTemplate = transactionTemplate;
    }

    // 오래 기다린 결제부터 보여준다
    @Transactional(readOnly = true)
    public PaymentReviewPageResponse findNeedsReview(int page, int size) {
        return PaymentReviewPageResponse.from(paymentRepository
                .findAllByStatus(PaymentStatus.NEEDS_REVIEW, PageRequest.of(page, size, Sort.by("id")))
                .map(PaymentReviewResponse::from));
    }

    /**
     * 복구 대상으로 되돌린 것을 먼저 커밋한 뒤 바로 복구를 한 번 실행한다.
     * 결제사가 또 실패하면 복구 작업이 처음부터 다시 재시도하고, 한도를 넘으면 다시 NEEDS_REVIEW가 된다.
     */
    public PaymentReviewResponse retry(Long paymentId, Long adminId, LocalDateTime now) {
        try {
            transactionTemplate.executeWithoutResult(status -> {
                PaymentEntity payment = find(paymentId);
                if (payment.getStatus() != PaymentStatus.NEEDS_REVIEW) {
                    throw new PaymentReviewConflictException();
                }
                payment.restartRecovery();
            });
        } catch (ObjectOptimisticLockingFailureException e) {
            // 다른 관리자가 같은 결제를 먼저 재처리했다
            throw new PaymentReviewConflictException();
        }

        PaymentRecoveryService.Result result = paymentRecoveryService.recover(paymentId, now);
        log.info("관리자 결제 재처리 paymentId={}, adminId={}, result={}", paymentId, adminId, result);
        return Objects.requireNonNull(transactionTemplate.execute(status -> PaymentReviewResponse.from(find(paymentId))));
    }

    private PaymentEntity find(Long paymentId) {
        return paymentRepository.findById(paymentId).orElseThrow(PaymentNotFoundException::new);
    }
}
