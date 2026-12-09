// [Tiny Extension] popup.js - Extension popup controller
const DEBUG = false;

function log(...args) {
  if (DEBUG) console.log('[Tiny Extension]', ...args);
}

log('Popup loaded.');

const statusContainer = document.getElementById('status-container');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const targetRoomRow = document.getElementById('target-room-row');
const selectTargetRoom = document.getElementById('select-target-room');
const toggleBridge = document.getElementById('toggle-bridge');
const toggleShowCreature = document.getElementById('toggle-show-creature');
const toggleShowAction = document.getElementById('toggle-show-action');
const btnExpandAction = document.getElementById('btn-expand-action');
const subrowShowAction = document.getElementById('subrow-show-action');
const toggleSendDescriptions = document.getElementById('toggle-send-descriptions');
const toggleAutoRollDamage = document.getElementById('toggle-auto-roll-damage');

const inputSourceUrl = document.getElementById('input-source-url');
const btnConnectSource = document.getElementById('btn-connect-source');
const btnEndSession = document.getElementById('btn-end-session');
const connectStatus = document.getElementById('connect-status');
const connectedList = document.getElementById('connected-list');

function setActionSubrowExpanded(expanded) {
  if (subrowShowAction) {
    subrowShowAction.classList.toggle('collapsed', !expanded);
  }
  if (btnExpandAction) {
    btnExpandAction.textContent = expanded ? '▾' : '▸';
    btnExpandAction.setAttribute('aria-expanded', String(Boolean(expanded)));
  }
}

// Load persisted UI toggles (creature & action names hidden by default; no URLs persisted)
chrome.storage.local.get({
  bridgeEnabled: true,
  showCreatureName: false,
  showActionName: false,
  sendDescriptions: true,
  autoRollDamage: true
}, (settings) => {
  const showCreature = Boolean(settings.showCreatureName);
  if (toggleBridge) toggleBridge.checked = Boolean(settings.bridgeEnabled);
  if (toggleShowCreature) toggleShowCreature.checked = showCreature;
  if (toggleShowAction) toggleShowAction.checked = Boolean(settings.showActionName);
  if (toggleSendDescriptions) toggleSendDescriptions.checked = Boolean(settings.sendDescriptions);
  if (toggleAutoRollDamage) toggleAutoRollDamage.checked = Boolean(settings.autoRollDamage);
  setActionSubrowExpanded(showCreature);
  log('Loaded settings into popup:', settings);
});

// Manual chevron toggle (clickable at all times)
if (btnExpandAction && subrowShowAction) {
  btnExpandAction.addEventListener('click', () => {
    const currentlyCollapsed = subrowShowAction.classList.contains('collapsed');
    setActionSubrowExpanded(currentlyCollapsed);
  });
}

// Save settings on changes
if (toggleBridge) {
  toggleBridge.addEventListener('change', () => {
    chrome.storage.local.set({ bridgeEnabled: toggleBridge.checked }, () => {
      log('Updated bridgeEnabled:', toggleBridge.checked);
    });
  });
}

if (toggleShowCreature) {
  toggleShowCreature.addEventListener('change', () => {
    const showCreature = toggleShowCreature.checked;
    setActionSubrowExpanded(showCreature);
    chrome.storage.local.set({ showCreatureName: showCreature }, () => {
      log('Updated showCreatureName:', showCreature);
    });
  });
}

if (toggleShowAction) {
  toggleShowAction.addEventListener('change', () => {
    chrome.storage.local.set({ showActionName: toggleShowAction.checked }, () => {
      log('Updated showActionName:', toggleShowAction.checked);
    });
  });
}

if (toggleSendDescriptions) {
  toggleSendDescriptions.addEventListener('change', () => {
    chrome.storage.local.set({ sendDescriptions: toggleSendDescriptions.checked }, () => {
      log('Updated sendDescriptions:', toggleSendDescriptions.checked);
    });
  });
}

if (toggleAutoRollDamage) {
  toggleAutoRollDamage.addEventListener('change', () => {
    chrome.storage.local.set({ autoRollDamage: toggleAutoRollDamage.checked }, () => {
      log('Updated autoRollDamage:', toggleAutoRollDamage.checked);
    });
  });
}

// Active Table selector (visible when 2+ OBR tabs are open)
function renderTargetRoomSelector(tabs, targetObrTabId) {
  if (!targetRoomRow || !selectTargetRoom) return;
  if (!Array.isArray(tabs) || tabs.length < 2) {
    targetRoomRow.classList.add('collapsed');
    selectTargetRoom.innerHTML = '';
    return;
  }

  selectTargetRoom.innerHTML = '';
  tabs.forEach((tab) => {
    const opt = document.createElement('option');
    opt.value = String(tab.id);
    const roomName = tab.roomName || 'Owlbear Room';
    opt.textContent = tab.isGm ? roomName : `${roomName} (Player)`;
    if (tab.id === targetObrTabId) {
      opt.selected = true;
    }
    selectTargetRoom.appendChild(opt);
  });
  targetRoomRow.classList.remove('collapsed');
}

if (selectTargetRoom) {
  selectTargetRoom.addEventListener('change', () => {
    const tabId = Number(selectTargetRoom.value);
    if (!tabId) return;
    chrome.runtime.sendMessage({ action: 'SET_TARGET_OBR_TAB', tabId: tabId }, () => {
      checkConnection();
    });
  });
}

function renderSessionOriginsList(sessionOrigins) {
  if (btnEndSession) {
    btnEndSession.classList.toggle('collapsed', !Array.isArray(sessionOrigins) || sessionOrigins.length < 2);
  }
  if (!connectedList) return;
  connectedList.innerHTML = '';
  if (!Array.isArray(sessionOrigins) || sessionOrigins.length === 0) return;

  sessionOrigins.forEach((item) => {
    const li = document.createElement('li');
    li.className = 'connected-item';

    const info = document.createElement('div');
    info.className = 'connected-item-info';

    const dot = document.createElement('span');
    dot.className = item.compatible ? 'dot connected' : 'dot warning';
    dot.title = item.compatible ? 'Compatible roller detected' : 'No compatible roller found on page';

    const label = document.createElement('span');
    label.className = 'connected-item-title';
    label.textContent = item.label || item.origin || item.pattern;
    label.title = item.pattern || item.origin || '';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'disconnect-btn';
    btn.textContent = 'Disconnect';
    btn.addEventListener('click', () => disconnectSessionOrigin(item.pattern || item.origin));

    info.appendChild(dot);
    info.appendChild(label);
    li.appendChild(info);
    li.appendChild(btn);
    connectedList.appendChild(li);
  });
}

let lastHasObrTab = false;
let lastIsGm = false;

function applyGmBadgeState(hasObrTab, isGm, hasCompatibleSource) {
  lastHasObrTab = Boolean(hasObrTab);
  lastIsGm = Boolean(isGm);

  if (lastHasObrTab && lastIsGm) {
    if (hasCompatibleSource) {
      if (statusContainer) statusContainer.className = 'status-badge status-gm-active';
      if (statusDot) statusDot.className = 'dot connected';
    } else {
      if (statusContainer) statusContainer.className = 'status-badge status-gm-idle';
      if (statusDot) statusDot.className = 'dot warning';
    }
    if (statusText) statusText.textContent = 'GM only';
  } else if (lastHasObrTab) {
    if (statusContainer) statusContainer.className = 'status-badge status-player';
    if (statusDot) statusDot.className = 'dot warning';
    if (statusText) statusText.textContent = 'Player Mode';
  } else {
    if (statusContainer) statusContainer.className = 'status-badge status-disconnected';
    if (statusDot) statusDot.className = 'dot disconnected';
    if (statusText) statusText.textContent = 'No Owlbear Tab';
  }
}

// Check Owlbear Rodeo GM status & active session origins
function checkConnection() {
  chrome.runtime.sendMessage({ action: 'CHECK_OBR_TAB' }, (response) => {
    if (chrome.runtime.lastError) {
      lastHasObrTab = false;
      lastIsGm = false;
      if (statusContainer) statusContainer.className = 'status-badge status-disconnected';
      if (statusDot) statusDot.className = 'dot disconnected';
      if (statusText) statusText.textContent = 'Inactive';
      renderTargetRoomSelector([], null);
      renderSessionOriginsList([]);
      return;
    }

    const hasObrTab = Boolean(response && response.hasObrTab);
    const isGm = Boolean(response && response.isGm);
    const hasCompatibleSource = Boolean(response && response.hasCompatibleSource);

    applyGmBadgeState(hasObrTab, isGm, hasCompatibleSource);
    renderTargetRoomSelector(response ? response.tabs : [], response ? response.targetObrTabId : null);
    renderSessionOriginsList(response ? response.sessionOrigins : []);
  });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'session' || !changes.sessionOrigins) return;
  const nextOrigins = Array.isArray(changes.sessionOrigins.newValue)
    ? changes.sessionOrigins.newValue
    : [];
  const hasCompatibleSource = nextOrigins.some(
    (item) => item && typeof item === 'object' && item.compatible === true
  );
  applyGmBadgeState(lastHasObrTab, lastIsGm, hasCompatibleSource);
  renderSessionOriginsList(nextOrigins);
});

chrome.runtime.onMessage.addListener((message) => {
  if (!message || message.type !== 'TINY_EXT_STATUS_UPDATE') return;
  const nextOrigins = Array.isArray(message.sessionOrigins) ? message.sessionOrigins : [];
  applyGmBadgeState(lastHasObrTab, lastIsGm, Boolean(message.hasCompatibleSource));
  renderSessionOriginsList(nextOrigins);
});

// Session-only Paste-to-Connect (chrome.storage.session)
function setConnectStatus(msg) {
  if (!connectStatus) return;
  if (!msg) {
    connectStatus.textContent = '';
    connectStatus.classList.add('collapsed');
  } else {
    connectStatus.textContent = msg;
    connectStatus.classList.remove('collapsed');
  }
}

function parseUserUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.host) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

function connectSourceUrl() {
  setConnectStatus('');
  const parsed = parseUserUrl(inputSourceUrl ? inputSourceUrl.value : '');
  if (!parsed) {
    setConnectStatus('Enter a valid http:// or https:// web address.');
    return;
  }

  const originPattern = `${parsed.origin}/*`;
  chrome.permissions.request({ origins: [originPattern] }, (granted) => {
    if (chrome.runtime.lastError || !granted) {
      setConnectStatus('Permission denied for this address.');
      return;
    }

    chrome.tabs.query({ url: originPattern }, (tabs) => {
      if (chrome.runtime.lastError || !tabs || tabs.length === 0) {
        setConnectStatus('No open tab found for this address. Please open the page first.');
        return;
      }

      chrome.runtime.sendMessage({
        action: 'CONNECT_SOURCE_ORIGIN',
        originPattern: originPattern
      }, (res) => {
        if (chrome.runtime.lastError || !res || !res.success) {
          const err = (res && res.error) ? res.error : (chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Failed to connect.');
          setConnectStatus(err);
          checkConnection();
          return;
        }
        if (inputSourceUrl) inputSourceUrl.value = '';
        setTimeout(checkConnection, 60);
      });
    });
  });
}

function disconnectSessionOrigin(originPattern) {
  setConnectStatus('');
  chrome.runtime.sendMessage({ action: 'DISCONNECT_SOURCE_ORIGIN', originPattern: originPattern }, () => {
    checkConnection();
  });
}

function endAllSessions() {
  setConnectStatus('');
  chrome.runtime.sendMessage({ action: 'END_ALL_SESSIONS' }, () => {
    checkConnection();
  });
}

if (btnConnectSource) {
  btnConnectSource.addEventListener('click', connectSourceUrl);
}

if (btnEndSession) {
  btnEndSession.addEventListener('click', endAllSessions);
}

if (inputSourceUrl) {
  inputSourceUrl.addEventListener('keydown', (evt) => {
    if (evt.key === 'Enter') {
      evt.preventDefault();
      connectSourceUrl();
    }
  });
}

checkConnection();
