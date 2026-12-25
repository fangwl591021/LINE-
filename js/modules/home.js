// js/modules/home.js
// 首頁資訊流模組：處理活動列表、商店設定、YouTube 嵌入與報名邏輯

const HomeModule = (function() {
    // === 1. 商店設定與快取邏輯 ===

    window.normalizeStoreSettings = function(raw) {
        if (!raw || raw.success === false) return null;
        if (raw.data && typeof raw.data === 'object') return raw.data;
        return raw;
    };

    window.getStoreSettingsCacheKey = function(networkId) {
        return 'ACTMASTER_STORE_SETTINGS_' + String(networkId || window.currentNetworkId || 'admin');
    };

    window.readCachedStoreSettings = function(networkId) {
        try {
            const raw = localStorage.getItem(window.getStoreSettingsCacheKey(networkId));
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    };

    window.writeCachedStoreSettings = function(settings, networkId) {
        const d = window.normalizeStoreSettings(settings);
        if (!d) return;
        d.networkId = networkId || d.networkId || window.currentNetworkId || 'admin';
        try {
            localStorage.setItem(window.getStoreSettingsCacheKey(d.networkId), JSON.stringify(d));
        } catch (e) {}
    };

    window.clearCachedStoreSettings = function(networkId) {
        try {
            localStorage.removeItem(window.getStoreSettingsCacheKey(networkId));
            localStorage.removeItem(window.getStoreSettingsCacheKey('admin'));
        } catch (e) {}
    };

    window.purgeLegacyStoreSettingsCache = function() {
        try {
            for (let i = localStorage.length - 1; i >= 0; i--) {
                const key = localStorage.key(i);
                if (!key || !key.startsWith('ACTMASTER_STORE_SETTINGS_')) continue;
                const raw = localStorage.getItem(key) || '';
                if (raw.includes('4-27')) localStorage.removeItem(key);
            }
        } catch (e) {}
    };

    window.isStoreToggleOn = function(value, fallback = true) {
        if (value === undefined || value === null || value === '') return fallback;
        return String(value).toLowerCase() !== 'false';
    };

    window.getYoutubeEmbedUrl = function(url) {
        const raw = String(url || '').trim();
        if (!raw) return '';
        let videoId = '';
        if (raw.includes('v=')) {
            videoId = raw.split('v=')[1].split('&')[0];
        } else if (raw.includes('youtu.be/')) {
            videoId = raw.split('youtu.be/')[1].split('?')[0];
        } else if (raw.includes('/embed/')) {
            videoId = raw.split('/embed/')[1].split('?')[0];
        }
        return videoId ? `https://www.youtube.com/embed/${videoId}` : '';
    };

    const HOME_PROFILE_DEFAULT_AVATAR = 'https://upload.wikimedia.org/wikipedia/commons/4/41/LINE_logo.svg';

    function parseUserSocials_() {
        try {
            const raw = window.currentUser?.socials || '';
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed.filter(Boolean);
            if (parsed && typeof parsed === 'object') return Object.keys(parsed).map(k => ({ t: k, u: parsed[k] }));
        } catch (e) {}
        return [];
    }

    function getHomeAvatarUrl_() {
        const userId = window.currentUserProfile?.userId || window.currentUser?.userId || '';
        const custom = parseUserSocials_().find(s => String(s.t || '').toUpperCase() === 'PROFILE_AVATAR');
        if (custom && custom.u) return custom.u;
        try {
            const cached = localStorage.getItem('ACTMASTER_HOME_AVATAR_' + userId);
            if (cached) return cached;
        } catch (e) {}
        return window.currentUserProfile?.pictureUrl || HOME_PROFILE_DEFAULT_AVATAR;
    }

    function normalizeHomeUserId_(value) {
        return String(value || '').trim();
    }

    window.isHomeProfileOwner = function() {
        const viewerIds = [
            window.currentUserProfile?.userId,
            window.currentUserProfile?.lineId,
            window.currentUserProfile?.sub
        ].map(normalizeHomeUserId_).filter(Boolean);
        const profileIds = [
            window.currentUser?.userId,
            window.currentUser?.lineId,
            window.currentUser?.line_id,
            window.currentUser?.rowId,
            window.currentUser?.row_id,
            window.currentUser?.pointLineId,
            window.currentUser?.point_line_id,
            window.currentUser?.legacyLineId,
            window.currentUser?.legacy_line_id
        ].map(normalizeHomeUserId_).filter(Boolean);
        if (!viewerIds.length || !profileIds.length) return false;
        return profileIds.some(id => viewerIds.includes(id));
    };

    window.updateHomeProfileOwnerControls = function() {
        const avatarBtn = document.getElementById('home-profile-avatar-button');
        const avatarBadge = document.getElementById('home-profile-avatar-edit-badge');
        if (avatarBadge) {
            avatarBadge.classList.add('hidden');
            avatarBadge.classList.remove('flex');
        }
        if (avatarBtn) {
            avatarBtn.classList.add('active:scale-95');
            avatarBtn.classList.remove('cursor-default');
        }
    };

    window.handleHomeAvatarClick = function() {
        window.openProfileRegistrationPanel?.();
    };

    function parseHomeBirthday_() {
        const raw = String(
            window.currentUser?.birthday ||
            window.currentUser?.birthdate ||
            window.currentUser?.birthDate ||
            window.currentUser?.Birthday ||
            window.currentUser?.['\u751f\u65e5'] ||
            window.currentUser?.['\u51fa\u751f\u5e74\u6708\u65e5'] ||
            document.getElementById('profile-birthday')?.value ||
            ''
        ).trim();
        if (!raw) return null;
        const match = raw.match(/(?:(\d{4})\D+)?(\d{1,2})\D+(\d{1,2})/);
        if (!match) return null;
        const year = Number(match[1]) || null;
        const month = Number(match[2]);
        const day = Number(match[3]);
        if (!month || !day) return null;
        return { year, month, day, raw };
    }

    function getHomeZodiac_(birthday) {
        if (!birthday) return null;
        const md = birthday.month * 100 + birthday.day;
        const ranges = [
            { max: 119, name: '\u6469\u7faf\u5ea7', symbol: '\u2651' },
            { max: 218, name: '\u6c34\u74f6\u5ea7', symbol: '\u2652' },
            { max: 320, name: '\u96d9\u9b5a\u5ea7', symbol: '\u2653' },
            { max: 419, name: '\u7261\u7f8a\u5ea7', symbol: '\u2648' },
            { max: 520, name: '\u91d1\u725b\u5ea7', symbol: '\u2649' },
            { max: 621, name: '\u96d9\u5b50\u5ea7', symbol: '\u264a' },
            { max: 722, name: '\u5de8\u87f9\u5ea7', symbol: '\u264b' },
            { max: 822, name: '\u7345\u5b50\u5ea7', symbol: '\u264c' },
            { max: 922, name: '\u8655\u5973\u5ea7', symbol: '\u264d' },
            { max: 1023, name: '\u5929\u79e4\u5ea7', symbol: '\u264e' },
            { max: 1122, name: '\u5929\u880d\u5ea7', symbol: '\u264f' },
            { max: 1221, name: '\u5c04\u624b\u5ea7', symbol: '\u2650' },
            { max: 1231, name: '\u6469\u7faf\u5ea7', symbol: '\u2651' }
        ];
        return ranges.find(item => md <= item.max) || ranges[0];
    }

    function refreshHomeZodiacButton_() {
        const btn = document.getElementById('home-zodiac-weekly-btn');
        if (!btn) return;
        const zodiac = getHomeZodiac_(parseHomeBirthday_());
        if (!zodiac) {
            btn.classList.add('hidden');
            btn.classList.remove('flex');
            return;
        }
        const iconEl = document.getElementById('home-zodiac-weekly-icon');
        const labelEl = document.getElementById('home-zodiac-weekly-label');
        if (iconEl) iconEl.textContent = zodiac.symbol;
        if (labelEl) labelEl.textContent = '\u4eca\u65e5';
        btn.title = zodiac.name + ' \u4eca\u65e5\u904b\u52e2';
        btn.classList.remove('hidden');
        btn.classList.add('flex');
    }

    function getWeekRangeLabel_() {
        const now = new Date();
        const day = now.getDay() || 7;
        const monday = new Date(now);
        monday.setDate(now.getDate() - day + 1);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        const fmt = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
        return `${fmt(monday)} - ${fmt(sunday)}`;
    }

    function getTodayLabel_() {
        const now = new Date();
        return `${now.getMonth() + 1}/${now.getDate()} \u4eca\u65e5`;
    }

    function getHomeChineseZodiac_(birthday) {
        if (!birthday || !birthday.year) return null;
        const animals = [
            ['\u7334', '\u6a5f\u667a\u8f49\u63db'],
            ['\u96de', '\u7d30\u7bc0\u638c\u63e1'],
            ['\u72d7', '\u4fe1\u4efb\u7dad\u8b77'],
            ['\u8c6c', '\u8cc7\u6e90\u6574\u5408'],
            ['\u9f20', '\u6a5f\u6703\u55c5\u89ba'],
            ['\u725b', '\u7a69\u5b9a\u63a8\u9032'],
            ['\u864e', '\u4e3b\u52d5\u958b\u5c40'],
            ['\u5154', '\u95dc\u4fc2\u67d4\u5316'],
            ['\u9f8d', '\u683c\u5c40\u653e\u5927'],
            ['\u86c7', '\u6df1\u5ea6\u5224\u65b7'],
            ['\u99ac', '\u884c\u52d5\u7bc0\u594f'],
            ['\u7f8a', '\u5354\u8abf\u5171\u5275']
        ];
        const item = animals[((Number(birthday.year) % 12) + 12) % 12];
        return { name: item[0], trait: item[1] };
    }

    function getHomeLifeNumber_(birthday) {
        if (!birthday || !birthday.year) return null;
        let digits = `${birthday.year}${String(birthday.month).padStart(2, '0')}${String(birthday.day).padStart(2, '0')}`;
        let total = digits.split('').reduce((sum, char) => sum + Number(char || 0), 0);
        while (total > 9) {
            total = String(total).split('').reduce((sum, char) => sum + Number(char || 0), 0);
        }
        const traits = {
            1: ['\u4e3b\u5c0e\u958b\u5c40', '\u5148\u628a\u8a71\u984c\u5e36\u5230\u660e\u78ba\u76ee\u6a19'],
            2: ['\u5354\u8abf\u9023\u7d50', '\u7528\u50be\u807d\u8207\u78ba\u8a8d\u964d\u4f4e\u5c0d\u65b9\u9632\u5099'],
            3: ['\u8868\u9054\u64f4\u6563', '\u628a\u670d\u52d9\u8aaa\u6210\u5bb9\u6613\u8f49\u8ff0\u7684\u77ed\u53e5'],
            4: ['\u7d50\u69cb\u843d\u5730', '\u628a\u627f\u8afe\u8b8a\u6210\u6e05\u695a\u6642\u9593\u8207\u6b65\u9a5f'],
            5: ['\u8b8a\u901a\u63a2\u8a62', '\u591a\u554f\u4e00\u500b\u4f7f\u7528\u5834\u666f\u518d\u7d66\u5efa\u8b70'],
            6: ['\u670d\u52d9\u4fe1\u4efb', '\u5148\u8b93\u5c0d\u65b9\u611f\u5230\u88ab\u7167\u9867'],
            7: ['\u5206\u6790\u6df1\u6316', '\u5c11\u4e00\u9ede\u63a8\u92b7\uff0c\u591a\u4e00\u9ede\u5224\u65b7\u8207\u8b49\u64da'],
            8: ['\u6210\u6548\u5c0e\u5411', '\u7528\u6578\u5b57\u8207\u7d50\u679c\u8aaa\u660e\u50f9\u503c'],
            9: ['\u8996\u91ce\u6574\u5408', '\u628a\u5408\u4f5c\u653e\u5728\u66f4\u5927\u7684\u4e92\u5229\u8108\u7d61\u88e1']
        };
        const item = traits[total] || traits[4];
        return { number: total, theme: item[0], tip: item[1] };
    }

    window.getZodiacProfileForBirthday = function(rawBirthday) {
        const raw = String(rawBirthday || "").trim();
        const match = raw.match(/(?:(\d{4})\D+)?(\d{1,2})\D+(\d{1,2})/);
        if (!match) return null;
        const birthday = { year: Number(match[1]) || null, month: Number(match[2]), day: Number(match[3]) };
        if (!birthday.month || !birthday.day) return null;
        return { zodiac: getHomeZodiac_(birthday), chinese: getHomeChineseZodiac_(birthday), life: getHomeLifeNumber_(birthday) };
    };

    function hashHomeFortuneSeed_(text) {
        let hash = 0;
        for (let i = 0; i < text.length; i++) {
            hash = ((hash << 5) - hash) + text.charCodeAt(i);
            hash |= 0;
        }
        return Math.abs(hash);
    }

    function buildTodayFortune_(birthday, zodiac) {
        const chinese = getHomeChineseZodiac_(birthday);
        const life = getHomeLifeNumber_(birthday);
        const now = new Date();
        const seed = hashHomeFortuneSeed_([
            now.getFullYear(),
            now.getMonth() + 1,
            now.getDate(),
            zodiac?.name || '',
            chinese?.name || '',
            life?.number || ''
        ].join('-'));
        const themes = ['\u7a69\u4e2d\u4e3b\u52d5', '\u5148\u6696\u5f8c\u63a8', '\u6574\u7406\u4eba\u8108', '\u805a\u7126\u6210\u4ea4', '\u5408\u4f5c\u88dc\u4f4d', '\u6e05\u695a\u8868\u9054'];
        const openings = [
            '\u4eca\u5929\u9069\u5408\u5148\u628a\u95dc\u4fc2\u9806\u4e00\u904d\uff0c\u518d\u9032\u884c\u660e\u78ba\u9080\u7d04\u3002',
            '\u4eca\u5929\u4e0d\u5fc5\u6025\u8457\u6210\u4ea4\uff0c\u5148\u628a\u5c0d\u65b9\u9700\u6c42\u8aaa\u6e05\u695a\u6703\u66f4\u6709\u6548\u3002',
            '\u4eca\u5929\u9069\u5408\u8655\u7406\u6c92\u6709\u56de\u8986\u7684\u7dda\u7d22\uff0c\u7528\u66f4\u5177\u9ad4\u7684\u554f\u984c\u91cd\u65b0\u958b\u5c40\u3002',
            '\u4eca\u5929\u9069\u5408\u628a\u540d\u7247\u8cc7\u6599\u8f49\u6210\u4e0b\u4e00\u6b65\uff0c\u4e0d\u8981\u53ea\u6536\u85cf\u4e0d\u8ddf\u9032\u3002'
        ];
        const theme = themes[seed % themes.length];
        const opening = openings[Math.floor(seed / 3) % openings.length];
        const zodiacText = zodiac ? `${zodiac.name}\u5e36\u4f86\u7684\u91cd\u9ede\u662f\u4eba\u969b\u7bc0\u594f` : '\u661f\u5ea7\u8cc7\u6599\u5c1a\u672a\u5b8c\u6574';
        const animalText = chinese ? `\u751f\u8096${chinese.name}\u504f\u5411\u300c${chinese.trait}\u300d` : '\u751f\u8096\u9700\u8981\u5b8c\u6574\u51fa\u751f\u5e74\u624d\u80fd\u63a8\u7b97';
        const lifeText = life ? `\u751f\u547d\u9748\u6578 ${life.number}\u7684\u4e3b\u984c\u662f\u300c${life.theme}\u300d` : '\u751f\u547d\u9748\u6578\u9700\u8981\u5b8c\u6574\u751f\u65e5\u624d\u80fd\u63a8\u7b97';
        const lifeAction = life ? life.tip : '\u5148\u5230\u8a2d\u5b9a\u88dc\u9f4a\u51fa\u751f\u5e74\u6708\u65e5';
        return {
            title: theme,
            meta: [
                zodiac ? zodiac.name : '',
                chinese ? `\u751f\u8096${chinese.name}` : '',
                life ? `\u9748\u6578${life.number}` : ''
            ].filter(Boolean).join(' \u00b7 ') || '\u8cc7\u6599\u5f85\u88dc',
            summary: `${opening}${zodiacText}\uff0c${animalText}\uff0c${lifeText}\u3002\u4eca\u5929\u7684\u95dc\u9375\u662f\u628a\u300c\u6709\u8208\u8da3\u300d\u8f49\u6210\u300c\u6709\u4e0b\u4e00\u6b65\u300d\u3002`,
            action: [
                `1. \u5f9e\u540d\u7247\u9177\u6216 CRM \u6311\u51fa ${2 + (seed % 3)} \u4f4d\u4eca\u5929\u6700\u503c\u5f97\u806f\u7e6b\u7684\u5c0d\u8c61\u3002`,
                `2. ${lifeAction}\uff0c\u8b93\u5c0d\u65b9\u4e0d\u9700\u8981\u81ea\u5df1\u731c\u4f60\u7684\u50f9\u503c\u3002`,
                '3. \u7d66\u51fa\u4e00\u500b\u5f88\u5c0f\u7684\u4e0b\u4e00\u6b65\uff1a\u56de\u8986\u4e00\u500b\u554f\u984c\u3001\u7d04 10 \u5206\u9418\uff0c\u6216\u6536\u4e00\u4efd\u7c21\u77ed\u8cc7\u6599\u3002'
            ].join('\n'),
            date: getTodayLabel_()
        };
    }

    function buildWeeklyZodiacForecast_(zodiac) {
        const bank = {
            '\u7261\u7f8a\u5ea7': ['主動開局', '本周適合把停在觀望階段的客戶往前推一步。你的優勢在於行動快、決斷清楚，但要避免一開始就太急著成交。先用簡短明確的方案降低對方思考成本，再提出一個容易答應的小行動。', '1. 從收藏名片挑出 3 位最近有互動但尚未約談的人。\n2. 用一句話說明你能幫他解決什麼問題，再附上自己的數位名片。\n3. 對有回應的人安排一次 15 分鐘通話或碰面，不要只停在傳訊息。'],
            '\u91d1\u725b\u5ea7': ['穩定累積', '本周重點不是衝刺，而是把信任感做厚。你適合從既有客戶、老朋友、熟識店家開始，把服務流程、案例、價格或合作方式說清楚。越具體、越有憑據，對方越容易放心。', '1. 整理 3 位高信任客戶，補齊電話、職業、需求與下一步。\n2. 傳送一段清楚的服務說明，避免只傳圖片或口號。\n3. 追蹤對方是否需要報價、預約、活動資訊或轉介紹。'],
            '\u96d9\u5b50\u5ea7': ['訊息流動', '本周適合提高溝通密度，讓更多人知道你正在做什麼。你的優勢是反應快、會連結資訊，但要避免訊息太零散。把想說的內容整理成可轉傳、可理解、可回覆的一段話會更有效。', '1. 把本周主推的服務整理成 80 字內的邀約文。\n2. 從 CRM 找 5 位可能有興趣的人，用收件匣或名片分享發送。\n3. 對回覆者立刻標記意向，安排下一步，不要讓對話散掉。'],
            '\u5de8\u87f9\u5ea7': ['關係修復', '本周適合喚醒沉睡客戶與舊人脈。你不需要一開始就推銷，先用關心與近況開場，讓對方感覺你記得他。成交或合作會從關係回溫之後自然出現。', '1. 找出 3 位超過 30 天未互動但關係不錯的客戶。\n2. 先問近況或提醒一個對方可能需要的資訊。\n3. 若對方有回覆，再補上名片、優惠券或活動邀請。'],
            '\u7345\u5b50\u5ea7': ['亮點展示', '本周適合把你的成果與專業公開呈現。不要只說自己很專業，要讓客戶看到具體案例、照片、活動或客戶回饋。越有畫面，越容易讓人願意轉傳與介紹。', '1. 選一個最有代表性的案例或活動，整理成一張可分享內容。\n2. 更新自己的名片封面與服務文字，讓第一眼更有說服力。\n3. 主動發給 3 位可能幫你轉介紹的人，請他們給回饋或推薦。'],
            '\u8655\u5973\u5ea7': ['流程校準', '本周適合做資料清理與跟進節奏調整。你只要把名片資料補齊、標籤整理好、下一步排清楚，後續成交率就會提升。避免一邊新增資料、一邊讓舊資料失去管理。', '1. 檢查收藏名片中缺電話、缺公司或缺標籤的資料。\n2. 將重點客戶補上狀態：待聯絡、已回覆、可邀約或暫緩。\n3. 為前 5 位客戶設定下一次跟進日期。'],
            '\u5929\u79e4\u5ea7': ['合作平衡', '本周適合談合作、互惠與資源交換。不要只單方面提供幫助，要清楚說出彼此能交換什麼價值。適合找供應商、店家、講師、社群主或活動主辦方建立合作。', '1. 從 CRM 找出 3 位可能互補的合作對象。\n2. 準備一段合作提案：你提供什麼、對方得到什麼、下一步怎麼做。\n3. 約一次短談，先談小型合作，不要一開始就談太大。'],
            '\u5929\u880d\u5ea7': ['深度突破', '本周適合處理關鍵客戶的真正需求。與其廣發訊息，不如挑少數高價值對象深入了解。你要問出對方真正卡住的地方，再提供精準方案。', '1. 選出 1 到 3 位最有成交可能的客戶。\n2. 問對方目前最困擾的問題、時間點與預算範圍。\n3. 依答案整理一份個別建議，不要發罐頭訊息。'],
            '\u5c04\u624b\u5ea7': ['拓展視野', '本周適合走出去，參加活動、跨圈交流、把服務帶到新的場域。你會在新的連結中找到機會，但要記得把新認識的人立刻建檔，不然機會很容易流失。', '1. 找一場近期活動或社群聚會參與或分享。\n2. 新認識的人當天就掃名片或建立 CRM 記錄。\n3. 24 小時內發出第一則跟進訊息，延遲太久熱度會下降。'],
            '\u6469\u7faf\u5ea7': ['目標落地', '本周適合把業績目標拆成清楚步驟。你不缺耐心，缺的是把機會排序。先處理最接近成交、最有資源、最值得追的人，會比平均用力有效。', '1. 列出 3 位最可能成交或合作的對象。\n2. 為每一位設定下一步：電話、邀約、報價、寄資料或活動邀請。\n3. 每天確認一次是否完成，不要讓名單只停在收藏。'],
            '\u6c34\u74f6\u5ea7': ['創新連結', '本周適合用新工具、新內容或新活動打開對話。你可以把數位名片、收件匣、站內公告或活動連結當作開場，讓對方感覺不是一般推銷，而是有新價值可以看。', '1. 更新一段有新鮮感的名片服務說明或活動資訊。\n2. 用站內訊息或數位名片發給 5 位適合的人。\n3. 觀察誰有互動，再把對方標記成可邀約或可合作。'],
            '\u96d9\u9b5a\u5ea7': ['感受共鳴', '本周適合用故事與體驗建立信任。你不一定要把功能講滿，而是要讓對方感受到你理解他的處境。真實案例、客戶回饋、服務前後差異會比硬銷更有效。', '1. 整理一段你幫客戶解決問題的真實故事。\n2. 發給 3 位可能有類似需求的人，先問是否有遇過這種情況。\n3. 對有共鳴的人再補上方案與預約方式。']
        };
        const item = bank[zodiac.name] || ['穩定推進', '本周適合整理資料並主動跟進，讓機會不要停在名片裡。先把客戶分成可邀約、待觀察、需補資料三類，再針對最有機會的人安排下一步。', '1. 選三位最值得跟進的客戶。\n2. 補齊資料與標籤。\n3. 設定本周內要完成的下一個動作。'];
        return {
            title: item[0],
            summary: item[1],
            action: item[2],
            week: getWeekRangeLabel_()
        };
    }

    window.closeWeeklyZodiacModal = function() {
        document.getElementById('weekly-zodiac-modal')?.classList.add('hidden');
    };

    window.openTodayFortune = function() {
        const birthday = parseHomeBirthday_();
        const zodiac = getHomeZodiac_(birthday);
        if (!zodiac) return;
        const forecast = buildTodayFortune_(birthday, zodiac);
        const modal = document.getElementById('weekly-zodiac-modal');
        if (!modal) return;
        const iconEl = document.getElementById('weekly-zodiac-icon');
        const titleEl = document.getElementById('weekly-zodiac-title');
        const weekEl = document.getElementById('weekly-zodiac-week');
        const themeLabelEl = document.getElementById('weekly-zodiac-theme-label');
        const summaryLabelEl = document.getElementById('weekly-zodiac-summary-label');
        const actionLabelEl = document.getElementById('weekly-zodiac-action-label');
        const themeEl = document.getElementById('weekly-zodiac-theme');
        const summaryEl = document.getElementById('weekly-zodiac-summary');
        const actionEl = document.getElementById('weekly-zodiac-action');
        if (iconEl) iconEl.textContent = zodiac.symbol;
        if (titleEl) titleEl.textContent = '\u4eca\u65e5\u904b\u52e2';
        if (weekEl) weekEl.textContent = `${forecast.date} \u00b7 ${forecast.meta}`;
        if (themeLabelEl) themeLabelEl.textContent = '\u4eca\u65e5\u4e3b\u984c';
        if (summaryLabelEl) summaryLabelEl.textContent = '\u7d9c\u5408\u89e3\u8b80';
        if (actionLabelEl) actionLabelEl.textContent = '\u4eca\u65e5\u5efa\u8b70';
        if (themeEl) themeEl.textContent = forecast.title;
        if (summaryEl) summaryEl.textContent = forecast.summary;
        if (actionEl) actionEl.textContent = forecast.action;
        modal.classList.remove('hidden');
    };

    window.openHomeZodiacFortune = function() {
        const birthday = parseHomeBirthday_();
        const zodiac = getHomeZodiac_(birthday);
        if (!zodiac) {
            if (window.showToast) window.showToast('請先在會員註冊填寫生日，才能查看星座運勢', true);
            if (typeof window.openProfileRegistrationPanel === 'function') window.openProfileRegistrationPanel();
            return;
        }
        window.openTodayFortune();
    };
    window.openWeeklyZodiac = function() {
        const birthday = parseHomeBirthday_();
        const zodiac = getHomeZodiac_(birthday);
        if (!zodiac) return;
        const forecast = buildWeeklyZodiacForecast_(zodiac);
        const modal = document.getElementById('weekly-zodiac-modal');
        if (!modal) return;
        const iconEl = document.getElementById('weekly-zodiac-icon');
        const titleEl = document.getElementById('weekly-zodiac-title');
        const weekEl = document.getElementById('weekly-zodiac-week');
        const themeEl = document.getElementById('weekly-zodiac-theme');
        const summaryEl = document.getElementById('weekly-zodiac-summary');
        const actionEl = document.getElementById('weekly-zodiac-action');
        if (iconEl) iconEl.textContent = zodiac.symbol;
        if (titleEl) titleEl.textContent = `${zodiac.name}本周運勢`;
        if (weekEl) weekEl.textContent = forecast.week;
        if (themeEl) themeEl.textContent = forecast.title;
        if (summaryEl) summaryEl.textContent = forecast.summary;
        if (actionEl) actionEl.textContent = forecast.action;
        modal.classList.remove('hidden');
    };

    let homeInviteCache = null;
    const homeInviteOwners = new WeakMap();
    window.buildHomeInviteUrl = async function() {
        const actor = window.currentUserProfile?.userId || '';
        const token = window.liff?.isLoggedIn?.() ? window.liff.getAccessToken?.() || '' : '';
        if (!actor || !token || typeof window.createSignedFriendInvite !== 'function') return '';
        if (!homeInviteCache || homeInviteCache.actor !== actor || homeInviteCache.token !== token || homeInviteCache.until <= Date.now()) {
            const cache = { actor, token, until: Date.now() + 5 * 60 * 1000, promise: null };
            cache.promise = window.createSignedFriendInvite().catch(error => {
                if (homeInviteCache === cache) homeInviteCache = null;
                throw error;
            });
            homeInviteCache = cache;
        }
        return homeInviteCache.promise;
    };

    window.openProfileRegistrationPanel = function() {
        if (typeof window.goPage === 'function') window.goPage('admin-settings');
        setTimeout(function() {
            if (window.currentPage !== 'admin-settings') return;
            if (typeof window.prepareRegistrationInputs === 'function') window.prepareRegistrationInputs();
            const details = document.getElementById('details-profile-registration');
            if (details) {
                details.open = true;
                try { details.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { details.scrollIntoView(); }
            }
        }, 80);
    };
    function getHomeProfileCardId_() {
        const card = window.currentUserCard || {};
        return String(card.rowId || card.cardRowId || card.id || card['rowId'] || '').trim();
    }

    window.refreshHomeSocialLikeWidget = function() {};

    window.openHomeBusinessIntent = async function() {
        if (typeof window.openMyCardDetail === 'function') {
            await window.openMyCardDetail();
            setTimeout(() => window.switchTab?.('business'), 50);
            return;
        }
        window.openMyCardSettings?.();
    };

    window.openHomeFateTags = async function() {
        if (typeof window.openMyCardDetail === 'function') {
            await window.openMyCardDetail();
            setTimeout(() => window.switchTab?.('tags'), 50);
            return;
        }
        window.openMyCardSettings?.();
    };

    window.openHomeAiMatchInterest = function() {
        const box = document.getElementById('home-ai-match-interest-summary');
        if (box?.dataset.target === 'business') return window.openHomeBusinessIntent?.();
        window.matchmakePoolScope = 'public';
        window.goPage?.('matchmake');
        window.setMatchmakePoolScope?.('public');
    };

    function getHomeAiInterestPreviewCount_() {
        try {
            const params = typeof window.readActmasterInitialParams === 'function'
                ? window.readActmasterInitialParams()
                : new URLSearchParams(window.location.search || '');
            const raw = Number(params.get('simulateAiInterest') || 0);
            if (!Number.isFinite(raw) || raw < 1) return 0;
            return Math.min(99, Math.floor(raw));
        } catch (error) {
            return 0;
        }
    }

    window.loadHomeAiMatchInterestSummary = async function() {
        const box = document.getElementById('home-ai-match-interest-summary');
        const icon = document.getElementById('home-ai-match-interest-icon');
        const title = document.getElementById('home-ai-match-interest-title');
        const note = document.getElementById('home-ai-match-interest-note');
        if (!box || !title || !note || typeof window.fetchAPI !== 'function') return null;
        try {
            const previewCount = getHomeAiInterestPreviewCount_();
            const simulated = previewCount > 0;
            const res = simulated
                ? { data: { interestCount: previewCount, eligibleForAiInterest: true } }
                : await window.fetchAPI('getAiMatchInterestSummary', {}, true);
            const data = res?.data || res;
            const count = Math.max(0, Number(data?.interestCount || 0) || 0);
            const eligible = data?.eligibleForAiInterest === true;
            if (count > 0) {
                box.dataset.target = 'interest';
                if (icon) icon.textContent = 'favorite';
                title.textContent = (simulated ? '模擬顯示｜' : '') + '有 ' + count + ' 人對你感興趣';
                note.textContent = simulated ? 'TONYFANG 模擬預覽，不影響真實關注數' : '來自全網商脈 AI 配對的真人關注';
                box.classList.add('border-pink-100', 'bg-pink-50');
                box.classList.remove('border-emerald-100', 'bg-emerald-50');
            } else if (eligible) {
                box.dataset.target = 'business';
                if (icon) icon.textContent = 'auto_awesome';
                title.textContent = '讓 AI 為你增加曝光';
                note.textContent = '尚無新關注，完善合作需求可提高媒合機會';
            } else {
                box.dataset.target = 'business';
                if (icon) icon.textContent = 'person_add';
                title.textContent = '你想讓誰找到你？';
                note.textContent = '建立您的 AI 業務需求';
            }
            box.classList.remove('hidden');
            window.refreshHomeAiAssistant?.();
            return data;
        } catch (error) {
            console.warn('[home] AI match interest summary skipped:', error?.message || error);
            box.classList.add('hidden');
            return null;
        }
    };

    const HOME_AI_ASSISTANT_POSITION_KEY = 'ACTMASTER_HOME_AI_ASSISTANT_POSITION_V1';
    const HOME_AI_ASSISTANT_VARIETY_KEY = 'ACTMASTER_HOME_AI_ASSISTANT_VARIETY_V1';
    const HOME_AI_ASSISTANT_MOTIONS = ['float', 'bounce', 'sway', 'peek'];
    const HOME_AI_ASSISTANT_TITLES = Object.freeze({
        loading: 'AI 商脈小助手',
        myCard: '我的名片',
        businessIntent: 'AI 業務需求',
        fateTags: '五大標籤',
        interest: 'AI 人脈交流圈',
        publicNetwork: '全網商脈公開設定',
        cardFolder: '收藏名片',
        ownSearch: '從我的人脈找',
        publicSearch: '從全網商脈找',
        aiSuggest: 'AI 建議',
        fortuneMatches: '今日運勢人脈推薦'
    });
    const HOME_AI_ASSISTANT_COPY = Object.freeze({
        loading: [
            '正在讀取你的商脈資料，完成後我會提供正確建議。',
            '我正在整理你的名片與業務需求，請稍候一下。'
        ],
        myCard: [
            '尚未建立本人名片，先完成名片才能啟用個人化建議。',
            '先建立本人名片，AI 才能理解你的專業與需求。',
            '你的帳號目前沒有本人名片，點我前往建立。',
            '建立數位名片，是啟用 AI 商脈的第一步。'
        ],
        businessIntent: [
            '本人名片已建立，下一步請填寫 AI 業務需求。',
            '尚未填寫「我能提供、我正在尋找、我希望合作」。',
            '建立 AI 業務需求，讓媒合條件更明確。',
            '你想讓誰找到你？先補上你的業務需求。'
        ],
        fateTags: [
            '五大標籤尚未完整，點我查看並補齊。',
            '補齊五大標籤，能讓後續媒合更了解你的特質。'
        ],
        interest: [
            '已收到關注，點我進入全網商脈查看媒合機會。',
            '你的公開名片已收到關注，可繼續查看全網媒合。',
            '系統偵測到真人關注，前往全網商脈尋找可能對象。',
            '有人透過 AI 配對關注你，點我繼續媒合。'
        ],
        publicNetwork: [
            '查看本人名片的公開資格與參與設定。',
            '點我前往全網商脈公開設定。'
        ],
        cardFolder: [
            '目前可分析的收藏名片較少，先到收藏名片新增人脈。',
            '收藏名片還不足 5 張，增加名片可建立更多人脈線索。',
            '先累積收藏名片，再從你的私有人脈中尋找合作對象。',
            '到收藏名片加入新夥伴，讓人脈搜尋資料更完整。'
        ],
        ownSearch: [
            '先從你已收藏的人脈中尋找合適的合作對象。',
            '點我回到「你現在想找誰」，從我的人脈開始搜尋。'
        ],
        publicSearch: [
            '你的公開資料已就緒，可以從全網商脈尋找合作對象。',
            '點我回到「你現在想找誰」，搜尋全網商脈。'
        ],
        aiSuggest: [
            '資料已完成，讓 AI 建議目前最值得認識的合作對象。',
            '不知道先找誰？點我使用 AI 建議。'
        ],
        fortuneMatches: [
            '正在整理今天最值得接觸的三位對象。'
        ]
    });
    let homeAiAssistantDrag_ = null;
    let suppressHomeAiAssistantClick_ = false;
    let homeAiAssistantCycleTimer_ = null;
    let homeAiFortuneMatchState_ = null;
    let homeAiFortuneMatchPromise_ = null;

    function readHomeAiAssistantVariety_() {
        try {
            return JSON.parse(localStorage.getItem(HOME_AI_ASSISTANT_VARIETY_KEY) || '{}') || {};
        } catch (e) {
            return {};
        }
    }

    function saveHomeAiAssistantVariety_(state) {
        try {
            localStorage.setItem(HOME_AI_ASSISTANT_VARIETY_KEY, JSON.stringify(state));
        } catch (e) {}
    }

    function chooseHomeAiAssistantAction_(actions, widget, rotate) {
        const available = Array.from(new Set(actions)).filter(action => HOME_AI_ASSISTANT_COPY[action]);
        if (!available.length) return 'loading';
        if (!rotate && available.includes(widget.dataset.action)) return widget.dataset.action;
        const state = readHomeAiAssistantVariety_();
        const previous = String(state.action || '');
        let index = Math.floor(Math.random() * available.length);
        if (available.length > 1 && available[index] === previous) index = (index + 1) % available.length;
        state.action = available[index];
        saveHomeAiAssistantVariety_(state);
        return available[index];
    }

    function chooseHomeAiAssistantCopy_(action, widget, rotate) {
        const choices = HOME_AI_ASSISTANT_COPY[action] || HOME_AI_ASSISTANT_COPY.loading;
        if (!rotate && widget.dataset.copyAction === action && widget.dataset.copyText) return widget.dataset.copyText;
        const state = readHomeAiAssistantVariety_();
        const previous = Number(state.copy?.[action] ?? -1);
        let index = Math.floor(Math.random() * choices.length);
        if (choices.length > 1 && index === previous) index = (index + 1) % choices.length;
        state.copy = { ...(state.copy || {}), [action]: index };
        saveHomeAiAssistantVariety_(state);
        widget.dataset.copyAction = action;
        widget.dataset.copyText = choices[index];
        return choices[index];
    }

    function rotateHomeAiAssistantMotion_(widget) {
        const state = readHomeAiAssistantVariety_();
        const previous = Number(state.motion ?? -1);
        let index = Math.floor(Math.random() * HOME_AI_ASSISTANT_MOTIONS.length);
        if (HOME_AI_ASSISTANT_MOTIONS.length > 1 && index === previous) index = (index + 1) % HOME_AI_ASSISTANT_MOTIONS.length;
        state.motion = index;
        saveHomeAiAssistantVariety_(state);
        widget.dataset.motion = HOME_AI_ASSISTANT_MOTIONS[index];
    }

    function resolveHomeAiAssistantOwnCards_() {
        const authoritativeCard = window.subsiteHomeFastData?.cards?.ownCard || null;
        const authoritativeRowId = String(authoritativeCard?.rowId || authoritativeCard?.id || authoritativeCard?.['rowId'] || '');
        const candidates = [
            authoritativeCard,
            window.currentUserCard,
            ...(Array.isArray(window.myCards) ? window.myCards : []),
            ...(Array.isArray(window.allCards) ? window.allCards : [])
        ].filter(Boolean);
        const seen = new Set();
        return candidates.filter(card => {
            const key = String(card.rowId || card.id || card['rowId'] || '');
            const isAuthoritative = !!authoritativeRowId && key === authoritativeRowId;
            if (!isAuthoritative && !isOwnStaticProfileCard_(card)) return false;
            if (key && seen.has(key)) return false;
            if (key) seen.add(key);
            return true;
        });
    }

    function resolveHomeAiAssistantOwnCard_() {
        return resolveHomeAiAssistantOwnCards_()[0] || null;
    }

    function readHomeAiAssistantConfigs_(cards) {
        return cards.flatMap(card => [card['自訂名片設定'], card.customConfig, card.custom_config])
            .filter(value => value !== null && value !== undefined && value !== '')
            .map(value => {
                try {
                    const parsed = typeof value === 'string' ? JSON.parse(value || '{}') : value;
                    return parsed && typeof parsed === 'object' ? parsed : {};
                } catch (e) {
                    return {};
                }
            });
    }

    function buildHomeAiAssistantHealth_() {
        const cards = resolveHomeAiAssistantOwnCards_();
        const card = cards[0] || null;
        const hasLoadedCardData = !!window.subsiteHomeFastData
            || !!window.currentUserCard
            || (Array.isArray(window.allCards) && window.allCards.length > 0);
        if (!card) {
            return {
                loading: !hasLoadedCardData,
                hasMyCard: false,
                fateTagCount: 0,
                missingFateTags: ['個性', '興趣', '財富', '健康', '事業'],
                businessIntentCount: 0,
                missingBusinessIntent: ['我能提供', '我正在尋找', '我希望合作'],
                collectedCardCount: 0,
                hasInterest: false
            };
        }
        const fateTagDefs = [
            ['個性', ['personality', '個性']],
            ['興趣', ['hobbies', '興趣']],
            ['財富', ['wealth', '財富']],
            ['健康', ['health', '健康']],
            ['事業', ['career', '事業']]
        ];
        const missingFateTags = fateTagDefs.filter(([, keys]) => !cards.some(item =>
            keys.some(key => String(item?.[key] || '').trim())
        )).map(([label]) => label);
        const configs = readHomeAiAssistantConfigs_(cards);
        const intents = configs
            .map(config => config.businessIntent)
            .filter(intent => intent && typeof intent === 'object');
        const businessFields = [
            ['我能提供', 'offer'],
            ['我正在尋找', 'seek'],
            ['我希望合作', 'collaboration']
        ];
        const missingBusinessIntent = businessFields.filter(([, key]) =>
            !intents.some(intent => String(intent?.[key] || '').trim())
        ).map(([label]) => label);
        const sourceCards = Array.isArray(window.harvestCards) && window.harvestCards.length
            ? window.harvestCards
            : (Array.isArray(window.allCards) ? window.allCards : []);
        const collectedCards = sourceCards.filter(item => {
            const sourceType = String(item?.sourceType || item?.source_type || item?.['名片來源'] || '').trim();
            const crmStatus = String(item?.crmStatus || item?.crm_status || '').trim();
            return !isOwnStaticProfileCard_(item)
                && sourceType !== 'self_profile'
                && sourceType !== 'video_profile'
                && sourceType !== 'referral_placeholder'
                && crmStatus !== '個人名片';
        });
        const interestTitle = String(document.getElementById('home-ai-match-interest-title')?.textContent || '');
        const visibility = String(card.visibility || '').toLowerCase();
        const aiReviewStatus = String(card.aiReviewStatus || card.ai_review_status || '').toLowerCase();
        const primaryConfig = readHomeAiAssistantConfigs_([card])[0] || configs[0] || {};
        const poolEligible = card.poolEligible === true || card.pool_eligible === true;
        const configPublicReady = primaryConfig.isPrivate === false
            && primaryConfig.safetyReview?.pass === true;
        const serverPublicReady = visibility === 'public'
            && poolEligible
            && aiReviewStatus === 'passed';
        return {
            loading: false,
            hasMyCard: true,
            fateTagCount: 5 - missingFateTags.length,
            missingFateTags,
            businessIntentCount: 3 - missingBusinessIntent.length,
            missingBusinessIntent,
            collectedCardCount: collectedCards.length,
            hasInterest: /有\s*\d+\s*人對你感興趣/.test(interestTitle),
            visibility,
            poolEligible,
            aiReviewStatus,
            publicReady: configPublicReady || serverPublicReady
        };
    }

    function getHomeAiFortuneBusinessIntent_() {
        const configs = readHomeAiAssistantConfigs_(resolveHomeAiAssistantOwnCards_());
        return configs.map(config => config.businessIntent)
            .find(intent => intent && typeof intent === 'object') || {};
    }

    function getHomeAiFortuneMatchCard_(match) {
        if (match?.card) return match.card;
        const rowId = String(match?.rowId || '');
        return (Array.isArray(window.allCards) ? window.allCards : [])
            .find(card => String(card?.rowId || card?.id || '') === rowId) || null;
    }

    function getHomeAiFortuneMatchName_(match) {
        const card = getHomeAiFortuneMatchCard_(match);
        return String(card?.['姓名'] || card?.name || card?.title || '一位合適夥伴').trim();
    }

    async function requestHomeAiFortuneMatches_(scope, query, businessIntent) {
        const response = await window.fetchAPI('matchmakeContacts', {
            currentUser: window.currentUser,
            query,
            businessIntent,
            poolScope: scope,
            currentCardRowId: resolveHomeAiAssistantOwnCard_()?.rowId || ''
        }, true);
        const rows = Array.isArray(response)
            ? response
            : (Array.isArray(response?.data) ? response.data : []);
        return rows;
    }

    async function ensureHomeAiFortuneMatches_(health) {
        const birthday = parseHomeBirthday_();
        const zodiac = getHomeZodiac_(birthday);
        if (!zodiac || health.loading || !health.hasMyCard) return null;
        if (health.collectedCardCount < 1 && !health.publicReady) return null;
        const forecast = buildTodayFortune_(birthday, zodiac);
        if (homeAiFortuneMatchState_?.date === forecast.date) return homeAiFortuneMatchState_;
        if (homeAiFortuneMatchPromise_) return homeAiFortuneMatchPromise_;
        const businessIntent = getHomeAiFortuneBusinessIntent_();
        const query = [
            '今日運勢人脈推薦 ' + forecast.date,
            '今日主題：' + forecast.title,
            '運勢摘要：' + forecast.summary,
            '請結合我的業務需求，推薦今天最值得主動接觸的三位對象，理由必須具體且可立即行動。'
        ].join('；');
        homeAiFortuneMatchPromise_ = (async () => {
            const combined = [];
            const seen = new Set();
            const addRows = rows => rows.forEach(match => {
                const rowId = String(match?.rowId || '');
                if (!rowId || seen.has(rowId) || combined.length >= 3) return;
                seen.add(rowId);
                combined.push(match);
            });
            let primaryScope = health.collectedCardCount > 0 ? 'own' : 'public';
            try {
                addRows(await requestHomeAiFortuneMatches_(primaryScope, query, businessIntent));
            } catch (error) {
                console.warn('[home] own fortune matchmaking skipped:', error?.message || error);
            }
            if (combined.length < 3 && primaryScope === 'own' && health.publicReady) {
                try {
                    addRows(await requestHomeAiFortuneMatches_('public', query, businessIntent));
                } catch (error) {
                    console.warn('[home] public fortune matchmaking skipped:', error?.message || error);
                }
            }
            homeAiFortuneMatchState_ = {
                date: forecast.date,
                forecast,
                query,
                businessIntent,
                matches: combined.slice(0, 3)
            };
            window.homeAiFortuneMatches = homeAiFortuneMatchState_;
            return homeAiFortuneMatchState_;
        })().finally(() => {
            homeAiFortuneMatchPromise_ = null;
        });
        return homeAiFortuneMatchPromise_;
    }

    function openHomeAiFortuneMatches_() {
        const state = homeAiFortuneMatchState_;
        if (!state?.matches?.length) return window.openTodayFortune?.();
        window.openTodayFortune?.();
        const title = document.getElementById('weekly-zodiac-title');
        const actionLabel = document.getElementById('weekly-zodiac-action-label');
        const action = document.getElementById('weekly-zodiac-action');
        if (title) title.textContent = '今日運勢人脈推薦';
        if (actionLabel) actionLabel.textContent = '今天值得接觸的 ' + state.matches.length + ' 位對象';
        if (action) {
            action.replaceChildren();
            action.classList.add('space-y-2');
            state.matches.forEach((match, index) => {
                const card = getHomeAiFortuneMatchCard_(match);
                const rowId = String(match?.rowId || card?.rowId || card?.id || '').trim();
                const name = getHomeAiFortuneMatchName_(match);
                const company = String(card?.['公司名稱'] || card?.companyName || '').trim();
                const reason = String(match?.reason || '適合今天主動建立聯繫').trim();
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'block w-full rounded-xl border border-amber-200 bg-white px-3 py-3 text-left shadow-sm active:scale-[0.99] transition-transform';
                button.setAttribute('aria-label', '查看名片：' + name);
                const heading = document.createElement('span');
                heading.className = 'flex items-center justify-between gap-2';
                const identity = document.createElement('span');
                identity.className = 'min-w-0 font-black text-slate-900';
                identity.textContent = (index + 1) + '. ' + name + (company ? '｜' + company : '');
                const linkLabel = document.createElement('span');
                linkLabel.className = 'shrink-0 text-[12px] font-black text-blue-600';
                linkLabel.textContent = '查看名片 →';
                const reasonText = document.createElement('span');
                reasonText.className = 'mt-1 block text-[12px] font-bold leading-relaxed text-slate-600';
                reasonText.textContent = reason;
                heading.append(identity, linkLabel);
                button.append(heading, reasonText);
                button.addEventListener('click', () => {
                    if (card && Array.isArray(window.allCards) && !window.allCards.some(item => String(item?.rowId || item?.id || '') === rowId)) {
                        window.allCards.push(card);
                    }
                    window.closeWeeklyZodiacModal?.();
                    if (rowId && typeof window.openCardDetailById === 'function') {
                        window.openCardDetailById(rowId);
                    } else if (card && typeof window.openCardDetail === 'function') {
                        window.openCardDetail(card);
                    } else {
                        window.showToast?.('暫時找不到這張名片，請重新整理後再試', true);
                    }
                });
                action.appendChild(button);
            });
        }
    }

    function getHomeAiAssistantActions_(health) {
        if (health.loading) return ['loading'];
        if (!health.hasMyCard) return ['myCard'];
        const actions = [];
        if (homeAiFortuneMatchState_?.matches?.length) actions.push('fortuneMatches');
        if (health.fateTagCount < 5) actions.push('fateTags');
        if (health.businessIntentCount < 3) actions.push('businessIntent');
        if (health.collectedCardCount < 5) actions.push('cardFolder');
        if (health.hasInterest) actions.push('interest');
        if (health.fateTagCount === 5 && health.businessIntentCount === 3) {
            if (health.collectedCardCount > 0) actions.push('ownSearch');
            if (health.publicReady) actions.push('publicSearch', 'aiSuggest');
            else actions.push('publicNetwork');
        }
        return actions.length ? actions : ['ownSearch'];
    }

    function focusHomeNetworkSearch_(scope) {
        const section = document.getElementById('home-network-search-entry');
        const selectedScope = scope === 'public' || scope === 'ai' ? scope : 'own';
        const radio = section?.querySelector('[name="businessHomeSearchScope"][value="' + selectedScope + '"]');
        if (!section || !radio) {
            window.showToast?.('找不到首頁搜尋入口，請重新整理後再試', true);
            return null;
        }
        radio.checked = true;
        section.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        setTimeout(() => section.querySelector('[name="businessHomeSearchQuery"]')?.focus?.(), 350);
        return true;
    }

    function openHomePublicNetworkSettings_() {
        window.matchmakePoolScope = 'public';
        window.goPage?.('matchmake');
        window.setMatchmakePoolScope?.('public');
        setTimeout(() => {
            const target = document.getElementById('match-public-toggle-wrap')
                || document.getElementById('match-status-card')
                || document.getElementById('match-pool-public');
            target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }, 180);
    }

    function runHomeAiAssistantAction_(action) {
        switch (action) {
            case 'loading': return null;
            case 'myCard': return window.openMyCardEntry?.();
            case 'businessIntent': return window.openHomeBusinessIntent?.();
            case 'fateTags': return window.openHomeFateTags?.();
            case 'interest': return window.openHomeAiMatchInterest?.();
            case 'cardFolder': return window.goPage?.('card');
            case 'publicNetwork': return openHomePublicNetworkSettings_();
            case 'ownSearch': return focusHomeNetworkSearch_('own');
            case 'publicSearch': return focusHomeNetworkSearch_('public');
            case 'aiSuggest': return focusHomeNetworkSearch_('ai');
            case 'fortuneMatches': return openHomeAiFortuneMatches_();
            default:
                window.showToast?.('這項建議沒有可用入口，請重新整理首頁', true);
                return null;
        }
    }

    function restoreHomeAiAssistantPosition_(widget) {
        try {
            const saved = JSON.parse(localStorage.getItem(HOME_AI_ASSISTANT_POSITION_KEY) || 'null');
            if (!saved || !Number.isFinite(saved.left) || !Number.isFinite(saved.top)) return;
            const maxLeft = Math.max(8, window.innerWidth - widget.offsetWidth - 8);
            const maxTop = Math.max(8, window.innerHeight - widget.offsetHeight - 92);
            widget.style.left = Math.min(maxLeft, Math.max(8, saved.left)) + 'px';
            widget.style.top = Math.min(maxTop, Math.max(8, saved.top)) + 'px';
            widget.style.right = 'auto';
            widget.style.bottom = 'auto';
        } catch (e) {}
    }

    function bindHomeAiAssistantDrag_(widget, characterButton) {
        characterButton.addEventListener('pointerdown', event => {
            const rect = widget.getBoundingClientRect();
            homeAiAssistantDrag_ = {
                pointerId: event.pointerId,
                offsetX: event.clientX - rect.left,
                offsetY: event.clientY - rect.top,
                startX: event.clientX,
                startY: event.clientY,
                moved: false
            };
            widget.classList.add('is-dragging');
            characterButton.setPointerCapture?.(event.pointerId);
        });
        characterButton.addEventListener('pointermove', event => {
            const drag = homeAiAssistantDrag_;
            if (!drag || drag.pointerId !== event.pointerId) return;
            if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6) drag.moved = true;
            if (!drag.moved) return;
            event.preventDefault();
            const maxLeft = Math.max(8, window.innerWidth - widget.offsetWidth - 8);
            const maxTop = Math.max(8, window.innerHeight - widget.offsetHeight - 92);
            widget.style.left = Math.min(maxLeft, Math.max(8, event.clientX - drag.offsetX)) + 'px';
            widget.style.top = Math.min(maxTop, Math.max(8, event.clientY - drag.offsetY)) + 'px';
            widget.style.right = 'auto';
            widget.style.bottom = 'auto';
        });
        const finish = event => {
            const drag = homeAiAssistantDrag_;
            if (!drag || drag.pointerId !== event.pointerId) return;
            suppressHomeAiAssistantClick_ = drag.moved;
            if (drag.moved) {
                try {
                    localStorage.setItem(HOME_AI_ASSISTANT_POSITION_KEY, JSON.stringify({
                        left: parseFloat(widget.style.left) || widget.getBoundingClientRect().left,
                        top: parseFloat(widget.style.top) || widget.getBoundingClientRect().top
                    }));
                } catch (e) {}
            }
            widget.classList.remove('is-dragging');
            homeAiAssistantDrag_ = null;
        };
        characterButton.addEventListener('pointerup', finish);
        characterButton.addEventListener('pointercancel', finish);
        characterButton.addEventListener('click', () => {
            if (suppressHomeAiAssistantClick_) {
                suppressHomeAiAssistantClick_ = false;
                return;
            }
            window.toggleHomeAiAssistant?.();
        });
    }

    // Temporarily hidden by product request; preserve the assistant for later re-enabling.
    const HOME_AI_ASSISTANT_VISIBLE = false;
    function ensureHomeAiAssistant_() {
        let widget = document.getElementById('home-ai-assistant');
        if (widget) return widget;
        const style = document.createElement('style');
        style.id = 'home-ai-assistant-styles';
        style.textContent = `
            @keyframes homeAiAssistantFloat { 0%,100%{transform:translateY(0) rotate(-1.5deg)} 50%{transform:translateY(-9px) rotate(1.5deg)} }
            @keyframes homeAiAssistantBounce { 0%,100%{transform:translateY(0) scale(1)} 45%{transform:translateY(-12px) scale(1.03)} 60%{transform:translateY(-2px) scale(.98)} }
            @keyframes homeAiAssistantSway { 0%,100%{transform:rotate(-3deg)} 50%{transform:rotate(4deg)} }
            @keyframes homeAiAssistantPeek { 0%,100%{transform:translateX(0) rotate(0)} 35%{transform:translateX(-10px) rotate(-4deg)} 70%{transform:translateX(4px) rotate(2deg)} }
            @keyframes homeAiAssistantBubble { 0%,100%{transform:scale(1)} 50%{transform:scale(1.025)} }
            #home-ai-assistant{position:fixed;right:8px;bottom:96px;z-index:65;display:flex;width:188px;flex-direction:column;align-items:flex-end;pointer-events:none}
            #home-ai-assistant button{pointer-events:auto}
            body:not(.home-page) #home-ai-assistant{display:none!important}
            #home-ai-assistant .home-ai-assistant-character{filter:drop-shadow(0 9px 10px rgba(15,23,42,.2));transform-origin:50% 100%}
            #home-ai-assistant[data-motion="float"] .home-ai-assistant-character{animation:homeAiAssistantFloat 3s ease-in-out infinite}
            #home-ai-assistant[data-motion="bounce"] .home-ai-assistant-character{animation:homeAiAssistantBounce 2.5s ease-in-out infinite}
            #home-ai-assistant[data-motion="sway"] .home-ai-assistant-character{animation:homeAiAssistantSway 2.8s ease-in-out infinite}
            #home-ai-assistant[data-motion="peek"] .home-ai-assistant-character{animation:homeAiAssistantPeek 3.2s ease-in-out infinite}
            #home-ai-assistant.is-dragging .home-ai-assistant-character{animation:none!important}
            #home-ai-assistant .home-ai-assistant-bubble{animation:homeAiAssistantBubble 2.4s ease-in-out infinite}
            #home-ai-assistant.is-collapsed .home-ai-assistant-bubble{display:none}
            #home-ai-assistant-character{touch-action:none}
            #home-ai-assistant-character:active .home-ai-assistant-character{animation:none;transform:scale(.92)}
            @media(prefers-reduced-motion:reduce){#home-ai-assistant .home-ai-assistant-character,#home-ai-assistant .home-ai-assistant-bubble{animation:none}}
        `;
        document.head.appendChild(style);
        widget = document.createElement('aside');
        widget.id = 'home-ai-assistant';
        widget.className = 'fixed bottom-[96px] right-2 z-[65] flex w-[188px] flex-col items-end pointer-events-none';
        widget.setAttribute('aria-label', 'AI 商脈小助手');
        widget.innerHTML = `
            <button id="home-ai-assistant-bubble" type="button" onclick="window.openHomeAiAssistantAdvice()" class="home-ai-assistant-bubble pointer-events-auto relative mb-1 w-full rounded-2xl border border-blue-100 bg-white px-4 py-3 pr-7 text-left text-[12px] font-black leading-5 text-slate-700 shadow-xl">
                <span id="home-ai-assistant-title" class="mb-1 block text-[13px] font-black text-slate-900">AI 商脈小助手</span>\n                <span id="home-ai-assistant-text" class="block">我可以幫你整理今天的下一步。</span>
                <span id="home-ai-assistant-cta" class="mt-1 block text-[10px] font-black text-blue-600">點我前往處理 →</span>
                <span role="button" aria-label="收起提示" onclick="event.stopPropagation();window.toggleHomeAiAssistant(false)" class="absolute right-2 top-1 text-[16px] text-slate-400">×</span>
            </button>
            <button id="home-ai-assistant-character" type="button" aria-label="拖曳或開啟 AI 商脈小助手" class="pointer-events-auto mr-1 h-[88px] w-[88px] border-0 bg-transparent p-0 outline-none">
                <img src="assets/ai-home-assistant.png?v=1" alt="" draggable="false" class="home-ai-assistant-character h-full w-full object-contain">
            </button>`;
        document.body.appendChild(widget);
        const characterButton = document.getElementById('home-ai-assistant-character');
        if (characterButton) bindHomeAiAssistantDrag_(widget, characterButton);
        setTimeout(() => restoreHomeAiAssistantPosition_(widget), 0);
        if (!homeAiAssistantCycleTimer_) {
            homeAiAssistantCycleTimer_ = window.setInterval(() => {
                if (document.body.classList.contains('home-page') && !document.hidden) {
                    window.refreshHomeAiAssistant?.({ rotate: true });
                }
            }, 30000);
        }
        return widget;
    }

    window.refreshHomeAiAssistant = function(options = {}) {
        if (!HOME_AI_ASSISTANT_VISIBLE) return null;
        const widget = ensureHomeAiAssistant_();
        const health = buildHomeAiAssistantHealth_();
        window.homeAiAssistantHealth = health;
        const actions = getHomeAiAssistantActions_(health);
        const rotate = options === true || options.rotate === true;
        const preferredAction = String(options?.preferredAction || '');
        const action = preferredAction && actions.includes(preferredAction)
            ? preferredAction
            : chooseHomeAiAssistantAction_(actions, widget, rotate);
        let adviceText = chooseHomeAiAssistantCopy_(action, widget, rotate);
        if (action === 'fateTags') {
            adviceText = '五大標籤完成 ' + health.fateTagCount + '/5，尚缺：' + health.missingFateTags.join('、') + '。';
        } else if (action === 'businessIntent') {
            adviceText = 'AI 業務需求完成 ' + health.businessIntentCount + '/3，尚缺：' + health.missingBusinessIntent.join('、') + '。';
        } else if (action === 'fortuneMatches') {
            const state = homeAiFortuneMatchState_;
            const names = state.matches.map(getHomeAiFortuneMatchName_).join('、');
            adviceText = '今日運勢「' + state.forecast.title + '」：建議接觸 ' + names + '。';
        }
        const advice = {
            action,
            title: HOME_AI_ASSISTANT_TITLES[action] || 'AI 商脈小助手',
            text: adviceText
        };
        widget.dataset.action = advice.action;
        const title = document.getElementById('home-ai-assistant-title');
        if (title) title.textContent = advice.title;
        const text = document.getElementById('home-ai-assistant-text');
        if (text) text.textContent = advice.text;
        const cta = document.getElementById('home-ai-assistant-cta');
        if (cta) cta.textContent = advice.action === 'loading'
            ? '資料完成後會自動更新'
            : (advice.action === 'fortuneMatches'
                ? '查看今日 3 位推薦 →'
                : '前往「' + advice.title + '」 →');
        if (rotate || !widget.dataset.motion) rotateHomeAiAssistantMotion_(widget);
        if (!health.loading && !homeAiFortuneMatchState_ && !homeAiFortuneMatchPromise_) {
            ensureHomeAiFortuneMatches_(health).then(state => {
                if (state?.matches?.length) {
                    window.refreshHomeAiAssistant?.({ rotate: true, preferredAction: 'fortuneMatches' });
                }
            });
        }
        return advice;
    };

    window.toggleHomeAiAssistant = function(force) {
        if (!HOME_AI_ASSISTANT_VISIBLE) return;
        const widget = ensureHomeAiAssistant_();
        const shouldOpen = force === undefined ? widget.classList.contains('is-collapsed') : force !== false;
        widget.classList.toggle('is-collapsed', !shouldOpen);
        if (shouldOpen) window.refreshHomeAiAssistant?.();
    };

    window.openHomeAiAssistantAdvice = function() {
        if (!HOME_AI_ASSISTANT_VISIBLE) return;
        const widget = ensureHomeAiAssistant_();
        const action = widget.dataset.action || window.refreshHomeAiAssistant?.().action || '';
        runHomeAiAssistantAction_(action);
    };

    window.openPartnerStores = function() {
        if (typeof window.openStoreShop !== 'function') {
            window.showToast?.('折抵店家尚未載入，請重新整理後再試', true);
            return;
        }
        return window.openStoreShop('', '', '', 'partners');
    };

    function isBusinessHomeV2Enabled_() {
        try {
            const params = new URLSearchParams(window.location.search || '');
            const hashParams = new URLSearchParams(String(window.location.hash || '').replace(/^#/, ''));
            const liffState = String(params.get('liff.state') || '').replace(/^\?/, '');
            const liffParams = new URLSearchParams(liffState);
            const value = String(
                params.get('home') || params.get('view') ||
                hashParams.get('home') || hashParams.get('view') ||
                liffParams.get('home') || liffParams.get('view') || ''
            ).toLowerCase();
            return value === 'v2' || value === 'business' || value === 'business-home-v2';
        } catch (e) {
            return false;
        }
    }

    function getBusinessHomeText_(selector, fallback) {
        const el = document.querySelector(selector);
        const text = el ? String(el.textContent || '').trim() : '';
        return text || fallback;
    }

    function getBusinessHomeCount_(items) {
        return Array.isArray(items) ? String(items.length) : '--';
    }

    function syncBusinessHomeV2_() {
        if (!isBusinessHomeV2Enabled_()) return;
        const host = document.getElementById('business-home-v2');
        if (!host || host.dataset.ready !== '1') return;
        const avatarUrl = getHomeAvatarUrl_();
        const avatarEl = document.getElementById('business-home-v2-avatar');
        if (avatarEl && avatarEl.getAttribute('src') !== avatarUrl) avatarEl.src = avatarUrl;
        const name = window.currentUser?.name || window.currentUserProfile?.displayName || getBusinessHomeText_('#home-profile-name', '會員');
        const points = getBusinessHomeText_('#home-profile-points', '讀取中');
        const cards = window.myCards || window.allCards || [];
        const activities = window.allActivities || [];
        const map = {
            'business-home-v2-name': name,
            'business-home-v2-points': points,
            'business-home-v2-stat-points': points,
            'business-home-v2-stat-cards': getBusinessHomeCount_(cards),
            'business-home-v2-stat-activities': getBusinessHomeCount_(activities)
        };
        Object.keys(map).forEach(function(id) {
            const el = document.getElementById(id);
            if (el) el.textContent = map[id];
        });
    }

    window.openBusinessHomeV2Action = function(action, evt) {
        switch (action) {
            case 'register':
                return window.openProfileRegistrationPanel?.();
            case 'points':
                return window.openPointsWallet?.();
            case 'invite':
                return window.showInviteLink?.();
            case 'myCard':
                return window.openMyCardEntry ? window.openMyCardEntry(evt || null) : window.goPage?.('admin-settings');
            case 'cardFolder':
                return window.goPage?.('card');
            case 'zodiac':
                return window.openHomeZodiacFortune?.();
            case 'checkin':
                return window.claimDailyPointCheckin?.(null);
            case 'shop':
                return window.openPartnerStores?.();
            case 'matchmake':
                return window.goPage?.('matchmake');
            case 'activities':
            case 'active':
                return window.goPage?.('active');
            case 'agenda':
                return window.goPage?.('my-activities');
            case 'inbox':
                return window.goPage?.('inbox');
            case 'settings':
                return window.goPage?.('admin-settings');
            default:
                return window.showToast?.('功能整理中');
        }
    };

    window.openBusinessHomeSearch = function(event) {
        event?.preventDefault?.();
        const form = event?.currentTarget;
        const queryInput = form?.querySelector('[name="businessHomeSearchQuery"]');
        const scopeInput = form?.querySelector('[name="businessHomeSearchScope"]:checked');
        const scope = scopeInput?.value || 'own';
        let query = String(queryInput?.value || '').trim();
        if (!query && scope === 'ai') {
            query = '請根據我的名片、人脈與現有資料，推薦目前最值得優先認識或合作的對象，並說明原因。';
        }
        if (!query) {
            window.showToast?.('請輸入您想找的產業、專業或合作對象', true);
            queryInput?.focus?.();
            return false;
        }
        window.matchmakePoolScope = scope === 'public' || scope === 'ai' ? 'public' : 'own';
        window.goPage?.('matchmake');
        const matchQuery = document.getElementById('match-query');
        if (matchQuery) matchQuery.value = query;
        document.getElementById('page-matchmake')?.scrollTo?.({ top: 0, behavior: 'instant' });
        return false;
    };

    function renderBusinessHomeV2_() {
        if (!isBusinessHomeV2Enabled_()) return;
        const host = document.getElementById('business-home-v2');
        if (!host) return;
        document.body.classList.add('business-home-v2-active');
        host.classList.remove('hidden');
        if (host.dataset.ready === '1') {
            syncBusinessHomeV2_();
            return;
        }
        host.dataset.ready = '1';
        host.innerHTML = `
            <div class="business-home-v2-shell">
                <section class="business-home-v2-hero">
                    <div class="business-home-v2-profile">
                        <div>
                            <img id="business-home-v2-avatar" class="business-home-v2-avatar" src="https://upload.wikimedia.org/wikipedia/commons/4/41/LINE_logo.svg" alt="Profile">
                            <div class="mt-3 text-[13px] font-black text-white"><span id="business-home-v2-name" class="business-home-v2-name">會員</span>，早安！</div>
                            <button type="button" onclick="window.handleHomeAvatarClick()" class="mt-2 rounded-lg border border-amber-300/60 px-2 py-1 text-[11px] font-black text-amber-200"><span class="material-symbols-outlined align-middle text-[13px]">workspace_premium</span> 會員專區</button>
                        </div>
                        <div>
                            <div class="business-home-v2-brand">AI商脈</div>
                            <div class="mt-1 text-[16px] font-black text-amber-200">讓人脈成為商機</div>
                        </div>
                        <div class="business-home-v2-score">
                            <div class="text-[13px] font-bold text-white/70">康立智能 K 點</div>
                            <div id="business-home-v2-points" class="business-home-v2-score-value">讀取中</div>
                            <button type="button" onclick="window.openBusinessHomeV2Action('invite')" class="business-home-v2-qr"><span class="material-symbols-outlined align-middle text-[20px]">qr_code_2</span> 專屬 QR</button>
                        </div>
                    </div>
                </section>
                <section class="business-home-v2-card">
                    <div class="business-home-v2-card-title"><span class="material-symbols-outlined align-middle text-[21px] text-emerald-700">monitoring</span> 今日商務摘要</div>
                    <div class="business-home-v2-stats">
                        <button type="button" onclick="window.openBusinessHomeV2Action('points')" class="business-home-v2-stat"><span class="material-symbols-outlined">paid</span><div>商脈點數</div><strong id="business-home-v2-stat-points">--</strong></button>
                        <button type="button" onclick="window.openBusinessHomeV2Action('cardFolder')" class="business-home-v2-stat"><span class="material-symbols-outlined">contact_mail</span><div>新增名片</div><strong id="business-home-v2-stat-cards">--</strong></button>
                        <button type="button" onclick="window.openBusinessHomeV2Action('matchmake')" class="business-home-v2-stat"><span class="material-symbols-outlined">handshake</span><div>AI推薦合作</div><strong>--</strong></button>
                        <button type="button" onclick="window.openBusinessHomeV2Action('activities')" class="business-home-v2-stat"><span class="material-symbols-outlined">event</span><div>今日活動</div><strong id="business-home-v2-stat-activities">--</strong></button>
                        <button type="button" onclick="window.openBusinessHomeV2Action('shop')" class="business-home-v2-stat"><span class="material-symbols-outlined">storefront</span><div>附近合作夥伴</div><strong>--</strong></button>
                    </div>
                </section>\n
                <section class="business-home-v2-section">
                    <form onsubmit="return window.openBusinessHomeSearch(event)" class="rounded-[18px] border border-emerald-100 bg-white p-4 shadow-sm">
                        <h2 class="text-[21px] font-black text-[#064338]">你現在想找誰？</h2>
                        <p class="mt-1 text-[12px] font-bold leading-5 text-slate-500">輸入產業、專業或合作需求，帶入現有 AI 媒合。</p>
                        <fieldset class="mt-3 grid grid-cols-3 gap-2">
                            <legend class="sr-only">選擇搜尋範圍</legend>
                            <label class="cursor-pointer"><input type="radio" name="businessHomeSearchScope" value="own" checked class="peer sr-only"><span class="flex min-h-10 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 px-1 text-[11px] font-black text-emerald-800 peer-checked:border-emerald-600 peer-checked:bg-emerald-700 peer-checked:text-white"><span class="material-symbols-outlined mr-1 text-[16px]">groups</span>從我的人脈找</span></label>
                            <label class="cursor-pointer"><input type="radio" name="businessHomeSearchScope" value="public" class="peer sr-only"><span class="flex min-h-10 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 px-1 text-[11px] font-black text-emerald-800 peer-checked:border-emerald-600 peer-checked:bg-emerald-700 peer-checked:text-white"><span class="material-symbols-outlined mr-1 text-[16px]">public</span>從全網商脈找</span></label>
                            <label class="cursor-pointer"><input type="radio" name="businessHomeSearchScope" value="ai" class="peer sr-only"><span class="flex min-h-10 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 px-1 text-[11px] font-black text-emerald-800 peer-checked:border-emerald-600 peer-checked:bg-emerald-700 peer-checked:text-white"><span class="material-symbols-outlined mr-1 text-[16px]">auto_awesome</span>AI 建議</span></label>
                        </fieldset>
                        <div class="mt-3 flex gap-2">
                            <label class="relative min-w-0 flex-1"><span class="sr-only">輸入想找的對象</span><span class="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[20px] text-emerald-700">search</span><input name="businessHomeSearchQuery" type="search" maxlength="300" enterkeyhint="search" autocomplete="off" class="min-h-12 w-full rounded-xl border border-emerald-100 bg-[#f7faf8] pl-10 pr-3 text-[14px] font-bold text-slate-800 outline-none focus:border-emerald-500" placeholder="例如：食品通路、日本經銷商"></label>
                            <button type="submit" class="min-h-12 shrink-0 rounded-xl bg-[#00634e] px-4 text-[13px] font-black text-white shadow-sm active:scale-95"><span class="material-symbols-outlined align-middle text-[19px]">arrow_forward</span><span class="sr-only">帶入 AI 媒合</span></button>
                        </div>
                    </form>
                </section>
                <section class="business-home-v2-section"><h3 class="business-home-v2-title">常用工具</h3><div class="business-home-v2-grid">
                    <button type="button" onclick="window.openBusinessHomeV2Action('myCard', event)" class="business-home-v2-tool"><span class="material-symbols-outlined">badge</span>名片收藏</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('matchmake')" class="business-home-v2-tool"><span class="material-symbols-outlined">bar_chart</span>商脈分析</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('cardFolder')" class="business-home-v2-tool"><span class="material-symbols-outlined">groups</span>AI媒合</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('agenda')" class="business-home-v2-tool"><span class="material-symbols-outlined">calendar_month</span>我的行事曆</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('settings')" class="business-home-v2-tool"><span class="material-symbols-outlined">school</span>系統教學</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('inbox')" class="business-home-v2-tool"><span class="material-symbols-outlined">smart_toy</span>AI助理</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('zodiac')" class="business-home-v2-tool"><span class="material-symbols-outlined">trending_up</span>今日趨勢</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('active')" class="business-home-v2-tool"><span class="material-symbols-outlined">diversity_3</span>商務活動</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('shop')" class="business-home-v2-tool"><span class="material-symbols-outlined">menu_book</span>AI學院</button>
                </div></section>
                <section class="business-home-v2-section"><h3 class="business-home-v2-title">為你推薦</h3><div class="business-home-v2-recommend">
                    <button type="button" onclick="window.openBusinessHomeV2Action('matchmake')" class="business-home-v2-tile is-green"><span class="material-symbols-outlined text-amber-300">emoji_events</span><span>熱門合作夥伴<small>精選優質合作夥伴</small></span></button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('cardFolder')" class="business-home-v2-tile is-green"><span class="material-symbols-outlined text-amber-300">stars</span><span>AI推薦合作<small>AI為你精準媒合</small></span></button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('register')" class="business-home-v2-tile"><span class="material-symbols-outlined text-emerald-600">person_add</span><span>新加入夥伴<small>最新加入的商業人脈</small></span></button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('zodiac')" class="business-home-v2-tile is-gold"><span class="material-symbols-outlined text-white">workspace_premium</span><span>本週人氣排行<small>本週最受關注夥伴</small></span></button>
                </div></section>
                <section class="business-home-v2-section"><div class="flex items-center justify-between"><h3 class="business-home-v2-title">今日活動</h3><button type="button" onclick="window.openBusinessHomeV2Action('activities')" class="mb-3 text-[12px] font-black text-emerald-700">查看全部 ›</button></div><div class="business-home-v2-grid">
                    <button type="button" onclick="window.openBusinessHomeV2Action('activities')" class="business-home-v2-tool"><span class="material-symbols-outlined">diversity_2</span>創業者聚會</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('activities')" class="business-home-v2-tool"><span class="material-symbols-outlined">co_present</span>課程講座</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('activities')" class="business-home-v2-tool"><span class="material-symbols-outlined">handshake</span>交流活動</button>
                </div></section>
                <section class="business-home-v2-section"><h3 class="business-home-v2-title">AI專屬商機推薦</h3><div class="business-home-v2-panel">
                    <div class="business-home-v2-row"><span>1　LINE 官方帳號顧問</span><strong>92%</strong></div>
                    <div class="business-home-v2-row"><span>2　室內設計</span><strong>88%</strong></div>
                    <div class="business-home-v2-row"><span>3　搬家公司</span><strong>85%</strong></div>
                    <div class="business-home-v2-row"><span>4　保險顧問</span><strong>83%</strong></div>
                    <div class="business-home-v2-row"><span>5　地政士</span><strong>80%</strong></div>
                </div></section>
                <section class="business-home-v2-section"><h3 class="business-home-v2-title">AI內容工具</h3><div class="business-home-v2-grid">
                    <button type="button" onclick="window.openBusinessHomeV2Action('myCard', event)" class="business-home-v2-tool"><span class="material-symbols-outlined">web</span>公司資料<br>轉個人網站</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('shop')" class="business-home-v2-tool"><span class="material-symbols-outlined">description</span>商品DM<br>轉行銷網站</button>
                    <button type="button" onclick="window.openBusinessHomeV2Action('settings')" class="business-home-v2-tool"><span class="material-symbols-outlined">rocket_launch</span>更多工具<br>即將推出</button>
                </div></section>
                <nav class="business-home-v2-bottom">
                    <button type="button" onclick="window.goPage?.('home')"><span class="material-symbols-outlined">home</span>首頁</button>
                    <button type="button" onclick="window.goPage?.('card')"><span class="material-symbols-outlined">groups</span>人脈</button>
                    <button type="button" onclick="window.goPage?.('matchmake')"><span class="material-symbols-outlined">track_changes</span>商機</button>
                    <button type="button" onclick="window.goPage?.('active')"><span class="material-symbols-outlined">event</span>活動</button>
                    <button type="button" onclick="window.goPage?.('admin-settings')"><span class="material-symbols-outlined">person</span>我的</button>
                </nav>
            </div>`;
        syncBusinessHomeV2_();
    }
    window.refreshHomeProfileCard = function() {
        const card = document.getElementById('home-profile-card');
        if (!card) return;

        const name = window.currentUser?.name || window.currentUserProfile?.displayName || '會員';
        const pointReady = window.pointWalletData?.status === 'ready' && Number.isFinite(Number(window.pointWalletData?.balance));
        const pointStatus = window.pointWalletStatus || (pointReady ? 'ready' : 'loading');
        const pointText = pointReady
            ? Number(window.pointWalletData.balance).toLocaleString('zh-TW')
            : (pointStatus === 'error' ? '無法讀取' : '讀取中');

        const nameEl = document.getElementById('home-profile-name');
        const pointsEl = document.getElementById('home-profile-points');
        const avatarEl = document.getElementById('home-profile-avatar');
        const hiddenAvatar = document.getElementById('home-profile-avatar-url');
        const qrEl = document.getElementById('home-profile-qr');

        if (nameEl) nameEl.textContent = name;
        document.querySelectorAll('#home-profile-role').forEach(function(el) {
            el.innerHTML = '<span class="material-symbols-outlined text-[14px] icon-filled">person</span>會員註冊';
        });
        if (pointsEl) {
            pointsEl.textContent = pointText;
            pointsEl.classList.toggle('text-slate-400', !pointReady);
            pointsEl.classList.toggle('text-pink-500', pointReady);
        }
        const avatarUrl = getHomeAvatarUrl_();
        if (avatarEl && avatarEl.getAttribute('src') !== avatarUrl) avatarEl.src = avatarUrl;
        if (hiddenAvatar) hiddenAvatar.value = avatarUrl;

        if (qrEl) {
            const actor = window.currentUserProfile?.userId || '';
            const token = window.liff?.isLoggedIn?.() ? window.liff.getAccessToken?.() || '' : '';
            const owner = homeInviteOwners.get(qrEl);
            if (!owner || owner.actor !== actor || owner.token !== token) {
                qrEl.removeAttribute('src');
                homeInviteOwners.set(qrEl, { actor, token });
            }
            window.buildHomeInviteUrl().then(inviteUrl => {
                if (!inviteUrl || window.currentUserProfile?.userId !== actor || !window.liff?.isLoggedIn?.() || window.liff.getAccessToken?.() !== token) return;
                const qrUrl = 'https://quickchart.io/qr?text=' + encodeURIComponent(inviteUrl) + '&size=220&margin=1';
                if (qrEl.getAttribute('src') !== qrUrl) qrEl.src = qrUrl;
            }).catch(() => { if (window.currentUserProfile?.userId === actor && window.liff?.getAccessToken?.() === token) qrEl.removeAttribute('src'); });
        }
        window.updateHomeProfileOwnerControls?.();
        refreshHomeZodiacButton_();
        syncBusinessHomeV2_();
    };

    window.shareHomeProfileCard = async function(btn) {
        const originalHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[13px]">refresh</span>';
        }
        try {
            const inviteUrl = window.buildHomeInviteUrl ? await window.buildHomeInviteUrl() : '';
            if (!inviteUrl) throw new Error('找不到邀約連結');
            const displayName = window.currentUser?.name || window.currentUserProfile?.displayName || 'LINE 好友';
            const text = displayName + ' 邀請你加入 AI商脈系統\n' + inviteUrl;
            if (typeof liff !== 'undefined' && liff && liff.isLoggedIn && liff.isLoggedIn() && liff.isApiAvailable && liff.isApiAvailable('shareTargetPicker')) {
                await liff.shareTargetPicker([{ type: 'text', text }]);
                window.showToast?.('邀約連結已送出');
                return;
            }
            window.location.href = 'https://line.me/R/msg/text/?' + encodeURIComponent(text);
        } catch (e) {
            if (window.showToast) window.showToast('分享邀約失敗：' + (e.message || '請稍後再試'), true);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHtml;
            }
        }
    };

    window.uploadHomeProfileAvatar = function(inputEl) {
        if (!window.isHomeProfileOwner()) {
            window.showToast?.('只有本人可以編輯頭像', true);
            if (inputEl) inputEl.value = '';
            return;
        }
        if (!inputEl || !inputEl.files || !inputEl.files[0]) return;
        if (typeof window.uploadCustomImageToR2 === 'function') {
            window.uploadCustomImageToR2(inputEl, 'home-profile-avatar-url', 1);
        }
    };

    window.setHomeProfileAvatar = async function(url) {
        if (!window.isHomeProfileOwner()) {
            window.showToast?.('只有本人可以編輯頭像', true);
            return;
        }
        const cleanUrl = String(url || '').trim();
        if (!cleanUrl) return;
        const userId = window.currentUserProfile?.userId || window.currentUser?.userId || '';
        try {
            if (userId) localStorage.setItem('ACTMASTER_HOME_AVATAR_' + userId, cleanUrl);
        } catch (e) {}

        const avatarEl = document.getElementById('home-profile-avatar');
        if (avatarEl) avatarEl.src = cleanUrl;

        const socials = parseUserSocials_().filter(s => String(s.t || '').toUpperCase() !== 'PROFILE_AVATAR');
        socials.push({ t: 'PROFILE_AVATAR', u: cleanUrl, hidden: true });
        if (window.currentUser) window.currentUser.socials = JSON.stringify(socials);

        if (userId && typeof window.fetchAPI === 'function' && window.currentUser) {
            try {
                await window.fetchAPI('updateUserProfile', {
                    userId,
                    name: window.currentUser.name || window.currentUserProfile?.displayName || '',
                    phone: window.currentUser.phone || '',
                    industry: window.currentUser.industry || '',
                    birthday: window.currentUser.birthday || '',
                    socials: JSON.stringify(socials),
                    referrerId: window.currentUser.referrerId || '',
                    networkId: window.currentUser.networkId || window.currentNetworkId || 'admin'
                }, true);
                try {
                    localStorage.setItem('ACTMASTER_USER_' + userId, JSON.stringify({ info: window.currentUser, savedAt: Date.now() }));
                } catch (e) {}
            } catch (e) {
                window.showToast?.('圖片已更新，會員資料同步稍後再試', true);
            }
        }

        window.refreshHomeProfileCard();
    };

    window.applyStoreSettingsToHome = function(settings) {
        const d = window.normalizeStoreSettings(settings);
        if (!d) return;
        const currentNetwork = String(window.currentNetworkId || 'admin');
        const settingsNetwork = String(d.networkId || currentNetwork);
        if (settingsNetwork !== currentNetwork) return;

        const headerName = document.getElementById('header-site-name');
        if (headerName && d.siteName !== undefined) {
            const siteName = String(d.siteName || '').trim();
            headerName.innerText = (!siteName || ['LINE商機引擎', 'AI商脈系統', 'AI工坊'].includes(siteName)) ? 'AI商脈' : siteName;
        }
        const homeHeaderName = document.getElementById('home-header-site-name');
        if (homeHeaderName && d.siteName !== undefined) {
            const siteName = String(d.siteName || '').trim();
            homeHeaderName.innerText = (!siteName || ['LINE商機引擎', 'AI商脈系統', 'AI工坊'].includes(siteName)) ? 'AI商脈' : siteName;
        }

        const bannerImg = document.getElementById('home-main-banner');
        const mediaContainer = document.getElementById('home-media-container');
        let hasHomeMedia = false;
        if (bannerImg && bannerImg.parentElement) {
            if (!window.isStoreToggleOn(d.showBanner, true)) {
                bannerImg.parentElement.classList.add('hidden');
            } else {
                bannerImg.parentElement.classList.remove('hidden');
                hasHomeMedia = true;
                const nextBannerUrl = d.bannerUrl || 'assets/entry-banner.png';
                if (bannerImg.getAttribute('src') !== nextBannerUrl) bannerImg.src = nextBannerUrl;
            }
        }

        const ytContainer = document.getElementById('home-youtube-container');
        const ytIframe = document.getElementById('home-youtube-iframe');
        if (ytContainer && ytIframe) {
            const embedUrl = window.getYoutubeEmbedUrl(d.youtubeUrl);
            if (window.isStoreToggleOn(d.showYoutube, true) && embedUrl) {
                ytContainer.classList.remove('hidden');
                hasHomeMedia = true;
                if (ytIframe.src !== embedUrl) ytIframe.src = embedUrl;
            } else {
                ytContainer.classList.add('hidden');
                ytIframe.src = '';
            }
        }
        if (mediaContainer) mediaContainer.classList.toggle('hidden', !hasHomeMedia);
    };

    window.refreshStoreSettingsInBackground = async function() {
        try {
            const settingsRes = await window.fetchAPI('getStoreSettings', { networkId: window.currentNetworkId }, true);
            const d = window.normalizeStoreSettings(settingsRes);
            if (d) {
                window.writeCachedStoreSettings(d, window.currentNetworkId);
                window.applyStoreSettingsToHome(d);
            }
        } catch (e) {
            console.error('系統設定同步失敗', e);
        }
    };

    window.syncStoreSettingsToHome = function() {
        if (typeof window.purgeLegacyStoreSettingsCache === 'function') window.purgeLegacyStoreSettingsCache();
        const networkId = window.currentNetworkId || 'admin';
        const cachedSettings = window.readCachedStoreSettings(networkId);
        if (cachedSettings) window.applyStoreSettingsToHome(cachedSettings);
        return window.refreshStoreSettingsInBackground();
    };

    window.initHomeMatchmakeEmbed = function() {
        const slot = document.getElementById('home-matchmake-slot');
        const page = document.getElementById('page-matchmake');
        if (!slot || !page || slot.dataset.ready === '1') return;

        Array.from(page.children).forEach(child => slot.appendChild(child));
        slot.dataset.ready = '1';
        page.innerHTML =
            '<div class="bg-white rounded-3xl shadow-sm border border-slate-100 p-6 text-center mx-1">' +
                '<div class="w-14 h-14 rounded-full bg-emerald-50 text-[#06C755] flex items-center justify-center mx-auto mb-3">' +
                    '<span class="material-symbols-outlined text-[30px] icon-filled">psychology</span>' +
                '</div>' +
                '<h2 class="text-lg font-black text-slate-800">AI 配對已移到首頁</h2>' +
                '<p class="text-[13px] text-slate-500 mt-2">回首頁即可直接使用，不必再切換頁籤。</p>' +
                '<button onclick="window.goPage(&quot;home&quot;)" class="mt-4 px-5 py-3 rounded-2xl bg-[#06C755] text-white font-black active:scale-95 transition-transform">回首頁</button>' +
            '</div>';
    };

    window.scrollToHomeMatchmake = function() {
        const section = document.getElementById('home-matchmake-slot');
        if (window.currentPage !== 'home' && typeof window.goPage === 'function') {
            window.goPage('home');
            setTimeout(() => window.scrollToHomeMatchmake(), 160);
            return;
        }
        if (section && section.scrollIntoView) {
            section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };

    function crmNeedsFollowup_(item) {
        const status = String(item.crmStatus || '').trim();
        return !status || ['新名片', '已初次聯繫', '已發送資料', '待跟進'].includes(status);
    }

    function openSettingsSection_(sectionId) {
        if (typeof window.goPage === 'function') window.goPage('admin-settings');
        setTimeout(function() {
            const section = document.getElementById(sectionId);
            if (section) {
                section.open = true;
                section.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }, 180);
    }

    window.openMemberProfileSettings = function() {
        openSettingsSection_('details-profile-registration');
    };

    window.openMyCardSettings = function(evt) {
        if (typeof window.openMyCardEntry === 'function') {
            return window.openMyCardEntry(evt);
        }
        openSettingsSection_('details-my-ecard');
    };

    function isOwnStaticProfileCard_(card) {
        if (!card || !window.currentUserProfile) return false;
        const uid = String(window.currentUserProfile.userId || '').trim();
        if (!uid) return false;
        const sourceType = String(card.sourceType || card.source_type || card['名片來源'] || '').trim();
        if (sourceType === 'private_import' || sourceType === 'referral_placeholder' || sourceType === 'video_profile') return false;
        const ids = [
            card['LINE ID'],
            card.userId,
            card['User ID'],
            card.lineId,
            card.line_id,
            card.ownerUserId,
            card.owner_user_id,
            card.profileUserId,
            card.profile_user_id,
            card.creatorId,
            card.creator_id
        ];
        return ids.some(value => String(value || '').trim() === uid);
    }

    window.updateMyCardReminder = function() {
        const btn = document.getElementById('home-my-card-button');
        if (!btn) return;
        const hasOwnCard = isOwnStaticProfileCard_(window.currentUserCard)
            || (Array.isArray(window.allCards) && window.allCards.some(isOwnStaticProfileCard_));
        const shouldRemind = !hasOwnCard;
        btn.classList.toggle('needs-my-card', shouldRemind);
        btn.setAttribute('aria-label', shouldRemind ? '請先建立我的名片' : '我的名片');
    };

    window.scrollToHomeSalesAssistant = function() {
        const section = document.getElementById('home-sales-assistant-section') || document.getElementById('home-sales-assistant-list');
        if (section) {
            section.classList.remove('hidden');
            if (section.scrollIntoView) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };

    window.openHomeLowerPanel = function(type) {
        const map = {
            onboarding: 'home-onboarding-ai-list',
            assistant: 'home-sales-assistant-list'
        };
        const targetId = map[type] || map.onboarding;
        const target = document.getElementById(targetId);
        if (!target) return;
        ['home-onboarding-ai-list', 'home-sales-assistant-list'].forEach(function(id) {
            const el = document.getElementById(id);
            if (el) el.classList.toggle('hidden', id !== targetId);
        });
        if (!target.innerHTML.trim() && typeof window.loadHomeSalesAssistant === 'function') {
            window.loadHomeSalesAssistant();
        }
        target.classList.remove('hidden');
        if (target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    const homeActivityGroups = {
        activity: new Set(['活動','例會','參訪']),
        course: new Set(['課程','教學','講座']),
        social: new Set(['聯誼','交流聯誼'])
    };
    let homeActivityBrowseGroup = '';
    function matchesHomeActivityGroup(type) {
        const value = String(type || '活動').trim();
        if (homeActivityBrowseGroup === 'other') return !Object.values(homeActivityGroups).some(group => group.has(value));
        return homeActivityGroups[homeActivityBrowseGroup]?.has(value) ?? true;
    }
    window.openHomeActivityCategory = function(type) {
        if (type !== 'other' && !Object.hasOwn(homeActivityGroups,type)) return;
        homeActivityBrowseGroup = homeActivityBrowseGroup === type ? '' : type;
        window.homeActivityFilter = '全部';
        window.renderHomeActivities();
        document.getElementById('home-recent-activity')?.scrollIntoView({block:'start'});
    };
    function buildOnboardingSuggestions_(contacts) {
        const rows = Array.isArray(contacts) ? contacts : [];
        const current = window.currentUser || {};
        const hasMemberProfile = !!(current.name && current.phone && current.industry);
        const hasMyCard = !!window.currentUserCard || rows.some(function(item) {
            return String(item.sourceType || '') === 'self_profile' || String(item.crmStatus || '') === '個人名片';
        });
        const scannedCards = rows.filter(function(item) {
            return String(item.sourceType || '') !== 'self_profile' && String(item.crmStatus || '') !== '個人名片';
        });
        const followups = scannedCards.filter(crmNeedsFollowup_);
        const suggestions = [];

        if (!hasMemberProfile) {
            suggestions.push({
                icon: 'person_add',
                title: '先完成會員資料',
                body: '補上姓名、電話與主要業種，後續名片、邀約與點數紀錄才會對得準。',
                action: '去補資料',
                onclick: 'window.openMemberProfileSettings()',
                tone: 'blue'
            });
        }

        if (!hasMyCard) {
            suggestions.push({
                icon: 'badge',
                title: '建立自己的數位名片',
                body: '先把自己的專屬名片建好，之後才能一鍵分享、被搜尋，也方便別人回查你的資料。',
                action: '建立名片',
                onclick: 'window.openMyCardSettings()',
                tone: 'emerald'
            });
        }

        if (scannedCards.length < 5) {
            suggestions.push({
                icon: 'document_scanner',
                title: '把手上的紙本名片建檔',
                body: '先掃 5 張最有機會成交或合作的名片，系統會自動變成 CRM 跟進名單。',
                action: '去收藏名片',
                onclick: "window.goPage('card')",
                tone: 'amber'
            });
        }

        if (followups.length) {
            suggestions.push({
                icon: 'follow_the_signs',
                title: '今天先跟進 ' + Math.min(followups.length, 3) + ' 位名片客戶',
                body: '從剛掃進來、尚未聯繫的人開始，先傳合作說明或安排一次簡短訪談。',
                action: '看跟進',
                onclick: 'window.scrollToHomeSalesAssistant()',
                tone: 'pink'
            });
        }

        if (hasMyCard && scannedCards.length >= 5 && !followups.length) {
            suggestions.push({
                icon: 'send',
                title: '開始主動發送名片',
                body: '你的基本資料已經準備好，可以把名片分享給新認識的人，讓關係回流到系統。',
                action: '發名片',
                onclick: 'window.shareMyCard(this)',
                tone: 'emerald'
            });
        }

        return suggestions.slice(0, 3);
    }

    function renderHomeOnboardingAI_(contacts) {
        const list = document.getElementById('home-onboarding-ai-list');
        if (!list) return;
        const suggestions = buildOnboardingSuggestions_(contacts);
        if (!suggestions.length) {
            list.innerHTML = '<div class="home-advice-empty bg-white rounded-[26px] border border-emerald-100 shadow-sm text-[13px] text-emerald-700 font-bold leading-relaxed">目前基礎設定已完成。下一步可以固定每天整理新增名片、追蹤回覆，讓收藏名片變成真正的業務管線。</div>';
            return;
        }
        list.innerHTML = suggestions.map(function(item, index) {
            return `
                <button type="button" onclick="${item.onclick}" class="home-advice-card w-full bg-white rounded-[26px] border border-pink-100 shadow-sm text-left active:scale-[0.99] transition-transform">
                    <div class="home-advice-row">
                        <span class="home-advice-icon material-symbols-outlined icon-filled bg-pink-50 text-pink-500 border border-pink-100">${item.icon}</span>
                        <div class="min-w-0 flex-1">
                            <div class="flex items-center justify-between gap-3">
                                <h4 class="home-advice-title">${window.escapeHTML(item.title)}</h4>
                                <span class="home-advice-meta">建議 ${index + 1}</span>
                            </div>
                            <p class="home-advice-body line-clamp-2">${window.escapeHTML(item.body)}</p>
                            <div class="home-advice-action">
                                ${window.escapeHTML(item.action)}
                                <span class="material-symbols-outlined text-[16px]">arrow_forward</span>
                            </div>
                        </div>
                    </div>
                </button>
            `;
        }).join('');
    }

    window.loadHomeSalesAssistant = async function() {
        const list = document.getElementById('home-sales-assistant-list');
        if (!list || typeof window.fetchAPI !== 'function') return;
        list.innerHTML = '<div class="home-advice-empty bg-white rounded-[26px] border border-slate-100 shadow-sm text-[13px] text-slate-400 font-bold text-center">正在整理今日建議...</div>';
        try {
            const res = await window.fetchAPI('getCrmContacts', { limit: 80 }, true);
            const contacts = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
            renderHomeOnboardingAI_(contacts);
            const rows = contacts
                .filter(crmNeedsFollowup_)
                .filter(item => String(item.sourceType || '') !== 'self_profile')
                .slice(0, 3);
            if (!rows.length) {
                list.innerHTML = '<div class="home-advice-empty bg-white rounded-[26px] border border-slate-100 shadow-sm text-[13px] text-slate-400 font-bold text-center">今天沒有待跟進名片。新增名片後，系統會在這裡提醒下一步。</div>';
                return;
            }
            list.innerHTML = rows.map(item => {
                const name = window.escapeHTML(item.name || '未命名');
                const type = window.escapeHTML(item.crmType || '待判斷');
                const action = window.escapeHTML(item.crmNextAction || '初次聯繫');
                const suggestion = window.escapeHTML(item.crmAiSuggestion || '');
                const rowId = window.escapeJS(item.rowId || item.cardRowId || '');
                return `
                    <button type="button" onclick="window.openCardDetailById ? window.openCardDetailById('${rowId}') : window.goPage('card')" class="home-advice-card w-full bg-white rounded-[26px] border border-pink-100 shadow-sm text-left active:scale-[0.99] transition-transform">
                        <div class="home-advice-row">
                            <span class="home-advice-icon material-symbols-outlined icon-filled bg-pink-50 text-pink-500 border border-pink-100">support_agent</span>
                            <div class="min-w-0 flex-1">
                                <div class="flex items-center justify-between gap-3">
                                    <h4 class="home-advice-title">${name}</h4>
                                    <span class="home-advice-meta">${type}</span>
                                </div>
                                <p class="home-advice-body line-clamp-2">建議：${action}</p>
                                ${suggestion ? '<p class="home-advice-body !mt-1 line-clamp-1">' + suggestion + '</p>' : ''}
                            </div>
                            <span class="material-symbols-outlined text-slate-300 shrink-0">chevron_right</span>
                        </div>
                    </button>
                `;
            }).join('');
        } catch (e) {
            renderHomeOnboardingAI_([]);
            list.innerHTML = '<div class="bg-white rounded-3xl border border-red-100 shadow-sm p-5 text-[13px] text-red-400 font-bold text-center">今日建議讀取失敗：' + window.escapeHTML(e.message || e) + '</div>';
        }
    };

    let homeTickerController_ = null;
    let homeTickerLoadVersion_ = 0;

    function stopHomeSystemTicker_() {
        window.__HOME_TICKER_RUN_TOKEN__ = (window.__HOME_TICKER_RUN_TOKEN__ || 0) + 1;
        if (!homeTickerController_) return;
        homeTickerController_.observer?.disconnect();
        window.removeEventListener('resize', homeTickerController_.onResize);
        homeTickerController_.animation?.cancel();
        homeTickerController_ = null;
    }

    window.startHomeSystemTicker = async function(messages) {
        const box = document.getElementById('home-system-ticker');
        const textEl = document.getElementById('home-system-ticker-text');
        if (!box || !textEl) return;
        const queue = (Array.isArray(messages) ? messages : []).map(v => String(v || '').trim()).filter(Boolean);
        const text = queue.join('　 •　 ');
        if (queue.length && homeTickerController_?.text === text && !box.classList.contains('hidden')) return;
        stopHomeSystemTicker_();
        const runToken = window.__HOME_TICKER_RUN_TOKEN__;
        if (!queue.length) {
            textEl.replaceChildren();
            textEl.removeAttribute('aria-label');
            textEl.removeAttribute('role');
            box.classList.add('hidden');
            return;
        }
        box.classList.remove('hidden');
        textEl.style.animation = 'none';
        textEl.style.opacity = '1';
        textEl.style.transform = '';
        textEl.setAttribute('role', 'marquee');
        textEl.setAttribute('aria-label', text);
        const track = document.createElement('span');
        track.setAttribute('aria-hidden', 'true');
        track.style.display = 'inline-flex';
        track.style.width = 'max-content';
        track.style.willChange = 'transform';
        const segment = document.createElement('span');
        segment.style.flex = '0 0 auto';
        segment.style.paddingRight = '4rem';
        segment.textContent = text;
        track.append(segment);
        textEl.replaceChildren(track);
        const viewport = textEl.parentElement || box;
        const controller = { text, animation: null, observer: null, onResize: null, lastSegment: 0 };
        homeTickerController_ = controller;
        const layout = () => {
            if (window.__HOME_TICKER_RUN_TOKEN__ !== runToken) return;
            const viewportWidth = viewport.clientWidth;
            const segmentWidth = segment.getBoundingClientRect().width;
            if (!(viewportWidth > 0) || !(segmentWidth > 0)) return;
            const count = Math.ceil(viewportWidth / segmentWidth) + 2;
            while (track.children.length > count) track.lastElementChild.remove();
            while (track.children.length < count) track.append(segment.cloneNode(true));
            if (controller.animation && Math.abs(controller.lastSegment - segmentWidth) < 0.1) return;
            const oldTime = Number(controller.animation?.currentTime) || 0;
            const oldOffset = controller.lastSegment > 0 ? (oldTime * 45 / 1000) % controller.lastSegment : 0;
            controller.animation?.cancel();
            controller.lastSegment = segmentWidth;
            controller.animation = track.animate([
                { transform: 'translateX(0px)' },
                { transform: `translateX(-${segmentWidth}px)` }
            ], { duration: segmentWidth / 45 * 1000, iterations: Infinity, easing: 'linear' });
            if (oldOffset) controller.animation.currentTime = (oldOffset % segmentWidth) / 45 * 1000;
        };
        controller.onResize = layout;
        window.addEventListener('resize', layout);
        if (typeof ResizeObserver === 'function') {
            controller.observer = new ResizeObserver(layout);
            controller.observer.observe(viewport);
            controller.observer.observe(segment);
        }
        layout();
    };

    window.loadHomeSystemTicker = async function() {
        const box = document.getElementById('home-system-ticker');
        if (!box) return;
        const loadVersion = ++homeTickerLoadVersion_;
        let configured = [], liveMessage = '', completed = 0;
        const renderAvailable = () => {
            if (loadVersion !== homeTickerLoadVersion_) return;
            const messages = [...configured];
            if (liveMessage && !messages.includes(liveMessage)) messages.push(liveMessage);
            // Do not clear a previously visible ticker while another source is pending.
            if (messages.length || completed === 2) void window.startHomeSystemTicker(messages);
        };
        const loadPart = async (action, accept) => {
            try {
                const res = await window.fetchAPI(action, {}, true);
                if (loadVersion === homeTickerLoadVersion_ && res && res.success !== false) accept(res.data || res);
            } catch { /* The other source can still be shown. */ }
            finally { completed++; renderAvailable(); }
        };
        await Promise.all([
            loadPart('getSystemTicker', data => {
                const fallback = String(data.text || '').trim();
                const values = Array.isArray(data.messages) ? data.messages : (fallback ? [fallback] : []);
                if (data.enabled === true) configured = values.map(v => String(v || '').trim()).filter(Boolean);
            }),
            loadPart('getSystemTickerLiveStats', data => {
                const count = Number(data.todayCardCollectionCount);
                if (Number.isFinite(count)) liveMessage = String(data.message || `📇 今日全系統新增收藏名片 ${count} 張`).trim();
            })
        ]);
    };
    window.renderHomeAnnouncements = function(items) {
        const list = document.getElementById('home-announcements-list');
        if (!list) return;
        const rows = Array.isArray(items) ? items : [];
        if (!rows.length) {
            list.innerHTML = '<div class="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 text-center text-slate-400 text-sm font-bold">目前沒有公告</div>';
            return;
        }
        list.innerHTML = rows.map(item => {
            const title = window.escapeHTML(item.title || '未命名公告');
            const body = window.escapeHTML(item.body || '').replace(/\n/g, '<br>');
            const image = window.escapeHTML(item.imageUrl || '');
            const actionLabel = window.escapeHTML(item.actionLabel || '');
            const actionUrl = window.escapeHTML(item.actionUrl || '');
            const time = window.escapeHTML(window.formatDisplayTime(item.updatedAt || item.createdAt || ''));
            return `
                <article class="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
                    ${image ? `<img src="${image}" class="w-full h-auto block" loading="lazy" alt="">` : ''}
                    <div class="p-5">
                        <div class="flex items-start justify-between gap-3 mb-2">
                            <h4 class="text-[17px] font-black text-slate-800 leading-snug">${title}</h4>
                            ${time ? `<span class="text-[11px] text-slate-400 font-bold whitespace-nowrap">${time}</span>` : ''}
                        </div>
                        ${body ? `<div class="text-[14px] text-slate-600 leading-relaxed">${body}</div>` : ''}
                        ${actionLabel && actionUrl ? `<button onclick="window.openAnnouncementLink('${window.escapeJS(actionUrl)}')" class="mt-4 w-full py-3 rounded-2xl bg-blue-600 text-white font-black active:scale-95 transition-transform">${actionLabel}</button>` : ''}
                    </div>
                </article>
            `;
        }).join('');
    };

    window.openAnnouncementLink = function(url) {
        const href = String(url || '').trim();
        if (!href) return;
        if (typeof liff !== 'undefined' && typeof liff.openWindow === 'function') {
            liff.openWindow({ url: href, external: true });
        } else {
            window.open(href, '_blank', 'noopener');
        }
    };

    window.loadHomeAnnouncements = async function() {
        window.loadHomeSystemTicker?.();
        const list = document.getElementById('home-announcements-list');
        if (list) list.innerHTML = '<div class="py-6 text-center text-slate-400 text-sm font-bold">載入公告中...</div>';
        try {
            const res = await window.fetchAPI('listAnnouncements', { limit: 10 }, true);
            const rows = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
            window.renderHomeAnnouncements(rows);
            return rows;
        } catch (e) {
            if (list) list.innerHTML = '<div class="bg-white rounded-3xl border border-red-100 p-6 text-center text-red-500 text-sm font-bold">公告載入失敗，請稍後再試</div>';
            return [];
        }
    };

    // === 2. 活動渲染邏輯 ===

    function getPublicActivityId_(activity) {
        return String(activity.activityId || activity.activity_id || activity.rowId || activity.id || activity['活動ID'] || '').trim();
    }

    function getPublicActivityStatus_(activity) {
        return String(activity.status || activity['狀態'] || '上架').trim();
    }

    function isPublicActivitySeries_(activity) {
        return window.ActivityBatches?.isSeries(activity) ?? (
            activity?.isBatch === true || activity?.['是否系列'] === true ||
            String(activity?.['是否系列']).toUpperCase() === 'TRUE'
        );
    }

    function getPublicActivityNetwork_(activity) {
        const explicitNetwork = String(
            activity.networkId ||
            activity.network_id ||
            activity.net ||
            activity['歸屬網'] ||
            ''
        ).trim();
        if (explicitNetwork) return explicitNetwork;
        const creatorId = String(activity.creatorId || activity.creator_id || activity.userId || '').trim();
        return creatorId && creatorId !== 'admin' ? creatorId : 'admin';
    }

    function getCurrentEffectiveNetwork_() {
        const role = String(window.userRole || window.currentUser?.role || '').toLowerCase();
        const userId = String(window.currentUserProfile?.userId || window.currentUser?.userId || window.currentUser?.lineId || '').trim();
        const networkId = String(window.currentNetworkId || window.currentUser?.networkId || 'admin').trim();
        const referrerId = String(window.currentUser?.referrerId || window.currentUser?.referrer_id || '').trim();
        const linkNetwork = getInitialActivityNetwork_();
        if (role === 'admin') return 'admin';
        const directTarget = window.ActivityEntry?.getTarget() || window.ActivityEntry?.readTarget(window.readActmasterInitialParams?.());
        if (directTarget) return directTarget.networkId;
        if (linkNetwork && linkNetwork !== 'admin') return linkNetwork;
        if (role === 'store' || role === 'tenant') return userId || networkId || 'admin';
        if (networkId && networkId !== 'admin') return networkId;
        if (referrerId) return referrerId;
        return networkId || 'admin';
    }

    function canSeePublicActivity_(activity) {
        const role = String(window.userRole || '').toLowerCase();
        if (role === 'admin') return true;
        const userId = String(window.currentUserProfile?.userId || window.currentUser?.userId || window.currentUser?.lineId || '').trim();
        if (activity.visibility === 'platform' && userId && window.currentUser && window.liff?.isLoggedIn?.()) return true;
        const creatorId = String(activity.creatorId || activity.creator_id || activity.userId || '').trim();
        if (userId && creatorId && userId === creatorId) return true;
        if (activity.visibility === 'network') {
            if (!userId || !window.currentUser || !window.liff?.isLoggedIn?.()) return false;
            const memberNetwork = role === 'store' || role === 'tenant' ? userId :
                String(window.currentUser.networkId && window.currentUser.networkId !== 'admin' ? window.currentUser.networkId :
                    window.currentUser.referrerId || window.currentUser.referrer_id || 'admin').trim();
            return getPublicActivityNetwork_(activity) === memberNetwork;
        }
        const currentNetwork = getCurrentEffectiveNetwork_();
        const activityNetwork = getPublicActivityNetwork_(activity);
        if (!activityNetwork || activityNetwork === 'admin') return currentNetwork === 'admin';
        return activityNetwork === currentNetwork;
    }

    window.homeActivityFilter = '全部';

    window.setHomeActivityFilter = function(type) {
        homeActivityBrowseGroup = '';
        window.homeActivityFilter = type || '全部';
        window.renderHomeActivities();
    };

    window.openHomeMyRegistrations = async function() {
        // Load once explicitly so the final layout can be positioned after records arrive.
        window.goPage('my-activities', true);
        const loading = window.loadMyActivities();
        window.toggleMyActivitySection('activity-records-panel', true);
        const records = document.getElementById('activity-records-panel');
        if (!records) return;
        if (!document.getElementById('home-member-registration-link')) {
            const memberLink = document.createElement('button');
            memberLink.id = 'home-member-registration-link';
            memberLink.type = 'button';
            memberLink.className = 'w-full px-4 py-4 text-left text-[14px] font-bold text-emerald-700 bg-emerald-50 border-b border-emerald-100';
            memberLink.textContent = '查看會員活動／課程報名 ›';
            memberLink.onclick = () => {
                if (typeof window.openMemberEvents !== 'function') return window.showToast('會員活動功能尚未載入，請重新整理後再試', true);
                window.openMemberEvents('mine');
            };
            records.prepend(memberLink);
        }
        records.scrollIntoView({block: 'start'});
        await loading;
        if (window.currentPage === 'my-activities' && !records.classList.contains('hidden')) {
            records.scrollIntoView({block: 'start'});
        }
    };

    function renderHomeActivityFilters_(types) {
        const list = document.getElementById('user-activities-list');
        if (!list || !list.parentElement) return;

        let filterBar = document.getElementById('home-activity-filters');
        if (!filterBar) {
            filterBar = document.createElement('div');
            filterBar.id = 'home-activity-filters';
            list.parentElement.insertBefore(filterBar, list);
        }

        const categories = ['全部'].concat(types.filter(Boolean));
        if (categories.indexOf(window.homeActivityFilter) === -1) window.homeActivityFilter = '全部';

        filterBar.className = 'flex gap-2 overflow-x-auto hide-scrollbar pb-2 mb-3';
        filterBar.innerHTML = categories.map((type, index) => {
            const active = !homeActivityBrowseGroup && type === window.homeActivityFilter;
            const safeType = window.escapeHTML(type);
            const jsType = window.escapeJS(type);
            const category = `<button type="button" onclick="window.setHomeActivityFilter('${jsType}')" class="shrink-0 px-4 py-2 rounded-full text-[13px] font-black transition-all active:scale-95 ${active ? 'bg-[#ff5a1f] text-white shadow-sm' : 'bg-white text-slate-500 border border-slate-100'}">${safeType}</button>`;
            return (index === 0 ? '<button id="home-my-registrations-tab" type="button" onclick="window.openHomeMyRegistrations()" class="shrink-0 px-4 py-2 rounded-full text-[13px] font-black transition-all active:scale-95 bg-white text-slate-500 border border-slate-100">我的報名</button>' : '') + category;
        }).join('');
    }

    window.renderHomeActivities = function() {
        const list = document.getElementById('user-activities-list');
        if (!list) return;
        const entry = document.getElementById('home-host-activity');
        if (entry) entry.hidden = !window.canOfferUnifiedActivityHosting?.();
        document.querySelectorAll('[data-home-activity-group]').forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.homeActivityGroup === homeActivityBrowseGroup));
        });

        const activities = (Array.isArray(window.allActivities) ? window.allActivities : []).filter(a=>!a.seriesId && canSeePublicActivity_(a));
        const allActiveActs = activities
            .filter(a => getPublicActivityStatus_(a) === '上架')
            .slice()
            .reverse();
        
        const memberEvents = window.getHomeMemberEvents?.() || [];
        const types = Array.from(new Set([...allActiveActs.map(a => String(a.activityType || a.type || a['活動類型'] || '活動').trim()), ...memberEvents.map(e => e.category || '活動')].filter(Boolean)));
        renderHomeActivityFilters_(types);

        const activeActs = homeActivityBrowseGroup ? allActiveActs.filter(a=>matchesHomeActivityGroup(a.activityType || a.type || a['活動類型']))
            : window.homeActivityFilter === '全部'
            ? allActiveActs
            : allActiveActs.filter(a => String(a.activityType || a.type || a['活動類型'] || '活動').trim() === window.homeActivityFilter);

        list.className = 'grid grid-cols-2 gap-3';

        list.innerHTML = activeActs.map(a => {
            const actId = window.escapeJS(getPublicActivityId_(a));
            const series = isPublicActivitySeries_(a);
            const signupAction = series ? `window.openActivityDetail('${actId}')` : `window.joinPublicActivity('${actId}', this)`;
            const rawTitle = a.activityName || a.name || a.title || a['活動名稱'] || '未命名活動';
            const shareTitle = window.escapeJS(rawTitle);
            const title = window.escapeHTML(rawTitle);
            const type = window.escapeHTML(a.activityType || a.type || a['活動類型'] || '活動');
            const time = window.escapeHTML(window.formatDisplayTime(a.startTime || a.start_time || a['開始時間']));
            const location = window.escapeHTML(a.location || a.place || a['活動地點'] || a['地點'] || '地點詳見活動說明');
            const price = a.price ?? a.amount ?? a['金額'];
            const fee = price == null || String(price).trim() === '' || !Number.isFinite(Number(price)) || Number(price) < 0
                ? '費用詳見活動說明'
                : Number(price) === 0 ? '免費' : 'NT$ ' + Number(price).toLocaleString('zh-TW');
            const img = window.escapeHTML(a.imageUrl || a.image_url || a['宣傳圖'] || 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=800&q=80');

            return `
                <div class="home-public-activity-card bg-white rounded-2xl overflow-hidden shadow-sm border border-slate-100 flex flex-col min-h-[250px]">
                    <div data-kind="${type}" class="home-public-activity-cover w-full aspect-[4/3] bg-slate-100 overflow-hidden relative">
                        <img src="${img}" alt="" class="w-full h-full object-cover" loading="lazy">
                        <span class="absolute top-2 left-2 bg-[#ff5a1f] text-white text-[11px] px-2.5 py-1 rounded-lg font-black shadow-sm">${type}</span>
                        <h4><b>${title}</b></h4>
                    </div>
                    <div class="home-public-activity-info p-3 flex flex-col flex-1">
                        <p class="home-public-activity-time">${time}</p>
                        <p class="me-home-location" title="${location}">${location}</p>
                        <p class="me-home-fee">${fee}</p>
                        <div class="home-public-activity-actions grid grid-cols-3 gap-2 mt-auto">
                            <button type="button" onclick="event.stopPropagation(); window.openActivityDetail('${actId}')" class="py-2 bg-slate-100 text-slate-600 rounded-xl text-[12px] font-bold active:scale-95 transition-transform">詳細</button>
                            <button type="button" onclick="event.stopPropagation(); window.openActivityShareModal('${actId}', '${shareTitle}')" class="py-2 bg-blue-50 text-blue-600 rounded-xl text-[12px] font-bold active:scale-95 transition-transform flex items-center justify-center gap-1">
                                <span class="material-symbols-outlined text-[15px]">ios_share</span> 分享
                            </button>
                            <button type="button" onclick="event.stopPropagation(); ${signupAction}" class="py-2 bg-[#06C755] text-white rounded-xl text-[12px] font-bold active:scale-95 transition-transform" aria-label="${series ? '選擇梯次' : '報名'}">${series ? '選擇<br>梯次' : '報名'}</button>
                        </div>
                    </div>
                </div>`;
        }).join('');
        const status = document.getElementById('home-platform-status');
        const notice = homeActivitiesLoadState_ === 'ready' ? '' : homeActivityLoadMarkup_(homeActivitiesLoadState_ === 'failed');
        if (status) {
            status.hidden = !notice;
            status.innerHTML = notice;
        } else if (notice) {
            list.insertAdjacentHTML('beforeend', '<div class="col-span-2">' + notice + '</div>');
        }
        const memberCount = window.renderHomeMemberEvents?.(list, window.homeActivityFilter, homeActivityBrowseGroup ? matchesHomeActivityGroup : null) || 0;
        if (!activeActs.length && !memberCount && homeActivitiesLoadState_ === 'ready') {
            list.className = 'space-y-4';
            list.innerHTML = '<p class="text-center text-slate-400 py-8 text-sm">目前暫無開放中的活動</p>';
        }
    };

    function normalizeActivityList_(res) {
        if (Array.isArray(res)) return res;
        if (res && Array.isArray(res.data)) return res.data;
        if (res && Array.isArray(res.activities)) return res.activities;
        if (res && Array.isArray(res.items)) return res.items;
        if (res && Array.isArray(res.registrations)) return res.registrations;
        return [];
    }

    async function fetchActivitiesByFallback_(actions, payload, acceptEmpty = false) {
        for (const action of actions) {
            let res = await window.fetchAPI(action, payload || {}, true);
            if (acceptEmpty && action === 'getPublicActivities' && !res?.authRelogin &&
                /逾時|無法連線|暫時無法|Failed to fetch|NetworkError/i.test(res?.error || '')) {
                // Retry the member-scoped endpoint once, never broaden a timed-out request.
                const request = homeActivitiesRequest_;
                await new Promise(resolve => setTimeout(resolve, 600));
                if (!request || request !== homeActivitiesRequest_ || request.scope !== homeActivitiesScope_()) return [];
                res = await window.fetchAPI(action, payload || {}, true);
                if (res?.error || res?.success === false) throw new Error('平台活動連線失敗');
            }
            if (acceptEmpty && (res?.success === false || res?.error)) {
                if (res.authRelogin) throw new Error('請重新登入後載入活動');
                continue;
            }
            const list = normalizeActivityList_(res);
            if (list.length || (acceptEmpty && (Array.isArray(res) ||
                ['data', 'activities', 'items', 'registrations'].some(key => Array.isArray(res?.[key]))))) return list;
        }
        if (acceptEmpty) throw new Error('活動載入失敗，請重試');
        return [];
    }

    function isTruthy_(value) {
        return value === true || String(value || '').toUpperCase() === 'TRUE' || String(value || '') === '1';
    }

    function getRegistrationId_(record) {
        return record.rowId || record.registrationId || record.id || record['報名ID'] || '';
    }

    function getRegistrationActivityId_(record) {
        return record.activityId || record['活動ID'] || record.actId || '';
    }

    function getRegistrationStatus_(record) {
        const rawCheckin = record['簽到'] ?? record.checkinStatus ?? record.checkedIn;
        const rawStatus = record.status || record['報名狀態'] || '';
        const checked = isTruthy_(rawCheckin) || String(rawStatus).includes('簽到') || String(rawStatus).toLowerCase() === 'checkedin';
        const cancelled = String(rawStatus).includes('取消') || String(rawStatus).toLowerCase() === 'cancelled';
        if (cancelled) return { label: '已取消', checked, cancelled, className: 'bg-slate-100 text-slate-500 border border-slate-200' };
        if (checked) return { label: '已核銷', checked, cancelled, className: 'bg-slate-800 text-white' };
        return { label: '待核銷', checked, cancelled, className: 'bg-blue-50 text-blue-700 border border-blue-100' };
    }

    function buildActivityVerifyUrl_(record) {
        const rowId = getRegistrationId_(record);
        const activityId = getRegistrationActivityId_(record);
        const liffId = window.DEFAULT_LIFF_ID || window.LIFF_ID || '';
        const baseUrl = liffId
            ? 'https://liff.line.me/' + encodeURIComponent(liffId)
            : window.location.origin + window.location.pathname;
        const params = new URLSearchParams();
        params.set('verifyCheckin', rowId);
        if (activityId) params.set('activityId', activityId);
        return baseUrl + '?' + params.toString();
    }

    function parseRegistrationActivityTime_(value) {
        // Activity wall times are Taipei times, including older slash/AM-PM imports.
        const match = String(value || '').trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T]+(上午|下午)?\s*(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i);
        if (!match) return NaN;
        const [, year, month, day, period, hour, minute, second, fraction, zone] = match;
        if (period && (Number(hour) < 1 || Number(hour) > 12)) return NaN;
        const h = hour === undefined ? 23 : period ? Number(hour) % 12 + (period === '下午' ? 12 : 0) : Number(hour);
        const m = hour === undefined ? 59 : Number(minute);
        const s = hour === undefined ? 59 : Number(second || 0);
        const ms = hour === undefined ? 999 : Number((fraction || '').padEnd(3, '0'));
        const local = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), h, m, s, ms));
        if (local.getUTCFullYear() !== Number(year) || local.getUTCMonth() + 1 !== Number(month)
            || local.getUTCDate() !== Number(day) || local.getUTCHours() !== h
            || local.getUTCMinutes() !== m || local.getUTCSeconds() !== s) return NaN;
        const offset = zone ? zone.toUpperCase() === 'Z' ? 0
            : (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(-2))) * (zone[0] === '-' ? -1 : 1) : 480;
        if (zone && zone.toUpperCase() !== 'Z' && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(-2)) > 59)) return NaN;
        return local.getTime() - offset * 60000;
    }

    function getRegistrationActivityState_(record, now = Date.now()) {
        const status = String(record.activityStatus || record['活動狀態'] || '').trim();
        if (status && status !== '上架') return { state: 'unlisted', label: '已下架', muted: true };
        const end = record.activityEndTime || record.endTime || record['結束時間'];
        let expiresAt = parseRegistrationActivityTime_(end);
        if (!end) {
            const start = parseRegistrationActivityTime_(record.activityStartTime || record.startTime || record['開始時間']);
            // No end time: retain availability through the activity's Taipei calendar day.
            expiresAt = Math.floor((start + 28800000) / 86400000) * 86400000 + 86400000 - 28800000 - 1;
        }
        return Number.isFinite(expiresAt) && now > expiresAt
            ? { state: 'expired', label: '已過期', muted: true }
            : { state: 'active', label: '', muted: false };
    }

    function getInitialActivityId_() {
        try {
            const params = typeof readActmasterInitialParams === 'function'
                ? readActmasterInitialParams()
                : new URLSearchParams(window.location.search || '');
            return String(params.get('activityId') || params.get('act') || params.get('event') || '').trim();
        } catch (e) {
            return '';
        }
    }

    function getInitialActivityNetwork_() {
        try {
            const params = typeof readActmasterInitialParams === 'function'
                ? readActmasterInitialParams()
                : new URLSearchParams(window.location.search || '');
            const directTarget = window.ActivityEntry?.getTarget() || window.ActivityEntry?.readTarget(params);
            if (directTarget) return directTarget.networkId;
            const networkId = String(params.get('net') || params.get('networkId') || '').trim();
            const referrerId = String(params.get('ref') || params.get('referrerId') || '').trim();
            if (networkId && networkId !== 'admin') return networkId;
            if (referrerId && referrerId !== 'admin') return referrerId;
            return networkId;
        } catch (e) {
            return '';
        }
    }

    function getActivityListNetwork_() {
        const linkNetwork = getInitialActivityNetwork_();
        return linkNetwork || getCurrentEffectiveNetwork_();
    }

    window.openActivityFromUrlParam = function(force = false) {
        const activityId = getInitialActivityId_();
        if (!activityId) return false;
        if (window.__openedActivityParam === activityId && !force) return true;
        const found = (window.allActivities || []).some(a => getPublicActivityId_(a) === String(activityId) && canSeePublicActivity_(a));
        if (!found) return false;
        window.__openedActivityParam = activityId;
        setTimeout(() => window.openActivityDetail(activityId), 120);
        return true;
    };

    let homeActivitiesRequest_;
    let homeActivitiesRenderedScope_;
    let homeActivitiesLoadState_ = 'loading';
    function homeActivitiesScope_() {
        return JSON.stringify([
            window.currentUserProfile?.userId || window.currentUser?.userId || '',
            window.liff?.isLoggedIn?.() ? window.liff.getAccessToken?.() : '',
            window.userRole || 'user', getActivityListNetwork_()
        ]);
    }
    function homeActivityLoadMarkup_(failed) {
        return failed
            ? '<div class="flex flex-wrap items-center justify-center gap-2 text-sm"><p role="status">平台活動載入失敗，請重試</p><button type="button" onclick="window.loadUserActivities({platformOnly:true})" class="min-h-11 rounded-xl border border-emerald-200 bg-white px-4 text-emerald-700">重新載入活動</button></div>'
            : '<p role="status" class="text-center text-slate-500 py-2 text-sm">平台活動載入中…</p>';
    }
    function renderHomeActivityLoadState_(failed = false) {
        homeActivitiesLoadState_ = failed ? 'failed' : 'loading';
        const list = document.getElementById('user-activities-list');
        if (!list) return;
        if (window.renderHomeMemberEvents) { window.renderHomeActivities(); return; }
        renderHomeActivityFilters_([]);
        list.className = 'space-y-4';
        list.innerHTML = homeActivityLoadMarkup_(failed);
    }
    window.loadUserActivities = async function({openInitial = true, platformOnly = false} = {}) {
        if (!platformOnly) void window.loadHomeMemberEvents?.();
        const scope = homeActivitiesScope_();
        if (homeActivitiesRequest_?.scope === scope) return homeActivitiesRequest_.promise;
        if (typeof window.refreshHomeProfileCard === 'function') window.refreshHomeProfileCard();
        if (homeActivitiesRenderedScope_ !== scope) {
            window.allActivities = [];
            renderHomeActivityLoadState_();
        }
        const request = { scope };
        homeActivitiesRequest_ = request;
        request.promise = (async () => { try {
            const activities = await fetchActivitiesByFallback_(
                ['getPublicActivities', 'getAllActivities', 'getActivities'],
                { networkId: getActivityListNetwork_(), role: window.userRole || 'user' }, true
            );
            if (homeActivitiesRequest_ !== request || homeActivitiesScope_() !== scope) return [];
            window.allActivities = activities;
            homeActivitiesRenderedScope_ = scope;
            homeActivitiesLoadState_ = 'ready';
            window.renderHomeActivities();
            if (openInitial) {
                try { window.openActivityFromUrlParam(); }
                catch { window.showToast?.('活動連結無法開啟，請從列表點選詳情', true); }
            }
            return window.allActivities;
        } catch (e) {
            if (homeActivitiesRequest_ !== request || homeActivitiesScope_() !== scope) return [];
            window.allActivities = [];
            homeActivitiesRenderedScope_ = undefined;
            renderHomeActivityLoadState_(true);
            return [];
        } finally {
            if (homeActivitiesRequest_ === request) homeActivitiesRequest_ = undefined;
        } })();
        return request.promise;
    };

    window.readAdvisorPublicActivities = async function() {
        const scope = homeActivitiesScope_();
        const activities = await window.loadUserActivities({openInitial:false});
        if (homeActivitiesScope_() !== scope || homeActivitiesRenderedScope_ !== scope || homeActivitiesLoadState_ !== 'ready') {
            throw Error('平台活動暫時無法載入');
        }
        return activities.filter(a=>!a.seriesId && getPublicActivityStatus_(a)==='上架' && canSeePublicActivity_(a)).map(a=>({
            id:getPublicActivityId_(a),
            title:a.activityName || a.name || a.title || a['活動名稱'],
            startsAt:a.startTime || a.start_time || a['開始時間'],
            endsAt:a.endTime || a.end_time || a['結束時間'],
            category:a.activityType || a.type || a['活動類型'],
            location:a.location || a.place || a['活動地點'] || a['地點'],
            description:a.description || a['活動說明']
        }));
    };

    function recurringTaskTimeLabel_(task) {
        const time = String(task.startTime || '').match(/T(\d{2}:\d{2})/)?.[1] || '';
        if (task.recurrenceType === 'daily') return time ? `每天 ${time}` : '每天';
        const date = String(task.homeScheduledDate || task.scheduledFor || task.startTime || '').slice(5, 10).replace('-', '/');
        if (task.recurrenceType === 'weekly') return [date ? `每週 ${date}` : '每週', time].filter(Boolean).join(' ');
        return [date, time].filter(Boolean).join(' ') || '未設定時間';
    }

    function renderHomeRecurringTaskList_(elementId, tasks, emptyText, limit) {
        const target = document.getElementById(elementId);
        if (!target) return;
        if (!tasks.length) {
            target.innerHTML = `<div class="py-3 text-center text-[12px] font-bold text-slate-400">${emptyText}</div>`;
            return;
        }
        const visibleTasks = tasks.slice(0, limit);
        target.innerHTML = visibleTasks.map(task => {
            const done = task.homeDone === true;
            return `
                <div class="rounded-2xl border ${done ? 'border-slate-100 bg-slate-50 opacity-60' : 'border-slate-200 bg-white'} px-3 py-2.5 flex items-center gap-3">
                    <span class="material-symbols-outlined ${done ? 'text-[#06C755] icon-filled' : 'text-slate-300'}">${done ? 'check_circle' : 'radio_button_unchecked'}</span>
                    <span class="min-w-0 flex-1">
                        <span class="block text-[13px] font-black text-slate-800 truncate">${window.escapeHTML(task.title || '待辦事項')}</span>
                        <span class="block text-[11px] font-bold text-slate-400 mt-0.5">${window.escapeHTML(recurringTaskTimeLabel_(task))}</span>
                    </span>
                    ${done ? '<span class="text-[11px] font-black text-[#06C755]">已完成</span>' : `<button type="button" onclick="window.completeHomeRecurringTask(${task.homeIndex})" class="px-3 py-1.5 rounded-xl bg-emerald-50 text-[#06C755] text-[12px] font-black active:scale-95">完成</button>`}
                </div>
            `;
        }).join('') + (tasks.length > visibleTasks.length
            ? `<div class="pt-2 text-center text-[12px] font-bold text-slate-400">尚有 ${tasks.length - visibleTasks.length} 項待辦</div>`
            : '');
    }
    window.renderHomeRecurringTasks = function(tasks) {
        const buckets = window.HomeTaskBuckets?.bucket(tasks) || { today: [], week: [] };
        const combined = [...buckets.today, ...buckets.week].map((task, homeIndex) => ({ ...task, homeIndex }));
        const daily = combined.slice(0, buckets.today.length);
        const weekly = combined.slice(buckets.today.length);
        window.homeRecurringTasks = combined;
        const dailyRemaining = daily.filter(task => !task.homeDone).length;
        const weeklyRemaining = weekly.filter(task => !task.homeDone).length;
        const dailyCount = document.getElementById('home-daily-task-count');
        const weeklyCount = document.getElementById('home-weekly-task-count');
        if (dailyCount) dailyCount.textContent = String(dailyRemaining);
        if (weeklyCount) weeklyCount.textContent = String(weeklyRemaining);
        renderHomeRecurringTaskList_('home-daily-task-list', daily, daily.length ? '今日待辦已完成' : '今天沒有待辦', 3);
        renderHomeRecurringTaskList_('home-weekly-task-list', weekly, weekly.length ? '本週待辦已完成' : '本週沒有其他待辦', 2);
        return combined;
    };

    window.loadHomeRecurringTasks = async function() {
        try {
            const tasks = await window.fetchAPI('listPersonalTasks', {}, true);
            return window.renderHomeRecurringTasks(Array.isArray(tasks) ? tasks : []);
        } catch (e) {
            ['home-daily-task-list', 'home-weekly-task-list'].forEach(id => {
                const target = document.getElementById(id);
                if (target) target.innerHTML = '<div class="py-3 text-center text-[12px] font-bold text-red-400">待辦載入失敗</div>';
            });
            return [];
        }
    };

    window.toggleHomeRecurringTaskPanel = function(force) {
        const content = document.getElementById('home-recurring-task-content');
        const toggle = document.getElementById('home-recurring-task-toggle');
        if (!content) return;
        const shouldOpen = force === undefined ? content.classList.contains('hidden') : !!force;
        content.classList.toggle('hidden', !shouldOpen);
        toggle?.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
        const icon = document.getElementById('home-recurring-task-content-icon');
        if (icon) icon.textContent = shouldOpen ? 'expand_less' : 'expand_more';
        if (shouldOpen && !Array.isArray(window.homeRecurringTasks)) window.loadHomeRecurringTasks();
    };

    window.completeHomeRecurringTask = async function(index) {
        const task = (window.homeRecurringTasks || [])[index];
        if (!task || task.homeDone) return;
        try {
            const result = await window.fetchAPI('completePersonalTask', { taskId: task.taskId }, true);
            if (result && result.error) throw new Error(result.error);
            window.showToast('本期待辦已完成');
            await window.loadHomeRecurringTasks();
        } catch (e) {
            window.showToast(e.message || '完成待辦失敗', true);
        }
    };

    function ensurePersonalAgendaPanel_() {
        const page = document.getElementById('page-my-activities');
        if (!page || document.getElementById('personal-agenda-panel')) return;
        const title = page.querySelector('h2');
        if (title) title.textContent = '跟進行事曆';
        const recordsBox = document.getElementById('my-activities-list')?.parentElement;
        if (!recordsBox) return;
        recordsBox.id = recordsBox.id || 'activity-records-panel';
        recordsBox.dataset.collapsiblePanel = 'activity-records';
        recordsBox.classList.add('hidden');

        const panel = document.createElement('div');
        panel.id = 'personal-agenda-panel';
        panel.className = 'space-y-4 mb-4';
        panel.innerHTML = `
            <div class="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
                <div class="p-5 border-b border-slate-100 flex items-start justify-between gap-3">
                    <button type="button" onclick="window.toggleMyActivitySection('personal-agenda-content')" class="min-w-0 text-left active:opacity-75">
                        <h3 class="text-[18px] font-black text-slate-800 flex items-center gap-2">
                            <span class="material-symbols-outlined text-[#06C755] icon-filled">event_note</span>
                            我的跟進提醒
                        </h3>
                        <p class="text-[12px] text-slate-500 mt-1 font-medium">私人可見，可一鍵加入 Google 行事曆。</p>
                    </button>
                    <div class="shrink-0 flex items-center gap-2">
                        <button type="button" onclick="window.toggleAgendaForm()" class="px-3 py-2 rounded-xl bg-blue-600 text-white text-[13px] font-black active:scale-95">新增</button>
                        <button type="button" onclick="window.toggleMyActivitySection('personal-agenda-content')" class="w-9 h-9 rounded-full bg-slate-50 flex items-center justify-center active:scale-95">
                            <span id="personal-agenda-content-icon" class="material-symbols-outlined text-slate-400 transition-transform">expand_less</span>
                        </button>
                    </div>
                </div>
                <div id="personal-agenda-content">
                    <div id="personal-agenda-filters" class="px-5 pt-5 pb-3 border-b border-slate-100">
                        <div class="text-[11px] font-black tracking-wide text-rose-500">顯示篩選</div>
                        <div class="flex items-center justify-between gap-3"><div class="text-[18px] font-black text-slate-800">我的行事曆標籤</div><button type="button" onclick="window.addPersonalAgendaLabel()" class="px-3 py-2 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100 text-[12px] font-black">＋ 自訂標籤</button></div>
                        <p class="text-[12px] text-slate-500 mt-1">點擊標籤可顯示／隱藏行事曆內容。</p>
                        <div id="personal-agenda-labels" class="flex gap-2 overflow-x-auto pt-3 pb-1"></div>
                    </div>
                    <div id="personal-agenda-form" class="hidden fixed inset-0 z-[80] bg-slate-900/50 p-3 sm:p-6">
                        <div class="mx-auto mt-4 max-h-[calc(100vh-2rem)] max-w-xl overflow-y-auto rounded-[26px] bg-white shadow-2xl">
                            <div class="sticky top-0 z-10 bg-white px-5 pt-5 pb-3"><div class="text-[11px] font-black tracking-wide text-rose-500">新增行程</div><div class="flex items-center justify-between gap-3"><h3 class="text-[23px] font-black text-slate-900">安排新行程</h3><button type="button" onclick="window.toggleAgendaForm(false)" class="w-10 h-10 rounded-full bg-rose-50 text-rose-700 font-black">×</button></div></div>
                            <div class="px-5 pb-5 space-y-3">
                                <div class="flex items-center justify-between gap-3 rounded-2xl bg-blue-600 px-4 py-3 text-white"><div><div class="text-[15px] font-black">AI 語音新增</div><div id="agenda-voice-status" class="text-[11px] text-white mt-0.5">直接說出日期、時間與行程，AI 會整理成草稿。</div></div><button id="agenda-voice-button" type="button" onclick="window.recordPersonalAgendaVoice(this)" class="shrink-0 rounded-full bg-white px-3 py-2 text-[12px] font-black text-emerald-700"><span class="material-symbols-outlined align-[-2px] text-[16px]">mic</span> 開始錄音</button></div>
                                <div class="text-[12px] font-bold text-slate-500">行程名稱</div><input id="agenda-title" class="custom-input !py-3" placeholder="例如：與王先生討論合作">
                                <div class="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-3"><div class="text-[12px] font-bold text-slate-500">行程分類</div><div class="flex gap-2 overflow-x-auto"><button type="button" onclick="window.setAgendaType('payment')" class="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-black text-slate-600">工作</button><button type="button" onclick="window.setAgendaType('todo')" class="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-black text-slate-600">家庭</button><button type="button" onclick="window.setAgendaType('followup')" class="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-black text-slate-600">約訪</button><button type="button" onclick="window.setAgendaType('event')" class="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-black text-slate-600">學習</button></div><select id="agenda-type" class="custom-input !py-3 !px-3 text-[13px]"><option value="followup">約訪／客戶跟進</option><option value="visit">拜訪</option><option value="payment">工作／收款</option><option value="event">學習／活動</option><option value="todo">家庭／未分類</option></select></div>
                                <div class="grid grid-cols-2 gap-3"><div><div class="text-[12px] font-bold text-slate-500 mb-1">開始時間</div><input id="agenda-start" class="custom-input !py-3 !px-3 text-[13px]" type="datetime-local"></div><div><div class="text-[12px] font-bold text-slate-500 mb-1">結束時間</div><input id="agenda-end" class="custom-input !py-3 !px-3 text-[13px]" type="datetime-local"></div></div>
                                <div class="text-[12px] font-bold text-slate-500">會面／追蹤對象（選填）</div><input id="agenda-related" class="custom-input !py-3" placeholder="搜尋姓名、公司或職稱"><div id="agenda-related-preview" class="rounded-xl bg-slate-50 px-3 py-2 text-[12px] text-slate-400">尚未選擇對象</div>
                                <div class="grid grid-cols-2 gap-3"><select id="agenda-recurrence" class="custom-input !py-3 !px-3 text-[13px]"><option value="none">不重複</option><option value="daily">每日</option><option value="weekly">每週</option></select><select id="agenda-remind" class="custom-input !py-3 !px-3 text-[13px]"><option value="10">10 分鐘前</option><option value="30" selected>30 分鐘前</option><option value="60">1 小時前</option><option value="1440">1 天前</option></select></div>
                                <input id="agenda-location" class="custom-input !py-3" placeholder="地點"><textarea id="agenda-notes" class="textarea-block !h-20" placeholder="備註"></textarea><button id="agenda-save" type="button" onclick="window.savePersonalAgendaTask(this)" class="w-full bg-[#06C755] py-3 text-white rounded-2xl font-black active:scale-95">儲存行程</button>
                            </div>
                        </div>
                    </div>                    <div class="px-4 pt-4 border-b border-slate-100">
                        <div class="flex items-center justify-between gap-2 mb-3"><button type="button" onclick="window.changePersonalAgendaMonth(-1)" class="w-9 h-9 rounded-full bg-slate-50 text-slate-600"><span class="material-symbols-outlined">chevron_left</span></button><b id="personal-agenda-month-title" class="text-[15px] text-slate-800"></b><button type="button" onclick="window.changePersonalAgendaMonth(1)" class="w-9 h-9 rounded-full bg-slate-50 text-slate-600"><span class="material-symbols-outlined">chevron_right</span></button></div>
                        <div class="grid grid-cols-7 text-center text-[10px] font-black text-slate-400 mb-1"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div>
                        <div id="personal-agenda-calendar-grid" class="grid grid-cols-7 gap-1 pb-4"></div>
                    </div>
                    <div id="personal-agenda-list" class="divide-y divide-slate-100">
                        <div class="py-8 text-center text-slate-400 text-sm font-bold">載入跟進提醒中...</div>
                    </div>
                </div>
            </div>
            <div class="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
                <button type="button" onclick="window.toggleMyActivitySection('activity-records-panel')" class="w-full p-5 flex items-center justify-between gap-3 text-left active:bg-slate-50">
                    <h3 class="text-[18px] font-black text-slate-800 flex items-center gap-2">
                        <span class="material-symbols-outlined text-orange-500 icon-filled">confirmation_number</span>
                        活動報名紀錄
                    </h3>
                    <span id="activity-records-panel-icon" class="material-symbols-outlined text-slate-400 transition-transform">expand_more</span>
                </button>
            </div>
        `;
        recordsBox.insertAdjacentElement('beforebegin', panel);
    }

    window.toggleMyActivitySection = function(sectionId, force) {
        const section = document.getElementById(sectionId);
        if (!section) return;
        const shouldOpen = force === undefined ? section.classList.contains('hidden') : !!force;
        section.classList.toggle('hidden', !shouldOpen);
        const icon = document.getElementById(`${sectionId}-icon`);
        if (icon) {
            icon.textContent = shouldOpen ? 'expand_less' : 'expand_more';
        }
    };

    window.toggleAgendaForm = function(force) {
        const form = document.getElementById('personal-agenda-form');
        if (!form) return;
        window.toggleMyActivitySection('personal-agenda-content', true);
        const shouldOpen = force === undefined ? form.classList.contains('hidden') : !!force;
        form.classList.toggle('hidden', !shouldOpen);
        if (!shouldOpen) window.personalAgendaVoiceDraft = null;
        if (shouldOpen) {
            const start = document.getElementById('agenda-start');
            if (start && !start.value) {
                const d = new Date(Date.now() + 60 * 60 * 1000);
                d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
                start.value = toDatetimeLocal_(d);
                const end = document.getElementById('agenda-end');
                if (end && !end.value) end.value = toDatetimeLocal_(new Date(d.getTime() + 60 * 60 * 1000));
            }
        }
    };

    function toDatetimeLocal_(date) {
        const pad = n => String(n).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    function formatAgendaTime_(value) {
        if (!value) return '未設定時間';
        if (typeof window.formatDisplayTime === 'function') return window.formatDisplayTime(value);
        return String(value).replace('T', ' ').slice(0, 16);
    }

    function buildGoogleCalendarUrl_(task) {
        const start = task.startTime ? new Date(task.startTime) : null;
        if (!start || Number.isNaN(start.getTime())) return '';
        const parsedEnd = task.endTime ? new Date(task.endTime) : null;
        const end = parsedEnd && !Number.isNaN(parsedEnd.getTime())
            ? parsedEnd
            : new Date(start.getTime() + 60 * 60 * 1000);
        if (end.getTime() <= start.getTime()) return '';
        const fmt = d => {
            const pad = n => String(n).padStart(2, '0');
            return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
        };
        const params = new URLSearchParams({
            action: 'TEMPLATE',
            text: task.title || '跟進提醒',
            dates: `${fmt(start)}/${fmt(end)}`,
            details: [task.relatedName, task.notes].filter(Boolean).join('\n'),
            ctz: 'Asia/Taipei'
        });
        return 'https://calendar.google.com/calendar/render?' + params.toString();
    }

    function agendaDateKey_(date) {
        const d = date instanceof Date ? date : new Date(date);
        if (Number.isNaN(d.getTime())) return '';
        return toDatetimeLocal_(d).slice(0, 10);
    }

    function agendaTaskMatchesDate_(task, dateKey) {
        const start = new Date(task.startTime || '');
        if (Number.isNaN(start.getTime()) || !dateKey) return false;
        const startKey = agendaDateKey_(start);
        if (dateKey < startKey) return false;
        const recurrence = String(task.recurrenceType || 'none');
        if (recurrence === 'daily') return true;
        if (recurrence === 'weekly') return new Date(`${dateKey}T12:00:00`).getDay() === start.getDay();
        return startKey === dateKey;
    }

    const AGENDA_LABELS_ = [
        { key: 'company', label: '公司', color: 'emerald', types: ['followup', 'visit'] },
        { key: 'uncategorized', label: '未分類', color: 'rose', types: ['todo'] },
        { key: 'birthday', label: '生日', color: 'amber', types: ['event'] },
        { key: 'work', label: '工作', color: 'blue', types: ['payment'] },
        { key: 'member-events', label: '會員活動', color: 'emerald', types: ['hosted'] }
    ];
    function agendaFilteredRows_(rows) {
        const active = window.personalAgendaActiveLabels || AGENDA_LABELS_.map(item => item.key);
        if (active.length === AGENDA_LABELS_.length) return rows;
        const allowed = new Set(AGENDA_LABELS_.filter(item => active.includes(item.key)).flatMap(item => item.types));
        return rows.filter(task => allowed.has(String(task.taskType || 'todo')));
    }
    function renderPersonalAgendaLabels_() {
        const host = document.getElementById('personal-agenda-labels');
        if (!host) return;
        const active = window.personalAgendaActiveLabels || AGENDA_LABELS_.map(item => item.key);
        host.innerHTML = AGENDA_LABELS_.map(item => `<button type="button" onclick="window.togglePersonalAgendaLabel('${item.key}')" class="shrink-0 rounded-full border px-3 py-2 text-[12px] font-black ${active.includes(item.key) ? 'bg-emerald-50 border-emerald-300 text-slate-700' : 'bg-slate-50 border-slate-200 text-slate-400'}"><span class="inline-block w-2 h-2 rounded-full bg-${item.color}-500 mr-1"></span>${item.label} <span class="text-[10px]">${active.includes(item.key) ? '顯示' : '隱藏'}</span></button>`).join('');
    }
    window.togglePersonalAgendaLabel = function(key) {
        const all = AGENDA_LABELS_.map(item => item.key);
        const active = new Set(window.personalAgendaActiveLabels || all);
        active.has(key) ? active.delete(key) : active.add(key);
        window.personalAgendaActiveLabels = [...active];
        renderPersonalAgendaLabels_();
        const rows = window.personalAgendaTasks || [];
        renderPersonalAgendaCalendar_(rows); renderPersonalAgendaList_(rows);
    };
    window.addPersonalAgendaLabel = function() { window.showToast('自訂標籤將於後續版本儲存，目前可先使用預設標籤', false); };
    window.setAgendaType = function(type) { const el = document.getElementById('agenda-type'); if (el) el.value = type; };
    function renderPersonalAgendaCalendar_(rows) {
        const grid = document.getElementById('personal-agenda-calendar-grid');
        const title = document.getElementById('personal-agenda-month-title');
        if (!grid || !title) return;
        const month = window.personalAgendaMonth instanceof Date ? window.personalAgendaMonth : new Date();
        const year = month.getFullYear();
        const monthIndex = month.getMonth();
        const todayKey = agendaDateKey_(new Date());
        rows = agendaFilteredRows_(rows);
        const selectedKey = window.personalAgendaSelectedDate || todayKey;
        title.textContent = `${year} 年 ${monthIndex + 1} 月`;
        const firstDay = new Date(year, monthIndex, 1).getDay();
        const days = new Date(year, monthIndex + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < firstDay; i += 1) cells.push('<span></span>');
        for (let day = 1; day <= days; day += 1) {
            const dateKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const count = rows.filter(task => agendaTaskMatchesDate_(task, dateKey)).length;
            const isSelected = dateKey === selectedKey;
            const isToday = dateKey === todayKey;
            cells.push(`<button type="button" onclick="window.selectPersonalAgendaDate('${dateKey}')" class="relative h-9 rounded-xl text-[12px] font-black ${isSelected ? 'bg-[#06C755] text-white' : isToday ? 'bg-emerald-50 text-emerald-700' : 'text-slate-700 active:bg-slate-100'}">${day}${count ? `<i class="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full ${isSelected ? 'bg-white' : 'bg-violet-500'}"></i>` : ''}</button>`);
        }
        grid.innerHTML = cells.join('');
    }

    function renderPersonalAgendaList_(rows) {
        const list = document.getElementById('personal-agenda-list');
        if (!list) return;
        const selectedKey = window.personalAgendaSelectedDate || agendaDateKey_(new Date());
        const sourceRows = rows;
        const selectedRows = agendaFilteredRows_(rows).filter(task => agendaTaskMatchesDate_(task, selectedKey));
        if (!selectedRows.length) {
            list.innerHTML = `<div class="p-5 text-center text-slate-400 text-sm font-bold">${selectedKey} 尚無待辦</div>`;
            return;
        }
        list.innerHTML = `<div class="px-4 pt-4 text-[12px] font-black text-slate-500">${selectedKey} 的行程</div>` + selectedRows.map(task => {
            const index = (window.personalAgendaTasks || sourceRows).indexOf(task);
            if (task.memberHosted) return `<div class="p-4 border-b border-slate-100"><div class="text-[15px] font-black text-slate-800">${window.escapeHTML(task.title)}</div><p class="text-[13px] text-slate-500">${window.escapeHTML(formatAgendaTime_(task.startTime))} · 會員活動</p><button type="button" onclick="window.openMemberEvents('catalog','${task.taskId}')" class="px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 font-bold">活動詳情／報名紀錄</button></div>`;
            const recurring = ['daily', 'weekly'].includes(String(task.recurrenceType || ''));
            const done = recurring ? task.currentOccurrenceDone === true : String(task.status || '') === 'done';
            const recurrenceLabel = task.recurrenceType === 'daily' ? '每日' : task.recurrenceType === 'weekly' ? '每週' : '';
            return `<div class="p-4 flex items-start justify-between gap-3 ${done ? 'opacity-60' : ''}"><div class="min-w-0"><div class="text-[15px] font-black text-slate-800 leading-snug flex items-center gap-2"><span>${window.escapeHTML(task.title || '跟進提醒')}</span>${recurrenceLabel ? `<span class="shrink-0 px-2 py-0.5 rounded-full bg-violet-50 text-violet-600 text-[10px] font-black">${recurrenceLabel}</span>` : ''}</div><div class="text-[13px] text-slate-500 mt-1">${window.escapeHTML(formatAgendaTime_(task.startTime))}</div>${task.relatedName ? `<div class="text-[12px] text-blue-600 font-bold mt-1">${window.escapeHTML(task.relatedName)}</div>` : ''}${task.notes ? `<div class="text-[12px] text-slate-400 mt-1 line-clamp-2">${window.escapeHTML(task.notes)}</div>` : ''}</div><div class="shrink-0 flex flex-col gap-2"><button type="button" onclick="window.addAgendaTaskToGoogle(${index})" class="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-600 text-[12px] font-black">加入日曆</button>${done ? '' : `<button type="button" onclick="window.completePersonalAgendaTask(${index})" class="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-600 text-[12px] font-black">完成</button>`}<button type="button" onclick="window.deletePersonalAgendaTask(${index})" class="px-3 py-1.5 rounded-xl bg-red-50 text-red-600 text-[12px] font-black">刪除</button></div></div>`;
        }).join('');
    }

    window.changePersonalAgendaMonth = function(offset) {
        const month = window.personalAgendaMonth instanceof Date ? window.personalAgendaMonth : new Date();
        window.personalAgendaMonth = new Date(month.getFullYear(), month.getMonth() + Number(offset || 0), 1);
        renderPersonalAgendaCalendar_(window.personalAgendaTasks || []);
    };

    window.selectPersonalAgendaDate = function(dateKey) {
        window.personalAgendaSelectedDate = dateKey;
        renderPersonalAgendaCalendar_(window.personalAgendaTasks || []);
        renderPersonalAgendaList_(window.personalAgendaTasks || []);
    };
    window.loadPersonalAgenda = async function() {
        ensurePersonalAgendaPanel_();
        window.attachMemberHostedAgenda?.();
        const loadSequence = window.personalAgendaLoadSequence = (window.personalAgendaLoadSequence || 0) + 1;
        const loadOwner = window.currentUserProfile?.userId;
        const list = document.getElementById('personal-agenda-list');
        if (!list) return [];
        list.innerHTML = '<div class="py-8 text-center text-slate-400 text-sm font-bold">載入跟進提醒中...</div>';
        try {
            const [tasks, hosted] = await Promise.all([
                window.fetchAPI('listPersonalTasks', {}, true),
                window.loadMemberHostedAgenda?.().catch(e => { window.showToast(e.message || '會員活動載入失敗', true); return []; }) || []
            ]);
            const rows = [...(Array.isArray(tasks) ? tasks : []), ...(Array.isArray(hosted) ? hosted : [])];
            if (loadSequence !== window.personalAgendaLoadSequence || loadOwner !== window.currentUserProfile?.userId) return [];
            window.personalAgendaTasks = rows;
            if (!window.personalAgendaSelectedDate) window.personalAgendaSelectedDate = agendaDateKey_(new Date());
            if (!(window.personalAgendaMonth instanceof Date)) window.personalAgendaMonth = new Date();
            renderPersonalAgendaLabels_();
            renderPersonalAgendaCalendar_(rows);
            renderPersonalAgendaList_(rows);
            return rows;
        } catch (e) {
            list.innerHTML = '<div class="py-8 text-center text-red-400 text-sm font-bold">跟進提醒載入失敗</div>';
            return [];
        }
    };
    function setAgendaVoiceStatus_(message, isError) {
        const status = document.getElementById('agenda-voice-status');
        if (!status) return;
        status.textContent = message;
        status.className = 'text-[11px] text-white mt-0.5';
    }

    function applyPersonalAgendaVoiceDraft_(data) {
        const proposal = data?.proposal || {};
        const fields = {
            'agenda-title': proposal.title || '',
            'agenda-start': proposal.startTime || '',
            'agenda-end': proposal.endTime || '',
            'agenda-type': proposal.taskType || 'followup',
            'agenda-related': proposal.relatedName || '',
            'agenda-location': proposal.location || '',
            'agenda-notes': proposal.notes || '',
            'agenda-remind': proposal.remindMinutes || 30,
            'agenda-recurrence': proposal.recurrenceType || 'none'
        };
        Object.entries(fields).forEach(([id, value]) => {
            const el = document.getElementById(id);
            if (el) el.value = String(value);
        });
        window.personalAgendaVoiceDraft = {
            active: true,
            needsConfirmation: Boolean(proposal.needsConfirmation)
        };
        setAgendaVoiceStatus_(proposal.needsConfirmation ? 'AI 已整理草稿，請補確認日期或時間後再儲存。' : 'AI 已整理草稿，請確認內容後再儲存。');
    }

    async function submitPersonalAgendaVoice_(payload, button) {
        setAgendaVoiceStatus_('AI 正在整理語音內容...');
        const result = await window.fetchAPI('parsePersonalTaskVoice', payload, true);
        if (!result || result.error) throw new Error(result?.error || 'AI 語音辨識失敗');
        applyPersonalAgendaVoiceDraft_(result);
        return result;
    }

    window.recordPersonalAgendaVoice = async function(button) {
        window.toggleAgendaForm(true);
        if (window.personalAgendaRecorder?.state === 'recording') {
            window.personalAgendaRecorder.stop();
            return;
        }
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
            if (!SpeechRecognition) return setAgendaVoiceStatus_('此裝置不支援語音輸入，請改用文字建立。', true);
            const recognition = new SpeechRecognition();
            recognition.lang = 'zh-TW';
            recognition.interimResults = false;
            recognition.maxAlternatives = 1;
            setAgendaVoiceStatus_('請開始說出日期、時間與行程。');
            recognition.onresult = async event => {
                try { await submitPersonalAgendaVoice_({ transcript: event.results[0][0].transcript }, button); } catch (e) { setAgendaVoiceStatus_(e.message || 'AI 語音辨識失敗', true); }
            };
            recognition.onerror = () => setAgendaVoiceStatus_('語音辨識失敗，請改用文字建立。', true);
            recognition.start();
            return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const preferred = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find(type => MediaRecorder.isTypeSupported?.(type));
        const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
        const chunks = [];
        const startedAt = Date.now();
        window.personalAgendaRecorder = recorder;
        recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
        recorder.onstop = async () => {
            clearTimeout(window.personalAgendaRecordTimer);
            stream.getTracks().forEach(track => track.stop());
            window.personalAgendaRecorder = null;
            if (button) { button.disabled = true; button.innerHTML = '處理中...'; }
            try {
                const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
                const audioBase64 = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || '')); reader.onerror = reject; reader.readAsDataURL(blob); });
                await submitPersonalAgendaVoice_({ audioBase64, mimeType: blob.type || 'audio/webm', durationMs: Math.min(15000, Date.now() - startedAt) }, button);
            } catch (e) { setAgendaVoiceStatus_(e.message || 'AI 語音辨識失敗', true); }
            finally { if (button) { button.disabled = false; button.innerHTML = '<span class="material-symbols-outlined align-[-2px] text-[16px]">mic</span> 語音'; } }
        };
        recorder.start();
        if (button) button.innerHTML = '<span class="material-symbols-outlined align-[-2px] text-[16px]">stop</span> 結束';
        setAgendaVoiceStatus_('錄音中，請在 15 秒內說完。');
        window.personalAgendaRecordTimer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 15000);
    };
    window.savePersonalAgendaTask = async function(btn) {
        if (document.getElementById('agenda-host-activity')?.value) {
            window.reviewMemberHostedAgenda?.();
            return;
        }
        const title = String(document.getElementById('agenda-title')?.value || '').trim();
        if (!title) return window.showToast('請輸入提醒標題', true);
        const startTime = String(document.getElementById('agenda-start')?.value || '').trim();
        const endTime = String(document.getElementById('agenda-end')?.value || '').trim();
        const voiceDraft = window.personalAgendaVoiceDraft;
        if (voiceDraft?.active && !startTime) {
            return window.showToast('AI 尚未確認日期或時間，請補充後再儲存', true);
        }
        if (startTime && Number.isNaN(new Date(startTime).getTime())) {
            return window.showToast('開始時間格式不正確', true);
        }
        if (endTime && Number.isNaN(new Date(endTime).getTime())) {
            return window.showToast('結束時間格式不正確', true);
        }
        if (startTime && endTime && new Date(endTime).getTime() <= new Date(startTime).getTime()) {
            return window.showToast('結束時間必須晚於開始時間', true);
        }
        const payload = {
            title,
            startTime,
            endTime,
            taskType: document.getElementById('agenda-type')?.value || 'followup',
            recurrenceType: document.getElementById('agenda-recurrence')?.value || 'none',
            relatedName: document.getElementById('agenda-related')?.value || '',
            notes: [document.getElementById('agenda-location')?.value ? ('地點：' + document.getElementById('agenda-location').value) : '', document.getElementById('agenda-notes')?.value || ''].filter(Boolean).join('\\n'),
            remindMinutes: document.getElementById('agenda-remind')?.value || 30,
            inputSource: voiceDraft?.active ? 'voice' : 'manual'
        };
        const oldHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '儲存中...';
        }
        try {
            const res = await window.fetchAPI('savePersonalTask', payload, true);
            if (res && res.error) throw new Error(res.error);
            ['agenda-title', 'agenda-start', 'agenda-end', 'agenda-related', 'agenda-location', 'agenda-notes'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            const taskType = document.getElementById('agenda-type');
            if (taskType) taskType.value = 'followup';
            const remind = document.getElementById('agenda-remind');
            if (remind) remind.value = '30';
            const recurrence = document.getElementById('agenda-recurrence');
            if (recurrence) recurrence.value = 'none';
            window.personalAgendaVoiceDraft = null;
            window.toggleAgendaForm(false);
            window.showToast('已建立跟進提醒，可點「加入日曆」加入 Google');
            await window.loadPersonalAgenda();
            await window.loadHomeRecurringTasks?.();
        } catch (e) {
            window.showToast(e.message || '儲存失敗', true);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = oldHtml;
            }
        }
    };

    window.addAgendaTaskToGoogle = function(index) {
        const task = (window.personalAgendaTasks || [])[index];
        if (!task) return;
        const calendarUrl = buildGoogleCalendarUrl_(task);
        if (!calendarUrl) return window.showToast('請先設定行程日期與時間', true);
        window.open(calendarUrl, '_blank');
    };

    window.completePersonalAgendaTask = async function(index) {
        const task = (window.personalAgendaTasks || [])[index];
        if (!task) return;
        const res = await window.fetchAPI('completePersonalTask', { taskId: task.taskId }, true);
        if (res && res.error) return window.showToast(res.error, true);
        await window.loadPersonalAgenda();
        await window.loadHomeRecurringTasks?.();
    };

    window.deletePersonalAgendaTask = async function(index) {
        const task = (window.personalAgendaTasks || [])[index];
        if (!task || !await window.appConfirm('刪除這筆跟進提醒？')) return;
        const res = await window.fetchAPI('deletePersonalTask', { taskId: task.taskId }, true);
        if (res && res.error) return window.showToast(res.error, true);
        await window.loadPersonalAgenda();
        await window.loadHomeRecurringTasks?.();
    };

    window.loadMyActivities = async function() {
        const list = document.getElementById('my-activities-list');
        if (!list) return [];
        ensurePersonalAgendaPanel_();
        window.loadPersonalAgenda();
        list.innerHTML = '<div class="text-center py-10 text-slate-400 text-sm font-bold">活動紀錄載入中...</div>';

        const payload = {
            userId: window.currentUserProfile?.userId || '',
            phone: window.currentUser?.phone || '',
            name: window.currentUser?.name || window.currentUserProfile?.displayName || ''
        };

        try {
            const records = await fetchActivitiesByFallback_(
                ['getMyActivities', 'getUserActivities', 'getMyRegistrations', 'getUserRegistrations'],
                payload
            );

            if (!records.length) {
                list.innerHTML = '<div class="text-center py-10 text-slate-400 text-sm font-bold">目前沒有活動紀錄</div>';
                return [];
            }

            window.myActivitiesData = records.slice();
            // Registration APIs already return newest first; keep display and action indices aligned.
            list.innerHTML = records.map((r, recordIndex) => {
                const title = window.escapeHTML(r['活動名稱'] || r.activityName || r.title || '未命名活動');
                const time = window.escapeHTML(window.formatDisplayTime(r['開始時間'] || r.startTime || r.createdAt || r['報名時間'] || ''));
                const status = getRegistrationStatus_(r);
                const activityState = getRegistrationActivityState_(r);
                const muted = activityState.muted;
                const fee = window.escapeHTML(r['繳費狀態'] || r.paymentStatus || '');
                return `
                    <div data-activity-state="${activityState.state}" class="p-4 flex items-center justify-between gap-3 ${muted ? 'bg-slate-50' : 'bg-white'} active:bg-slate-50 transition-colors cursor-pointer" onclick="window.openMyActivityRecordDetail(${recordIndex})">
                        <div class="min-w-0">
                            <div class="font-black ${muted ? 'text-slate-500' : 'text-slate-800'} text-[16px] truncate">${title}</div>
                            <div class="text-[13px] text-slate-500 mt-1">${time}</div>
                            <div class="text-[12px] ${muted ? 'text-slate-500' : 'text-blue-600'} font-bold mt-1">${muted ? '點開查看報名紀錄' : '點開出示核銷 QR'}</div>
                        </div>
                        <div class="text-right shrink-0 flex flex-col items-end gap-2">
                            ${activityState.label ? `<div class="text-[13px] font-bold text-slate-500">${activityState.label}</div>` : ''}
                            <div class="inline-flex px-3 py-1.5 rounded-full text-[13px] font-black ${muted ? 'bg-slate-100 text-slate-500 border border-slate-200' : status.className}">${status.label}</div>
                            ${fee ? `<div class="text-[11px] text-slate-400 mt-1">${fee}</div>` : ''}
                            ${(!status.checked && !status.cancelled) ? `<button type="button" onclick="event.stopPropagation(); window.cancelMyActivityRegistration(${recordIndex}, this)" class="px-3 py-1.5 rounded-xl ${muted ? 'bg-white text-slate-500 border border-slate-200' : 'bg-red-50 text-red-600 border border-red-100'} text-[12px] font-black active:scale-95 transition-transform">取消報名</button>` : ''}
                        </div>
                    </div>`;
            }).join('');
            return records;
        } catch (e) {
            console.error('活動紀錄載入失敗', e);
            list.innerHTML = '<div class="text-center py-10 text-red-400 text-sm font-bold">活動紀錄暫時無法讀取，請稍後再試</div>';
            return [];
        }
    };

    function getMyActivityField_(record, keys, fallback = '') {
        for (const key of keys) {
            const value = record && record[key];
            if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
        }
        return fallback;
    }

    window.openMyActivityRecordDetail = function(index) {
        const record = (window.myActivitiesData || [])[index];
        if (!record) return window.showToast('找不到這筆報名資料，請重新整理', true);

        const content = document.getElementById('my-act-detail-content');
        if (!content) return;

        const status = getRegistrationStatus_(record);
        const title = getMyActivityField_(record, ['活動名稱', 'activityName', 'title'], '活動報名');
        const startTime = getMyActivityField_(record, ['開始時間', 'startTime', 'createdAt', '報名時間']);
        const registerTime = getMyActivityField_(record, ['報名時間', 'createdAt', 'created_at', 'updatedAt']);
        const payment = getMyActivityField_(record, ['繳費狀態', '付款狀態', 'paymentStatus'], '免費');
        const name = getMyActivityField_(record, ['姓名', 'name', 'displayName'], window.currentUser?.name || window.currentUserProfile?.displayName || '');
        const phone = getMyActivityField_(record, ['電話', '手機', 'phone', 'mobile'], window.currentUser?.phone || '');
        const identity = getMyActivityField_(record, ['身份', '身分', 'identity'], '');
        const activityId = getMyActivityField_(record, ['活動ID', 'activityId', 'actId']);
        const rowId = getRegistrationId_(record);
        const detailRows = [
            ['報名人', name],
            ['手機', phone],
            ['身份', identity],
            ['活動時間', typeof window.formatDisplayTime === 'function' ? window.formatDisplayTime(startTime) : startTime],
            ['報名時間', typeof window.formatDisplayTime === 'function' ? window.formatDisplayTime(registerTime) : registerTime],
            ['繳費狀態', payment],
            ['核銷編號', rowId],
            ['活動 ID', activityId]
        ].filter(row => row[1]);

        content.innerHTML = `
            <div class="bg-white rounded-3xl border border-slate-100 overflow-hidden shadow-sm">
                <div class="p-5 border-b border-slate-100">
                    <div class="flex items-start justify-between gap-3">
                        <div class="min-w-0">
                            <h3 class="text-[20px] font-black text-slate-800 leading-snug">${window.escapeHTML(title)}</h3>
                            <p class="text-[13px] text-slate-500 mt-1">報名詳細內容</p>
                        </div>
                        <span class="shrink-0 inline-flex px-3 py-1.5 rounded-full text-[13px] font-black ${status.className}">${status.label}</span>
                    </div>
                </div>
                <div class="p-5 space-y-3">
                    ${detailRows.map(([label, value]) => `
                        <div class="rounded-2xl bg-slate-50 border border-slate-100 px-4 py-3">
                            <div class="text-[12px] font-bold text-slate-400">${window.escapeHTML(label)}</div>
                            <div class="text-[15px] font-bold text-slate-800 mt-1 break-words">${window.escapeHTML(value)}</div>
                        </div>
                    `).join('')}
                    <div class="grid grid-cols-1 gap-2 pt-1">
                        <button type="button" onclick="window.openActivityDetailFromRecord(${index}, this)" class="py-3.5 rounded-2xl bg-blue-600 text-white text-[15px] font-black active:scale-95 flex items-center justify-center gap-2">
                            <span class="material-symbols-outlined text-[18px]">event_note</span> 查看活動內容
                        </button>
                        <button type="button" onclick="window.showActivityCheckinQr(${index})" class="py-3.5 rounded-2xl bg-slate-800 text-white text-[15px] font-black active:scale-95 flex items-center justify-center gap-2">
                            <span class="material-symbols-outlined text-[18px]">qr_code_2</span> 出示核銷 QR
                        </button>
                        ${(!status.checked && !status.cancelled) ? `<button type="button" onclick="window.cancelMyActivityRegistration(${index}, this)" class="py-3.5 rounded-2xl bg-red-50 text-red-600 border border-red-100 text-[15px] font-black active:scale-95">取消報名</button>` : ''}
                    </div>
                </div>
            </div>`;
        window.goPage('my-act-detail', true);
    };

    function buildActivityFromRegistration_(record = {}) {
        return {
            rowId: getMyActivityField_(record, ['活動ID', 'activityId', 'actId']),
            activityId: getMyActivityField_(record, ['活動ID', 'activityId', 'actId']),
            activityName: getMyActivityField_(record, ['活動名稱', 'activityName', 'title'], '活動報名'),
            name: getMyActivityField_(record, ['活動名稱', 'activityName', 'title'], '活動報名'),
            activityType: getMyActivityField_(record, ['活動類型', 'activityType', 'type'], '活動'),
            price: Number(getMyActivityField_(record, ['金額', 'amount', 'price'], '0')) || 0,
            startTime: getMyActivityField_(record, ['開始時間', 'startTime']),
            endTime: getMyActivityField_(record, ['結束時間', 'endTime']),
            description: getMyActivityField_(record, ['活動說明', 'description'], '這是報名時保存的活動資訊。'),
            imageUrl: getMyActivityField_(record, ['宣傳圖', 'imageUrl']),
            status: getMyActivityField_(record, ['狀態', 'status'], '已報名')
        };
    }

    function renderRegisteredActivityDetail_(activity, recordIndex) {
        const content = document.getElementById('my-act-detail-content');
        if (!content) return;
        const record = (window.myActivitiesData || [])[recordIndex];
        if (record?.batchId) activity = {...activity, ...buildActivityFromRegistration_(record), endTime:record.activityEndTime || ''};
        const activityId = getPublicActivityId_(activity);
        const rawTitle = activity.activityName || activity.name || activity.title || activity['活動名稱'] || '活動報名';
        const type = activity.activityType || activity.type || activity['活動類型'] || '活動';
        const startTime = window.formatDisplayTime(activity.startTime || activity.start_time || activity['開始時間'] || '');
        const endTime = window.formatDisplayTime(activity.endTime || activity.end_time || activity['結束時間'] || '');
        const price = Number(activity.price || activity.amount || activity['金額'] || 0) || 0;
        const fee = price > 0 ? 'NT$ ' + price.toLocaleString() : '免費';
        const img = activity.imageUrl || activity.image_url || activity['宣傳圖'] || '';
        const desc = activity.description || activity['活動說明'] || '尚無說明';

        content.innerHTML = `
            <div class="bg-white rounded-3xl border border-slate-100 overflow-hidden shadow-sm">
                ${img ? `<img src="${window.escapeHTML(img)}" alt="活動 DM" class="block w-full h-auto object-contain" style="height:auto;aspect-ratio:auto">` : ''}
                <div class="p-5 space-y-4">
                    <div class="flex items-center justify-between gap-2">
                        <span class="bg-orange-50 text-orange-600 text-[12px] px-2.5 py-1 rounded-full font-bold">${window.escapeHTML(type)}</span>
                        <span class="bg-slate-100 text-slate-600 text-[12px] px-2.5 py-1 rounded-full font-bold">${window.escapeHTML(fee)}</span>
                    </div>
                    <h3 class="text-[22px] font-black text-slate-800 leading-snug">${window.escapeHTML(rawTitle)}</h3>
                    <div class="space-y-1 text-[13px] text-slate-500">
                        ${startTime ? `<div class="flex items-center gap-1.5"><span class="material-symbols-outlined text-[17px]">schedule</span> ${window.escapeHTML(startTime)}</div>` : ''}
                        ${endTime ? `<div class="flex items-center gap-1.5"><span class="material-symbols-outlined text-[17px]">event_available</span> ${window.escapeHTML(endTime)}</div>` : ''}
                        ${activityId ? `<div class="font-mono text-[12px] text-slate-400 break-all">${window.escapeHTML(activityId)}</div>` : ''}
                    </div>
                    <p class="text-[14px] text-slate-600 whitespace-pre-wrap">${window.escapeHTML(desc)}</p>
                    <div class="grid grid-cols-1 gap-2 pt-1">
                        <button type="button" onclick="window.showActivityCheckinQr(${recordIndex})" class="py-3.5 rounded-2xl bg-slate-800 text-white text-[15px] font-black active:scale-95 flex items-center justify-center gap-2">
                            <span class="material-symbols-outlined text-[18px]">qr_code_2</span> 出示核銷 QR
                        </button>
                        <button type="button" onclick="window.openMyActivityRecordDetail(${recordIndex})" class="py-3.5 rounded-2xl bg-slate-50 text-slate-700 border border-slate-100 text-[15px] font-black active:scale-95">返回報名資料</button>
                    </div>
                </div>
            </div>`;
        window.goPage('my-act-detail', true);
    }

    window.openActivityDetailFromRecord = async function(index, btn) {
        const record = (window.myActivitiesData || [])[index];
        if (!record) return window.showToast('找不到活動紀錄，請重新整理後再試', true);
        const activityId = getRegistrationActivityId_(record);
        const oldHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> 載入中';
        }
        try {
            let activity = (window.allActivities || []).find(a => getPublicActivityId_(a) === String(activityId));
            if (!activity && activityId) {
                const res = await window.fetchAPI('getActivityById', { activityId }, true);
                activity = (res && (res.activityId || res['活動ID'])) ? res : (res && res.data ? res.data : null);
            }
            renderRegisteredActivityDetail_(activity || buildActivityFromRegistration_(record), index);
        } catch (e) {
            console.warn('openActivityDetailFromRecord failed:', e);
            renderRegisteredActivityDetail_(buildActivityFromRegistration_(record), index);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = oldHtml;
            }
        }
    };

    let activityQrRevision_=0;
    window.showActivityCheckinQr = async function(index) {
        const record = (window.myActivitiesData || [])[index];
        if (!record) return window.showToast('找不到活動紀錄，請重新整理後再試', true);

        const rowId = getRegistrationId_(record);
        if (!rowId) return window.showToast('這筆報名缺少核銷編號，請洽工作人員', true);

        const modal = document.getElementById('qr-modal');
        const img = document.getElementById('qr-code-img');
        const loading = document.getElementById('qr-loading');
        const titleEl = document.getElementById('qr-modal-title');
        const descEl = document.getElementById('qr-modal-desc');
        const shareBtn = document.getElementById('qr-modal-share-btn');
        const title = record['活動名稱'] || record.activityName || record.title || '活動核銷';
        const verifyUrl = buildActivityVerifyUrl_(record);

        if (titleEl) titleEl.textContent = '活動核銷 QR';
        if (descEl) descEl.innerHTML = window.escapeHTML(title) + '<br>請讓店家掃描此 QR 完成核銷';
        if (shareBtn) shareBtn.classList.add('hidden');
        if (modal) modal.classList.remove('hidden');
        if (img) img.classList.add('hidden');
        if (loading) loading.classList.remove('hidden');

        if (img) {
            const revision=++activityQrRevision_,uid=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.();
            const valid=()=>revision===activityQrRevision_&&uid===window.currentUserProfile?.userId&&token===window.liff?.getAccessToken?.()&&!modal?.classList.contains('hidden');
            img.onload = function() {
                if(!valid())return;
                if (loading) loading.classList.add('hidden');
                img.classList.remove('hidden');
            };
            img.onerror = function(){if(valid()){loading?.classList.add('hidden');window.showToast('QR 顯示失敗，請重新開啟',true);}};
            try {
                if(!window.renderActivityCheckinQr)throw Error('QR 元件未載入，請重新開啟');
                await window.renderActivityCheckinQr(img,verifyUrl,300,valid);
            } catch(error) { if(valid()){loading?.classList.add('hidden');window.showToast(error.message||'QR 產生失敗，請重試',true);} }
        }
    };

    window.cancelMyActivityRegistration = async function(index, btn) {
        const record = (window.myActivitiesData || [])[index];
        if (!record) return window.showToast('找不到活動紀錄，請重新整理後再試', true);
        const title = record['活動名稱'] || record.activityName || record.title || '此活動';
        if (!await window.appConfirm('確定取消報名？\n\n' + title)) return;

        const oriHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[14px]">refresh</span>';
        }

        const payload = {
            rowId: record.rowId || record.registrationId || record.id || '',
            registrationId: record.registrationId || record.rowId || record.id || '',
            activityId: record.activityId || record['活動ID'] || record.actId || '',
            userId: window.currentUserProfile?.userId || '',
            phone: window.currentUser?.phone || '',
            name: window.currentUser?.name || window.currentUserProfile?.displayName || ''
        };

        try {
            const actions = ['cancelActivityRegistration', 'cancelRegistration', 'unregisterActivity', 'removeActivityRegistration'];
            let lastError = '';
            for (const action of actions) {
                const res = await window.fetchAPI(action, payload, true);
                if (res && !res.error) {
                    window.showToast('已取消報名');
                    await window.loadMyActivities();
                    if (typeof window.loadUserActivities === 'function') window.loadUserActivities();
                    return;
                }
                lastError = res?.error || lastError;
            }
            throw new Error(lastError || '後端尚未提供取消報名操作');
        } catch (e) {
            window.showToast(e.message || '取消報名失敗', true);
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = oriHtml;
            }
        }
    };

    function getHomeLoadRole_() {
        const rawRole = String(window.userRole || window.currentUser?.role || 'user').trim();
        const role = rawRole.toLowerCase();
        if (window.hasAdminRights === true || role === 'admin' || rawRole === '蝮賜恣') return 'admin';
        if (role === 'store' || role === 'tenant' || rawRole === '摨' || rawRole === '蝘') return 'tenant';
        return 'user';
    }

    function runHomeBackgroundTask_(key, delayMs, task) {
        window.__homeLoadTimers = window.__homeLoadTimers || {};
        window.__homeLoadPromises = window.__homeLoadPromises || {};
        if (window.__homeLoadTimers[key]) clearTimeout(window.__homeLoadTimers[key]);
        window.__homeLoadTimers[key] = setTimeout(() => {
            delete window.__homeLoadTimers[key];
            if (window.__homeLoadPromises[key]) return;

            const promise = Promise.resolve()
                .then(() => {
                    // Keep the aggregate first; let delayed secondary work yield to input/paint.
                    if (key === 'home-system-ticker' || key === 'subsite-home-fast' || key === 'home-activities') return;
                    return new Promise(resolve => {
                        if (typeof window.requestIdleCallback === 'function') {
                            window.requestIdleCallback(() => resolve(), { timeout: 1000 });
                        } else {
                            setTimeout(resolve, 0);
                        }
                    });
                })
                .then(task)
                .catch(e => {
                    console.warn('[home-load]', key, e && e.message ? e.message : e);
                })
                .finally(() => {
                    if (window.__homeLoadPromises[key] === promise) {
                        delete window.__homeLoadPromises[key];
                    }
                });
            window.__homeLoadPromises[key] = promise;
        }, delayMs);
    }

    window.applySubsiteHomeFastData = function(data) {
        if (!data || typeof data !== 'object') return false;

        if (data.user && window.currentUser) {
            window.currentUser = { ...window.currentUser, ...data.user };
            window.userRole = data.role || window.currentUser.role || window.userRole;
            window.currentNetworkId = window.currentUser.networkId || window.currentNetworkId || 'admin';
            if (typeof window.applyUserPermissions === 'function') window.applyUserPermissions();
        }

        if (data.wallet) {
            if (data.wallet.status === 'ready' && typeof window.setPointWalletStatus === 'function') {
                window.setPointWalletStatus('ready', data.wallet);
                if (typeof window.renderPointBalanceState === 'function') window.renderPointBalanceState('ready', data.wallet);
            } else if (data.wallet.status === 'error' && typeof window.setPointWalletStatus === 'function') {
                window.setPointWalletStatus('error', data.wallet);
                if (typeof window.renderPointBalanceState === 'function') window.renderPointBalanceState('error', data.wallet);
            }
        }

        if (data.cards && typeof data.cards === 'object') {
            if (data.cards.ownCard) window.currentUserCard = data.cards.ownCard;
            if (Array.isArray(data.cards.recentCards) && data.cards.recentCards.length) {
                const existing = Array.isArray(window.allCards) ? window.allCards : [];
                const byId = new Map(existing.map(card => [String(card && (card.rowId || card.id || card["rowId"] || '')), card]));
                data.cards.recentCards.forEach(card => {
                    const rowId = String(card && (card.rowId || card.id || card["rowId"] || ''));
                    if (rowId && !byId.has(rowId)) byId.set(rowId, card);
                });
                window.allCards = Array.from(byId.values()).filter(Boolean);
            }
            if (typeof window.updateMyCardReminder === 'function') window.updateMyCardReminder();
        }

        if (data.storePointCashier) {
            window.subsiteHomeStorePointCashier = data.storePointCashier;
            if (Array.isArray(data.storePointCashier.logs)) {
                window.storePointCashierLogsCache = {
                    list: data.storePointCashier.logs,
                    loadedAt: Date.now()
                };
            }
            window.updateStorePointCashierVisibility?.();
        }

        if (typeof window.refreshHomeProfileCard === 'function') window.refreshHomeProfileCard();
        window.refreshHomeAiAssistant?.();
        return true;
    };

    window.loadSubsiteHomeFastData = async function(options = {}) {
        const userId = window.currentUserProfile?.userId || window.currentUser?.userId || '';
        if (!userId || typeof window.fetchAPI !== 'function') return null;
        if (window.__subsiteHomeFastDataPromise) return window.__subsiteHomeFastDataPromise;
        if (!options.force && window.subsiteHomeFastData && Date.now() - (window.subsiteHomeFastData.loadedAtMs || 0) < 30000) {
            window.applySubsiteHomeFastData(window.subsiteHomeFastData);
            return window.subsiteHomeFastData;
        }

        const pointUserId = window.resolvePointUserIdForCurrentProfile?.(userId) || userId;
        const request = (async () => {
            const res = await window.fetchAPI('getSubsiteHome', {
                userId,
                pointUserId,
                pt_uid: pointUserId,
                point_type: 'gift_money',
                cashierLogLimit: 10
            }, true);
            const data = res && res.data ? res.data : res;
            if (data && !data.error) {
                window.subsiteHomeFastData = { ...data, loadedAtMs: Date.now() };
                window.applySubsiteHomeFastData(window.subsiteHomeFastData);
            }
            return data;
        })();
        window.__subsiteHomeFastDataPromise = request;
        try {
            return await request;
        } finally {
            if (window.__subsiteHomeFastDataPromise === request) {
                window.__subsiteHomeFastDataPromise = null;
            }
        }
    };

    window.scheduleHomeDataLoadsByRole = function(options = {}) {
        const role = getHomeLoadRole_();
        const force = options.force === true;

        runHomeBackgroundTask_('home-system-ticker', 0, async () => {
            if (typeof window.loadHomeSystemTicker === 'function') await window.loadHomeSystemTicker();
        });
        if (typeof window.refreshHomeProfileCard === 'function') window.refreshHomeProfileCard();
        if (typeof window.updateMyCardReminder === 'function') window.updateMyCardReminder();

        runHomeBackgroundTask_('subsite-home-fast', force ? 0 : 20, async () => {
            await window.loadSubsiteHomeFastData?.({ force });
        });
        runHomeBackgroundTask_('home-activities', 100, async () => {
            await window.loadUserActivities?.();
        });

        runHomeBackgroundTask_('store-settings', 3000, async () => {
            if (typeof window.syncStoreSettingsToHome === 'function') await window.syncStoreSettingsToHome();
        });

        runHomeBackgroundTask_('home-ai-match-interest', 5000, async () => {
            await window.loadHomeAiMatchInterestSummary?.();
        });

        runHomeBackgroundTask_('home-recurring-tasks', 9000, async () => {
            if (typeof window.loadHomeRecurringTasks === 'function') await window.loadHomeRecurringTasks();
        });

        if (role === 'tenant') {
            runHomeBackgroundTask_('store-point-panel', 2500, async () => {
                window.updateStorePointCashierVisibility?.();
            });
            return true;
        }

        if (role === 'admin') {
            runHomeBackgroundTask_('admin-sales-assistant', 11000, async () => {
                if (typeof window.loadHomeSalesAssistant === 'function') await window.loadHomeSalesAssistant();
            });
            return true;
        }

        return true;
    };

    window.loadHomeData = async function(options = {}) {
        if (options && options.full === true) {
            const tasks = [window.loadUserActivities()];
            if (typeof window.loadHomeRecurringTasks === 'function') tasks.push(window.loadHomeRecurringTasks());
            if (typeof window.loadCardData === 'function') tasks.push(window.loadCardData({ render: false, force: options.force === true, initPanels: false }));
            await Promise.all(tasks);
            if (typeof window.updateMyCardReminder === 'function') window.updateMyCardReminder();
            return true;
        }
        window.scheduleHomeDataLoadsByRole(options || {});
        return true;
    };

    window.loadAllData = async function() {
        await window.loadHomeData({ full: true, force: true });
        if (typeof window.initMyECard === 'function') window.initMyECard();
        return true;
    };

    function handleFollowDirectLink_() {
        try {
            const params = new URLSearchParams(window.location.search || '');
            const open = String(params.get('open') || params.get('page') || '').toLowerCase();
            if (!['follow', 'followup', 'followups', 'agenda', 'my-activities'].includes(open)) return;
            let tries = 0;
            const timer = setInterval(() => {
                tries++;
                if (typeof window.goPage === 'function' && window.currentUser) {
                    clearInterval(timer);
                    window.goPage('my-activities');
                } else if (tries > 30) {
                    clearInterval(timer);
                }
            }, 500);
        } catch (e) {
            console.warn('[home] follow direct link skipped:', e);
        }
    }

    document.addEventListener('DOMContentLoaded', handleFollowDirectLink_);

    // === 3. 活動互動邏輯 ===

    window.openActivityDetail = function(activityId) {
        const activity = (window.allActivities || []).find(a => getPublicActivityId_(a) === String(activityId) && canSeePublicActivity_(a));
        if (!activity) return window.showToast('找不到活動資料', true);

        const content = document.getElementById('my-act-detail-content');
        if (!content) return;

        const rawTitle = activity.activityName || activity.name || activity.title || activity['活動名稱'] || '未命名活動';
        const title = window.escapeHTML(rawTitle);
        const type = window.escapeHTML(activity.activityType || activity.type || activity['活動類型'] || '活動');
        const startTime = window.escapeHTML(window.formatDisplayTime(activity.startTime || activity.start_time || activity['開始時間']));
        const price = parseInt(activity.price || activity['金額']) || 0;
        const fee = price > 0 ? 'NT$ ' + price.toLocaleString() : '免費';
        const img = window.escapeHTML(activity.imageUrl || activity.image_url || activity['宣傳圖'] || '');
        const desc = window.escapeHTML(activity.description || activity['活動說明'] || '尚無說明');

        content.innerHTML = `
            <div class="bg-white rounded-3xl overflow-hidden">
                ${img ? `<img src="${img}" alt="活動 DM" class="block w-full h-auto object-contain" style="height:auto;aspect-ratio:auto">` : ''}
                <div class="p-5 space-y-4">
                    <div class="flex items-center justify-between">
                        <span class="bg-orange-50 text-orange-600 text-[12px] px-2.5 py-1 rounded-full font-bold">${type}</span>
                        <span class="bg-slate-100 text-slate-600 text-[12px] px-2.5 py-1 rounded-full font-bold">${fee}</span>
                    </div>
                    <h3 class="text-[22px] font-black text-slate-800">${title}</h3>
                    <div class="text-[13px] text-slate-500 flex items-center gap-1.5">
                        <span class="material-symbols-outlined text-[17px]">schedule</span> ${startTime}
                    </div>
                    <p class="text-[14px] text-slate-600 whitespace-pre-wrap">${desc}</p>
                    <div id="activity-batch-choices"></div>
                    <div class="grid grid-cols-2 gap-2">
                        <button onclick="window.joinPublicActivity('${window.escapeJS(activityId)}', this)" class="py-4 bg-[#06C755] text-white rounded-2xl font-black text-[16px]">我要報名</button>
                        <button onclick="window.openActivityShareModal('${window.escapeJS(activityId)}', '${window.escapeJS(rawTitle)}')" class="py-4 bg-blue-600 text-white rounded-2xl font-black text-[16px] flex justify-center items-center gap-1">
                            <span class="material-symbols-outlined text-[18px]">ios_share</span> 分享
                        </button>
                    </div>
                    <button onclick="window.copyActivityId('${window.escapeJS(activityId)}')" class="w-full py-3 bg-slate-100 text-slate-700 rounded-2xl font-black text-[14px] flex justify-center items-center gap-1">
                        <span class="material-symbols-outlined text-[18px]">tag</span> 複製課程編號
                    </button>
                </div>
            </div>`;
        window.goPage('my-act-detail', true);
        void window.ActivityBatches?.mount(activity,document.getElementById('activity-batch-choices'));
    };

    async function ensurePointOAFriendForActivity_() {
        try {
            const params = typeof window.readActmasterInitialParams === 'function'
                ? window.readActmasterInitialParams()
                : new URLSearchParams(window.location.search || '');
            if (params.get('point_friend') === '1') return true;

            if (typeof liff !== 'undefined' && liff.isLoggedIn() && typeof liff.getFriendship === 'function') {
                const friendship = await liff.getFriendship().catch(() => null);
                if (friendship && friendship.friendFlag) return true;
                if (typeof liff.requestFriendship === 'function') {
                    await liff.requestFriendship().catch(() => null);
                    const latest = await liff.getFriendship().catch(() => null);
                    if (latest && latest.friendFlag) return true;
                }
            }

            const oaUrl = window.POINT_OA_URL || 'https://lin.ee/sDW7u4T';
            if (typeof liff !== 'undefined' && typeof liff.openWindow === 'function') {
                liff.openWindow({ url: oaUrl, external: true });
            }
            window.showToast('已開啟 AI商脈系統官方帳號，加入後可回來查看活動紀錄');
        } catch (e) {
            console.warn('[activity] point friendship check skipped:', e);
        }
        return false;
    }

    async function goActivityRecordAfterJoin_(activityId) {
        await ensurePointOAFriendForActivity_();
        if (typeof window.loadMyActivities === 'function') await window.loadMyActivities();
        const index = (window.myActivitiesData || []).findIndex(record => getRegistrationActivityId_(record) === String(activityId) && !getRegistrationStatus_(record).cancelled);
        const activity = (window.allActivities || []).find(item => getPublicActivityId_(item) === String(activityId));
        if (index >= 0 && activity) renderRegisteredActivityDetail_(activity, index);
        else window.goPage('my-activities');
    }

    let activityJoinBusy = false;
    window.joinPublicActivity = async function(activityId, btn) {
        if (activityJoinBusy) return;
        const activity = (window.allActivities || []).find(a => getPublicActivityId_(a) === String(activityId) && canSeePublicActivity_(a));
        if (!activity) return window.showToast('活動已下架', true);
        if (isPublicActivitySeries_(activity)) {
            const choices = document.getElementById('activity-batch-choices');
            // Cached card callers must not submit hidden or another activity's selections.
            if (window.currentPage !== 'my-act-detail' || choices?.dataset.activityId !== getPublicActivityId_(activity)) {
                window.openActivityDetail(activityId);
                return;
            }
            if (!window.ActivityBatches) return window.showToast('梯次選擇功能尚未載入，請重新整理後再試', true);
            if (choices.dataset.ready !== 'true') return window.showToast('梯次尚未載入完成，請稍候或按「重新讀取梯次」', true);
        }
        let batchIds;
        try { batchIds=window.ActivityBatches?.selection(activity); }
        catch(e) { return window.showToast(e.message,true); }

        activityJoinBusy = true;
        const oriHtml = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[15px]">refresh</span>';

        try {
            if (!window.ActivityRegistration) throw new Error('報名表單尚未載入，請重新整理後再試');
            if (!await window.ActivityRegistration.ensureMember(activity)) return;
            const res = await window.fetchAPI('joinActivity', {
                activityId: getPublicActivityId_(activity),
                // Member refresh restores their own network; signup stays with this activity.
                networkId: getPublicActivityNetwork_(activity),
                ...(batchIds ? {batchIds} : {}),
                activityName: activity.activityName || activity.name || activity.title || activity['活動名稱'] || '',
                userName: window.currentUser?.name || window.currentUserProfile?.displayName || '',
                userPhone: window.currentUser?.phone || '',
                defaultIdentity: activity['預設身份'] || '會員'
            }, true);

            if (res && !res.error) {
                window.showToast(res.existed ? '您已報名過此活動' : '報名成功');
                await goActivityRecordAfterJoin_(res.data?.activityId || res.activityId || getPublicActivityId_(activity));
            } else {
                throw new Error('會員資料已確認，但活動報名未完成：' + (res?.error || '請重試'));
            }
        } catch (e) {
            window.showToast(e.message, true);
        } finally {
            activityJoinBusy = false;
            btn.disabled = false;
            btn.innerHTML = oriHtml;
        }
    };

    // === 模組初始化入口 ===
    function init() {
        renderBusinessHomeV2_();
        window.refreshHomeAiAssistant?.();
        window.syncStoreSettingsToHome();
        window.renderHomeActivities();
    }

    setTimeout(renderBusinessHomeV2_, 0);
    setTimeout(() => window.refreshHomeAiAssistant?.(), 120);

    return { init };
})();

window.HomeModule = HomeModule;
