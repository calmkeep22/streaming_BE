export type SeatGrade = "FREE" | "STANDARD" | "PREMIUM" | "VIP";
export type SeatStatus = "AVAILABLE" | "HELD" | "RESERVED";
export type ReservationStatus = "RESERVED" | "CANCEL_PENDING" | "CANCELED";

export interface EventSummary {
  id: number;
  title: string;
  startTime: string;
  seatCount: number;
}

export interface EventPage {
  content: EventSummary[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
}

export interface Seat {
  id: number;
  seatNumber: number;
  status: SeatStatus;
  grade: SeatGrade;
  price: number;
}

export interface Hold {
  seatId: number;
  userId: number;
  status: SeatStatus;
  remainingSeconds: number;
}

export interface Reservation {
  reservationId: number;
  userId: number;
  seatId: number;
  status: ReservationStatus;
  eventId: number | null;
  eventTitle: string | null;
  eventStartTime: string | null;
  seatGrade: SeatGrade | null;
  seatPrice: number | null;
}

export interface Payment {
  paymentId: number;
  orderId: string;
  reservationId: number | null;
  seatId: number;
  amount: number;
  currency: string;
  status: "READY" | "PROCESSING" | "SUCCESS" | "FAILED" | "CANCELED";
  seatGrade: SeatGrade;
}

export interface PaymentClientConfig {
  clientKey: string;
  customerKey: string;
}

export interface PlaybackTicket {
  token: string;
  path: string;
  whepPath: string;
  expiresAt: string;
  grade: SeatGrade;
}

export interface LoginResponse {
  accessToken: string;
}

export interface SignupResponse {
  id: number;
  email: string;
}
