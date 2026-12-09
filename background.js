// [Tiny Extension] background.js - Service Worker / Background Script
const DEBUG = false;

function log(...args) {
  if (DEBUG) console.log('[Tiny Extension]', ...args);
}

log('Service worker initialized.');

let memoryTargetObrTabId = null;

function isOwlbearUrl(url) {
  if (!url) return false;
  return /^https:\/\/([^/]+\.)?owlbear\.rodeo(\/|$)/i.test(url);
}

function getTargetObrTabId(callback) {
  if (chrome.storage && chrome.storage.session) {
    chrome.storage.session.get({ targetObrTabId: null }, (res) => {
      if (chrome.runtime.lastError) {
        callback(memoryTargetObrTabId);
        return;
      }
      callback(res && res.targetObrTabId ? res.targetObrTabId : null);
    });
    return;
  }
  callback(memoryTargetObrTabId);
}

function setTargetObrTabId(tabId, callback) {
  memoryTargetObrTabId = tabId || null;
  if (chrome.storage && chrome.storage.session) {
    chrome.storage.session.set({ targetObrTabId: memoryTargetObrTabId }, () => {
      if (callback) callback();
    });
    return;
  }
  if (callback) callback();
}

function selectBestObrTab(tabSummaries) {
  if (!tabSummaries || tabSummaries.length === 0) return null;
  const sorted = tabSummaries.slice().sort((a, b) => {
    const gmDiff = (b.isGm ? 1 : 0) - (a.isGm ? 1 : 0);
    if (gmDiff !== 0) return gmDiff;
    const aIsRoom = (a.url || '').includes('/room/') ? 1 : 0;
    const bIsRoom = (b.url || '').includes('/room/') ? 1 : 0;
    if (bIsRoom !== aIsRoom) return bIsRoom - aIsRoom;
    return (b.lastAccessed || 0) - (a.lastAccessed || 0);
  });
  return sorted[0];
}

function resolveObrTabsAndTarget(callback) {
  queryOwlbearTabs((rawTabs) => {
    if (!rawTabs || rawTabs.length === 0) {
      setTargetObrTabId(null, () => {
        callback({ tabs: [], targetObrTabId: null, targetTab: null });
      });
      return;
    }

    let completed = 0;
    const summaries = new Array(rawTabs.length);

    rawTabs.forEach((tab, idx) => {
      pingObrTab(tab, (res) => {
        summaries[idx] = {
          id: tab.id,
          title: tab.title || tab.url || `Room ${tab.id}`,
          url: tab.url || '',
          lastAccessed: tab.lastAccessed || 0,
          isGm: Boolean(res && res.isGm === true)
        };
        completed++;

        if (completed === rawTabs.length) {
          getTargetObrTabId((savedId) => {
            let targetTab = savedId ? summaries.find((t) => t.id === savedId) : null;
            if (!targetTab) {
              targetTab = selectBestObrTab(summaries);
              setTargetObrTabId(targetTab ? targetTab.id : null, () => {
                callback({
                  tabs: summaries,
                  targetObrTabId: targetTab ? targetTab.id : null,
                  targetTab: targetTab
                });
              });
            } else {
              callback({
                tabs: summaries,
                targetObrTabId: targetTab.id,
                targetTab: targetTab
              });
            }
          });
        }
      });
    });
  });
}

let cachedGrayscaleImageData = null;

async function getGrayscaleImageData() {
  if (cachedGrayscaleImageData) return cachedGrayscaleImageData;
  try {
    const url = chrome.runtime.getURL('icons/icon48.png');
    const resp = await fetch(url);
    const blob = await resp.blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(48, 48);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, 48, 48);
    const imgData = ctx.getImageData(0, 0, 48, 48);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = lum;
      d[i + 1] = lum;
      d[i + 2] = lum;
      d[i + 3] = Math.round(d[i + 3] * 0.55);
    }
    cachedGrayscaleImageData = imgData;
    return imgData;
  } catch (err) {
    log('Could not build grayscale icon:', err);
    return null;
  }
}

async function setToolbarState(isActive, titleText) {
  if (!chrome.action) return;
  if (chrome.action.setBadgeText) {
    chrome.action.setBadgeText({ text: '' });
  }
  if (chrome.action.setTitle) {
    chrome.action.setTitle({ title: titleText });
  }
  if (!chrome.action.setIcon) return;

  if (isActive) {
    chrome.action.setIcon({
      path: {
        16: 'icons/icon16.png',
        48: 'icons/icon48.png',
        128: 'icons/icon128.png'
      }
    });
  } else {
    const grayImageData = await getGrayscaleImageData();
    if (grayImageData) {
      chrome.action.setIcon({ imageData: { 48: grayImageData } });
    }
  }
}

function updateIconFromState(bridgeEnabled, targetTab, tabs) {
  if (!bridgeEnabled) {
    setToolbarState(false, 'Tiny Extension — Paused');
    return;
  }
  if (!tabs || tabs.length === 0) {
    setToolbarState(false, 'Tiny Extension — No Owlbear Tab');
    return;
  }
  const isGm = targetTab ? Boolean(targetTab.isGm) : tabs.some((t) => t.isGm);
  if (isGm) {
    setToolbarState(true, 'Tiny Extension — Ready (GM)');
  } else {
    setToolbarState(false, 'Tiny Extension — Player Mode (GM Only)');
  }
}

function updateIconState() {
  chrome.storage.local.get({ bridgeEnabled: true }, (settings) => {
    if (!settings.bridgeEnabled) {
      setToolbarState(false, 'Tiny Extension — Paused');
      return;
    }
    resolveObrTabsAndTarget(({ tabs, targetTab }) => {
      updateIconFromState(true, targetTab, tabs);
      if (targetTab && targetTab.isGm) {
        getSessionOrigins((sessionOrigins) => {
          notifyObrRollerStatus(sessionOrigins.length > 0, 'DM roller not connected', targetTab.id);
        });
      }
    });
  });
}

// Session-only source origins stored in chrome.storage.session:
// [{ origin: "https://example.com", pattern: "https://example.com/*", label: "example.com", compatible: boolean }]
let memorySessionOrigins = [];

function parseOriginInfo(rawUrl) {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.host) return null;
    return {
      origin: parsed.origin,
      pattern: `${parsed.origin}/*`,
      label: parsed.host
    };
  } catch (e) {
    return null;
  }
}

function getSessionOrigins(callback) {
  if (chrome.storage && chrome.storage.session) {
    chrome.storage.session.get({ sessionOrigins: [] }, (res) => {
      if (chrome.runtime.lastError) {
        callback(memorySessionOrigins.slice());
        return;
      }
      callback(Array.isArray(res.sessionOrigins) ? res.sessionOrigins : []);
    });
    return;
  }
  callback(memorySessionOrigins.slice());
}

function setSessionOrigins(sessionOrigins, callback) {
  memorySessionOrigins = Array.isArray(sessionOrigins) ? sessionOrigins.slice() : [];
  if (chrome.storage && chrome.storage.session) {
    chrome.storage.session.set({ sessionOrigins: memorySessionOrigins }, () => {
      if (callback) callback();
    });
    return;
  }
  if (callback) callback();
}

function broadcastSessionStatus(sessionOrigins) {
  const hasCompatibleSource = (sessionOrigins || []).some((item) => Boolean(item && item.compatible));
  try {
    chrome.runtime.sendMessage({
      type: 'TINY_EXT_STATUS_UPDATE',
      sessionOrigins: sessionOrigins || [],
      hasCompatibleSource: hasCompatibleSource
    }, () => {
      void chrome.runtime.lastError;
    });
  } catch (e) {}
}

function notifyObrRollerStatus(connected, text, specificTabId) {
  const payload = {
    type: 'TINY_EXT_ROLLER_STATUS',
    connected: Boolean(connected),
    isGm: true,
    text: text || (connected ? '' : 'DM roller not connected'),
    detail: connected ? '' : 'Connect a source in Tiny Extension, then refresh Owlbear Rodeo and your statblock page.'
  };

  if (specificTabId) {
    chrome.tabs.sendMessage(specificTabId, payload, () => {
      void chrome.runtime.lastError;
    });
    return;
  }

  resolveObrTabsAndTarget(({ tabs }) => {
    (tabs || []).forEach((tab) => {
      if (!tab || !tab.isGm) return;
      chrome.tabs.sendMessage(tab.id, payload, () => {
        void chrome.runtime.lastError;
      });
    });
  });
}

function sendDisconnectToOriginTabs(patterns) {
  const list = Array.isArray(patterns) ? patterns : [patterns];
  list.forEach((pattern) => {
    if (!pattern) return;
    chrome.tabs.query({ url: pattern }, (tabs) => {
      (tabs || []).forEach((t) => {
        chrome.tabs.sendMessage(t.id, { type: 'TINY_EXT_DISCONNECT' }, () => {
          void chrome.runtime.lastError;
        });
      });
    });
  });
}

function injectRollerIntoTab(tabId, callback) {
  chrome.scripting.executeScript({
    target: { tabId: tabId },
    files: ['statblock-reader.js', 'content-roller.js']
  }, () => {
    if (chrome.runtime.lastError) {
      if (callback) callback(false, chrome.runtime.lastError.message);
      return;
    }
    if (callback) callback(true);
  });
}

function cleanupLeftoverPermissions() {
  if (!chrome.permissions || !chrome.permissions.getAll || !chrome.permissions.remove) return;
  chrome.permissions.getAll((perms) => {
    const origins = (perms && Array.isArray(perms.origins)) ? perms.origins : [];
    const nonObrOrigins = origins.filter((o) => !/^https:\/\/(\*\.)?owlbear\.rodeo\//i.test(o));
    if (nonObrOrigins.length > 0) {
      chrome.permissions.remove({ origins: nonObrOrigins }, () => {
        void chrome.runtime.lastError;
      });
    }
  });
}

function isStandardRoll(title) {
  const clean = String(title || '').trim();
  if (!clean) return false;

  const ABILITY_PATTERN = '(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma|Str|Dex|Con|Int|Wis|Cha)';
  const SKILL_PATTERN = '(?:Acrobatics|Animal Handling|Arcana|Athletics|Deception|History|Insight|Intimidation|Investigation|Medicine|Nature|Perception|Performance|Persuasion|Religion|Sleight of Hand|Stealth|Survival)';

  const initiativeRe = /^Initiative$/i;
  const saveRe = new RegExp(`^${ABILITY_PATTERN}\\s+(?:Save|Saving Throw)$`, 'i');
  const abilityCheckRe = new RegExp(`^${ABILITY_PATTERN}(?:\\s+Check)?$`, 'i');
  const skillRe = new RegExp(`^${SKILL_PATTERN}(?:\\s+Check)?$`, 'i');

  return initiativeRe.test(clean) ||
    saveRe.test(clean) ||
    abilityCheckRe.test(clean) ||
    skillRe.test(clean);
}

/**
 * Determine a clean generic label for a roll when showActionName is false:
 * - Recharge rolls -> "Recharge"
 * - Damage rolls -> "Damage"
 * - Saving throws -> "Saving Throw"
 * - Ability / Skill checks -> "Check"
 * - Attack / To-Hit rolls -> "Attack"
 * - Anything else -> "Roll"
 */
function getGenericActionName(roll) {
  if (!roll) return 'Roll';

  const title = (roll.title || roll.rawTitle || '').trim();

  // 0. Recharge rolls
  if (roll.isRecharge || /\brecharge\b/i.test(title)) {
    return 'Recharge';
  }

  // 1. Damage rolls
  if (roll.isDamage) {
    return 'Damage';
  }

  const formula = (roll.formula || '').trim();
  const isD20 = formula.includes('d20') || (/^\s*d20/i).test(formula);

  // 2. Saving throws
  if (/\b(saving throw|save|saves)\b/i.test(title) || /\b(str|dex|con|int|wis|cha)\s+save/i.test(title)) {
    return 'Saving Throw';
  }

  // 3. Ability / Skill checks
  const SKILL_REGEX = /\b(athletics|acrobatics|sleight of hand|stealth|arcana|history|investigation|nature|religion|animal handling|insight|medicine|perception|survival|deception|intimidation|performance|persuasion|initiative|check)\b/i;
  const ABILITY_CHECK_REGEX = /\b(strength|dexterity|constitution|intelligence|wisdom|charisma)\b/i;

  if (SKILL_REGEX.test(title) || ABILITY_CHECK_REGEX.test(title)) {
    return 'Check';
  }

  // 4. Attack / To-Hit rolls (d20 rolls that are not checks or saves)
  if (isD20 || /\b(attack|to hit|hit)\b/i.test(title) || Boolean(roll.isAdvantage || roll.isDisadvantage)) {
    return 'Attack';
  }

  // 5. Fallback for any other rolls
  return 'Roll';
}

function extractObrRoomName(tab) {
  if (tab && tab.url) {
    try {
      const parsed = new URL(tab.url);
      const match = parsed.pathname.match(/^\/room\/[^/]+\/([^/]+)/i);
      if (match && match[1]) {
        const decoded = decodeURIComponent(match[1]).trim();
        if (decoded) return decoded;
      }
    } catch (e) {}
  }

  const cleaned = String((tab && tab.title) || '')
    .replace(/\s*[-|]\s*Owlbear Rodeo\s*$/i, '')
    .trim();

  if (!cleaned || /^Owlbear Rodeo$/i.test(cleaned)) {
    return 'Owlbear Room';
  }
  return cleaned;
}

// Listen for messages from popup.js or content-roller.js
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const senderInfo = sender.tab ? `tab ${sender.tab.id} (${sender.tab.url})` : 'popup';
  log(`Background received "${message.action}" from ${senderInfo}:`, message);

  if (message.type === 'SOURCE_STATUS') {
    const originInfo = sender.tab ? parseOriginInfo(sender.tab.url) : null;
    if (originInfo) {
      getSessionOrigins((sessionOrigins) => {
        const entry = sessionOrigins.find((item) => item.pattern === originInfo.pattern);
        if (entry) {
          entry.compatible = Boolean(message.compatible);
          setSessionOrigins(sessionOrigins, () => {
            updateIconState();
            broadcastSessionStatus(sessionOrigins);
            if (entry.compatible) {
              notifyObrRollerStatus(true);
            }
          });
        }
      });
    }
    sendResponse({ received: true });
    return false;
  }

  if (message.action === 'CONNECT_SOURCE_ORIGIN') {
    const originInfo = parseOriginInfo(message.originPattern || message.url);
    if (!originInfo) {
      sendResponse({ success: false, error: 'Missing origin pattern.' });
      return false;
    }

    getSessionOrigins((sessionOrigins) => {
      if (!sessionOrigins.some((item) => item.pattern === originInfo.pattern)) {
        sessionOrigins.push({
          origin: originInfo.origin,
          pattern: originInfo.pattern,
          label: originInfo.label,
          compatible: false
        });
      }

      setSessionOrigins(sessionOrigins, () => {
        notifyObrRollerStatus(true);
        chrome.tabs.query({ url: originInfo.pattern }, (tabs) => {
          const matchingTabs = tabs || [];
          if (matchingTabs.length === 0) {
            updateIconState();
            broadcastSessionStatus(sessionOrigins);
            sendResponse({ success: false, error: 'No open tab found for this address. Please open the page first.' });
            return;
          }

          let completed = 0;
          let injectedCount = 0;
          let lastError = '';

          matchingTabs.forEach((t) => {
            injectRollerIntoTab(t.id, (ok, err) => {
              completed++;
              if (ok) injectedCount++;
              else if (err) lastError = err;

              if (completed === matchingTabs.length) {
                updateIconState();
                broadcastSessionStatus(sessionOrigins);
                sendResponse({
                  success: injectedCount > 0,
                  injectedCount: injectedCount,
                  error: injectedCount === 0 ? (lastError || 'Injection failed.') : undefined
                });
              }
            });
          });
        });
      });
    });
    return true;
  }

  if (message.action === 'DISCONNECT_SOURCE_ORIGIN') {
    const pattern = String(message.originPattern || '').trim();
    if (!pattern) {
      sendResponse({ success: true });
      return false;
    }

    sendDisconnectToOriginTabs(pattern);
    getSessionOrigins((sessionOrigins) => {
      const nextOrigins = sessionOrigins.filter((item) => item.pattern !== pattern);
      setSessionOrigins(nextOrigins, () => {
        const finish = () => {
          updateIconState();
          broadcastSessionStatus(nextOrigins);
          if (nextOrigins.length === 0) {
            notifyObrRollerStatus(false, 'DM roller not connected');
          }
          sendResponse({ success: true });
        };

        if (chrome.permissions && chrome.permissions.remove) {
          chrome.permissions.remove({ origins: [pattern] }, () => {
            void chrome.runtime.lastError;
            finish();
          });
        } else {
          finish();
        }
      });
    });
    return true;
  }

  if (message.action === 'END_ALL_SESSIONS') {
    getSessionOrigins((sessionOrigins) => {
      const patterns = sessionOrigins.map((item) => item.pattern).filter(Boolean);
      sendDisconnectToOriginTabs(patterns);
      setSessionOrigins([], () => {
        const finish = () => {
          updateIconState();
          broadcastSessionStatus([]);
          notifyObrRollerStatus(false, 'DM roller not connected');
          sendResponse({ success: true });
        };

        if (patterns.length > 0 && chrome.permissions && chrome.permissions.remove) {
          chrome.permissions.remove({ origins: patterns }, () => {
            void chrome.runtime.lastError;
            finish();
          });
        } else {
          finish();
        }
      });
    });
    return true;
  }

  if (message.action === 'CHECK_OBR_TAB') {
    chrome.storage.local.get({ bridgeEnabled: true }, (settings) => {
      resolveObrTabsAndTarget(({ tabs, targetObrTabId, targetTab }) => {
        getSessionOrigins((sessionOrigins) => {
          updateIconFromState(Boolean(settings.bridgeEnabled), targetTab, tabs);
          const anyGm = targetTab ? Boolean(targetTab.isGm) : tabs.some((t) => t.isGm);
          const hasCompatibleSource = sessionOrigins.some((item) => Boolean(item && item.compatible));
          sendResponse({
            hasObrTab: tabs.length > 0,
            count: tabs.length,
            isGm: anyGm,
            hasCompatibleSource: hasCompatibleSource,
            sessionOrigins: sessionOrigins,
            targetObrTabId: targetObrTabId,
            tabs: tabs.map((t) => ({
              id: t.id,
              roomName: extractObrRoomName(t),
              isGm: t.isGm
            }))
          });
        });
      });
    });
    return true;
  }

  if (message.action === 'SET_TARGET_OBR_TAB') {
    const nextTabId = Number(message.tabId) || null;
    setTargetObrTabId(nextTabId, () => {
      updateIconState();
      sendResponse({ success: true, targetObrTabId: nextTabId });
    });
    return true;
  }

  if (message.action === 'SEND_ROLL') {
    const rollPayload = message.roll;
    const senderOriginInfo = sender.tab ? parseOriginInfo(sender.tab.url) : null;

    // Verify sender origin is still in active sessionOrigins (blocks rolls immediately on Disconnect)
    getSessionOrigins((sessionOrigins) => {
      const isConnected = senderOriginInfo && sessionOrigins.some((item) => item.pattern === senderOriginInfo.pattern);
      if (!isConnected) {
        log('Ignoring roll from disconnected session origin:', senderOriginInfo ? senderOriginInfo.pattern : 'unknown');
        sendResponse({ success: false, disconnected: true });
        return;
      }

      // Check settings before forwarding: Pause/Enable, Show Creature Name, Show Action Name, Send Descriptions
      chrome.storage.local.get({
        bridgeEnabled: true,
        showCreatureName: false,
        showActionName: false,
        sendDescriptions: true
      }, (settings) => {
        if (!settings.bridgeEnabled) {
          log('Bridge is paused via user toggle. Skipping roll forward.');
          sendResponse({ success: false, paused: true });
          return;
        }

        if (!settings.sendDescriptions) {
          if (rollPayload.isCondition) {
            log('Send descriptions is OFF. Skipping condition explanation.');
            sendResponse({ success: false, disabled: true });
            return;
          }
          rollPayload.sendDescriptions = false;
          rollPayload.description = '[REDACTED]';
          delete rollPayload.attackSource;
          delete rollPayload.range;
          delete rollPayload.saveAbility;
        }

        if (!settings.showCreatureName) {
          log('Show creature name is OFF. Replacing name with "DM".');
          rollPayload.character = 'DM';
        }

        if (!settings.showActionName && !rollPayload.isCondition && !isStandardRoll(rollPayload.title)) {
          const genericTitle = getGenericActionName(rollPayload);
          log(`Masking action name "${rollPayload.title}" -> "${genericTitle}".`);
          rollPayload.title = genericTitle;
          delete rollPayload.attackSource;
          delete rollPayload.range;
        }

        log('Processing roll to forward:', rollPayload);

        resolveObrTabsAndTarget(({ tabs, targetTab }) => {
          if (!tabs || tabs.length === 0 || !targetTab) {
            log('No Owlbear Rodeo tab found.');
            sendResponse({
              success: false,
              error: 'No active Owlbear Rodeo tab found. Please make sure an Owlbear Rodeo room (https://www.owlbear.rodeo/) is open.'
            });
            return;
          }

          log(`Forwarding roll to single target Owlbear Rodeo tab ${targetTab.id}...`);
          sendRollToTab(targetTab, rollPayload, (ok, err) => {
            sendResponse({
              success: ok,
              successCount: ok ? 1 : 0,
              targetTabId: targetTab.id,
              errors: err ? [err] : undefined
            });
          });
        });
      });
    });
    return true;
  }

  return false;
});

/**
 * Sends roll message to a single target tab, with automatic content script injection fallback
 * if the content script was not yet loaded (e.g. after extension reload without page refresh)
 */
function sendRollToTab(tab, rollPayload, callback) {
  chrome.tabs.sendMessage(tab.id, {
    action: 'DISPATCH_ROLL',
    roll: rollPayload
  }, (response) => {
    if (chrome.runtime.lastError) {
      const errMsg = chrome.runtime.lastError.message || '';
      log(`Initial dispatch to tab ${tab.id} (${tab.url}) failed: ${errMsg}`);

      if (errMsg.includes('Receiving end does not exist') || errMsg.includes('Could not establish connection')) {
        log(`content-obr.js missing on tab ${tab.id}. Auto-injecting content script via chrome.scripting...`);
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['content-obr.js']
        }, () => {
          if (chrome.runtime.lastError) {
            const injectErr = chrome.runtime.lastError.message;
            console.error(`[Tiny Extension] Dynamic injection into tab ${tab.id} failed:`, injectErr);
            callback(false, `Tab ${tab.id}: ${injectErr}. Please refresh the Owlbear Rodeo room.`);
            return;
          }

          log(`Successfully injected content-obr.js into tab ${tab.id}. Retrying roll dispatch...`);
          setTimeout(() => {
            chrome.tabs.sendMessage(tab.id, {
              action: 'DISPATCH_ROLL',
              roll: rollPayload
            }, (retryResponse) => {
              if (chrome.runtime.lastError) {
                const retryErr = chrome.runtime.lastError.message;
                console.error(`[Tiny Extension] Retry dispatch to tab ${tab.id} failed:`, retryErr);
                callback(false, `Tab ${tab.id}: ${retryErr}. Please refresh the Owlbear Rodeo room.`);
              } else {
                log(`Tab ${tab.id} successfully acknowledged roll after auto-injection:`, retryResponse);
                callback(true, null, retryResponse);
              }
            });
          }, 80);
        });
        return;
      }

      callback(false, `Tab ${tab.id}: ${errMsg}`);
      return;
    }

    log(`Tab ${tab.id} acknowledged roll dispatch:`, response);
    callback(true, null, response);
  });
}

function pingObrTab(tab, callback) {
  chrome.tabs.sendMessage(tab.id, { action: 'PING' }, (response) => {
    if (chrome.runtime.lastError) {
      const errMsg = chrome.runtime.lastError.message || '';
      if (errMsg.includes('Receiving end does not exist') || errMsg.includes('Could not establish connection')) {
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['content-obr.js']
        }, () => {
          if (chrome.runtime.lastError) {
            callback(null);
            return;
          }
          setTimeout(() => {
            chrome.tabs.sendMessage(tab.id, { action: 'PING' }, (retryResponse) => {
              callback(chrome.runtime.lastError ? null : retryResponse);
            });
          }, 80);
        });
        return;
      }
      callback(null);
      return;
    }
    callback(response);
  });
}

// Helper to find all open Owlbear Rodeo tabs (prioritizes active room tabs)
function queryOwlbearTabs(callback) {
  chrome.tabs.query({
    url: [
      "https://*.owlbear.rodeo/*",
      "https://owlbear.rodeo/*"
    ]
  }, (tabs) => {
    if (chrome.runtime.lastError) {
      console.error('[Tiny Extension] Error querying Owlbear tabs:', chrome.runtime.lastError);
      callback([]);
      return;
    }
    const matchingTabs = tabs || [];
    matchingTabs.sort((a, b) => {
      const aIsRoom = (a.url || '').includes('/room/') ? 1 : 0;
      const bIsRoom = (b.url || '').includes('/room/') ? 1 : 0;
      if (bIsRoom !== aIsRoom) return bIsRoom - aIsRoom;
      return (b.lastAccessed || 0) - (a.lastAccessed || 0);
    });
    callback(matchingTabs);
  });
}

// Icon state & lifecycle listeners
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.bridgeEnabled) {
    updateIconState();
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  // Re-inject only active sessionOrigins when a tab finishes loading
  if (changeInfo.status === 'complete' && tab && tab.url) {
    const originInfo = parseOriginInfo(tab.url);
    if (originInfo) {
      getSessionOrigins((sessionOrigins) => {
        if (sessionOrigins.some((item) => item.pattern === originInfo.pattern)) {
          injectRollerIntoTab(tabId, () => {
            updateIconState();
          });
        }
      });
    }
  }

  if ((changeInfo.status === 'complete' || changeInfo.url) && tab && isOwlbearUrl(tab.url)) {
    updateIconState();
    if (changeInfo.status === 'complete') {
      pingObrTab(tab, (res) => {
        if (res && res.isGm) {
          getSessionOrigins((sessionOrigins) => {
            notifyObrRollerStatus(sessionOrigins.length > 0, 'DM roller not connected', tab.id);
          });
        }
      });
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  getTargetObrTabId((savedId) => {
    if (savedId === tabId) {
      setTargetObrTabId(null, () => updateIconState());
    } else {
      updateIconState();
    }
  });
});

chrome.runtime.onStartup.addListener(() => {
  setSessionOrigins([], () => {
    cleanupLeftoverPermissions();
    updateIconState();
  });
});

chrome.runtime.onInstalled.addListener(() => {
  setSessionOrigins([], () => {
    cleanupLeftoverPermissions();
    updateIconState();
  });
});

updateIconState();
