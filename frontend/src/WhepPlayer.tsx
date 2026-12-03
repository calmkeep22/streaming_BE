import { useEffect, useRef, useState } from "react";
import type { PlaybackTicket } from "./types";

const MEDIA_BASE_URL = (import.meta.env.VITE_MEDIA_BASE_URL ?? "http://localhost:8889").replace(/\/$/, "");

async function waitForIceGathering(connection: RTCPeerConnection): Promise<void> {
  if (connection.iceGatheringState === "complete") return;
  await new Promise<void>((resolve) => {
    const listener = () => {
      if (connection.iceGatheringState === "complete") {
        connection.removeEventListener("icegatheringstatechange", listener);
        resolve();
      }
    };
    connection.addEventListener("icegatheringstatechange", listener);
  });
}

export function WhepPlayer({ ticket }: { ticket: PlaybackTicket }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState("공연에 연결하는 중입니다");

  useEffect(() => {
    const connection = new RTCPeerConnection();
    const controller = new AbortController();
    let sessionUrl: string | null = null;

    async function connect() {
      connection.addTransceiver("video", { direction: "recvonly" });
      connection.addTransceiver("audio", { direction: "recvonly" });
      connection.addEventListener("track", (event) => {
        if (videoRef.current) videoRef.current.srcObject = event.streams[0];
      });
      connection.addEventListener("connectionstatechange", () => {
        const labels: Record<RTCPeerConnectionState, string> = {
          new: "공연에 연결하는 중입니다",
          connecting: "영상 신호를 확인하는 중입니다",
          connected: "LIVE",
          disconnected: "연결이 잠시 끊어졌습니다",
          failed: "영상 서버에 연결하지 못했습니다",
          closed: "재생이 종료되었습니다",
        };
        setStatus(labels[connection.connectionState]);
      });

      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      await waitForIceGathering(connection);
      const localDescription = connection.localDescription;
      if (!localDescription) throw new Error("재생 요청을 만들지 못했습니다.");

      const response = await fetch(`${MEDIA_BASE_URL}${ticket.whepPath}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ticket.token}`,
          "Content-Type": "application/sdp",
        },
        body: localDescription.sdp,
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`영상 연결이 거절되었습니다. (${response.status})`);
      const location = response.headers.get("Location");
      if (location) sessionUrl = new URL(location, MEDIA_BASE_URL).toString();
      await connection.setRemoteDescription({ type: "answer", sdp: await response.text() });
    }

    connect().catch((error) => {
      if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : "영상 연결에 실패했습니다");
    });

    return () => {
      controller.abort();
      connection.close();
      if (sessionUrl) fetch(sessionUrl, { method: "DELETE", keepalive: true }).catch(() => undefined);
    };
  }, [ticket]);

  return (
    <div className="player-shell">
      <video ref={videoRef} autoPlay playsInline controls />
      <div className="player-status"><span />{status}</div>
    </div>
  );
}
