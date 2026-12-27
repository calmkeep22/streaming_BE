import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "./api";
import { clearToken, loadToken, savePendingHold, saveToken, takePendingHold, tokenRole } from "./session";
import type { EventSummary, PlaybackTicket, Reservation, Seat, SeatGrade } from "./types";
import { WhepPlayer } from "./WhepPlayer";

type Page = "home" | "event" | "tickets" | "live" | "studio";
type AuthMode = "login" | "signup";

const gradeOrder: SeatGrade[] = ["FREE", "STANDARD", "PREMIUM", "VIP"];
const gradeDescription: Record<SeatGrade, string> = {
  FREE: "영상 시청 · 기본 채팅",
  STANDARD: "채팅 노출 가중치 2배",
  PREMIUM: "주목 채팅 · 가중치 3배",
  VIP: "최상단 주목 채팅 · 가중치 5배",
};

const formatMoney = (amount: number) => amount === 0 ? "무료" : `${amount.toLocaleString("ko-KR")}원`;
const formatDate = (value: string) => new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
}).format(new Date(value));

async function loadTossPayments(): Promise<NonNullable<Window["TossPayments"]>> {
  if (window.TossPayments) return window.TossPayments;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-toss="true"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("결제창을 불러오지 못했습니다.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://js.tosspayments.com/v2/standard";
    script.dataset.toss = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("결제창을 불러오지 못했습니다."));
    document.head.append(script);
  });
  if (!window.TossPayments) throw new Error("결제창 초기화에 실패했습니다.");
  return window.TossPayments;
}

// 결제하지 않은 좌석을 바로 푼다. 실패해도 서버의 선점 만료 시간이 지나면 풀리므로 오류를 띄우지 않는다.
async function releasePendingHold(token: string): Promise<void> {
  const hold = takePendingHold();
  if (hold) await api.releaseHold(hold.eventId, hold.seatId, token).catch(() => undefined);
}

export function App() {
  const [token, setToken] = useState<string | null>(() => loadToken());
  const [page, setPage] = useState<Page>("home");
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<EventSummary | null>(null);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [selectedSeat, setSelectedSeat] = useState<Seat | null>(null);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [playbackTicket, setPlaybackTicket] = useState<PlaybackTicket | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const role = tokenRole(token);

  const showToast = useCallback((value: string) => {
    setToast(value);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  const handleError = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      clearToken();
      setToken(null);
      setAuthOpen(true);
      setMessage("로그인이 만료되었습니다. 다시 로그인해 주세요.");
      return;
    }
    setMessage(error instanceof Error ? error.message : "요청을 처리하지 못했습니다.");
  }, []);

  const loadEvents = useCallback(async (currentToken: string) => {
    try {
      setEvents((await api.events(currentToken)).content);
    } catch (error) {
      handleError(error);
    }
  }, [handleError]);

  const loadReservations = useCallback(async (currentToken: string) => {
    try {
      setReservations(await api.reservations(currentToken));
    } catch (error) {
      handleError(error);
    }
  }, [handleError]);

  useEffect(() => {
    if (!token) return;
    void loadEvents(token);
    void loadReservations(token);
  }, [loadEvents, loadReservations, token]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paymentKey = params.get("paymentKey");
    const orderId = params.get("orderId");
    const amount = Number(params.get("amount"));
    const failure = params.get("message");
    if (failure) {
      setMessage(failure);
      if (token) void releasePendingHold(token);
    }
    if (!paymentKey || !orderId || !amount || !token) return;
    setBusy(true);
    api.confirmPayment(orderId, paymentKey, amount, token)
      .then(() => {
        takePendingHold();
        return loadReservations(token);
      })
      .then(() => {
        setPage("tickets");
        showToast("결제와 예약이 완료되었습니다.");
      })
      .catch((error) => {
        void releasePendingHold(token);
        handleError(error);
      })
      .finally(() => {
        setBusy(false);
        window.history.replaceState(null, "", window.location.pathname);
      });
  }, [handleError, loadReservations, showToast, token]);

  const openEvent = async (event: EventSummary) => {
    if (!token) {
      setAuthOpen(true);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      setSelectedEvent(event);
      const nextSeats = await api.seats(event.id, token);
      setSeats(nextSeats);
      setSelectedSeat(nextSeats.find((seat) => seat.status === "AVAILABLE") ?? null);
      setPage("event");
      window.scrollTo(0, 0);
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  };

  const reserveSeat = async () => {
    if (!token || !selectedEvent || !selectedSeat) return;
    setBusy(true);
    setMessage(null);
    try {
      await api.hold(selectedEvent.id, selectedSeat.id, token);
      savePendingHold({ eventId: selectedEvent.id, seatId: selectedSeat.id });
      if (selectedSeat.price === 0) {
        await api.reserveFree(selectedEvent.id, selectedSeat.id, token);
        takePendingHold();
        await loadReservations(token);
        setPage("tickets");
        showToast("무료 좌석 예약이 완료되었습니다.");
        return;
      }

      const order = await api.preparePayment(selectedEvent.id, selectedSeat.id, token);
      if ((import.meta.env.VITE_PAYMENT_MODE ?? "fake") === "fake") {
        await api.confirmPayment(order.orderId, `frontend-${crypto.randomUUID()}`, order.amount, token);
        takePendingHold();
        await loadReservations(token);
        setPage("tickets");
        showToast("테스트 결제와 예약이 완료되었습니다.");
        return;
      }

      const config = await api.paymentConfig(token);
      if (!config.clientKey) throw new Error("결제 클라이언트 키가 설정되지 않았습니다.");
      const TossPayments = await loadTossPayments();
      const payment = TossPayments(config.clientKey).payment({ customerKey: config.customerKey });
      const returnUrl = `${window.location.origin}${window.location.pathname}`;
      await payment.requestPayment({
        method: "CARD",
        amount: { value: order.amount, currency: order.currency },
        orderId: order.orderId,
        orderName: `${selectedEvent.title} ${selectedSeat.grade} 좌석`,
        successUrl: returnUrl,
        failUrl: returnUrl,
      });
    } catch (error) {
      await releasePendingHold(token);
      handleError(error);
    } finally {
      setBusy(false);
    }
  };

  const enterLive = async (reservation: Reservation) => {
    if (!token || !reservation.eventId) return;
    setBusy(true);
    setMessage(null);
    try {
      setPlaybackTicket(await api.playbackTicket(reservation.eventId, reservation.seatId, token));
      setPage("live");
      window.scrollTo(0, 0);
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  };

  const cancelReservation = async (reservation: Reservation) => {
    if (!token || !window.confirm("이 예약을 취소할까요?")) return;
    setBusy(true);
    try {
      await api.cancelReservation(reservation.reservationId, token);
      await loadReservations(token);
      showToast("예약이 취소되었습니다.");
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  };

  const logout = () => {
    clearToken();
    setToken(null);
    setEvents([]);
    setReservations([]);
    setPage("home");
  };

  const featured = events[0] ?? null;

  return (
    <div className="app-shell">
      <Header
        page={page}
        loggedIn={Boolean(token)}
        admin={role === "ADMIN"}
        onNavigate={setPage}
        onLogin={() => setAuthOpen(true)}
        onLogout={logout}
      />

      {page === "home" && (
        <HomePage
          events={events}
          featured={featured}
          loggedIn={Boolean(token)}
          onOpen={openEvent}
          onLogin={() => setAuthOpen(true)}
        />
      )}
      {page === "event" && selectedEvent && (
        <EventPage
          event={selectedEvent}
          seats={seats}
          selectedSeat={selectedSeat}
          onSelect={setSelectedSeat}
          onReserve={reserveSeat}
          onBack={() => setPage("home")}
        />
      )}
      {page === "tickets" && (
        <TicketsPage
          reservations={reservations}
          onEnter={enterLive}
          onCancel={cancelReservation}
          onBrowse={() => setPage("home")}
        />
      )}
      {page === "live" && playbackTicket && <LivePage ticket={playbackTicket} />}
      {page === "studio" && <StudioPage admin={role === "ADMIN"} />}

      {authOpen && (
        <AuthDialog
          mode={authMode}
          message={message}
          onMode={setAuthMode}
          onClose={() => { setAuthOpen(false); setMessage(null); }}
          onAuthenticated={(nextToken) => {
            saveToken(nextToken);
            setToken(nextToken);
            setAuthOpen(false);
            setMessage(null);
            showToast("로그인되었습니다.");
          }}
        />
      )}
      {message && !authOpen && <div className="error-banner" role="alert">{message}<button onClick={() => setMessage(null)}>닫기</button></div>}
      {busy && <div className="loading-overlay" aria-live="polite"><span />처리 중입니다</div>}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function Header({ page, loggedIn, admin, onNavigate, onLogin, onLogout }: {
  page: Page;
  loggedIn: boolean;
  admin: boolean;
  onNavigate: (page: Page) => void;
  onLogin: () => void;
  onLogout: () => void;
}) {
  return (
    <header className="site-header">
      <button className="brand" onClick={() => onNavigate("home")}><span>S</span>STAGE SEAT</button>
      <nav aria-label="주요 메뉴">
        <button className={page === "home" || page === "event" ? "active" : ""} onClick={() => onNavigate("home")}>공연</button>
        <button className={page === "tickets" ? "active" : ""} onClick={() => loggedIn ? onNavigate("tickets") : onLogin()}>내 티켓</button>
        {admin && <button className={page === "studio" ? "active" : ""} onClick={() => onNavigate("studio")}>스튜디오</button>}
      </nav>
      {loggedIn
        ? <button className="account-button" onClick={onLogout}>로그아웃</button>
        : <button className="account-button solid" onClick={onLogin}>로그인</button>}
    </header>
  );
}

function HomePage({ events, featured, loggedIn, onOpen, onLogin }: {
  events: EventSummary[];
  featured: EventSummary | null;
  loggedIn: boolean;
  onOpen: (event: EventSummary) => void;
  onLogin: () => void;
}) {
  const handleHeroAction = () => {
    if (!loggedIn) {
      onLogin();
      return;
    }
    if (featured) {
      void onOpen(featured);
      return;
    }
    document.getElementById("upcoming-events")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <main>
      <section className="hero">
        <div className="hero-copy-block">
          <p className="eyebrow">LIVE CONCERT</p>
          <h1>공연을 보는<br />새로운 자리</h1>
          <p>좌석을 고르고, 결제하고, 바로 입장하세요.<br />좋아하는 공연을 어디서든 실시간으로 만날 수 있어요.</p>
          <button className="primary-action" onClick={handleHeroAction}>
            {loggedIn ? "공연 둘러보기" : "로그인하고 시작하기"}
          </button>
        </div>
        <button className="featured-card" disabled={!featured} onClick={() => featured && onOpen(featured)}>
          <span className="featured-top"><b>{featured ? formatDate(featured.startTime) : "COMING SOON"}</b><small>LIVE STREAM</small></span>
          <span className="featured-title"><small>LIVE CONCERT</small><strong>{featured?.title ?? "NEXT\nSTAGE"}</strong></span>
          <span className="featured-bottom"><span>{featured ? `${featured.seatCount} seats` : "새로운 공연을 준비 중입니다"}</span><b>{featured ? "예매 중" : "준비 중"}</b></span>
        </button>
      </section>

      <section className="event-section" id="upcoming-events">
        <div className="section-heading"><div><p className="eyebrow">UPCOMING</p><h2>다가오는 무대</h2></div><span>{events.length}개의 공연</span></div>
        {!loggedIn && <EmptyState title="로그인이 필요해요" description="로그인하면 현재 예매 가능한 공연과 좌석을 확인할 수 있습니다." action="로그인" onAction={onLogin} />}
        {loggedIn && events.length === 0 && <EmptyState title="예정된 공연이 없습니다" description="새 공연이 등록되면 이곳에서 바로 확인할 수 있어요." />}
        <div className="event-grid">
          {events.map((event, index) => (
            <button className={`event-card tone-${index % 3}`} key={event.id} onClick={() => onOpen(event)}>
              <span className="event-art"><small>{formatDate(event.startTime)}</small><b>{String(index + 1).padStart(2, "0")}</b></span>
              <span className="event-info"><small>LIVE CONCERT</small><strong>{event.title}</strong><span>{event.seatCount} seats</span></span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

function EventPage({ event, seats, selectedSeat, onSelect, onReserve, onBack }: {
  event: EventSummary;
  seats: Seat[];
  selectedSeat: Seat | null;
  onSelect: (seat: Seat) => void;
  onReserve: () => void;
  onBack: () => void;
}) {
  const seatsByGrade = useMemo(() => gradeOrder.map((grade) => ({
    grade,
    seats: seats.filter((seat) => seat.grade === grade),
  })).filter((group) => group.seats.length > 0), [seats]);

  return (
    <main className="event-layout">
      <aside className="event-poster">
        <button className="back-button" onClick={onBack}>공연 목록</button>
        <div><small>{formatDate(event.startTime)}</small><h1>{event.title}</h1><p>실시간 공연 · 좌석별 채팅 혜택</p></div>
      </aside>
      <section className="seat-panel">
        <p className="eyebrow">CHOOSE YOUR SEAT</p>
        <h2>좌석을 선택하세요</h2>
        <p className="subcopy">모든 좌석에서 같은 영상을 시청하고, 등급에 따라 채팅 노출 혜택이 달라집니다.</p>
        <div className="seat-groups">
          {seatsByGrade.map(({ grade, seats: gradeSeats }) => {
            const available = gradeSeats.filter((seat) => seat.status === "AVAILABLE");
            return (
              <article className="seat-group" key={grade}>
                <header><div><b>{grade}</b><span>{gradeDescription[grade]}</span></div><strong>{formatMoney(gradeSeats[0].price)}</strong></header>
                <div className="seat-grid" aria-label={`${grade} 좌석`}>
                  {gradeSeats.map((seat) => (
                    <button
                      key={seat.id}
                      className={selectedSeat?.id === seat.id ? "selected" : ""}
                      disabled={seat.status !== "AVAILABLE"}
                      onClick={() => onSelect(seat)}
                      aria-label={`${grade} ${seat.seatNumber}번 좌석 ${seat.status}`}
                    >{seat.seatNumber}</button>
                  ))}
                </div>
                <small>{available.length}석 선택 가능</small>
              </article>
            );
          })}
        </div>
        <div className="reserve-bar">
          <div><small>{selectedSeat ? `${selectedSeat.grade} · ${selectedSeat.seatNumber}번` : "좌석을 선택해 주세요"}</small><b>{selectedSeat ? formatMoney(selectedSeat.price) : "-"}</b></div>
          <button disabled={!selectedSeat} onClick={onReserve}>{selectedSeat?.price === 0 ? "무료 예약 확정" : "결제하고 예약"}</button>
        </div>
      </section>
    </main>
  );
}

function TicketsPage({ reservations, onEnter, onCancel, onBrowse }: {
  reservations: Reservation[];
  onEnter: (reservation: Reservation) => void;
  onCancel: (reservation: Reservation) => void;
  onBrowse: () => void;
}) {
  const active = reservations.filter((reservation) => reservation.status !== "CANCELED");
  return (
    <main className="page-container">
      <p className="eyebrow">MY TICKETS</p><h1>내 티켓</h1>
      {active.length === 0 && <EmptyState title="아직 예약한 공연이 없습니다" description="좌석을 선택하면 이곳에서 입장권을 확인할 수 있어요." action="공연 보기" onAction={onBrowse} />}
      <div className="ticket-list">
        {active.map((reservation) => (
          <article className="ticket" key={reservation.reservationId}>
            <div className="ticket-art"><span>LIVE</span><strong>{reservation.eventTitle ?? `EVENT ${reservation.eventId ?? ""}`}</strong></div>
            <div className="ticket-body"><span className="ticket-status">입장 가능</span><h2>{reservation.eventTitle ?? "공연 티켓"}</h2><p>{reservation.eventStartTime ? formatDate(reservation.eventStartTime) : "공연 시간을 확인해 주세요"}</p><dl><div><dt>좌석</dt><dd>{reservation.seatGrade ?? "-"} · {reservation.seatId}번</dd></div><div><dt>예약번호</dt><dd>RSV-{reservation.reservationId}</dd></div></dl></div>
            <div className="ticket-actions"><button className="primary-action" disabled={!reservation.eventId} onClick={() => onEnter(reservation)}>라이브 입장</button><button className="text-button" onClick={() => onCancel(reservation)}>예약 취소</button></div>
          </article>
        ))}
      </div>
    </main>
  );
}

function LivePage({ ticket }: { ticket: PlaybackTicket }) {
  return (
    <main className="live-layout">
      <section className="stream-column">
        <WhepPlayer ticket={ticket} />
        <div className="stream-heading"><div><p className="eyebrow">NOW STREAMING</p><h1>{ticket.path.replace("events/", "EVENT ")}</h1><p>{ticket.grade} 좌석으로 시청 중 · 티켓 만료 {new Date(ticket.expiresAt).toLocaleTimeString("ko-KR")}</p></div><span>LIVE</span></div>
      </section>
      <aside className="chat-placeholder"><div><p className="eyebrow">LIVE CHAT</p><h2>채팅 연결 준비 중</h2><p>등급 가중치와 대기 시간을 함께 반영하는 WebSocket 채팅은 다음 배포에서 연결됩니다.</p></div><div className="chat-preview"><span>VIP</span><p>공연이 시작되면 실시간 메시지가 표시됩니다.</p></div></aside>
    </main>
  );
}

function StudioPage({ admin }: { admin: boolean }) {
  return (
    <main className="page-container">
      <p className="eyebrow">ADMIN STUDIO</p><h1>송출 스튜디오</h1>
      {admin ? <div className="studio-card"><div><span>OFFLINE</span><h2>공연별 송출 키</h2><p>관리자용 송출 키 발급 API가 연결되면 OBS 주소와 일회성 키가 이곳에 표시됩니다.</p></div><button disabled>API 준비 중</button></div> : <EmptyState title="관리자 권한이 필요합니다" description="공연 송출 설정은 관리자 계정에서만 열 수 있습니다." />}
    </main>
  );
}

function AuthDialog({ mode, message, onMode, onClose, onAuthenticated }: {
  mode: AuthMode;
  message: string | null;
  onMode: (mode: AuthMode) => void;
  onClose: () => void;
  onAuthenticated: (token: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setBusy(true);
    setError(null);
    try {
      if (mode === "signup") await api.signup(email, password);
      onAuthenticated((await api.login(email, password)).accessToken);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "로그인에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <button className="dialog-close" onClick={onClose} aria-label="닫기">×</button>
        <p className="eyebrow">STAGE SEAT</p><h2 id="auth-title">{mode === "login" ? "다시 만나서 반가워요" : "첫 공연을 시작해 볼까요?"}</h2>
        <form onSubmit={submit}><label>이메일<input name="email" type="email" autoComplete="email" required /></label><label>비밀번호<input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={8} required /></label>{(error || message) && <p className="form-error">{error ?? message}</p>}<button className="primary-action" disabled={busy}>{busy ? "처리 중" : mode === "login" ? "로그인" : "가입하고 로그인"}</button></form>
        <button className="mode-button" onClick={() => onMode(mode === "login" ? "signup" : "login")}>{mode === "login" ? "처음이라면 회원가입" : "이미 계정이 있다면 로그인"}</button>
      </section>
    </div>
  );
}

function EmptyState({ title, description, action, onAction }: { title: string; description: string; action?: string; onAction?: () => void }) {
  return <div className="empty-state"><h3>{title}</h3><p>{description}</p>{action && onAction && <button onClick={onAction}>{action}</button>}</div>;
}
