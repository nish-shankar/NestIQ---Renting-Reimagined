import { useEffect, useState } from "react";
import type {
  ListingData,
  PriceCheckResponse,
} from "@nestiq/shared-types";

type Props = {
  listing: ListingData | null;
  onClose: () => void;
};

type FetchState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ok"; data: PriceCheckResponse }
  | { status: "error"; message: string };

export function Sidebar({ listing, onClose }: Props) {
  const [state, setState] = useState<FetchState>({ status: "idle" });

  useEffect(() => {
    if (!listing) {
      setState({ status: "idle" });
      return;
    }
    setState({ status: "loading" });
    chrome.runtime.sendMessage(
      { type: "price-check", payload: listing },
      (response: { data?: PriceCheckResponse; error?: string }) => {
        if (chrome.runtime.lastError) {
          setState({
            status: "error",
            message: chrome.runtime.lastError.message ?? "runtime error",
          });
          return;
        }
        if (response?.error) {
          setState({ status: "error", message: response.error });
          return;
        }
        if (response?.data) {
          setState({ status: "ok", data: response.data });
        }
      }
    );
  }, [listing?.url, listing?.price]);

  return (
    <div className="nestiq-root">
      <div className="nestiq-header">
        <div className="nestiq-title">NestIQ</div>
        <button
          type="button"
          className="nestiq-close"
          onClick={onClose}
          aria-label="Close"
        >
          ×
        </button>
      </div>
      <div className="nestiq-body">
        {state.status === "idle" && (
          <div className="nestiq-loading">
            Detecting listing on this page… if this message stays, the page
            structure has drifted and the adapter needs an update. Open
            DevTools console and look for <code>[NestIQ]</code> logs.
          </div>
        )}
        {state.status === "loading" && (
          <div className="nestiq-loading">Analyzing listing…</div>
        )}
        {state.status === "error" && (
          <div className="nestiq-error">
            Could not reach NestIQ API ({state.message}). Is the dev server
            running on localhost:8787?
          </div>
        )}
        {state.status === "ok" && listing && (
          <Verdict data={state.data} listing={listing} />
        )}
      </div>
    </div>
  );
}

function Verdict({
  data,
  listing,
}: {
  data: PriceCheckResponse;
  listing: ListingData;
}) {
  const label = {
    fair: "Fair Price",
    slightly_high: "Slightly High",
    overpriced: "Overpriced",
    unknown: "Unknown",
  }[data.verdict];

  return (
    <>
      <span className={`nestiq-verdict ${data.verdict}`}>{label}</span>
      <div className="nestiq-price">
        ${data.listedPrice.toLocaleString()}
        {listing.listingType === "rent" ? "/mo" : ""}
      </div>
      <div className="nestiq-explanation">{data.explanation}</div>
      <div className="nestiq-meta">
        Based on {data.sampleSize} comparable listings.
        {data.marketMedian && (
          <> Median: ${data.marketMedian.toLocaleString()}.</>
        )}
      </div>
    </>
  );
}
