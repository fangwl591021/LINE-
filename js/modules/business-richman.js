(function () {
  'use strict';

  var PAGE_ID = 'page-business-richman';
  var ROWS = 7;
  var COLUMNS = 6;
  var STORAGE_VERSION = 'v2';
  var DICE_ROLL_MS = 1100;
  var STEP_DELAY_MS = 650;
  var ARRIVAL_DELAY_MS = 350;
  var providers = Object.create(null);
  var state = null;
  var loadingPromise = null;
  var mode = 'card', generation = 0, activeOwner = '', exitAction = null, opening = false, tradeRoute = null;

  var labels = {
    title: '\u4eba\u8108\u5cf6',
    subtitle: '\u64f2\u9ab0\u63a2\u7d22\u4f60\u7684\u4eba\u8108\uff0c\u6bcf\u4e00\u683c\u90fd\u662f\u5408\u4f5c\u6a5f\u6703',
    peopleMode: '\u4eba\u8108\u63a2\u7d22',
    offerMode: '\u5e97\u5bb6\u512a\u60e0\u30fb\u5373\u5c07\u63a8\u51fa',
    loading: '\u6b63\u5728\u6392\u5217\u4eca\u5929\u7684\u4eba\u8108\u2026',
    privateNote: '\u540c\u6642\u8b80\u53d6\u4f60\u7684\u6536\u85cf\u540d\u7247\u8207\u5df2\u5be9\u6838\u7684\u516c\u958b\u540d\u7247\uff0c\u4e0d\u6703\u555f\u52d5 AI \u914d\u5c0d\u3002',
    boardCount: '\u672c\u5c40\u5df2\u6392\u5217',
    peopleUnit: '\u4f4d\u4eba\u8108',
    reset: '\u91cd\u65b0\u6392\u5217',
    board: '\u4eba\u8108\u5cf6\u68cb\u76e4',
    today: '\u4eca\u65e5\u4eba\u8108\u63a2\u7d22',
    next: '\u770b\u770b\u4e0b\u4e00\u4f4d\u662f\u8ab0',
    roll: '\u64f2\u9ab0\u63a2\u7d22',
    rolling: '\u6295\u64f2\u4e2d\u2026',
    moving: '\u524d\u9032\u4e2d\u2026',
    roundPrefix: '\u7b2c ',
    roundSuffix: ' \u56de\u5408',
    arrived: '\u4f60\u8d70\u5230\u4e86\u9019\u4f4d\u4eba\u8108',
    continueGame: '\u7e7c\u7e8c\u904a\u6232',
    openCard: '\u6253\u958b\u5b8c\u6574\u540d\u7247',
    noContacts: '\u9084\u6c92\u6709\u53ef\u63a2\u7d22\u7684\u4eba\u8108',
    noContactsNote: '\u5148\u5230\u6536\u85cf\u540d\u7247\u6383\u63cf\u6216\u65b0\u589e\u540d\u7247\uff0c\u518d\u56de\u4f86\u64f2\u9ab0\u63a2\u7d22\u3002',
    goCards: '\u524d\u5f80\u6536\u85cf\u540d\u7247',
    loadFailed: '\u4eba\u8108\u8f09\u5165\u5931\u6557',
    retryNote: '\u8acb\u78ba\u8a8d\u767b\u5165\u72c0\u614b\u6216\u7a0d\u5f8c\u518d\u8a66\u3002',
    retry: '\u91cd\u65b0\u8f09\u5165',
    unnamed: '\u672a\u547d\u540d\u4eba\u8108',
    collectedCard: '\u6536\u85cf\u540d\u7247',
    publicCard: '\u5168\u7db2\u516c\u958b\u540d\u7247',
    collectedShort: '\u6536\u85cf',
    publicShort: '\u516c\u958b',
    explore: '\u63a2\u7d22',
    openPerson: '\u67e5\u770b\u4eba\u8108\uff1a',
    cardLoading: '\u540d\u7247\u529f\u80fd\u4ecd\u5728\u8f09\u5165\uff0c\u8acb\u7a0d\u5f8c\u518d\u8a66',
    back: '\u8fd4\u56de\u9996\u9801'
  };

  var DICE_ROTATIONS = {
    1: 'rotateX(0deg) rotateY(0deg)',
    2: 'rotateX(90deg) rotateY(0deg)',
    3: 'rotateX(0deg) rotateY(-90deg)',
    4: 'rotateX(0deg) rotateY(90deg)',
    5: 'rotateX(-90deg) rotateY(0deg)',
    6: 'rotateX(0deg) rotateY(180deg)'
  };
  var cardLabels = labels;
  function isCurrent(version, owner) {
    return version === generation && owner === userKey() && window.currentPage === 'business-richman' &&
      (!tradeRoute || tradeRoute.isCurrent());
  }

  function clean(value) {
    return value === null || value === undefined ? '' : String(value).trim();
  }

  function rowId(card) {
    return clean(card && (card.rowId || card.row_id || card.id || card.rowID));
  }

  function configOf(card) {
    try {
      var raw = card && (card['\u81ea\u8a02\u540d\u7247\u8a2d\u5b9a'] || card.customConfig || card.custom_config);
      var parsed = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function imageOf(card) {
    var config = configOf(card);
    return clean(card && (
      card.avatarUrl || card.avatar_url || card.pictureUrl || card.picture_url || card['\u982d\u8cbc']
    )) || clean(
      config.thumbnailUrl || config.previewUrl || config.imgUrlSquare || config.imgUrlPortrait ||
      config.imgUrl || card.imageUrl || card.image_url || card['\u540d\u7247\u5716\u6a94']
    );
  }

  function nameOf(card) {
    return clean(card && (card['\u59d3\u540d'] || card.name || card.displayName || card['\u82f1\u6587\u540d'])) || labels.unnamed;
  }

  function subtitleOf(card) {
    var parts = [
      clean(card && (card['\u516c\u53f8\u540d\u7a31'] || card.companyName || card.company)),
      clean(card && (card['\u8077\u7a31'] || card.title))
    ].filter(Boolean);
    return parts.join('\uff5c');
  }

  function tagsOf(card) {
    var direct = clean(card && (card['\u6a19\u7c64'] || card.tags || card.tag))
      .split(/[,|\n/]+/)
      .map(clean)
      .filter(Boolean);
    var publicDetails = [
      card && (card.industry || card['\u884c\u696d'] || card['\u696d\u7a2e']),
      card && (card.services || card['\u670d\u52d9\u9805\u76ee'])
    ].map(clean).filter(Boolean);
    return Array.from(new Set(direct.concat(publicDetails))).slice(0, 4);
  }

  function isCollected(card) {
    var source = clean(card && (card.sourceType || card.source_type || card['\u540d\u7247\u4f86\u6e90'])).toLowerCase();
    return !!rowId(card) && source !== 'self_profile' && source !== 'referral_placeholder';
  }

  function isPublicEligible(card) {
    var source = clean(card && (card.sourceType || card.source_type || card['\u540d\u7247\u4f86\u6e90'])).toLowerCase();
    var visibility = clean(card && (card.visibility || card['\u516c\u958b\u72c0\u614b'])).toLowerCase();
    var review = clean(card && (card.aiReviewStatus || card.ai_review_status)).toLowerCase();
    var eligible = card && (card.poolEligible === true || Number(card.poolEligible || card.pool_eligible) === 1);
    return !!rowId(card) && source === 'self_profile' && visibility === 'public' && review === 'passed' && eligible;
  }

  function toTile(card, origin) {
    return {
      type: 'card',
      id: rowId(card),
      image: imageOf(card),
      title: nameOf(card),
      subtitle: subtitleOf(card) || (origin === 'public' ? labels.publicCard : labels.collectedCard),
      tags: tagsOf(card),
      origin: origin === 'public' ? 'public' : 'collected',
      sourceLabel: origin === 'public' ? labels.publicShort : labels.collectedShort,
      card: card
    };
  }

  function buildPath() {
    var result = [];
    var row;
    var column;
    for (column = 1; column <= COLUMNS; column += 1) result.push({ row: 1, column: column });
    for (row = 2; row <= ROWS; row += 1) result.push({ row: row, column: COLUMNS });
    for (column = COLUMNS - 1; column >= 1; column -= 1) result.push({ row: ROWS, column: column });
    for (row = ROWS - 1; row >= 2; row -= 1) result.push({ row: row, column: 1 });
    return result;
  }

  var path = buildPath();

  function randomIndex(max) {
    if (max <= 1) return 0;
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      var buffer = new Uint32Array(1);
      window.crypto.getRandomValues(buffer);
      return buffer[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  function shuffle(items) {
    var result = items.slice();
    for (var index = result.length - 1; index > 0; index -= 1) {
      var other = randomIndex(index + 1);
      var current = result[index];
      result[index] = result[other];
      result[other] = current;
    }
    return result;
  }

  function userKey() {
    return clean(
      (window.currentUserProfile && window.currentUserProfile.userId) ||
      (window.currentUser && (window.currentUser.userId || window.currentUser.lineId)) ||
      window.currentUserId
    ) || 'member';
  }

  function dayKey() {
    var now = new Date();
    return [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0')
    ].join('-');
  }

  function storageKey() {
    return ['business-richman', STORAGE_VERSION, userKey(), dayKey(), mode, ...(tradeRoute ? [tradeRoute.id] : [])].join(':');
  }

  function readSaved(tileMap) {
    try {
      var saved = JSON.parse(window.sessionStorage.getItem(storageKey()) || 'null');
      if (!saved || saved.version !== STORAGE_VERSION || !Array.isArray(saved.order)) return null;
      var tiles = saved.order.map(function (id) { return tileMap.get(clean(id)); }).filter(Boolean);
      if (!tiles.length) return null;
      var savedDie1 = Math.max(1, Math.min(Number(saved.dice1 || saved.dice) || 1, 6));
      var savedDie2 = Math.max(1, Math.min(Number(saved.dice2) || 1, 6));
      return {
        mode: mode,
        lastId: clean(saved.lastId),
        arrived: mode === 'store' ? tileMap.get(clean(saved.lastId)) || null : null,
        tiles: tiles,
        position: Math.max(0, Math.min(Number(saved.position) || 0, path.length - 1)),
        round: Math.max(1, Number(saved.round) || 1),
        dice: savedDie1 + savedDie2,
        dice1: savedDie1,
        dice2: savedDie2,
        rolling: false
      };
    } catch (_) {
      return null;
    }
  }

  function save() {
    if (!state) return;
    try {
      window.sessionStorage.setItem(storageKey(), JSON.stringify({
        version: STORAGE_VERSION,
        lastId: state.lastId || '',
        order: state.tiles.map(function (tile) { return tile.id; }),
        position: state.position,
        round: state.round,
        dice: state.dice,
        dice1: state.dice1,
        dice2: state.dice2
      }));
    } catch (_) {}
  }

  function createState(tiles) {
    var unique = new Map();
    tiles.forEach(function (tile) {
      if (tile.id && !unique.has(tile.id)) unique.set(tile.id, tile);
    });
    var saved = readSaved(unique);
    if (saved) return saved;
    return {
      mode: mode,
      tiles: shuffle(Array.from(unique.values())).slice(0, mode === 'store' ? 40 : path.length),
      position: 0,
      round: 1,
      dice: 2,
      dice1: 1,
      dice2: 1,
      rolling: false,
      arrived: null
    };
  }

  function initials(value) {
    return Array.from(clean(value) || '\u4eba').slice(0, 2).join('');
  }

  function avatar(tile, className) {
    var frame = document.createElement('span');
    frame.className = className;
    if (!tile.image) {
      frame.classList.add('is-initials');
      frame.textContent = initials(tile.title);
      return frame;
    }
    var image = document.createElement('img');
    image.src = tile.image;
    image.alt = '';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', function () {
      frame.innerHTML = '';
      frame.classList.add('is-initials');
      frame.textContent = initials(tile.title);
    }, { once: true });
    frame.appendChild(image);
    return frame;
  }

  function installStyles() {
    if (document.getElementById('business-richman-styles')) return;
    var style = document.createElement('style');
    style.id = 'business-richman-styles';
    style.textContent = [
      '#' + PAGE_ID + '{min-height:calc(100vh - 76px);background:linear-gradient(180deg,#ecfdf5,#f8fafc 45%,#fff);color:#0f172a;padding-bottom:96px}',
      '#business-richman-feedback[hidden]{display:none}',
      '.br-header{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:12px;padding:14px 16px;background:rgba(255,255,255,.94);border-bottom:1px solid #d1fae5;backdrop-filter:blur(12px)}',
      '.br-back{width:40px;height:40px;border-radius:999px;border:1px solid #dbe5e1;background:#fff;color:#0f5c4c;display:flex;align-items:center;justify-content:center}.br-title{font-size:20px;line-height:1.1;font-weight:900;color:#064338}.br-subtitle{margin-top:3px;font-size:11px;font-weight:800;color:#64748b}',
      '.br-modes{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:14px 14px 0}.br-mode{min-height:44px;border-radius:14px;border:1px solid #a7f3d0;background:#fff;color:#047857;font-size:13px;font-weight:900}.br-mode.active{background:#047857;color:#fff}.br-mode:disabled{border-color:#e2e8f0;background:#f8fafc;color:#94a3b8}',
      '.br-status{margin:12px 14px 0;padding:10px 12px;border:1px solid #d1fae5;border-radius:14px;background:#fff;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:800;color:#475569}.br-status strong{color:#047857}.br-status small{display:block;margin-top:2px;font-size:10px;color:#64748b}.br-reset{border:0;background:transparent;color:#047857;font-size:11px;font-weight:900}',
      '.br-wrap{padding:12px}.br-board{display:grid;grid-template-columns:repeat(' + COLUMNS + ',minmax(0,1fr));grid-template-rows:repeat(' + ROWS + ',minmax(0,1fr));gap:4px;aspect-ratio:' + COLUMNS + '/' + ROWS + ';width:100%;max-width:500px;margin:auto;padding:5px;border:3px solid #0f766e;border-radius:24px;background:linear-gradient(135deg,#fef3c7,#d1fae5 58%,#bfdbfe);box-shadow:0 18px 44px rgba(15,118,110,.18)}',
      '.br-tile{position:relative;min-width:0;overflow:visible;border:1px solid rgba(4,120,87,.2);border-radius:11px;background:rgba(255,255,255,.95);padding:3px 2px 2px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;box-shadow:0 3px 8px rgba(15,23,42,.08);transition:border-color .16s,box-shadow .16s}.br-tile:disabled{opacity:1;color:inherit}.br-tile.current{z-index:3;border-color:#f97316;box-shadow:0 0 0 2px rgba(249,115,22,.45)}',
      '.br-avatar{width:36px;height:36px;flex:0 0 36px;border-radius:999px;border:2px solid #fff;background:#059669;color:#fff;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;overflow:hidden;box-shadow:0 2px 5px rgba(15,23,42,.15)}.br-avatar img,.br-dialog-avatar img{width:100%;height:100%;object-fit:cover}.is-initials{background:linear-gradient(135deg,#059669,#2563eb)!important}.br-name{width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center;font-size:9px;font-weight:900;color:#334155}.br-origin{position:absolute;left:2px;top:2px;border-radius:999px;padding:1px 4px;background:#dbeafe;color:#1d4ed8;font-size:7px;font-weight:900}.br-origin.public{background:#d1fae5;color:#047857}',
      '.br-empty-tile{width:34px;height:34px;border-radius:999px;background:#e2e8f0;color:#64748b;display:flex;align-items:center;justify-content:center}.br-empty-tile .material-symbols-outlined{font-size:18px}.br-player{position:absolute;right:-3px;bottom:-3px;width:22px;height:22px;border:2px solid #fff;border-radius:999px;background:#f97316;color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 7px rgba(15,23,42,.28)}.br-player .material-symbols-outlined{font-size:15px}',
      '.br-center{grid-column:2/' + COLUMNS + ';grid-row:2/' + ROWS + ';margin:6px;border:1px solid rgba(255,255,255,.85);border-radius:20px;background:rgba(255,255,255,.88);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:10px;text-align:center}.br-kicker{font-size:10px;font-weight:900;color:#059669}.br-center-title{font-size:16px;line-height:1.1;font-weight:900;color:#064e3b}',
      '.br-dice-box{display:flex;gap:18px;margin:10px 0 7px}.br-dice-scene{width:52px;height:52px;perspective:600px;display:flex;align-items:center;justify-content:center}.br-dice{width:52px;height:52px;position:relative;transform-style:preserve-3d;transform:rotateX(0deg) rotateY(0deg)}.br-dice-face{width:52px;height:52px;position:absolute;border-radius:8px;background:linear-gradient(145deg,#fff,#f0f0f0);box-shadow:inset 0 0 10px rgba(0,0,0,.1),0 2px 8px rgba(0,0,0,.15)}.br-dice-face.front{transform:rotateY(0deg) translateZ(26px)}.br-dice-face.back{transform:rotateY(180deg) translateZ(26px)}.br-dice-face.right{transform:rotateY(90deg) translateZ(26px)}.br-dice-face.left{transform:rotateY(-90deg) translateZ(26px)}.br-dice-face.top{transform:rotateX(90deg) translateZ(26px)}.br-dice-face.bottom{transform:rotateX(-90deg) translateZ(26px)}',
      '.br-dot{width:8px;height:8px;position:absolute;border-radius:50%;background:#333;box-shadow:inset 0 2px 3px rgba(0,0,0,.3)}.br-face-1 .br-dot{top:50%;left:50%;transform:translate(-50%,-50%);background:#d32f2f}.br-face-2 .br-dot:nth-child(1),.br-face-3 .br-dot:nth-child(1){top:25%;left:25%}.br-face-2 .br-dot:nth-child(2),.br-face-3 .br-dot:nth-child(3){right:25%;bottom:25%}.br-face-3 .br-dot:nth-child(2),.br-face-5 .br-dot:nth-child(3){top:50%;left:50%;transform:translate(-50%,-50%)}.br-face-4 .br-dot:nth-child(1),.br-face-5 .br-dot:nth-child(1){top:25%;left:25%}.br-face-4 .br-dot:nth-child(2),.br-face-5 .br-dot:nth-child(2){top:25%;right:25%}.br-face-4 .br-dot:nth-child(3),.br-face-5 .br-dot:nth-child(4){bottom:25%;left:25%}.br-face-4 .br-dot:nth-child(4),.br-face-5 .br-dot:nth-child(5){right:25%;bottom:25%}.br-face-6 .br-dot:nth-child(1){top:25%;left:30%}.br-face-6 .br-dot:nth-child(2){top:50%;left:30%;transform:translateY(-50%)}.br-face-6 .br-dot:nth-child(3){bottom:25%;left:30%}.br-face-6 .br-dot:nth-child(4){top:25%;right:30%}.br-face-6 .br-dot:nth-child(5){top:50%;right:30%;transform:translateY(-50%)}.br-face-6 .br-dot:nth-child(6){right:30%;bottom:25%}',
      '.br-dice.rolling{animation:brDiceRoll 1.1s cubic-bezier(.25,.46,.45,.94);transition:none}.br-dice-total{min-height:15px;margin-bottom:5px;font-size:11px;font-weight:900;color:#0f766e}.br-roll{min-width:138px;min-height:42px;border:0;border-radius:14px;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;font-size:14px;font-weight:900;box-shadow:0 8px 18px rgba(102,126,234,.28)}.br-roll:disabled{background:#cbd5e1;box-shadow:none}.br-round{margin-top:6px;font-size:10px;font-weight:800;color:#64748b}',
      '.br-empty{margin:16px;border:1px solid #fde68a;border-radius:20px;background:#fffbeb;padding:24px;text-align:center}.br-empty h3{font-size:18px;font-weight:900;color:#92400e}.br-empty p{margin-top:6px;font-size:12px;font-weight:700;line-height:1.6;color:#a16207}.br-empty button{margin-top:14px;border:0;border-radius:14px;background:#047857;padding:12px 18px;color:#fff;font-size:13px;font-weight:900}',
      '.br-modal{position:fixed;inset:0;z-index:130;display:flex;align-items:flex-end;justify-content:center;background:rgba(15,23,42,.5);padding:18px;backdrop-filter:blur(4px)}.br-modal.hidden{display:none}.br-dialog{width:100%;max-width:480px;border-radius:28px;background:#fff;padding:22px;box-shadow:0 24px 70px rgba(15,23,42,.3);animation:brUp .22s ease-out}.br-dialog-head{display:flex;align-items:center;gap:14px}.br-dialog-avatar{width:76px;height:76px;flex:0 0 76px;border-radius:999px;border:4px solid #d1fae5;background:#059669;color:#fff;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:900;overflow:hidden}.br-dialog h3{font-size:21px;font-weight:900;color:#0f172a}.br-dialog p{margin-top:5px;font-size:13px;font-weight:700;color:#64748b}.br-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}.br-tag{border-radius:999px;background:#ecfdf5;padding:5px 9px;font-size:10px;font-weight:900;color:#047857}.br-actions{display:grid;grid-template-columns:1fr 1.4fr;gap:9px;margin-top:18px}.br-actions button{min-height:48px;border-radius:15px;font-size:13px;font-weight:900}.br-close{border:1px solid #e2e8f0;background:#fff;color:#64748b}.br-open{border:0;background:#047857;color:#fff}',
      '@keyframes brDiceRoll{0%{transform:rotateX(0deg) rotateY(0deg) translateY(-50px)}15%{transform:rotateX(180deg) rotateY(90deg) translateY(0)}25%{transform:rotateX(270deg) rotateY(135deg) translateY(-25px)}35%{transform:rotateX(360deg) rotateY(180deg) translateY(0)}50%{transform:rotateX(540deg) rotateY(270deg) translateY(0)}75%{transform:rotateX(630deg) rotateY(315deg) translateY(0)}100%{transform:rotateX(0deg) rotateY(0deg) translateY(0)}}@keyframes brUp{from{transform:translateY(24px);opacity:0}to{transform:none;opacity:1}}',
      '@media(max-width:380px){.br-avatar{width:30px;height:30px;flex-basis:30px}.br-name{font-size:8px}.br-dice-box{gap:12px}.br-center-title{font-size:14px}.br-roll{min-width:112px;min-height:38px}}',
      '@media(prefers-reduced-motion:reduce){.br-dice.rolling,.br-dialog{animation:none}.br-tile{transition:none}}'
    ].join('');
    document.head.appendChild(style);
  }

  function markup() {
    return [
      '<header class="br-header">',
      tradeRoute ? '<button type="button" class="br-trade-back" onclick="window.exitBusinessRichman()">‹ 商盟地圖</button>' :
        '<button type="button" class="br-back" onclick="window.exitBusinessRichman()" aria-label="' + labels.back + '"><span class="material-symbols-outlined">arrow_back</span></button>',
      '<div><h2 class="br-title">' + labels.title + '</h2><p class="br-subtitle">' + labels.subtitle + '</p></div></header>',
      tradeRoute ? '<p id="business-richman-trade-progress" class="br-trade-progress" role="status"></p>' :
        '<div class="br-modes"><button type="button" class="br-mode active"><span class="material-symbols-outlined align-middle text-[18px]">' + (mode === 'store' ? 'storefront' : 'groups') + '</span> ' + labels.peopleMode + '</button>' +
        '<button type="button" class="br-mode" disabled><span class="material-symbols-outlined align-middle text-[18px]">redeem</span> ' + labels.offerMode + '</button></div>',
      '<div id="business-richman-feedback" role="status" class="br-status" hidden></div>',
      '<div id="business-richman-content"><div class="br-empty"><h3>' + labels.loading + '</h3><p>' + labels.privateNote + '</p></div></div>',
      '<div id="business-richman-modal" class="br-modal hidden" role="dialog" aria-modal="true" aria-labelledby="business-richman-modal-title">',
      '<div class="br-dialog"><div class="br-dialog-head"><div id="business-richman-modal-avatar"></div><div class="min-w-0"><span class="text-[11px] font-black text-emerald-600">' + labels.arrived + '</span><h3 id="business-richman-modal-title"></h3><p id="business-richman-modal-subtitle"></p></div></div>',
      '<div id="business-richman-modal-tags" class="br-tags"></div><div class="br-actions"><button type="button" class="br-close" onclick="window.closeBusinessRichmanCard()">' + labels.continueGame + '</button><button type="button" class="br-open" onclick="window.openBusinessRichmanCard()">' + labels.openCard + '</button></div></div></div>'
    ].join('');
  }

  function updateTradeProgress() {
    if (tradeRoute) document.getElementById('business-richman-trade-progress').textContent =
      '已走訪 '+tradeRoute.visited.size+'／'+tradeRoute.goal+' 家店';
  }

  function eligibleTiles() {
    return tradeRoute ? state.tiles.filter(function (tile) { return !tradeRoute.visited.has(tile.id.toLowerCase()); }) : state.tiles;
  }

  function emptyTile(index) {
    return { type: 'empty', id: 'empty-' + index, title: labels.explore };
  }

  function dieMarkup(id, value) {
    return '<div class="br-dice-scene"><div class="br-dice"' + (id ? ' id="' + id + '"' : '') + ' style="transform:' + DICE_ROTATIONS[value] + '" aria-hidden="true">' +
      '<div class="br-dice-face front br-face-1"><span class="br-dot"></span></div>' +
      '<div class="br-dice-face back br-face-6"><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span></div>' +
      '<div class="br-dice-face right br-face-3"><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span></div>' +
      '<div class="br-dice-face left br-face-4"><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span></div>' +
      '<div class="br-dice-face top br-face-5"><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span><span class="br-dot"></span></div>' +
      '<div class="br-dice-face bottom br-face-2"><span class="br-dot"></span><span class="br-dot"></span></div></div></div>';
  }

  function diceMarkup() {
    return '<div id="business-richman-dice" class="br-dice-box" aria-live="polite" aria-label="' + state.dice1 + ' + ' + state.dice2 + ' = ' + state.dice + '">' +
      dieMarkup('business-richman-dice-1', state.dice1) + dieMarkup('business-richman-dice-2', state.dice2) +
      '</div><span id="business-richman-dice-total" class="br-dice-total">' + state.dice1 + ' + ' + state.dice2 + ' = ' + state.dice + ' \u9ede</span>';
  }

  function render() {
    var content = document.getElementById('business-richman-content');
    if (!content || !state) return;
    updateTradeProgress();
    if (!state.tiles.length) {
      content.innerHTML = '<div class="br-empty"><h3>' + labels.noContacts + '</h3><p>' + labels.noContactsNote + '</p><button type="button" onclick="' + (mode === 'store' ? 'window.retryBusinessRichman()' : 'window.goPage(\'card\')') + '">' + labels.goCards + '</button></div>';
      return;
    }
    if (tradeRoute && !eligibleTiles().length) {
      content.innerHTML = '<div class="br-empty"><h3>這批店家已走訪</h3><button type="button" class="br-reset" onclick="window.resetBusinessRichman()">換一批店家</button></div>';
      return;
    }

    content.innerHTML = '';
    var status = document.createElement('div');
    status.className = 'br-status';
    var publicCount = state.tiles.filter(function (tile) { return tile.origin === 'public'; }).length;
    var collectedCount = state.tiles.length - publicCount;
    status.innerHTML = '<span>' + labels.boardCount + ' <strong>' + state.tiles.length + '</strong> ' + labels.peopleUnit +
      '<small>' + (mode === 'store' ? '隨機探索已上架店家・不贈點' : labels.collectedShort + ' ' + collectedCount + ' \u30fb ' + labels.publicShort + ' ' + publicCount) + '</small></span><button type="button" class="br-reset" onclick="window.resetBusinessRichman()"' + (state.rolling ? ' disabled' : '') + '>' + labels.reset + '</button>';
    content.appendChild(status);

    var wrap = document.createElement('div');
    wrap.className = 'br-wrap';
    var board = document.createElement('div');
    board.className = 'br-board';
    board.setAttribute('aria-label', labels.board);

    path.forEach(function (point, index) {
      var tile = state.tiles[index % state.tiles.length];
      if (mode === 'store' && index === state.position && state.arrived) tile = state.arrived;
      var button = document.createElement('button');
      button.type = 'button';
      button.id = 'business-richman-tile-' + index;
      button.className = 'br-tile' + (index === state.position ? ' current' : '');
      button.style.gridRow = String(point.row);
      button.disabled = !providers[tile.type] || index !== state.position || state.rolling ||
        Boolean(tradeRoute && (state.arrived?.id!==tile.id || tradeRoute.visited.has(tile.id.toLowerCase())));
      button.style.gridColumn = String(point.column);
      if (providers[tile.type]) {
        var source = document.createElement('span');
        source.className = 'br-origin' + (tile.origin === 'public' ? ' public' : '');
        source.textContent = tile.sourceLabel;
        button.appendChild(source);
        button.setAttribute('aria-label', labels.openPerson + tile.title);
        button.appendChild(avatar(tile, 'br-avatar'));
        var name = document.createElement('span');
        name.className = 'br-name';
        name.textContent = tile.title;
        button.appendChild(name);
        if (index === state.position) button.addEventListener('click', function () { showArrival(tile); });
      } else {
        button.innerHTML = '<span class="br-empty-tile"><span class="material-symbols-outlined">explore</span></span><span class="br-name">' + labels.explore + '</span>';
      }
      if (index === state.position) {
        var player = document.createElement('span');
        player.id = 'business-richman-player';
        player.className = 'br-player';
        player.innerHTML = '<span class="material-symbols-outlined">directions_walk</span>';
        button.appendChild(player);
      }
      board.appendChild(button);
    });

    var center = document.createElement('section');
    center.className = 'br-center';
    center.innerHTML = '<span class="br-kicker">' + labels.today + '</span><strong class="br-center-title">' + labels.next + '</strong>' + diceMarkup() + '<button id="business-richman-roll" type="button" class="br-roll" onclick="window.rollBusinessRichman()">' + labels.roll + '</button><span class="br-round">' + labels.roundPrefix + state.round + labels.roundSuffix + '</span>';
    board.appendChild(center);
    wrap.appendChild(board);
    content.appendChild(wrap);
    if (state.rolling) rollingUi(true, false);
  }

  function wait(milliseconds) {
    return new Promise(function (resolve) { window.setTimeout(resolve, milliseconds); });
  }

  // Walking must not recreate the board/images or restart animations every step.
  function movePlayer() {
    var player = document.getElementById('business-richman-player');
    path.forEach(function (_, index) {
      var tile = document.getElementById('business-richman-tile-' + index);
      if (!tile) return;
      tile.classList.toggle('current', index === state.position);
      tile.disabled = true;
      if (index === state.position && player) tile.appendChild(player);
    });
  }

  function rollingUi(active, animate) {
    var button = document.getElementById('business-richman-roll');
    if (button) {
      button.disabled = active;
      button.textContent = active ? (animate ? labels.rolling : labels.moving) : labels.roll;
    }
  }

  function showDiceFaces(dice, values) {
    Array.prototype.forEach.call(dice, function (die, index) {
      die.style.transform = DICE_ROTATIONS[values[index]];
    });
  }

  async function animateDiceFaces(dice, values, current) {
    showDiceFaces(dice, [1, 1]);
    Array.prototype.forEach.call(dice, function (die) {
      die.style.transition = 'none';
      void die.offsetWidth;
      die.classList.add('rolling');
    });
    await wait(DICE_ROLL_MS);
    Array.prototype.forEach.call(dice, function (die) { die.classList.remove('rolling'); });
    if (!current()) return false;
    showDiceFaces(dice, values);
    return true;
  }

  window.createBusinessRichmanDice = function () {
    installStyles();
    var box = document.createElement('div');
    box.className = 'br-dice-box';
    box.setAttribute('role', 'img');
    box.innerHTML = dieMarkup('', 1) + dieMarkup('', 1);
    var total = document.createElement('span');
    total.className = 'br-dice-total';
    var dice = box.querySelectorAll('.br-dice');
    function show(values) {
      showDiceFaces(dice, values);
      box.setAttribute('aria-label', values.join(' 加 ') + ' 點');
      total.textContent = values.join(' + ') + ' = ' + (values[0] + values[1]) + ' 點';
    }
    return {
      element: box,
      total: total,
      show: show,
      roll: async function (values, current) {
        box.setAttribute('aria-label', '擲骰中');
        total.textContent = '';
        if (!await animateDiceFaces(dice, values, current)) return false;
        show(values);
        await wait(100);
        return current();
      }
    };
  };

  async function animateDice(dice1, dice2, current) {
    var first = document.getElementById('business-richman-dice-1');
    var second = document.getElementById('business-richman-dice-2');
    if (!first || !second) return;
    rollingUi(true, true);
    if (!await animateDiceFaces([first, second], [dice1, dice2], current)) return;
    var total = document.getElementById('business-richman-dice-total');
    if (total) total.textContent = dice1 + ' + ' + dice2 + ' = ' + (dice1 + dice2) + ' \u9ede';
    await wait(100);
  }

  async function roll() {
    if (!state || state.rolling || opening || !state.tiles.length || activeOwner !== userKey()) return;
    if (tradeRoute && !eligibleTiles().length) return;
    var version = generation, owner = activeOwner, roundState = state;
    if (!isCurrent(version, owner)) return;
    state.rolling = true;
    movePlayer();
    if (mode === 'store') state.arrived = null;
    var feedback = document.getElementById('business-richman-feedback');
    if (feedback) feedback.hidden = true;
    try {
    var dice1 = randomIndex(6) + 1;
    var dice2 = randomIndex(6) + 1;
    var total = dice1 + dice2;
    state.dice1 = dice1;
    state.dice2 = dice2;
    state.dice = total;
    await animateDice(dice1, dice2, function () { return isCurrent(version, owner); });
    if (!isCurrent(version, owner)) return;
    rollingUi(true, false);
    for (var step = 0; step < total; step += 1) {
      state.position = (state.position + 1) % path.length;
      movePlayer();
      rollingUi(true, false);
      await wait(STEP_DELAY_MS);
      if (!isCurrent(version, owner)) return;
    }
    state.round += 1;
    save();
    render();
    await wait(ARRIVAL_DELAY_MS);
    if (!isCurrent(version, owner)) return;
    var arrived = state.tiles[state.position % state.tiles.length];
    if (providers[mode].choose) arrived = providers[mode].choose(eligibleTiles(), state.lastId);
    if (arrived) await showArrival(arrived);
    } finally {
      roundState.rolling = false;
      if (isCurrent(version, owner)) render();
    }
  }

  function showArrival(tile) {
    if (!tile || !providers[tile.type] || activeOwner !== userKey()) return;
    if (tradeRoute && (!tradeRoute.isCurrent() || tradeRoute.visited.has(tile.id.toLowerCase()))) return;
    if (mode === 'store') {
      state.arrived = tile; state.lastId = tile.id; save(); render();
      return window.openBusinessRichmanCard();
    }
    var modal = document.getElementById('business-richman-modal');
    var avatarHost = document.getElementById('business-richman-modal-avatar');
    var title = document.getElementById('business-richman-modal-title');
    var subtitle = document.getElementById('business-richman-modal-subtitle');
    var tags = document.getElementById('business-richman-modal-tags');
    if (!modal || !avatarHost || !title || !subtitle || !tags) return;
    state.arrived = tile;
    avatarHost.innerHTML = '';
    avatarHost.appendChild(avatar(tile, 'br-dialog-avatar'));
    title.textContent = tile.title;
    subtitle.textContent = tile.subtitle;
    tags.innerHTML = '';
    var sourceChip = document.createElement('span');
    sourceChip.className = 'br-tag';
    sourceChip.textContent = tile.origin === 'public' ? labels.publicCard : labels.collectedCard;
    tags.appendChild(sourceChip);
    (tile.tags || []).forEach(function (tag) {
      var chip = document.createElement('span');
      chip.className = 'br-tag';
      chip.textContent = tag;
      tags.appendChild(chip);
    });
    modal.classList.remove('hidden');
  }

  function closeArrival() {
    var modal = document.getElementById('business-richman-modal');
    if (modal) modal.classList.add('hidden');
  }

  async function loadPublicCards() {
    if (typeof window.fetchAPI !== 'function') return [];
    var ownRowId = rowId(window.currentUserCard);
    var result = await window.fetchAPI('listPublicBusinessCards', {
      limit: path.length * 3,
      excludeRowId: ownRowId
    }, true);
    var cards = Array.isArray(result)
      ? result
      : (result && Array.isArray(result.data) ? result.data : []);
    return cards.filter(isPublicEligible).map(function (card) { return toTile(card, 'public'); });
  }

  async function loadCards() {
    if (typeof window.loadCardData !== 'function') return [];
    await window.loadCardData({ render: false, harvest: true, initPanels: false });
    var collected = (Array.isArray(window.harvestCards) ? window.harvestCards : [])
      .filter(isCollected)
      .map(function (card) { return toTile(card, 'collected'); });
    var publicCards = [];
    try {
      publicCards = await loadPublicCards();
    } catch (error) {
      console.warn('[business-richman] public pool unavailable:', error);
    }
    return collected.concat(publicCards);
  }

  providers.card = {
    load: loadCards,
    open: async function (tile) {
      if (tile.origin === 'public' && tile.card && typeof window.openCardDetail === 'function') {
        window.openCardDetail(tile.card);
      } else if (typeof window.openCardDetailById === 'function') {
        await window.openCardDetailById(tile.id);
      } else if (typeof window.showToast === 'function') {
        window.showToast(labels.cardLoading, true);
      }
    }
  };

  window.registerBusinessRichmanProvider = function (type, provider) {
    var key = clean(type);
    if (key && provider && typeof provider.load === 'function' && typeof provider.open === 'function') {
      providers[key] = provider;
    }
  };

  window.openBusinessRichman = function (options) {
    options = options || {};
    if (options.mode !== 'store' && typeof window.openBusinessIsland === 'function') return window.openBusinessIsland(options);
    if (typeof window.goPage === 'function') window.goPage('business-richman', true);
    return window.initBusinessRichman(options);
  };

  window.initBusinessRichman = function (options) {
    options = options || {};
    if (options.mode !== 'store' && typeof window.openBusinessIsland === 'function') return window.openBusinessIsland(options);
    var page = document.getElementById(PAGE_ID);
    if (!page) return Promise.resolve();
    var requestedMode = options.mode === 'store' && providers.store ? 'store' : 'card';
    var requestedRoute = requestedMode === 'store' ? options.tradeRoute || null : null;
    var sameGame = mode===requestedMode && tradeRoute===requestedRoute && activeOwner===userKey();
    if (options.resume && sameGame && state) { render(); return Promise.resolve(); }
    if (loadingPromise && !options.force && sameGame) return loadingPromise;
    var version = ++generation, owner = userKey();
    mode = requestedMode; tradeRoute = requestedRoute; activeOwner = owner; state = null; opening = false;
    labels = mode === 'card' ? cardLabels : Object.assign({}, cardLabels, providers[mode].labels);
    if (tradeRoute) Object.assign(labels, {
      title: tradeRoute.name+'商路',subtitle:'擲骰走訪兩家店，點亮'+tradeRoute.flag+'。',
      today:'商路任務',next:'下一站是哪家店？',roll:'擲骰前進',reset:'換一批店家'
    });
    exitAction = typeof options.onExit === 'function' ? options.onExit : null;
    installStyles();
    var view = tradeRoute ? mode+':'+tradeRoute.id : mode;
    if (page.dataset.ready !== view) {
      page.innerHTML = markup();
      page.dataset.ready = view;
    }
    updateTradeProgress();
    document.getElementById('business-richman-content').innerHTML = '<div class="br-empty"><h3>' + labels.loading + '</h3><p>' + labels.privateNote + '</p></div>';
    document.getElementById('business-richman-feedback').hidden = true;
    closeArrival();
    loadingPromise = (async function () {
      try {
        var tiles = await providers[mode].load();
        if (!isCurrent(version, owner)) return;
        state = createState(tiles);
        save();
        render();
      } catch (error) {
        if (!isCurrent(version, owner)) return;
        console.error('[business-richman] contact load failed:', error);
        var content = document.getElementById('business-richman-content');
        if (content) content.innerHTML = '<div class="br-empty"><h3>' + labels.loadFailed + '</h3><p>' + labels.retryNote + '</p><button type="button" onclick="window.retryBusinessRichman()">' + labels.retry + '</button></div>';
      } finally {
        if (version === generation) loadingPromise = null;
      }
    })();
    return loadingPromise;
  };

  window.rollBusinessRichman = roll;
  window.closeBusinessRichmanCard = closeArrival;
  window.openBusinessRichmanCard = async function () {
    var tile = state && state.arrived;
    if (!tile || opening || activeOwner !== userKey()) return;
    var version = generation, owner = activeOwner, onExit = exitAction, route = tradeRoute;
    if (!isCurrent(version, owner)) return;
    opening = true;
    closeArrival();
    var provider = providers[tile.type];
    try {
      if (provider && typeof provider.open === 'function') await provider.open(tile, {
        isCurrent:function(){return isCurrent(version,owner);},
        readyLabel:route && (route.visited.size+1>=route.goal?'點亮'+route.flag+'並回商盟地圖':'完成走訪・返回棋盤'),
        onBack:function(storeReady){
          if (version !== generation) return;
          if (owner === userKey() && (!route || route.isCurrent())) {
            if (route && storeReady===true && route.visit(tile.id)) return window.exitBusinessRichman(true);
            return window.openBusinessRichman({mode:tile.type,resume:true,onExit:onExit,tradeRoute:route});
          }
          window.goPage('home');
        }
      });
    } catch (error) {
      if (isCurrent(version,owner)) {
        var feedback = document.getElementById('business-richman-feedback');
        if (feedback) {
          feedback.hidden = false; feedback.textContent = error.message || labels.retryNote;
          var retry = document.createElement('button'); retry.type = 'button'; retry.className = 'br-reset'; retry.textContent = '重試開啟'; retry.onclick = window.openBusinessRichmanCard; feedback.appendChild(retry);
        }
      }
    } finally { if (version === generation) opening = false; }
  };
  window.retryBusinessRichman = function () { return window.initBusinessRichman({mode:mode,force:true,onExit:exitAction,tradeRoute:tradeRoute}); };
  window.leaveBusinessRichman = function () {
    generation++; loadingPromise = null; opening = false; closeArrival();
    if (state) state.rolling = false;
  };
  window.exitBusinessRichman = function (completed) {
    window.leaveBusinessRichman();
    if (exitAction) exitAction(completed===true); else window.goPage('home');
  };
  window.resetBusinessRichman = function () {
    if (state && state.rolling || opening) return;
    try { window.sessionStorage.removeItem(storageKey()); } catch (_) {}
    state = null;
    return window.retryBusinessRichman();
  };
})();
