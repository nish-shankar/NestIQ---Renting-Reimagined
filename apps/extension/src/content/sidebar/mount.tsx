import { createRoot, type Root } from "react-dom/client";
import type { ListingData } from "@nestiq/shared-types";
import { Sidebar } from "./Sidebar";
import { sidebarStyles } from "./styles";

const HOST_ID = "nestiq-sidebar-host";

let root: Root | null = null;
let hostEl: HTMLElement | null = null;

export function mountSidebar(listing: ListingData | null) {
  if (!hostEl) {
    hostEl = document.createElement("div");
    hostEl.id = HOST_ID;
    document.documentElement.appendChild(hostEl);

    const shadow = hostEl.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = sidebarStyles;
    shadow.appendChild(style);

    const mountPoint = document.createElement("div");
    shadow.appendChild(mountPoint);
    root = createRoot(mountPoint);
  }

  root!.render(<Sidebar listing={listing} onClose={unmountSidebar} />);
}

export function unmountSidebar() {
  if (root) {
    root.unmount();
    root = null;
  }
  if (hostEl) {
    hostEl.remove();
    hostEl = null;
  }
}
