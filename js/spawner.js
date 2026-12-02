/* ==========================================================================
 * 刷怪波次控制模块 (Spawner)
 * - 10 分钟平滑难度曲线（后期自然堆叠 200+ 同屏敌怪）
 * - 每 2 分钟刷新 1 只带护盾精英怪（2:00 / 4:00 / 6:00 / 8:00）
 * - 第 5 分钟 (300s) 刷新中 Boss「墨魁·断毫」
 * - 第 10 分钟 (600s) 刷新终极 Boss「渊主·永夜墨龙」
 * ========================================================================== */

window.Spawner = (function () {
  const C = () => window.CONFIG;
  const U = window.Utils;

  let spawnAcc = 0;
  let nextEliteTime = 120;
  let midBossSpawned = false;
  let finalBossSpawned = false;

  function reset() {
    spawnAcc = 0;
    nextEliteTime = C().GAME.ELITE_INTERVAL;
    midBossSpawned = false;
    finalBossSpawned = false;
  }

  function sampleCurve(elapsedSec) {
    const curve = C().SPAWN_CURVE;
    const min = U.clamp(elapsedSec / 60, 0, 10);
    let idx = Math.floor(min);
    if (idx >= curve.length - 1) return curve[curve.length - 1];
    const a = curve[idx];
    const b = curve[idx + 1];
    const t = min - idx;
    return {
      rate: U.lerp(a.rate, b.rate, t),
      maxActive: Math.round(U.lerp(a.maxActive, b.maxActive, t)),
      hpMult: U.lerp(a.hpMult, b.hpMult, t),
      dmgMult: U.lerp(a.dmgMult, b.dmgMult, t),
      weights: {
        chaser: U.lerp(a.weights.chaser, b.weights.chaser, t),
        charger: U.lerp(a.weights.charger, b.weights.charger, t),
        ranged: U.lerp(a.weights.ranged, b.weights.ranged, t),
        splitter: U.lerp(a.weights.splitter, b.weights.splitter, t)
      }
    };
  }

  function pickEnemyType(weights) {
    const sum = weights.chaser + weights.charger + weights.ranged + weights.splitter;
    let r = Math.random() * (sum || 1);
    if ((r -= weights.chaser) <= 0) return 'chaser';
    if ((r -= weights.charger) <= 0) return 'charger';
    if ((r -= weights.ranged) <= 0) return 'ranged';
    return 'splitter';
  }

  function getOffscreenSpawnPos(player, extraDist) {
    const halfDiag = Math.hypot(window.innerWidth * 0.5, window.innerHeight * 0.5);
    const radius = Math.max(380, Math.min(760, halfDiag + 75)) + (extraDist || 0);
    const ang = Math.random() * Math.PI * 2;
    return {
      x: player.x + Math.cos(ang) * radius,
      y: player.y + Math.sin(ang) * radius
    };
  }

  function update(dt, elapsedSec, player) {
    if (!player.alive) return;
    const cfg = C().GAME;
    const wave = sampleCurve(elapsedSec);

    // 1. 每 2 分钟精英怪（避开与 10:00 终极 Boss 重叠）
    if (elapsedSec >= nextEliteTime && nextEliteTime < cfg.FINAL_BOSS_TIME) {
      nextEliteTime += cfg.ELITE_INTERVAL;
      const pos = getOffscreenSpawnPos(player, 20);
      window.EnemySys.spawn('elite', pos.x, pos.y, wave.hpMult, wave.dmgMult);
    }

    // 2. 第 5 分钟中 Boss
    if (!midBossSpawned && elapsedSec >= cfg.MID_BOSS_TIME) {
      midBossSpawned = true;
      const pos = getOffscreenSpawnPos(player, 40);
      window.EnemySys.spawn('boss_mid', pos.x, pos.y, 1, 1);
    }

    // 3. 第 10 分钟终极 Boss
    if (!finalBossSpawned && elapsedSec >= cfg.FINAL_BOSS_TIME) {
      finalBossSpawned = true;
      const pos = getOffscreenSpawnPos(player, 60);
      window.EnemySys.spawn('boss_final', pos.x, pos.y, 1, 1);
    }

    // 4. 常规怪潮持续生成
    const currentCount = window.EnemySys.enemies.length;
    const targetCap = Math.min(cfg.MAX_ENEMIES, wave.maxActive);
    if (currentCount < targetCap) {
      spawnAcc += wave.rate * dt;
      // 每次最多连续刷 8 只防止单帧峰值
      let burst = 0;
      while (spawnAcc >= 1 && burst < 8 && window.EnemySys.enemies.length < targetCap) {
        spawnAcc -= 1;
        burst++;
        const type = pickEnemyType(wave.weights);
        const pos = getOffscreenSpawnPos(player, Math.random() * 55);
        window.EnemySys.spawn(type, pos.x, pos.y, wave.hpMult, wave.dmgMult);
      }
    }
  }

  // 性能压测辅助：瞬间刷出指定数量怪群（用于自测 200+ 同屏敌人帧率）
  function spawnStressHorde(count, player) {
    const types = ['chaser', 'chaser', 'charger', 'ranged', 'splitter'];
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.2;
      const dist = 200 + Math.random() * 340;
      const t = types[i % types.length];
      window.EnemySys.spawn(t, player.x + Math.cos(ang) * dist, player.y + Math.sin(ang) * dist, 1.5, 1.0);
    }
  }

  return {
    reset,
    update,
    sampleCurve,
    spawnStressHorde
  };
})();
