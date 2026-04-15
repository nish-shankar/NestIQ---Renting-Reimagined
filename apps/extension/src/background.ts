import type {
  PriceCheckRequest,
  PriceCheckResponse,
} from "@nestiq/shared-types";
import { API_BASE_URL } from "./config";

/**
 * Background service worker. Acts as the single egress point for API calls
 * so the content script never hits the network directly — this keeps CORS
 * simple and means the extension only needs host_permissions for the
 * listing sites themselves, not for the API host.
 */

type RuntimeMessage =
  | { type: "price-check"; payload: PriceCheckRequest }
  | { type: "ping" };

chrome.runtime.onMessage.addListener(
  (message: RuntimeMessage, _sender, sendResponse) => {
    if (message.type === "ping") {
      sendResponse({ ok: true });
      return true;
    }

    if (message.type === "price-check") {
      fetch(`${API_BASE_URL}/api/price-check`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(message.payload),
      })
        .then(async (res) => {
          if (!res.ok) {
            sendResponse({ error: `api_${res.status}` });
            return;
          }
          const data = (await res.json()) as PriceCheckResponse;
          sendResponse({ data });
        })
        .catch((err: Error) => {
          sendResponse({ error: err.message });
        });
      return true;
    }

    return false;
  }
);
