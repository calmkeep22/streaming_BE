package com.example.streaming.Service;

import com.example.streaming.Dto.EventCreateRequest;
import com.example.streaming.Dto.EventPageResponse;
import com.example.streaming.Dto.EventResponse;
import com.example.streaming.Dto.EventSearchRequest;
import com.example.streaming.Dto.SeatResponse;
import com.example.streaming.Dto.SeatSectionRequest;
import com.example.streaming.Entity.EventEntity;
import com.example.streaming.Entity.ReservationStatus;
import com.example.streaming.Entity.SeatEntity;
import com.example.streaming.Entity.SeatStatus;
import com.example.streaming.Entity.SeatGrade;
import com.example.streaming.Exception.EventNotFoundException;
import com.example.streaming.Repository.EventRepository;
import com.example.streaming.Repository.ReservationRepository;
import com.example.streaming.Repository.SeatRepository;

import org.springframework.transaction.annotation.Transactional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class EventService {

    private final EventRepository eventRepository;
    private final SeatRepository seatRepository;
    private final ReservationRepository reservationRepository;
    private final RedisSeatHoldService redisSeatHoldService;

    public EventService(
            EventRepository eventRepository,
            SeatRepository seatRepository,
            ReservationRepository reservationRepository,
            RedisSeatHoldService redisSeatHoldService
    ) {
        this.eventRepository = eventRepository;
        this.seatRepository = seatRepository;
        this.reservationRepository = reservationRepository;
        this.redisSeatHoldService = redisSeatHoldService;
    }

    @Transactional
    public EventResponse createEvent(EventCreateRequest request) {
        List<SeatSectionRequest> sections = validateSections(request);

        EventEntity event =
                new EventEntity(
                        request.title(),
                        request.startTime()
                );

        eventRepository.save(event);

        List<SeatEntity> seats = new ArrayList<>();
        for (SeatSectionRequest section : sections) {
            for (int i = 0; i < section.seatCount(); i++) {
                seats.add(new SeatEntity(event, seats.size() + 1, section.grade(), section.price()));
            }
        }
        seatRepository.saveAll(seats);

        return new EventResponse(
                event.getId(),
                event.getTitle(),
                event.getStartTime(),
                seats.size()
        );
    }

    private List<SeatSectionRequest> validateSections(EventCreateRequest request) {
        if ((request.seatCount() == null) == (request.seatSections() == null)) {
            throw new IllegalArgumentException("seatCount 또는 seatSections 중 하나만 지정해야 합니다.");
        }
        List<SeatSectionRequest> sections = request.seatSections();
        if (sections == null) {
            sections = List.of(new SeatSectionRequest(SeatGrade.STANDARD,
                    request.seatCount(), SeatEntity.LEGACY_STANDARD_PRICE));
        }
        if (sections.isEmpty() || sections.size() > SeatGrade.values().length) {
            throw new IllegalArgumentException("좌석 구역은 1개 이상 4개 이하여야 합니다.");
        }
        Set<SeatGrade> grades = new HashSet<>();
        int total = 0;
        for (SeatSectionRequest section : sections) {
            if (section == null || section.grade() == null || section.seatCount() == null
                    || section.seatCount() < 1 || section.seatCount() > 1000) {
                throw new IllegalArgumentException("좌석 등급과 1~1000 사이의 좌석 수가 필요합니다.");
            }
            section.grade().validatePrice(section.price());
            if (!grades.add(section.grade())) {
                throw new IllegalArgumentException("같은 좌석 등급을 중복 지정할 수 없습니다.");
            }
            total += section.seatCount();
        }
        if (total > 1000) {
            throw new IllegalArgumentException("전체 좌석 수는 1000개 이하여야 합니다.");
        }
        return sections;
    }

    @Transactional(readOnly = true)
    public EventPageResponse getEvents(EventSearchRequest request) {
        if (request.from() != null && request.to() != null && request.from().isAfter(request.to())) {
            throw new IllegalArgumentException("시작일은 종료일보다 늦을 수 없습니다.");
        }
        if (LocalDate.MAX.equals(request.to())) {
            throw new IllegalArgumentException("종료일이 허용 범위를 벗어났습니다.");
        }

        // 종료일 다음 날 00:00 미만으로 비교해 종료일의 모든 공연을 포함한다.
        Page<EventEntity> events = eventRepository.search(titlePattern(request.keyword()),
                request.from() == null ? null : request.from().atStartOfDay(),
                request.to() == null ? null : request.to().plusDays(1).atStartOfDay(),
                PageRequest.of(request.page(), request.size(), Sort.by("startTime", "id")));

        List<Long> eventIds = events.getContent().stream().map(EventEntity::getId).toList();
        Map<Long, Integer> seatCounts = eventIds.isEmpty() ? Map.of()
                : seatRepository.countByEventIds(eventIds).stream().collect(Collectors.toMap(
                        SeatRepository.EventSeatCount::getEventId,
                        count -> Math.toIntExact(count.getSeatCount())));

        return EventPageResponse.from(events.map(event -> toEventResponse(event,
                seatCounts.getOrDefault(event.getId(), 0))));
    }

    @Transactional(readOnly = true)
    public EventResponse getEvent(Long eventId) {
        EventEntity event = eventRepository.findById(eventId).orElseThrow(EventNotFoundException::new);
        return toEventResponse(event, Math.toIntExact(seatRepository.countByEvent_Id(eventId)));
    }

    private EventResponse toEventResponse(EventEntity event, int seatCount) {
        return new EventResponse(event.getId(), event.getTitle(), event.getStartTime(), seatCount);
    }

    private String titlePattern(String keyword) {
        if (keyword == null || keyword.isBlank()) {
            return null;
        }
        // 사용자가 입력한 %, _, !는 검색 문법이 아닌 제목의 문자로 취급한다.
        return "%" + keyword.strip().toLowerCase(Locale.ROOT)
                .replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
    }

    /**
     * 이벤트의 좌석 목록과 상태. 좌석마다 조회하지 않도록 선점은 Redis MGET, 확정 예약은 쿼리 한 번으로 읽는다.
     * 단건 조회(toSeatStatus)와 같은 이유로 Redis를 먼저 읽는다.
     */
    public List<SeatResponse> getSeats(Long eventId) {
        if (!eventRepository.existsById(eventId)) {
            throw new IllegalArgumentException("이벤트가 존재하지 않습니다.");
        }

        List<SeatEntity> seats = seatRepository.findAllByEvent_IdOrderBySeatNumber(eventId);
        List<String> holders = redisSeatHoldService.getHolders(
                seats.stream().map(SeatEntity::getId).toList());
        Set<Long> reservedSeatIds = new HashSet<>(
                reservationRepository.findSeatIdsByEventIdAndStatus(eventId, ReservationStatus.RESERVED));

        List<SeatResponse> responses = new ArrayList<>(seats.size());
        for (int i = 0; i < seats.size(); i++) {
            SeatEntity seat = seats.get(i);
            SeatStatus status = reservedSeatIds.contains(seat.getId())
                    ? SeatStatus.RESERVED
                    : holders.get(i) != null ? SeatStatus.HELD : SeatStatus.AVAILABLE;
            responses.add(SeatResponse.from(seat, status));
        }
        return responses;
    }

    public SeatResponse getSeat(Long seatId) {
        SeatEntity seat = seatRepository.findById(seatId)
                .orElseThrow(() -> new IllegalArgumentException("좌석이 존재하지 않습니다."));
        return SeatResponse.from(seat, toSeatStatus(seatId));
    }

    // 확정은 커밋한 뒤에 선점 키를 지우므로 Redis를 먼저 읽는다.
    // DB를 먼저 읽으면 그사이 확정된 좌석이 잠깐 AVAILABLE로 보일 수 있다
    private SeatStatus toSeatStatus(Long seatId) {
        String holder = redisSeatHoldService.getHolder(seatId);
        if (reservationRepository.existsBySeat_IdAndStatus(seatId, ReservationStatus.RESERVED)) {
            return SeatStatus.RESERVED;
        }
        return holder != null ? SeatStatus.HELD : SeatStatus.AVAILABLE;
    }
}
