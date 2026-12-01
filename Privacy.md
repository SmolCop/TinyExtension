# Privacy Policy for Tiny Extension

**Last Updated:** December 1, 2026

Tiny Extension is a local-only browser extension for **Chromium-based browsers** (Chrome, Brave, Vivaldi, Edge) and **Mozilla Firefox** that forwards tabletop RPG dice rolls from 5etools to Owlbear Rodeo (Owl20).

## Data Collection & Transmission
Tiny Extension does **not** collect, store, sell, or transmit any personal information, browsing history, or user data outside of your browser. There are no external servers, no analytics, no telemetry, and no third-party APIs. All roll forwarding happens strictly locally between your open browser tabs.

## Local Storage
The extension uses your browser's built-in local storage API (`chrome.storage` / `browser.storage`) strictly to save your preferences (such as Hide Monster Name and Hide Action Names toggles) on your own device. This data never leaves your browser and is removed if you uninstall the extension.

## Permissions Used
* **Host Permissions (`5e.tools`, `owlbear.rodeo`):** Required to detect dice roll clicks on 5etools and dispatch them to the Owl20 panel in Owlbear Rodeo.
* **`scripting` & `tabs`:** Used locally to locate active 5etools and Owlbear Rodeo tabs, route roll events between them, and display connection status in the extension popup.
* **`storage`:** Used to remember your local toggle settings between browser sessions.

## Store Policy Compliance
* **Chrome Web Store:** Tiny Extension adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.
* **Mozilla Add-ons (AMO):** Tiny Extension complies with Mozilla Add-on Policies regarding user privacy and zero external data transmission.

## Contact
If you have any questions about this privacy policy, please open an issue on this GitHub repository.
