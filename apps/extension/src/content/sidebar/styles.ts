export const sidebarStyles = `
  :host {
    all: initial;
  }
  .nestiq-root {
    position: fixed;
    top: 16px;
    right: 16px;
    width: 360px;
    max-height: calc(100vh - 32px);
    background: #ffffff;
    color: #111827;
    border: 1px solid #e5e7eb;
    border-radius: 12px;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.12);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 14px;
    line-height: 1.4;
    z-index: 2147483647;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .nestiq-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    border-bottom: 1px solid #f3f4f6;
    background: #f9fafb;
  }
  .nestiq-title {
    font-weight: 600;
    font-size: 13px;
    letter-spacing: 0.02em;
    color: #374151;
  }
  .nestiq-close {
    background: none;
    border: none;
    cursor: pointer;
    color: #6b7280;
    font-size: 18px;
    line-height: 1;
  }
  .nestiq-body {
    padding: 16px;
    overflow-y: auto;
  }
  .nestiq-verdict {
    display: inline-block;
    padding: 6px 12px;
    border-radius: 999px;
    font-weight: 600;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin-bottom: 12px;
  }
  .nestiq-verdict.fair { background: #dcfce7; color: #166534; }
  .nestiq-verdict.slightly_high { background: #fef3c7; color: #92400e; }
  .nestiq-verdict.overpriced { background: #fee2e2; color: #991b1b; }
  .nestiq-verdict.unknown { background: #e5e7eb; color: #374151; }
  .nestiq-price {
    font-size: 22px;
    font-weight: 700;
    margin: 4px 0;
  }
  .nestiq-explanation {
    color: #4b5563;
    margin-top: 8px;
  }
  .nestiq-meta {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid #f3f4f6;
    color: #6b7280;
    font-size: 12px;
  }
  .nestiq-loading, .nestiq-error {
    color: #6b7280;
    font-style: italic;
  }
  .nestiq-error { color: #991b1b; }
`;
