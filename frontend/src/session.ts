const TOKEN_KEY = "stage-seat-access-token";
const PENDING_HOLD_KEY = "stage-seat-pending-hold";

export type PendingHold = { eventId: number; seatId: number };

// 결제창으로 이동하면 화면 상태가 사라지므로, 돌아와서 선점을 풀 수 있게 좌석을 남겨 둔다.
export function savePendingHold(hold: PendingHold): void {
  try {
    sessionStorage.setItem(PENDING_HOLD_KEY, JSON.stringify(hold));
  } catch {
    // The server releases the hold when its TTL expires.
  }
}

export function takePendingHold(): PendingHold | null {
  try {
    const value = sessionStorage.getItem(PENDING_HOLD_KEY);
    sessionStorage.removeItem(PENDING_HOLD_KEY);
    return value ? JSON.parse(value) as PendingHold : null;
  } catch {
    return null;
  }
}

export function loadToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string): void {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // The current tab can still use the in-memory token.
  }
}

export function clearToken(): void {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing else is required when storage is unavailable.
  }
}

export function tokenRole(token: string | null): string | null {
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}
