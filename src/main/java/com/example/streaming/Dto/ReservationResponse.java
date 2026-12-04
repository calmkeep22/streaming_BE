package com.example.streaming.Dto;

import com.example.streaming.Entity.ReservationEntity;
import com.example.streaming.Entity.ReservationStatus;
import com.example.streaming.Entity.SeatGrade;

import java.time.LocalDateTime;

public record ReservationResponse(
        Long reservationId,
        Long userId,
        Long seatId,
        ReservationStatus status,
        Long eventId,
        String eventTitle,
        LocalDateTime eventStartTime,
        SeatGrade seatGrade,
        Long seatPrice
) {

    public ReservationResponse(Long reservationId, Long userId, Long seatId, ReservationStatus status) {
        this(reservationId, userId, seatId, status, null, null, null, null, null);
    }

    public static ReservationResponse from(ReservationEntity reservation) {
        return new ReservationResponse(
                reservation.getId(),
                reservation.getUser().getId(),
                reservation.getSeat().getId(),
                reservation.getStatus(),
                reservation.getSeat().getEvent().getId(),
                reservation.getSeat().getEvent().getTitle(),
                reservation.getSeat().getEvent().getStartTime(),
                reservation.getSeat().getGrade(),
                reservation.getSeat().getPrice()
        );
    }
}
