import type {
  EventPage,
  EventSummary,
  Hold,
  LoginResponse,
  Payment,
  PaymentClientConfig,
  PlaybackTicket,
  Reservation,
  Seat,
  SignupResponse,
} from "./types";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8080").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    const message = typeof body === "object" && body && "message" in body
      ? String(body.message)
      : typeof body === "string" && body
        ? body
        : `요청에 실패했습니다. (${response.status})`;
    throw new ApiError(response.status, message);
  }
  return body as T;
}

const post = (body: unknown = {}) => ({ method: "POST", body: JSON.stringify(body) });

export const api = {
  signup: (email: string, password: string) =>
    request<SignupResponse>("/auth/signup", undefined, post({ email, password })),
  login: (email: string, password: string) =>
    request<LoginResponse>("/auth/login", undefined, post({ email, password })),
  events: (token: string) => request<EventPage>("/events?page=0&size=30", token),
  event: (eventId: number, token: string) => request<EventSummary>(`/events/${eventId}`, token),
  seats: (eventId: number, token: string) => request<Seat[]>(`/events/${eventId}/seats`, token),
  hold: (eventId: number, seatId: number, token: string) =>
    request<Hold>(`/events/${eventId}/seats/${seatId}/holds`, token, post()),
  releaseHold: (eventId: number, seatId: number, token: string) =>
    request<void>(`/events/${eventId}/seats/${seatId}/holds`, token, { method: "DELETE" }),
  reserveFree: (eventId: number, seatId: number, token: string) =>
    request<Reservation>(`/events/${eventId}/seats/${seatId}/free-reservations`, token, post()),
  preparePayment: (eventId: number, seatId: number, token: string) =>
    request<Payment>(`/events/${eventId}/seats/${seatId}/payments`, token, post()),
  paymentConfig: (token: string) => request<PaymentClientConfig>("/payments/client-config", token),
  confirmPayment: (orderId: string, paymentKey: string, amount: number, token: string) =>
    request<Payment>("/payments/confirm", token, post({ orderId, paymentKey, amount })),
  reservations: (token: string) => request<Reservation[]>("/reservations/me", token),
  cancelReservation: (reservationId: number, token: string) =>
    request<void>(`/reservations/${reservationId}`, token, { method: "DELETE" }),
  playbackTicket: (eventId: number, seatId: number, token: string) =>
    request<PlaybackTicket>(`/events/${eventId}/seats/${seatId}/playback-tickets`, token, post()),
};
