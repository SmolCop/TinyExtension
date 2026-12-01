# Privacy Policy for Tiny Extension

**Last Updated:** December 1, 2026

Tiny Extension is a local-only browser utility that forwards tabletop RPG dice rolls from 5etools to Owlbear Rodeo (Owl20).

## Data Collection
Tiny Extension does **not** collect, store, sell, or transmit any personal information, browsing history, or user data. There are no external servers, no analytics, no tracking, and no third-party APIs.

## Local Storage
The extension uses your browser's local storage (`chrome.storage`) strictly to save your extension preferences (such as Hide Monster Name and Hide Action Names toggles) on your own device. This data never leaves your browser and is deleted if you uninstall the extension.

## Permissions Used
* **Host Permissions (`5e.tools`, `owlbear.rodeo`):** Required to read dice roll clicks on 5etools and forward them to the Owl20 panel in Owlbear Rodeo.
* **`scripting` & `tabs`:** Used locally to locate active 5etools and Owlbear Rodeo tabs and route roll events between them.
* **`storage`:** Used to remember your local toggle settings between sessions.

## Compliance
Tiny Extension adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Contact
If you have any questions about this privacy policy, please open an issue on this GitHub repository.
