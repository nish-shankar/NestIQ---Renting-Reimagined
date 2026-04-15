import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  name: "NestIQ",
  version: "0.0.1",
  description:
    "Property intelligence sidebar for Zillow, Apartments.com, and Redfin.",
  action: {
    default_title: "NestIQ",
  },
  background: {
    service_worker: "src/background.ts",
    type: "module",
  },
  content_scripts: [
    {
      matches: [
        "https://www.zillow.com/*",
        "https://www.apartments.com/*",
        "https://www.redfin.com/*",
      ],
      js: ["src/content/index.ts"],
      run_at: "document_idle",
    },
  ],
  host_permissions: [
    "https://www.zillow.com/*",
    "https://www.apartments.com/*",
    "https://www.redfin.com/*",
  ],
  permissions: ["storage"],
});
