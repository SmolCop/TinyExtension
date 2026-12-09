# Tiny Extension (v1.8.0)

## What It Does
Think of **Tiny Extension** like a tiny invisible messenger running between a **locally hosted HTML dice tool or user-configured web page** and your **Owlbear Rodeo** tab. Nothing runs automatically on any source tab and no URLs are ever saved to disk—you paste any `http://` or `https://` page address into the popup and click **Connect** for the current browser session. Whenever you click a dice roll on that connected page, the messenger grabs the result and drops it straight into Owlbear Rodeo's Owl20 dice log for your players.

**Supported Browsers:** Chrome, Vivaldi, Brave, Edge, and Firefox (121+).

---

## How the Pieces Work Together
There are 4 main helpers working behind the scenes:

1. **The Watcher (`content-roller.js` & `statblock-reader.js`)**  
   Injected only into pages whose origin you connect for the current browser session. Reads standard TTRPG dice notation (`1d20 + 5`, `2d6 + 3`, etc.) when you click an attack, save, skill, ability check, recharge, or damage roll—handling Advantage/Disadvantage, Natural 20 crits, damage types, and statblock/spell descriptions.
2. **The Messenger (`background.js`)**  
   Lives in your browser's background. As soon as the Watcher hands it a roll, the Messenger checks your switchboard settings (like hiding creature or action names) and carries the roll across to your selected Owlbear Rodeo table. Connected origins live in `chrome.storage.session` only—so they survive normal page refreshes (`F5`) during your active browser session, are never saved to disk, and are cleared automatically when you click **Disconnect** (or **End Session**) or close the browser.
3. **The Translator (`content-obr.js`)**  
   Runs on your Owlbear Rodeo tab and enforces a strict **GM-only** gate. When the Messenger arrives with a roll, the Translator formats it into a native Owl20 card and posts it to chat. When you are the GM and no source is connected, it displays a persistent top-center **`DM roller not connected`** banner reminding you to connect a source and refresh Owlbear Rodeo and your statblock page (completely hidden for players).
4. **The Switchboard (`popup.html` & `popup.js`)**  
   The menu you open by clicking the d20 icon in your browser's toolbar. It shows your **`GM only`** status badge, lets you pick an **Active Table** when multiple Owlbear rooms are open, lets you paste an `http://` or `https://` address to **Connect** (or **Disconnect**), and lets you toggle visibility and rolling options anytime.

---

## What the `GM only` Badge, Banner & Switches Do
- **`GM only` (Orange):** You are verified as the GM in Owlbear Rodeo, and no compatible source page is connected yet for this session.
- **`GM only` (Green):** You are verified as the GM in Owlbear Rodeo and at least one session-connected source is actively reading compatible roll/statblock elements and ready to forward rolls.
- **`DM roller not connected` Banner:** Shown only to confirmed GMs at the top-center of Owlbear Rodeo whenever `sessionOrigins` is empty—reminding you to connect a source in Tiny Extension and perform a regular refresh on Owlbear Rodeo and your statblock page. It disappears immediately when you connect a source (or can be closed for the current page view with `×`), and never renders for players.
- **Bridge Enabled:** Turns the whole messenger ON or OFF (pause it when you want to roll secretly just for yourself).
- **Show Creature Name:** Off = hides the creature's name and shows **"DM"** instead; click the **`▸` arrow** next to it to reveal **Show Action Name** (Off = masks custom weapon/ability names as **"Attack"**, **"Damage"**, **"Recharge"**, or **"Roll"** while keeping standard saves, skill checks, and Initiative visible).
- **Send Descriptions:** Includes the action or spell effect text inside a neat clickable dropdown (and lets you send condition rules with **Send to Owl20**); when Off, descriptions show a redacted blackout block.
- **Auto-Roll Damage:** Clicking a To-Hit roll automatically triggers the action's damage dice too (doubling the dice on a Natural 20!) and packs them into one clean card.
- **Source Page (Current Session):** Paste any open `http://` or `https://` web address and click **Connect**. Connected origins survive normal page refreshes (`F5`) during the current browser session until you click **Disconnect** / **End Session** or close the browser. Disconnecting stops rolls immediately without needing a refresh.

---

## How to Install It

### Chromium (Chrome / Vivaldi / Brave / Edge)
1. Open **`chrome://extensions`** (or **`vivaldi://extensions`**, **`edge://extensions`**, **`brave://extensions`**) in your address bar.
2. Turn ON **Developer mode**.
3. Click **Load unpacked**.
4. Select the extracted extension folder—and you're ready to roll!

### Firefox (121+)
- **Signed Release:** Drag and drop the signed `.xpi` file from **GitHub Releases** directly onto a Firefox window and click **Add**.
- **Temporary Local Load:** Open **`about:debugging`** → **This Firefox** → **Load Temporary Add-on** → select **`manifest.json`** from the extension folder.
