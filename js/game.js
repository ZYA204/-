/* ==========================================================================
 * 主循环、无限宣纸世界渲染与存档管理模块 (Game)
 * - 固定时间步长 (60Hz) + 自适应 DPR / 像素上限
 * - 无限滚动地面（平铺 Kenney 手绘宣纸砖 + 坐标哈希随机散落装饰 + 霓虹微片 + 深渊暗角）
 * - 切到后台自动暂停 (visibilitychange / blur)
 * - localStorage 持久化局外存档
 * ========================================================================== */

window.Game = (function () {
  const C = () => window.CONFIG;
  const U = window.Utils;

  const DECOR_KEYS = [
    'decor_cracked', 'decor_glyph', 'decor_puddle',
    'decor_plants', 'decor_tree', 'decor_stele', 'decor_ruin'
  ];

  let canvas = null;
  let ctx = null;
  let viewW = 1280;
  let viewH = 720;
  let dpr = 1;
  let vignetteCanvas = null;

  // 状态机：'start' | 'meta' | 'playing' | 'upgrade' | 'paused' | 'gameover'
  let mode = 'start';
  let elapsedSec = 0;
  let accumulator = 0;
  let lastFrameTime = 0;
  let camX = 0;
  let camY = 0;
  const upgradeQueue = [];

  // 帧率实时采样（用于性能监控与压测报告）
  let fpsFrameCount = 0;
  let fpsSampleStart = performance.now();
  let measuredFps = 60;
  let frameTimeMs = 16.6;

  // 局外持久化存档
  let saveData = loadSave();

  function getDefaultSave() {
    return {
      souls: 0,
      selectedWeapon: 'ink_line',
      bestTime: 0,
      victories: 0,
      upgrades: {
        hp: 0,
        might: 0,
        xp: 0,
        starter_weapon: 0,
        revive: 0
      }
    };
  }

  function loadSave() {
    try {
      const raw = localStorage.getItem(C().GAME.SAVE_KEY);
      if (!raw) return getDefaultSave();
      const parsed = JSON.parse(raw);
      const def = getDefaultSave();
      return {
        souls: typeof parsed.souls === 'number' ? parsed.souls : 0,
        selectedWeapon: parsed.selectedWeapon || 'ink_line',
        bestTime: parsed.bestTime || 0,
        victories: parsed.victories || 0,
        upgrades: Object.assign(def.upgrades, parsed.upgrades || {})
      };
    } catch (_) {
      return getDefaultSave();
    }
  }

  function persistSave() {
    try {
      localStorage.setItem(C().GAME.SAVE_KEY, JSON.stringify(saveData));
    } catch (_) {}
  }

  // 自适应画布分辨率 + 限制最大 DPR 与像素总量
  function handleResize() {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    let targetDpr = Math.min(window.devicePixelRatio || 1, C().GAME.MAX_DPR);
    const totalPixels = viewW * viewH * targetDpr * targetDpr;
    if (totalPixels > C().GAME.MAX_RENDER_PIXELS) {
      targetDpr = Math.sqrt(C().GAME.MAX_RENDER_PIXELS / Math.max(1, viewW * viewH));
    }
    dpr = Math.max(1, targetDpr);

    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';

    rebuildVignette();
  }

  function rebuildVignette() {
    vignetteCanvas = document.createElement('canvas');
    vignetteCanvas.width = Math.max(1, Math.round(viewW * 0.5));
    vignetteCanvas.height = Math.max(1, Math.round(viewH * 0.5));
    const g = vignetteCanvas.getContext('2d');
    const w = vignetteCanvas.width;
    const h = vignetteCanvas.height;
    const rOuter = Math.hypot(w, h) * 0.56;
    const grad = g.createRadialGradient(w * 0.5, h * 0.5, rOuter * 0.48, w * 0.5, h * 0.5, rOuter);
    grad.addColorStop(0, 'rgba(16, 18, 23, 0)');
    grad.addColorStop(0.75, 'rgba(16, 18, 23, 0.16)');
    grad.addColorStop(1, 'rgba(10, 12, 17, 0.58)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  }

  function startRun() {
    window.AudioSys.unlock();
    window.AudioSys.setBossMusic(false);
    window.AudioSys.startBgm();

    elapsedSec = 0;
    accumulator = 0;
    upgradeQueue.length = 0;

    window.Effects.reset();
    window.InkTrail.reset();
    window.PassiveSys.reset();
    window.EnemySys.reset();
    window.Spawner.reset();
    window.Player.reset(saveData);
    window.WeaponSys.reset(saveData.selectedWeapon);
    window.Input.clearKeys();

    camX = window.Player.state.x;
    camY = window.Player.state.y;
    mode = 'playing';
    window.UI.showHud();
  }

  function queueUpgrade(source) {
    upgradeQueue.push(source);
    if (mode === 'playing') {
      openNextUpgrade();
    }
  }

  function openNextUpgrade() {
    if (upgradeQueue.length === 0) {
      mode = 'playing';
      return;
    }
    const source = upgradeQueue.shift();
    const choices = window.PassiveSys.generateChoices(window.WeaponSys.equipped);
    mode = 'upgrade';
    window.Input.clearKeys();

    window.UI.showUpgradeModal(source, choices, (picked) => {
      applyUpgradeChoice(picked);
      if (upgradeQueue.length > 0) {
        openNextUpgrade();
      } else {
        mode = 'playing';
      }
    });
  }

  function applyUpgradeChoice(picked) {
    const player = window.Player.state;
    if (picked.kind === 'evolve') {
      window.WeaponSys.evolveWeapon(picked.id, player);
    } else if (picked.kind === 'weapon') {
      window.WeaponSys.addOrUpgrade(picked.id);
    } else if (picked.kind === 'passive') {
      window.PassiveSys.addOrUpgrade(picked.id, player, saveData);
    } else if (picked.kind === 'bonus_heal') {
      const heal = Math.round(player.maxHp * 0.4);
      player.hp = Math.min(player.maxHp, player.hp + heal);
      player.bonusSouls += 35;
      window.Effects.spawnDamageText(player.x, player.y - 20, `+${heal}`, 'heal');
    } else if (picked.kind === 'bonus_might') {
      player.bonusMightMult *= 1.08;
      window.PassiveSys.recomputeStats(player, saveData);
    } else if (picked.kind === 'bonus_souls') {
      player.bonusSouls += 60;
    }
  }

  function togglePause() {
    if (mode === 'playing') {
      mode = 'paused';
      window.Input.clearKeys();
      window.UI.showPause(window.Player.state, window.EnemySys.stats, window.InkTrail.getStats(), elapsedSec);
    } else if (mode === 'paused') {
      mode = 'playing';
      window.UI.hidePause();
    }
  }

  function finishRun(victory) {
    if (mode === 'gameover') return;
    mode = 'gameover';
    window.Input.clearKeys();
    window.AudioSys.stopBgm();

    const p = window.Player.state;
    const eStats = window.EnemySys.stats;
    const iStats = window.InkTrail.getStats();
    const m = C().META;

    const timeSouls = Math.floor((elapsedSec / 60) * m.SOULS_PER_MINUTE);
    const killSouls = Math.floor(eStats.kills / 10) * m.SOULS_PER_10_KILLS;
    const eliteSouls = eStats.elitesKilled * m.SOULS_ELITE_BONUS;
    const midBossSouls = eStats.midBossKilled ? m.SOULS_MID_BOSS_BONUS : 0;
    const victorySouls = victory ? m.SOULS_VICTORY_BONUS : 0;
    const soulsEarned = Math.max(8, timeSouls + killSouls + eliteSouls + midBossSouls + victorySouls + p.bonusSouls);

    saveData.souls += soulsEarned;
    if (elapsedSec > saveData.bestTime) saveData.bestTime = elapsedSec;
    if (victory) saveData.victories++;
    persistSave();

    window.UI.showGameOver({
      victory,
      elapsed: elapsedSec,
      kills: eStats.kills,
      level: p.level,
      loops: iStats.loops,
      loopCaught: iStats.loopCaught,
      elites: eStats.elitesKilled,
      midBoss: eStats.midBossKilled,
      soulsEarned
    });
  }

  function openStartScreen() {
    mode = 'start';
    window.AudioSys.stopBgm();
    window.UI.showStart(saveData, (wid) => {
      saveData.selectedWeapon = wid;
      persistSave();
    });
  }

  function openMetaScreen() {
    mode = 'meta';
    window.UI.showMeta(saveData, (upId) => {
      const def = C().META.UPGRADES.find((u) => u.id === upId);
      if (!def) return;
      const lv = saveData.upgrades[upId] || 0;
      if (lv >= def.maxLevel) return;
      const cost = def.costs[lv];
      if (saveData.souls < cost) return;
      saveData.souls -= cost;
      saveData.upgrades[upId] = lv + 1;
      persistSave();
      openMetaScreen();
    });
  }

  // 固定步长逻辑更新
  function fixedUpdate(dt) {
    window.Input.update();

    // 终极 Boss 出现后时间停在 10:00 直到击败通关
    if (elapsedSec < C().GAME.DURATION_SECONDS) {
      elapsedSec = Math.min(C().GAME.DURATION_SECONDS, elapsedSec + dt);
    }

    const player = window.Player.state;
    window.Player.update(dt);
    window.InkTrail.update(dt, player);
    window.Spawner.update(dt, elapsedSec, player);
    window.WeaponSys.update(dt, player);
    window.EnemySys.update(dt, player);
    window.Effects.update(dt);

    // 摄像机顺滑跟随
    const smooth = 1 - Math.exp(-10 * dt);
    camX += (player.x - camX) * smooth;
    camY += (player.y - camY) * smooth;
  }

  // 无限宣纸水墨地面 + 坐标哈希散落装饰物 + 霓虹微片
  function renderInfiniteGround(ctx) {
    const pal = C().PALETTE;
    ctx.fillStyle = pal.PAPER_BG;
    ctx.fillRect(0, 0, viewW, viewH);

    const sx = camX + window.Effects.state.shakeX;
    const sy = camY + window.Effects.state.shakeY;
    const left = sx - viewW * 0.5;
    const top = sy - viewH * 0.5;

    ctx.save();
    ctx.translate(viewW * 0.5 - sx, viewH * 0.5 - sy);

    // 1. 平铺宣纸砖底纹 (128px)
    const tileSpr = window.Assets.sprites.ground_tile;
    const tileSize = 128;
    const tx0 = Math.floor(left / tileSize) * tileSize;
    const ty0 = Math.floor(top / tileSize) * tileSize;
    const tx1 = left + viewW + tileSize;
    const ty1 = top + viewH + tileSize;

    if (tileSpr) {
      for (let y = ty0; y < ty1; y += tileSize) {
        for (let x = tx0; x < tx1; x += tileSize) {
          ctx.drawImage(tileSpr, x, y, tileSize, tileSize);
        }
      }
    }

    // 2. 基于确定性 2D 坐标哈希散布少量淡墨装饰物与霓虹碎片（260px 单元，零内存占用）
    const cell = 260;
    const cx0 = Math.floor(left / cell) - 1;
    const cy0 = Math.floor(top / cell) - 1;
    const cx1 = Math.floor((left + viewW) / cell) + 1;
    const cy1 = Math.floor((top + viewH) / cell) + 1;

    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const h = U.hash2D(cx, cy);
        if (h < 0.58) continue; // 保持大片留白，突出战斗墨迹清晰度

        const ox = (cx + 0.18 + U.hash2D(cx + 17, cy - 11) * 0.64) * cell;
        const oy = (cy + 0.18 + U.hash2D(cx - 23, cy + 31) * 0.64) * cell;

        if (h < 0.86) {
          // 淡墨手绘装饰（Kenney Scribble Dungeons 裂石/枯枝/墨印）
          const dIdx = Math.floor(U.hash2D(cx + 99, cy + 53) * DECOR_KEYS.length);
          const rot = Math.floor(U.hash2D(cx - 7, cy + 7) * 4) * (Math.PI * 0.5);
          window.Assets.drawSprite(ctx, DECOR_KEYS[dIdx], ox, oy, 1.0, rot, false, false);
        } else {
          // 深渊霓虹微片（朱红 / 青 / 金 极小点缀）
          const shardColor = h > 0.96 ? pal.NEON_GOLD : (h > 0.91 ? pal.NEON_CYAN : pal.NEON_RED);
          ctx.save();
          ctx.translate(ox, oy);
          ctx.rotate(h * 12);
          ctx.globalAlpha = 0.42;
          ctx.fillStyle = shardColor;
          ctx.beginPath();
          ctx.moveTo(0, -7);
          ctx.lineTo(4, 0);
          ctx.lineTo(0, 7);
          ctx.lineTo(-4, 0);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(16,18,23,0.45)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    ctx.restore();
  }

  // 主菜单动态背景（缓慢飘移的水墨宣纸世界）
  function renderTitleBackdrop(timeSec) {
    camX = Math.cos(timeSec * 0.18) * 320;
    camY = Math.sin(timeSec * 0.14) * 240;
    renderInfiniteGround(ctx);

    // 淡雅流动墨环装饰
    ctx.save();
    ctx.translate(viewW * 0.5, viewH * 0.5);
    ctx.strokeStyle = 'rgba(16, 18, 23, 0.12)';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(viewW, viewH) * 0.36, timeSec * 0.4, timeSec * 0.4 + Math.PI * 1.4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0, 217, 232, 0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(viewW, viewH) * 0.36 + 14, -timeSec * 0.5, -timeSec * 0.5 + Math.PI * 0.9);
    ctx.stroke();
    ctx.restore();

    if (vignetteCanvas) {
      ctx.drawImage(vignetteCanvas, 0, 0, viewW, viewH);
    }
  }

  function renderGame() {
    renderInfiniteGround(ctx);

    const sx = camX + window.Effects.state.shakeX;
    const sy = camY + window.Effects.state.shakeY;

    ctx.save();
    ctx.translate(viewW * 0.5 - sx, viewH * 0.5 - sy);

    // 层级顺序：地面墨迹/墨池 → 经验墨珠/宝箱 → 敌人/预警区 → 玩家 → 武器 → 粒子/跳字
    window.InkTrail.render(ctx, sx, sy, viewW, viewH);
    window.Player.renderGemsAndChests(ctx, sx, sy, viewW, viewH);
    window.EnemySys.render(ctx, sx, sy, viewW, viewH);
    window.Player.renderPlayer(ctx);
    window.WeaponSys.render(ctx);
    window.Effects.renderWorld(ctx, sx, sy, viewW, viewH);

    ctx.restore();

    // 屏外宝箱指引 & 深渊暗角 & 屏闪/书法大字 & 虚拟摇杆
    if (vignetteCanvas) {
      ctx.drawImage(vignetteCanvas, 0, 0, viewW, viewH);
    }
    window.Player.renderChestIndicators(ctx, sx, sy, viewW, viewH);
    window.Effects.renderScreenOverlay(ctx, viewW, viewH);
    window.Input.renderJoystick(ctx);
  }

  function loop(now) {
    requestAnimationFrame(loop);

    const rawDt = lastFrameTime ? Math.min(C().GAME.MAX_FRAME_DT, (now - lastFrameTime) / 1000) : C().GAME.FIXED_DT;
    lastFrameTime = now;

    // 实时帧率统计
    fpsFrameCount++;
    frameTimeMs = frameTimeMs * 0.92 + (rawDt * 1000) * 0.08;
    if (now - fpsSampleStart >= 500) {
      measuredFps = Math.round((fpsFrameCount * 1000) / (now - fpsSampleStart));
      fpsFrameCount = 0;
      fpsSampleStart = now;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (mode === 'start' || mode === 'meta') {
      renderTitleBackdrop(now * 0.001);
      return;
    }

    if (mode === 'playing') {
      const timeScale = window.Effects.stepTimeModifiers(rawDt);
      accumulator += rawDt * timeScale;
      const fixedDt = C().GAME.FIXED_DT;
      let steps = 0;
      while (accumulator >= fixedDt && steps < 4) {
        fixedUpdate(fixedDt);
        accumulator -= fixedDt;
        steps++;
        if (mode !== 'playing') break;
      }

      window.UI.updateHud(
        window.Player.state,
        elapsedSec,
        window.EnemySys.stats,
        window.InkTrail.getStats(),
        window.EnemySys.enemies.length,
        window.WeaponSys.equipped,
        window.PassiveSys.owned
      );
    }

    renderGame();
  }

  function init() {
    canvas = document.getElementById('game-canvas');
    ctx = canvas.getContext('2d', { alpha: false });

    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));

    // 切到后台自动暂停
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && mode === 'playing') {
        togglePause();
      }
    });
    window.addEventListener('blur', () => {
      if (mode === 'playing') {
        togglePause();
      }
    });

    window.Input.init({
      canvas,
      dashBtn: document.getElementById('btn-dash'),
      isGameplayActive: () => mode === 'playing',
      onPause: () => {
        if (mode === 'playing' || mode === 'paused') togglePause();
      },
      onCardShortcut: (idx) => {
        if (mode === 'upgrade') window.UI.pickUpgradeIndex(idx);
      }
    });

    window.UI.init({
      onStartRun: startRun,
      onOpenMeta: openMetaScreen,
      onBackToStart: openStartScreen,
      onTogglePause: togglePause,
      onResume: togglePause,
      onAbandonRun: () => finishRun(false)
    });

    // 异步加载全部 CC0 精灵并统一水墨化（加载前已具备程序化占位，绝不阻塞启动）
    window.Assets.loadAll();

    // 若携带 ?bench=1 参数，挂载非侵入式性能遥测与 230 怪压测工具条
    if (window.location.search.indexOf('bench=1') !== -1) {
      mountBenchOverlay();
    }

    openStartScreen();
    requestAnimationFrame(loop);
  }

  function mountBenchOverlay() {
    const box = document.createElement('div');
    box.id = 'bench-overlay';
    box.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:99;background:rgba(16,18,23,0.92);color:#00d9e8;border:1px solid #00d9e8;border-radius:8px;padding:8px 10px;font:700 12px/1.4 monospace;pointer-events:auto;';
    box.innerHTML = `
      <div id="bench-readout">FPS: -- | 敌: 0 | 粒子: 0</div>
      <div style="display:flex;gap:6px;margin-top:6px;">
        <button id="bench-stress" style="min-height:32px;padding:4px 8px;background:#182b33;color:#fff;border:1px solid #00d9e8;border-radius:5px;cursor:pointer;font-weight:700;">压测 230怪+中Boss</button>
        <button id="bench-evo" style="min-height:32px;padding:4px 8px;background:#362708;color:#f7b519;border:1px solid #f7b519;border-radius:5px;cursor:pointer;font-weight:700;">测试进化+终Boss</button>
      </div>
    `;
    document.body.appendChild(box);

    document.getElementById('bench-stress').addEventListener('click', () => {
      if (mode !== 'playing') startRun();
      // 满编武器确保压测包含高密度弹幕、墨池、旋转环、伤害跳字与粒子
      window.WeaponSys.addOrUpgrade('ink_drop');
      window.WeaponSys.addOrUpgrade('ink_crane');
      window.WeaponSys.addOrUpgrade('ink_ring');
      window.Player.state.invulnTimer = 8; // 压测期间防止瞬间暴毙以便持续采样帧率
      window.Spawner.spawnStressHorde(230, window.Player.state);
      const p = window.Player.state;
      window.EnemySys.spawn('boss_mid', p.x + 260, p.y - 40, 1, 1);
    });

    document.getElementById('bench-evo').addEventListener('click', () => {
      if (mode !== 'playing') startRun();
      for (let i = 0; i < 4; i++) window.WeaponSys.addOrUpgrade('ink_line');
      window.PassiveSys.addOrUpgrade('cooldown', window.Player.state, saveData);
      window.WeaponSys.evolveWeapon('ink_line', window.Player.state);
      for (let i = 0; i < 5; i++) window.WeaponSys.addOrUpgrade('ink_crane');
      window.PassiveSys.addOrUpgrade('ink_duration', window.Player.state, saveData);
      window.WeaponSys.evolveWeapon('ink_crane', window.Player.state);
      window.Player.state.invulnTimer = 8;
      const p = window.Player.state;
      window.EnemySys.spawn('boss_final', p.x + 280, p.y, 1, 1);
    });

    setInterval(() => {
      const s = debug.getState();
      const el = document.getElementById('bench-readout');
      if (el) {
        el.textContent = `FPS:${s.fps} (avg:${s.fpsAvg}, ${s.frameTimeMs}ms) | 敌:${s.enemies} | 粒子:${s.particles} | 档:${s.perfTier} | 素材:${s.assets.loaded}/${s.assets.total}(fb:${s.assets.fallback})`;
      }
    }, 200);
  }

  // 供调试与自测检查内部状态与压测 200+ 敌人帧率
  const debug = {
    getState: () => ({
      mode,
      elapsedSec,
      fps: measuredFps,
      fpsAvg: Math.round(window.Effects.state.fpsAvg),
      frameTimeMs: Number(frameTimeMs.toFixed(2)),
      perfTier: window.Effects.state.perfTier,
      enemies: window.EnemySys.enemies.length,
      particles: window.Effects.getParticleCount(),
      inkStats: window.InkTrail.getStats(),
      assets: window.Assets.loadStatus,
      player: {
        hp: window.Player.state.hp,
        maxHp: window.Player.state.maxHp,
        level: window.Player.state.level,
        x: Math.round(window.Player.state.x),
        y: Math.round(window.Player.state.y)
      }
    }),
    spawnStress: (n) => {
      window.Spawner.spawnStressHorde(n || 230, window.Player.state);
    },
    giveXp: (amt) => window.Player.gainXp(amt || 20),
    jumpTime: (sec) => { elapsedSec = sec; },
    spawnBoss: (which) => {
      const p = window.Player.state;
      window.EnemySys.spawn(which === 'final' ? 'boss_final' : 'boss_mid', p.x + 280, p.y, 1, 1);
    }
  };

  window.addEventListener('DOMContentLoaded', init);

  return {
    queueUpgrade,
    onPlayerDeath: () => finishRun(false),
    onFinalBossDefeated: () => finishRun(true),
    debug
  };
})();
