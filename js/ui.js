/* ==========================================================================
 * 界面与 HUD 管理模块 (UI)
 * - 开始界面（含初始武器选择）、渊坛局外强化、局内 HUD、Boss 血条与登场横幅
 * - 升级/宝箱三选一卡牌（带防误触保护 + 键盘 1/2/3 快捷键）
 * - 暂停界面与通关/死亡结算界面
 * ========================================================================== */

window.UI = (function () {
  const C = () => window.CONFIG;
  const U = window.Utils;

  const el = {};
  let upgradeChoices = [];
  let upgradeUnlockAt = 0;
  let onSelectUpgradeFn = null;
  let toastTimer = null;
  let bannerTimer = null;
  let lastHudSync = 0;
  let lastSlotsKey = '';

  function $(id) {
    return document.getElementById(id);
  }

  function init(callbacks) {
    el.hud = $('hud');
    el.xpBar = $('xp-bar-fill');
    el.level = $('hud-level');
    el.hpFill = $('hud-hp-fill');
    el.hpText = $('hud-hp-text');
    el.revive = $('hud-revive');
    el.weapons = $('hud-weapons');
    el.passives = $('hud-passives');
    el.timer = $('hud-timer');
    el.kills = $('hud-kills');
    el.loops = $('hud-loops');
    el.enemyCount = $('hud-enemy-count');
    el.bossBar = $('boss-bar');
    el.bossName = $('boss-name');
    el.bossHpNum = $('boss-hp-num');
    el.bossHpFill = $('boss-hp-fill');
    el.bossShieldFill = $('boss-shield-fill');
    el.bossBanner = $('boss-banner');
    el.bossBannerSub = $('boss-banner-sub');
    el.bossBannerTitle = $('boss-banner-title');
    el.toast = $('toast');
    el.dashBtn = $('btn-dash');
    el.dashRingFg = $('dash-ring-fg');

    el.screenStart = $('screen-start');
    el.screenMeta = $('screen-meta');
    el.screenUpgrade = $('screen-upgrade');
    el.screenPause = $('screen-pause');
    el.screenGameover = $('screen-gameover');

    el.starterWeapons = $('starter-weapons');
    el.startSouls = $('start-souls');
    el.metaSouls = $('meta-souls');
    el.metaList = $('meta-list');
    el.upgradeEyebrow = $('upgrade-eyebrow');
    el.upgradeTitle = $('upgrade-title');
    el.upgradeCards = $('upgrade-cards');
    el.pauseStats = $('pause-stats');
    el.btnMute = $('btn-mute');
    el.btnPauseMute = $('btn-pause-mute');

    el.goSeal = $('gameover-seal');
    el.goTitle = $('gameover-title');
    el.goSub = $('gameover-subtitle');
    el.goStats = $('gameover-stats');
    el.goSouls = $('gameover-souls');

    // 绑定全部界面按钮
    $('btn-play').addEventListener('click', () => {
      window.AudioSys.unlock();
      window.AudioSys.playUiClick();
      callbacks.onStartRun();
    });

    $('btn-meta').addEventListener('click', () => {
      window.AudioSys.unlock();
      window.AudioSys.playUiClick();
      callbacks.onOpenMeta();
    });

    $('btn-meta-back').addEventListener('click', () => {
      window.AudioSys.playUiClick();
      callbacks.onBackToStart();
    });

    $('btn-pause').addEventListener('click', () => {
      window.AudioSys.playPause();
      callbacks.onTogglePause();
    });

    const toggleMuteHandler = () => {
      window.AudioSys.unlock();
      const muted = window.AudioSys.toggleMute();
      syncMuteLabel(muted);
      if (!muted) window.AudioSys.playUiClick();
    };
    el.btnMute.addEventListener('click', toggleMuteHandler);
    el.btnPauseMute.addEventListener('click', toggleMuteHandler);

    $('btn-resume').addEventListener('click', () => {
      window.AudioSys.playUiClick();
      callbacks.onResume();
    });

    $('btn-restart').addEventListener('click', () => {
      window.AudioSys.playUiClick();
      callbacks.onStartRun();
    });

    $('btn-quit').addEventListener('click', () => {
      window.AudioSys.playUiClick();
      callbacks.onAbandonRun();
    });

    $('btn-retry').addEventListener('click', () => {
      window.AudioSys.playUiClick();
      callbacks.onStartRun();
    });

    $('btn-go-meta').addEventListener('click', () => {
      window.AudioSys.playUiClick();
      callbacks.onOpenMeta();
    });

    $('btn-go-title').addEventListener('click', () => {
      window.AudioSys.playUiClick();
      callbacks.onBackToStart();
    });
  }

  function syncMuteLabel(muted) {
    if (el.btnMute) el.btnMute.textContent = muted ? '🔇' : '🔊';
    if (el.btnPauseMute) el.btnPauseMute.textContent = muted ? '声音：已静音' : '声音：开启';
  }

  function hideAllScreens() {
    el.screenStart.classList.add('hidden');
    el.screenMeta.classList.add('hidden');
    el.screenUpgrade.classList.add('hidden');
    el.screenPause.classList.add('hidden');
    el.screenGameover.classList.add('hidden');
  }

  function showStart(saveData, onSelectStarter) {
    hideAllScreens();
    el.hud.classList.add('hidden');
    el.screenStart.classList.remove('hidden');
    el.startSouls.textContent = String(saveData.souls || 0);

    // 渲染 4 种初始武器选择卡
    const unlockLv = (saveData.upgrades && saveData.upgrades.starter_weapon) || 0;
    const order = ['ink_line', 'ink_drop', 'ink_crane', 'ink_ring'];
    el.starterWeapons.innerHTML = '';

    order.forEach((wid, idx) => {
      const def = C().WEAPONS[wid];
      const unlocked = idx <= unlockLv;
      const selected = saveData.selectedWeapon === wid;
      const btn = document.createElement('button');
      btn.className = `starter-btn${selected ? ' selected' : ''}${unlocked ? '' : ' locked'}`;
      btn.innerHTML = `
        <span class="starter-icon">${def.icon}</span>
        <span class="starter-name">${def.name}</span>
        ${unlocked ? '' : '<span class="starter-lock">渊坛解锁</span>'}
      `;
      if (unlocked) {
        btn.addEventListener('click', () => {
          window.AudioSys.unlock();
          window.AudioSys.playUiClick();
          onSelectStarter(wid);
          showStart(saveData, onSelectStarter);
        });
      }
      el.starterWeapons.appendChild(btn);
    });
  }

  function showMeta(saveData, onBuyUpgrade) {
    hideAllScreens();
    el.hud.classList.add('hidden');
    el.screenMeta.classList.remove('hidden');
    el.metaSouls.textContent = String(saveData.souls || 0);

    const upgrades = C().META.UPGRADES;
    el.metaList.innerHTML = '';

    upgrades.forEach((up) => {
      const curLv = (saveData.upgrades && saveData.upgrades[up.id]) || 0;
      const isMax = curLv >= up.maxLevel;
      const cost = isMax ? 0 : up.costs[curLv];
      const canBuy = !isMax && (saveData.souls || 0) >= cost;

      let pips = '';
      for (let i = 0; i < up.maxLevel; i++) {
        pips += `<span class="pip${i < curLv ? ' on' : ''}"></span>`;
      }

      const row = document.createElement('div');
      row.className = 'meta-item';
      row.innerHTML = `
        <div class="meta-info">
          <div class="meta-icon">${up.icon}</div>
          <div>
            <div class="meta-name">${up.name} <small style="color:#b7b1a3">Lv.${curLv}/${up.maxLevel}</small></div>
            <div class="meta-desc">${up.descFn(curLv)}</div>
            <div class="meta-pips">${pips}</div>
          </div>
        </div>
        <button class="btn meta-buy-btn ${isMax ? '' : (canBuy ? 'btn-gold' : '')}" ${canBuy ? '' : 'disabled'}>
          ${isMax ? '已满级' : `◈ ${cost}`}
        </button>
      `;

      const buyBtn = row.querySelector('.meta-buy-btn');
      if (canBuy) {
        buyBtn.addEventListener('click', () => {
          window.AudioSys.playChest();
          onBuyUpgrade(up.id);
        });
      }
      el.metaList.appendChild(row);
    });
  }

  function showHud() {
    hideAllScreens();
    el.hud.classList.remove('hidden');
    lastSlotsKey = '';
  }

  function showUpgradeModal(source, choices, onSelect) {
    upgradeChoices = choices;
    onSelectUpgradeFn = onSelect;
    // 防误触保护 220ms，避免激战中点击误选
    upgradeUnlockAt = performance.now() + 220;

    if (source === 'chest') {
      el.upgradeEyebrow.textContent = '渊匣开启 · 额外强化';
      el.upgradeEyebrow.style.color = '#f7b519';
      el.upgradeTitle.textContent = '珍宝三选一';
    } else {
      el.upgradeEyebrow.textContent = '笔意精进 · 等级提升';
      el.upgradeEyebrow.style.color = '#00d9e8';
      el.upgradeTitle.textContent = '择一而修';
    }

    el.upgradeCards.innerHTML = '';
    choices.forEach((ch, idx) => {
      const card = document.createElement('button');
      card.className = `upgrade-card${ch.kind === 'evolve' ? ' is-evolve' : ''}`;
      card.innerHTML = `
        <div class="card-top">
          <div class="card-icon">${ch.icon}</div>
          <span class="card-badge">${ch.badge}</span>
        </div>
        <div class="card-title">${ch.title}</div>
        <div class="card-desc">${ch.desc}</div>
        ${ch.subHint ? `<div class="card-hint">${ch.subHint}</div>` : ''}
        <span class="card-key">[${idx + 1}]</span>
      `;
      card.addEventListener('click', () => pickUpgradeIndex(idx));
      el.upgradeCards.appendChild(card);
    });

    el.screenUpgrade.classList.remove('hidden');
  }

  function pickUpgradeIndex(idx) {
    if (el.screenUpgrade.classList.contains('hidden')) return;
    if (performance.now() < upgradeUnlockAt) return;
    if (idx < 0 || idx >= upgradeChoices.length) return;
    const picked = upgradeChoices[idx];
    el.screenUpgrade.classList.add('hidden');
    window.AudioSys.playCardPick();
    if (onSelectUpgradeFn) onSelectUpgradeFn(picked);
  }

  function showPause(player, enemyStats, inkStats, elapsedSec) {
    syncMuteLabel(window.AudioSys.isMuted());
    el.pauseStats.innerHTML = `
      <div class="stat-cell"><div class="stat-k">存活时间</div><div class="stat-v">${U.formatTime(elapsedSec)}</div></div>
      <div class="stat-cell"><div class="stat-k">当前等级</div><div class="stat-v">Lv.${player.level}</div></div>
      <div class="stat-cell"><div class="stat-k">攻击倍率</div><div class="stat-v">${Math.round(player.mightMult * 100)}%</div></div>
      <div class="stat-cell"><div class="stat-k">冷却倍率</div><div class="stat-v">${Math.round(player.cooldownMult * 100)}%</div></div>
      <div class="stat-cell"><div class="stat-k">击杀敌怪</div><div class="stat-v">${enemyStats.kills}</div></div>
      <div class="stat-cell"><div class="stat-k">画地为牢</div><div class="stat-v">${inkStats.loops} 次</div></div>
    `;
    el.screenPause.classList.remove('hidden');
  }

  function hidePause() {
    el.screenPause.classList.add('hidden');
  }

  function showGameOver(summary) {
    hideAllScreens();
    el.hud.classList.add('hidden');

    if (summary.victory) {
      el.goSeal.textContent = '通关';
      el.goSeal.classList.add('victory');
      el.goTitle.textContent = '墨破深渊';
      el.goSub.textContent = '渊主「永夜墨龙」已伏诛，笔墨重归清明！';
    } else {
      el.goSeal.textContent = '墨沉';
      el.goSeal.classList.remove('victory');
      el.goTitle.textContent = '墨尽渊沉';
      el.goSub.textContent = '携所得墨魂前往渊坛研墨，卷土重来';
    }

    el.goStats.innerHTML = `
      <div class="stat-cell"><div class="stat-k">存活时间</div><div class="stat-v">${U.formatTime(summary.elapsed)}</div></div>
      <div class="stat-cell"><div class="stat-k">总击杀</div><div class="stat-v">${summary.kills}</div></div>
      <div class="stat-cell"><div class="stat-k">最终等级</div><div class="stat-v">Lv.${summary.level}</div></div>
      <div class="stat-cell"><div class="stat-k">画地为牢</div><div class="stat-v">${summary.loops} 次</div></div>
      <div class="stat-cell"><div class="stat-k">囚杀敌怪</div><div class="stat-v">${summary.loopCaught}</div></div>
      <div class="stat-cell"><div class="stat-k">精英/Boss</div><div class="stat-v">${summary.elites + (summary.midBoss ? 1 : 0) + (summary.victory ? 1 : 0)}</div></div>
    `;
    el.goSouls.textContent = `+${summary.soulsEarned} ◈`;
    el.screenGameover.classList.remove('hidden');
  }

  function showBossBanner(name, sub) {
    el.bossBannerSub.textContent = sub || '强敌现身';
    el.bossBannerTitle.textContent = name;
    el.bossBanner.classList.remove('hidden');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      el.bossBanner.classList.add('hidden');
    }, 2800);
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.add('hidden');
    }, 3000);
  }

  function renderSlotBars(weapons, passives) {
    const key = weapons.map((w) => `${w.id}:${w.level}:${w.evolved ? 1 : 0}`).join(',') +
      '|' + passives.map((p) => `${p.id}:${p.level}`).join(',');
    if (key === lastSlotsKey) return;
    lastSlotsKey = key;

    const maxW = C().GAME.MAX_WEAPON_SLOTS;
    const maxP = C().GAME.MAX_PASSIVE_SLOTS;

    let wHtml = '';
    for (let i = 0; i < maxW; i++) {
      const w = weapons[i];
      if (w) {
        const def = C().WEAPONS[w.id];
        const icon = w.evolved && def.evolved ? def.evolved.icon : def.icon;
        const lvTxt = w.evolved ? '★' : String(w.level);
        wHtml += `<div class="slot-chip${w.evolved ? ' evolved' : ''}" title="${w.evolved ? def.evolved.name : def.name}">${icon}<span class="slot-lv">${lvTxt}</span></div>`;
      } else {
        wHtml += `<div class="slot-chip empty"></div>`;
      }
    }
    el.weapons.innerHTML = wHtml;

    let pHtml = '';
    for (let i = 0; i < maxP; i++) {
      const p = passives[i];
      if (p) {
        const def = C().PASSIVES[p.id];
        pHtml += `<div class="slot-chip" title="${def.name}">${def.icon}<span class="slot-lv">${p.level}</span></div>`;
      } else {
        pHtml += `<div class="slot-chip empty"></div>`;
      }
    }
    el.passives.innerHTML = pHtml;
  }

  function updateHud(player, elapsedSec, enemyStats, inkStats, activeEnemyCount, weapons, passives) {
    const now = performance.now();
    // 每 ~60ms 刷新 DOM，减少浏览器重排开销，保障 200+ 同屏稳 60 FPS
    if (now - lastHudSync < 65) return;
    lastHudSync = now;

    const xpPct = U.clamp((player.xp / Math.max(1, player.xpToNext)) * 100, 0, 100);
    el.xpBar.style.width = xpPct.toFixed(1) + '%';

    el.level.textContent = 'Lv.' + player.level;
    const hpPct = U.clamp((player.hp / Math.max(1, player.maxHp)) * 100, 0, 100);
    el.hpFill.style.width = hpPct.toFixed(1) + '%';
    el.hpText.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;

    if (player.revivesLeft > 0) {
      el.revive.classList.remove('hidden');
      el.revive.textContent = `✦×${player.revivesLeft}`;
    } else {
      el.revive.classList.add('hidden');
    }

    el.timer.textContent = U.formatTime(Math.min(elapsedSec, C().GAME.DURATION_SECONDS));
    el.kills.textContent = String(enemyStats.kills);
    el.loops.textContent = String(inkStats.loops);
    el.enemyCount.textContent = `敌 ${activeEnemyCount}`;

    // 冲刺按钮环形进度条
    const cdRatio = player.dashMaxCooldown > 0 ? U.clamp(player.dashCooldown / player.dashMaxCooldown, 0, 1) : 0;
    const circ = 220;
    el.dashRingFg.style.strokeDashoffset = (circ * cdRatio).toFixed(1);
    if (cdRatio <= 0.001) {
      el.dashBtn.classList.add('ready');
      el.dashBtn.classList.remove('cooling');
    } else {
      el.dashBtn.classList.remove('ready');
      el.dashBtn.classList.add('cooling');
    }

    // Boss 血条更新
    const boss = enemyStats.activeBoss;
    if (boss && boss.alive) {
      const def = C().ENEMIES[boss.type];
      el.bossBar.classList.remove('hidden');
      el.bossName.textContent = def ? def.name : '深渊首领';
      el.bossHpNum.textContent = `${Math.ceil(boss.hp)} / ${boss.maxHp}`;
      el.bossHpFill.style.width = (U.clamp(boss.hp / boss.maxHp, 0, 1) * 100).toFixed(1) + '%';
      el.bossShieldFill.style.width = boss.maxShield > 0
        ? (U.clamp(boss.shield / boss.maxShield, 0, 1) * 100).toFixed(1) + '%'
        : '0%';
    } else {
      el.bossBar.classList.add('hidden');
    }

    renderSlotBars(weapons, passives);
  }

  return {
    init,
    showStart,
    showMeta,
    showHud,
    showUpgradeModal,
    pickUpgradeIndex,
    showPause,
    hidePause,
    showGameOver,
    showBossBanner,
    showToast,
    updateHud
  };
})();
