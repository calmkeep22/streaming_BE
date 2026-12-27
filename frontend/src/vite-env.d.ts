/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_MEDIA_BASE_URL?: string;
  readonly VITE_PAYMENT_MODE?: "fake" | "toss";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  TossPayments?: (clientKey: string) => {
    payment: (options: { customerKey: string }) => {
      requestPayment: (options: {
        method: "CARD";
        amount: { value: number; currency: string };
        orderId: string;
        orderName: string;
        successUrl: string;
        failUrl: string;
      }) => Promise<void>;
    };
  };
}
