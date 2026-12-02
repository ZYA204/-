/* ==========================================================================
 * 敌人与 Boss 模块 (EnemySys)
 * - 5 种敌人：追踪小怪(墨卒)、快速冲锋怪(墨影)、远程射击怪(墨鸦)、
 *   分裂怪(墨茧→墨屑)、带护盾精英怪(墨甲精英，击杀掉宝箱)
 * - 2 个 Boss：第 5 分钟「墨魁·断毫」、第 10 分钟「渊主·永夜墨龙」
 *   全部 Boss 技能均配备清晰的朱红地面预警区（扇形/光束/落点阵/冲锋轨）
 * - 使用对象池 + 空间哈希网格 (SpatialHash) 保障 200+ 同屏敌人稳定 60 FPS
 * ========================================================================== */

window.EnemySys = (function () {
  const C = () => window.CONFIG;
  const U = window.Utils;

  let uidSeq = 1;

  const enemyPool = new U.ObjectPool(() => ({
    uid: 0,
    type: 'chaser',
    spriteKey: 'enemy_chaser',
    x: 0, y: 0,
    vx: 0, vy: 0,
    kx: 0, ky: 0,
    dirX: 1, dirY: 0,
    hp: 30, maxHp: 30,
    shield: 0, maxShield: 0,
    speed: 85,
    damage: 10,
    radius: 14,
    knockbackResist: 0,
    xpTier: 'small',
    isElite: false,
    isBoss: false,
    isFinalBoss: false,
    dropsChest: false,
    alive: false,

    // 状态与反馈
    onInk: false,
    inkDotTimer: 0,
    rootTimer: 0,
    flashTimer: 0,
    animPhase: 0,

    // 专属 AI 状态机
    aiState: 'chase',
    aiTimer: 0,
    aiCd: 0,
    aiAngle: 0,
    bossPattern: 0,
    spiralCount: 0,

    _shTag: 0
  }), 310);

  const enemies = [];
  const grid = new U.SpatialHash(96);
  const sepBuf = [];

  // 敌方弹幕对象池
  const projPool = new U.ObjectPool(() => ({
    x: 0, y: 0,
    vx: 0, vy: 0,
    radius: 6,
    damage: 12,
    life: 3,
    color: '#ff2b4a',
    gold: false
  }), 180);
  const enemyProjs = [];

  // Boss / 技能地面预警区（扇形 / 圆形落墨 / 激光光束 / 冲锋轨道）
  const telegraphs = [];

  // 统计
  const stats = {
    kills: 0,
    elitesKilled: 0,
    midBossKilled: false,
    finalBossKilled: false,
    activeBoss: null
  };

  const SPRITE_BY_TYPE = {
    chaser: 'enemy_chaser',
    charger: 'enemy_charger',
    ranged: 'enemy_ranged',
    splitter: 'enemy_splitter',
    splitling: 'enemy_splitling',
    elite: 'enemy_elite',
    boss_mid: 'boss_mid',
    boss_final: 'boss_dragon'
  };

  function reset() {
    while (enemies.length) {
      const e = enemies.pop();
      e.alive = false;
      enemyPool.release(e);
    }
    while (enemyProjs.length) projPool.release(enemyProjs.pop());
    telegraphs.length = 0;
    grid.clear();
    stats.kills = 0;
    stats.elitesKilled = 0;
    stats.midBossKilled = false;
    stats.finalBossKilled = false;
    stats.activeBoss = null;
  }

  function clearEnemyProjectiles() {
    while (enemyProjs.length) projPool.release(enemyProjs.pop());
  }

  function spawn(type, x, y, hpMult, dmgMult) {
    const def = C().ENEMIES[type];
    if (!def) return null;
    // 普通怪受同屏硬上限约束，精英与 Boss 始终允许生成
    if (!def.isElite && !def.isBoss && enemies.length >= C().GAME.MAX_ENEMIES) {
      return null;
    }

    const e = enemyPool.acquire();
    e.uid = uidSeq++;
    e.type = type;
    e.spriteKey = SPRITE_BY_TYPE[type] || 'enemy_chaser';
    e.x = x;
    e.y = y;
    e.vx = 0; e.vy = 0;
    e.kx = 0; e.ky = 0;
    e.dirX = 1; e.dirY = 0;

    const hM = hpMult || 1;
    const dM = dmgMult || 1;
    e.maxHp = Math.round(def.hp * hM);
    e.hp = e.maxHp;
    e.maxShield = def.shield ? Math.round(def.shield * (def.isBoss ? 1 : hM * 0.75 + 0.25)) : 0;
    e.shield = e.maxShield;
    e.speed = def.speed;
    e.damage = Math.round(def.damage * dM);
    e.radius = def.radius;
    e.knockbackResist = def.knockbackResist || 0;
    e.xpTier = def.xpTier || 'small';
    e.isElite = !!def.isElite;
    e.isBoss = !!def.isBoss;
    e.isFinalBoss = !!def.isFinalBoss;
    e.dropsChest = !!def.dropsChest;
    e.alive = true;

    e.onInk = false;
    e.inkDotTimer = Math.random() * 0.2;
    e.rootTimer = 0;
    e.flashTimer = 0;
    e.animPhase = Math.random() * Math.PI * 2;

    e.aiState = 'chase';
    e.aiTimer = 0;
    e.aiCd = def.isBoss ? 2.2 : (1.2 + Math.random() * 1.4);
    e.aiAngle = 0;
    e.bossPattern = 0;
    e.spiralCount = 0;

    enemies.push(e);

    if (e.isBoss) {
      stats.activeBoss = e;
      window.AudioSys.setBossMusic(true);
      window.AudioSys.playBossWarn();
      window.Effects.addShake(12);
      window.Effects.addScreenFlash('#ff2b4a', 0.24);
      window.UI.showBossBanner(def.name, def.title);
    } else if (e.isElite) {
      window.Effects.spawnRing(x, y, 10, 80, 0.5, '#f7b519', 4, 0.12);
      window.UI.showToast('⚠ 护盾精英「墨甲」现身！击杀掉落宝箱');
    }

    return e;
  }

  function spawnEnemyProj(x, y, vx, vy, radius, damage, life, isGold) {
    if (enemyProjs.length >= 160) {
      projPool.release(enemyProjs.shift());
    }
    const p = projPool.acquire();
    p.x = x; p.y = y;
    p.vx = vx; p.vy = vy;
    p.radius = radius || 6;
    p.damage = damage || 12;
    p.life = life || 3.4;
    p.color = isGold ? '#f7b519' : '#ff2b4a';
    p.gold = !!isGold;
    enemyProjs.push(p);
  }

  function damageEnemy(e, rawAmount, opts) {
    if (!e || !e.alive) return;
    const o = opts || {};

    // 核心联动：站在玩家墨迹/墨池上的敌人受到武器伤害提高 35%！
    let dmg = rawAmount;
    let style = o.style || 'normal';
    const isWeaponHit = o.source !== 'ink_dot';
    if (e.onInk && isWeaponHit && !o.bypassInkBonus) {
      dmg *= (1 + C().INK.WEAPON_DAMAGE_BONUS);
      if (style === 'normal') style = 'ink_bonus';
    }

    dmg = Math.max(1, dmg);

    // 护盾吸收
    if (e.shield > 0) {
      const absorbed = Math.min(e.shield, dmg);
      e.shield -= absorbed;
      const rem = dmg - absorbed;
      e.flashTimer = C().FEEL.FLASH_DURATION * 0.7;
      window.Effects.spawnDamageText(e.x, e.y - e.radius, Math.round(absorbed), 'shield');
      if (e.shield <= 0) {
        e.shield = 0;
        window.Effects.spawnRing(e.x, e.y, e.radius, e.radius * 2.8, 0.42, '#00d9e8', 5, 0.2);
        window.Effects.burstInk(e.x, e.y, 18, '#00d9e8', 90, 250, 1.15);
        window.Effects.addShake(8);
        window.Effects.addCallout(e.x, e.y - e.radius - 12, '破盾！', '#00d9e8', false);
        window.AudioSys.playShieldBreak();
      } else {
        window.AudioSys.playShieldHit();
      }
      if (rem <= 0) return;
      dmg = rem;
    }

    e.hp -= dmg;
    e.flashTimer = C().FEEL.FLASH_DURATION;

    // 物理击退
    if (o.knockX || o.knockY) {
      const resist = 1 - e.knockbackResist;
      e.kx += (o.knockX || 0) * resist;
      e.ky += (o.knockY || 0) * resist;
    }

    // 伤害跳字（DoT 与高密度时节流，保持清晰）
    if (o.source !== 'ink_dot' || Math.random() < 0.65) {
      window.Effects.spawnDamageText(e.x, e.y - e.radius * 0.7, dmg, style);
    }

    if (o.source !== 'ink_dot') {
      window.AudioSys.playHit(e.onInk, style === 'crit' || style === 'loop');
    }

    if (e.hp <= 0) {
      killEnemy(e);
    }
  }

  function killEnemy(e) {
    if (!e.alive) return;
    e.alive = false;
    stats.kills++;

    // 分裂怪死亡：分裂出 3 只高速墨屑
    if (e.type === 'splitter') {
      const cnt = C().ENEMIES.splitter.splitCount;
      for (let i = 0; i < cnt; i++) {
        const ang = (i / cnt) * Math.PI * 2 + Math.random() * 0.6;
        const sp = spawn('splitling', e.x + Math.cos(ang) * 16, e.y + Math.sin(ang) * 16, Math.max(1, e.maxHp / 64), 1);
        if (sp) {
          sp.kx = Math.cos(ang) * 180;
          sp.ky = Math.sin(ang) * 180;
        }
      }
      window.Effects.burstInk(e.x, e.y, 12, '#00d9e8', 60, 190, 1.0);
    }

    // 掉落经验墨珠
    const gemCount = e.isBoss ? 14 : (e.isElite ? 6 : 1);
    for (let i = 0; i < gemCount; i++) {
      window.Player.spawnGem(
        e.x + (Math.random() - 0.5) * (e.isBoss ? 80 : 20),
        e.y + (Math.random() - 0.5) * (e.isBoss ? 80 : 20),
        e.xpTier
      );
    }

    // 精英与中 Boss 掉落金色宝箱
    if (e.dropsChest) {
      window.Player.spawnChest(e.x, e.y);
    }

    if (e.isElite) {
      stats.elitesKilled++;
      window.Effects.addHitstop(C().FEEL.HITSTOP_ELITE_KILL);
      window.Effects.addShake(11);
      window.Effects.spawnRing(e.x, e.y, 14, 110, 0.45, '#f7b519', 5, 0.16);
      window.Effects.burstInk(e.x, e.y, 24, '#f7b519', 90, 270, 1.2);
      window.AudioSys.playKill(true);
    } else if (e.isBoss) {
      if (stats.activeBoss === e) stats.activeBoss = null;
      window.AudioSys.setBossMusic(false);
      window.Effects.addHitstop(C().FEEL.HITSTOP_BOSS_KILL);
      window.Effects.addShake(20);
      window.Effects.addScreenFlash('#f7b519', 0.35);
      window.Effects.spawnRing(e.x, e.y, 20, 240, 0.72, '#f7b519', 8, 0.24);
      window.Effects.burstInk(e.x, e.y, 48, '#ff2b4a', 100, 360, 1.4);
      window.AudioSys.playKill(true);

      if (e.isFinalBoss) {
        stats.finalBossKilled = true;
        window.Game.onFinalBossDefeated();
      } else {
        stats.midBossKilled = true;
        window.UI.showToast('★ 中 Boss「墨魁·断毫」已伏诛！拾取金色宝箱');
      }
    } else {
      window.Effects.burstInk(e.x, e.y, 7, e.onInk ? '#00d9e8' : null, 50, 175, 0.85);
      window.AudioSys.playKill(false);
    }
  }

  // Boss 技能 AI 更新
  function updateBossAI(dt, e, player, dx, dy, dist) {
    if (e.type === 'boss_mid') {
      // 「墨魁·断毫」：扇形重劈 / 墨震环波 / 重踏突进
      if (e.aiState === 'windup') {
        e.aiTimer -= dt;
        e.vx *= 0.8;
        e.vy *= 0.8;
        if (e.aiTimer <= 0) {
          e.aiState = 'chase';
          e.aiCd = 2.6;
        }
        return;
      }
      if (e.aiState === 'boss_rush') {
        e.aiTimer -= dt;
        e.vx = Math.cos(e.aiAngle) * 430;
        e.vy = Math.sin(e.aiAngle) * 430;
        if (e.aiTimer <= 0) {
          e.aiState = 'chase';
          e.aiCd = 2.4;
        }
        return;
      }

      e.aiCd -= dt;
      if (e.aiCd <= 0 && e.rootTimer <= 0) {
        const pat = e.bossPattern++ % 3;
        const ang = Math.atan2(dy, dx);
        e.aiAngle = ang;
        if (pat === 0) {
          // 技能 1：断毫扇形重劈
          e.aiState = 'windup';
          e.aiTimer = 1.15;
          telegraphs.push({
            kind: 'cone',
            owner: e,
            x: e.x, y: e.y,
            angle: ang,
            spread: 0.72,
            radius: 235,
            timer: 1.15, maxTimer: 1.15,
            damage: e.damage * 1.45
          });
        } else if (pat === 1) {
          // 技能 2：墨震环波（12发环形弹幕）
          e.aiState = 'windup';
          e.aiTimer = 1.0;
          telegraphs.push({
            kind: 'nova',
            owner: e,
            x: e.x, y: e.y,
            radius: 130,
            timer: 1.0, maxTimer: 1.0,
            damage: e.damage * 1.1
          });
        } else {
          // 技能 3：重踏直线冲锋
          e.aiState = 'windup';
          e.aiTimer = 0.88;
          telegraphs.push({
            kind: 'rush_line',
            owner: e,
            x: e.x, y: e.y,
            angle: ang,
            length: 340,
            width: 54,
            timer: 0.88, maxTimer: 0.88,
            onFire: () => {
              if (!e.alive) return;
              e.aiState = 'boss_rush';
              e.aiTimer = 0.56;
              e.aiAngle = ang;
              window.AudioSys.playDash();
            }
          });
        }
      }
    } else if (e.type === 'boss_final') {
      // 「渊主·永夜墨龙」：渊瞳激光 / 墨陨天降 / 螺旋渊弹
      if (e.aiState === 'windup') {
        e.aiTimer -= dt;
        e.vx *= 0.85;
        e.vy *= 0.85;
        if (e.aiTimer <= 0) {
          e.aiState = 'chase';
          e.aiCd = 2.3;
        }
        return;
      }
      if (e.aiState === 'spiral') {
        e.aiTimer -= dt;
        e.vx = (dx / (dist || 1)) * e.speed * 0.45;
        e.vy = (dy / (dist || 1)) * e.speed * 0.45;
        e.spiralCount -= dt;
        if (e.spiralCount <= 0) {
          e.spiralCount = 0.14;
          e.aiAngle += 0.42;
          for (let k = 0; k < 2; k++) {
            const a = e.aiAngle + k * Math.PI;
            spawnEnemyProj(e.x, e.y, Math.cos(a) * 235, Math.sin(a) * 235, 7.5, e.damage * 0.72, 3.8, k === 1);
          }
        }
        if (e.aiTimer <= 0) {
          e.aiState = 'chase';
          e.aiCd = 2.4;
        }
        return;
      }

      e.aiCd -= dt;
      if (e.aiCd <= 0 && e.rootTimer <= 0) {
        const pat = e.bossPattern++ % 3;
        const ang = Math.atan2(dy, dx);
        e.aiAngle = ang;
        if (pat === 0) {
          // 技能 1：渊瞳毁灭墨束（宽直线预警 → 激光横扫）
          e.aiState = 'windup';
          e.aiTimer = 1.3;
          telegraphs.push({
            kind: 'beam',
            owner: e,
            x: e.x, y: e.y,
            angle: ang,
            length: 660,
            width: 44,
            timer: 1.22, maxTimer: 1.22,
            activeDuration: 0.45,
            activeTimer: 0,
            fired: false,
            damage: e.damage * 1.5
          });
        } else if (pat === 1) {
          // 技能 2：墨陨天降（在玩家周边布下 7 处圆形预警落墨阵）
          e.aiState = 'windup';
          e.aiTimer = 1.15;
          for (let i = 0; i < 7; i++) {
            const ox = i === 0 ? player.x + player.vx * 0.45 : player.x + (Math.random() * 2 - 1) * 270;
            const oy = i === 0 ? player.y + player.vy * 0.45 : player.y + (Math.random() * 2 - 1) * 230;
            telegraphs.push({
              kind: 'meteor',
              owner: e,
              x: ox, y: oy,
              radius: 56,
              timer: 1.1 + i * 0.05, maxTimer: 1.1 + i * 0.05,
              damage: e.damage * 1.25
            });
          }
        } else {
          // 技能 3：双螺旋渊弹
          e.aiState = 'spiral';
          e.aiTimer = 2.1;
          e.spiralCount = 0;
          window.AudioSys.playBossWarn();
        }
      }
    }
  }

  function updateTelegraphs(dt, player) {
    for (let i = telegraphs.length - 1; i >= 0; i--) {
      const t = telegraphs[i];
      if (t.owner && !t.owner.alive && !t.fired) {
        telegraphs.splice(i, 1);
        continue;
      }

      if (t.kind === 'beam' && t.fired) {
        t.activeTimer -= dt;
        // 持续伤害光束检测
        const ex = t.x + Math.cos(t.angle) * t.length;
        const ey = t.y + Math.sin(t.angle) * t.length;
        const d2 = U.pointToSegmentDistSq(player.x, player.y, t.x, t.y, ex, ey);
        if (d2 <= (t.width * 0.5 + player.radius) ** 2) {
          window.Player.takeDamage(t.damage);
        }
        if (t.activeTimer <= 0) {
          telegraphs.splice(i, 1);
        }
        continue;
      }

      t.timer -= dt;
      if (t.timer <= 0) {
        // 引爆预警技能！
        if (t.kind === 'cone') {
          window.Effects.spawnRing(t.x, t.y, 20, t.radius, 0.36, '#ff2b4a', 6, 0.16);
          window.Effects.burstInk(t.x + Math.cos(t.angle) * 90, t.y + Math.sin(t.angle) * 90, 22, '#ff2b4a', 100, 300, 1.2);
          window.Effects.addShake(11);
          window.AudioSys.playDropExplode();
          const dx = player.x - t.x;
          const dy = player.y - t.y;
          const d = Math.hypot(dx, dy);
          if (d <= t.radius + player.radius) {
            let diff = Math.atan2(dy, dx) - t.angle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) <= t.spread) {
              window.Player.takeDamage(t.damage);
            }
          }
          telegraphs.splice(i, 1);
        } else if (t.kind === 'nova') {
          const count = 12;
          for (let k = 0; k < count; k++) {
            const a = (k / count) * Math.PI * 2;
            spawnEnemyProj(t.x, t.y, Math.cos(a) * 235, Math.sin(a) * 235, 7, t.damage * 0.78, 3.6, false);
          }
          if (U.distSq(t.x, t.y, player.x, player.y) <= (t.radius + player.radius) ** 2) {
            window.Player.takeDamage(t.damage);
          }
          window.Effects.spawnRing(t.x, t.y, 16, t.radius * 1.4, 0.4, '#ff2b4a', 6, 0.18);
          window.Effects.addShake(10);
          window.AudioSys.playDropExplode();
          telegraphs.splice(i, 1);
        } else if (t.kind === 'rush_line') {
          if (t.onFire) t.onFire();
          telegraphs.splice(i, 1);
        } else if (t.kind === 'beam') {
          t.fired = true;
          t.activeTimer = t.activeDuration;
          window.Effects.addShake(13);
          window.AudioSys.playDropExplode();
        } else if (t.kind === 'meteor') {
          window.Effects.spawnRing(t.x, t.y, 8, t.radius, 0.35, '#ff2b4a', 5, 0.25);
          window.Effects.burstInk(t.x, t.y, 14, '#ff2b4a', 70, 220, 1.1);
          window.Effects.addShake(6);
          window.AudioSys.playDropExplode();
          if (U.distSq(t.x, t.y, player.x, player.y) <= (t.radius + player.radius * 0.7) ** 2) {
            window.Player.takeDamage(t.damage);
          }
          telegraphs.splice(i, 1);
        }
      }
    }
  }

  function update(dt, player) {
    // 1. 清理死亡敌人并重建空间哈希网格（单次 O(N)）
    grid.clear();
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (!e.alive) {
        enemyPool.release(e);
        enemies[i] = enemies[enemies.length - 1];
        enemies.pop();
        continue;
      }
      grid.insert(e, e.x, e.y, e.radius);
    }

    const inkCfg = C().INK;

    // 2. 更新每只敌人
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      e.animPhase += dt * 7;
      if (e.flashTimer > 0) e.flashTimer = Math.max(0, e.flashTimer - dt);
      if (e.rootTimer > 0) e.rootTimer = Math.max(0, e.rootTimer - dt);

      // O(1) 检测是否踩在玩家墨迹 / 墨池上
      e.onInk = window.InkTrail.isPointOnInk(e.x, e.y, e.radius * 0.65);
      if (e.onInk) {
        e.inkDotTimer -= dt;
        if (e.inkDotTimer <= 0) {
          e.inkDotTimer = inkCfg.DOT_TICK;
          const dotDmg = inkCfg.DOT_DPS * inkCfg.DOT_TICK * player.mightMult;
          damageEnemy(e, dotDmg, { source: 'ink_dot', style: 'dot' });
          if (!e.alive) continue;
        }
      }

      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;
      e.dirX = nx;
      e.dirY = ny;

      // 普通怪落单太远时自动瞬移重聚到玩家前方视野外，保证怪潮密度与性能
      if (!e.isBoss && !e.isElite && dist > 1150) {
        const ang = Math.atan2(player.vy || dy, player.vx || dx) + (Math.random() - 0.5) * 2.2;
        const spawnR = Math.max(window.innerWidth, window.innerHeight) * 0.58 + 90;
        e.x = player.x + Math.cos(ang) * spawnR;
        e.y = player.y + Math.sin(ang) * spawnR;
        continue;
      }

      const slowMult = e.onInk ? (1 - inkCfg.SLOW_FACTOR) : 1;
      const rooted = e.rootTimer > 0;

      // 分类型 AI
      if (rooted) {
        e.vx = 0;
        e.vy = 0;
      } else if (e.isBoss) {
        e.vx = nx * e.speed * slowMult;
        e.vy = ny * e.speed * slowMult;
        updateBossAI(dt, e, player, dx, dy, dist);
      } else if (e.type === 'charger') {
        const def = C().ENEMIES.charger;
        if (e.aiState === 'windup') {
          e.aiTimer -= dt;
          e.vx = 0; e.vy = 0;
          if (e.aiTimer <= 0) {
            e.aiState = 'charging';
            e.aiTimer = def.chargeDuration;
          }
        } else if (e.aiState === 'charging') {
          e.aiTimer -= dt;
          e.vx = Math.cos(e.aiAngle) * def.chargeSpeed * slowMult;
          e.vy = Math.sin(e.aiAngle) * def.chargeSpeed * slowMult;
          if (e.aiTimer <= 0) {
            e.aiState = 'chase';
            e.aiCd = def.chargeCooldown;
          }
        } else {
          e.vx = nx * e.speed * slowMult;
          e.vy = ny * e.speed * slowMult;
          e.aiCd -= dt;
          if (e.aiCd <= 0 && dist <= def.chargeTriggerDist) {
            e.aiState = 'windup';
            e.aiTimer = def.chargeWindup;
            e.aiAngle = Math.atan2(dy, dx);
          }
        }
      } else if (e.type === 'ranged') {
        const def = C().ENEMIES.ranged;
        if (e.aiState === 'windup') {
          e.aiTimer -= dt;
          e.vx = 0; e.vy = 0;
          e.aiAngle = Math.atan2(dy, dx);
          if (e.aiTimer <= 0) {
            spawnEnemyProj(
              e.x, e.y,
              Math.cos(e.aiAngle) * def.projSpeed,
              Math.sin(e.aiAngle) * def.projSpeed,
              def.projRadius,
              Math.round(def.projDamage * (e.damage / def.damage)),
              3.2,
              false
            );
            e.aiState = 'chase';
            e.aiCd = def.shootCooldown;
          }
        } else {
          e.aiCd -= dt;
          if (dist > def.preferredDist + 30) {
            e.vx = nx * e.speed * slowMult;
            e.vy = ny * e.speed * slowMult;
          } else if (dist < def.preferredDist - 65) {
            e.vx = -nx * e.speed * 0.65 * slowMult;
            e.vy = -ny * e.speed * 0.65 * slowMult;
          } else {
            // 侧移走位
            e.vx = -ny * e.speed * 0.45 * slowMult;
            e.vy = nx * e.speed * 0.45 * slowMult;
          }
          if (e.aiCd <= 0 && dist < 440) {
            e.aiState = 'windup';
            e.aiTimer = def.shootWindup;
            e.aiAngle = Math.atan2(dy, dx);
          }
        }
      } else {
        e.vx = nx * e.speed * slowMult;
        e.vy = ny * e.speed * slowMult;
      }

      // 空间哈希局部推挤分离（最多检查 6 个邻居，保证 280 同屏依然极速）
      if (!e.isBoss) {
        const neigh = grid.queryRadius(e.x, e.y, e.radius * 2.1, sepBuf);
        let pushX = 0, pushY = 0, checked = 0;
        for (let k = 0; k < neigh.length && checked < 6; k++) {
          const o = neigh[k];
          if (o === e || !o.alive) continue;
          const sx = e.x - o.x;
          const sy = e.y - o.y;
          const minD = e.radius + o.radius;
          const d2 = sx * sx + sy * sy;
          if (d2 > 0.01 && d2 < minD * minD) {
            const d = Math.sqrt(d2);
            const f = (minD - d) / minD;
            pushX += (sx / d) * f * 120;
            pushY += (sy / d) * f * 120;
            checked++;
          }
        }
        e.x += pushX * dt;
        e.y += pushY * dt;
      }

      // 击退衰减与应用
      e.x += (e.vx + e.kx) * dt;
      e.y += (e.vy + e.ky) * dt;
      const damp = Math.exp(-11 * dt);
      e.kx *= damp;
      e.ky *= damp;

      // 接触玩家造成伤害
      const hitR = e.radius + player.radius - 3;
      if (U.distSq(e.x, e.y, player.x, player.y) <= hitR * hitR) {
        window.Player.takeDamage(e.damage);
      }
    }

    // 3. 更新敌方弹幕
    for (let i = enemyProjs.length - 1; i >= 0; i--) {
      const p = enemyProjs[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.life <= 0) {
        projPool.release(p);
        enemyProjs[i] = enemyProjs[enemyProjs.length - 1];
        enemyProjs.pop();
        continue;
      }
      const r = p.radius + player.radius - 2;
      if (U.distSq(p.x, p.y, player.x, player.y) <= r * r) {
        window.Player.takeDamage(p.damage);
        window.Effects.burstInk(p.x, p.y, 6, p.color, 40, 140, 0.7);
        projPool.release(p);
        enemyProjs[i] = enemyProjs[enemyProjs.length - 1];
        enemyProjs.pop();
      }
    }

    // 4. 更新 Boss 预警区
    updateTelegraphs(dt, player);
  }

  function renderTelegraphs(ctx) {
    for (let i = 0; i < telegraphs.length; i++) {
      const t = telegraphs[i];
      const prog = t.fired ? 1 : (1 - t.timer / t.maxTimer);
      ctx.save();

      if (t.kind === 'cone') {
        ctx.fillStyle = `rgba(255, 43, 74, ${0.14 + prog * 0.24})`;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.arc(t.x, t.y, t.radius, t.angle - t.spread, t.angle + t.spread);
        ctx.closePath();
        ctx.fill();
        // 渐进填充指示
        ctx.fillStyle = 'rgba(255, 43, 74, 0.28)';
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.arc(t.x, t.y, t.radius * prog, t.angle - t.spread, t.angle + t.spread);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ff2b4a';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else if (t.kind === 'nova' || t.kind === 'meteor') {
        ctx.fillStyle = 'rgba(255, 43, 74, 0.16)';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 43, 74, 0.30)';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius * prog, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ff2b4a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
        ctx.stroke();
      } else if (t.kind === 'rush_line') {
        ctx.translate(t.x, t.y);
        ctx.rotate(t.angle);
        ctx.fillStyle = 'rgba(255, 43, 74, 0.18)';
        ctx.fillRect(0, -t.width * 0.5, t.length, t.width);
        ctx.fillStyle = 'rgba(255, 43, 74, 0.32)';
        ctx.fillRect(0, -t.width * 0.5, t.length * prog, t.width);
        ctx.strokeStyle = '#ff2b4a';
        ctx.lineWidth = 2.2;
        ctx.strokeRect(0, -t.width * 0.5, t.length, t.width);
      } else if (t.kind === 'beam') {
        ctx.translate(t.x, t.y);
        ctx.rotate(t.angle);
        if (!t.fired) {
          ctx.fillStyle = `rgba(255, 43, 74, ${0.14 + prog * 0.22})`;
          ctx.fillRect(0, -t.width * 0.5, t.length, t.width);
          ctx.strokeStyle = '#ff2b4a';
          ctx.lineWidth = 2;
          ctx.setLineDash([12, 8]);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(t.length, 0);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          // 喷射中的毁灭墨束！
          ctx.fillStyle = '#101217';
          ctx.fillRect(0, -t.width * 0.56, t.length, t.width * 1.12);
          ctx.fillStyle = '#ff2b4a';
          ctx.fillRect(0, -t.width * 0.36, t.length, t.width * 0.72);
          ctx.fillStyle = '#fff5f7';
          ctx.fillRect(0, -t.width * 0.14, t.length, t.width * 0.28);
        }
      }
      ctx.restore();
    }
  }

  function render(ctx, camX, camY, viewW, viewH) {
    renderTelegraphs(ctx);

    const pad = 90;
    const minX = camX - viewW * 0.5 - pad;
    const maxX = camX + viewW * 0.5 + pad;
    const minY = camY - viewH * 0.5 - pad;
    const maxY = camY + viewH * 0.5 + pad;

    // 绘制敌人（只绘制视口内，280 同屏极速渲染）
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      if (e.x < minX || e.x > maxX || e.y < minY || e.y > maxY) continue;

      // 冲锋/远程怪攻击预警红线
      if (e.aiState === 'windup' && (e.type === 'charger' || e.type === 'ranged')) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 43, 74, 0.75)';
        ctx.lineWidth = e.type === 'charger' ? 3 : 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        const len = e.type === 'charger' ? 140 : 210;
        ctx.lineTo(e.x + Math.cos(e.aiAngle) * len, e.y + Math.sin(e.aiAngle) * len);
        ctx.stroke();
        ctx.restore();
      }

      // 脚下墨染易伤指示圈
      if (e.onInk) {
        ctx.save();
        ctx.strokeStyle = 'rgba(0, 217, 232, 0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + e.radius * 0.75, e.radius * 0.92, e.radius * 0.42, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 精灵主体（直接绘制预缓存水墨精灵或受击白剪影）
      const bob = Math.sin(e.animPhase) * (e.isBoss ? 3 : 1.6);
      const scale = e.isFinalBoss ? 1.15 : (e.isBoss ? 1.12 : (e.isElite ? 1.05 : 0.9));
      const flipX = e.dirX < 0;
      const white = e.flashTimer > 0;

      window.Assets.drawSprite(ctx, e.spriteKey, e.x, e.y + bob, scale, 0, flipX, white);

      // 中 Boss 挥舞双刃斧装饰
      if (e.type === 'boss_mid') {
        const axeAng = Math.sin(e.animPhase * 0.8) * 0.35 + (flipX ? -0.8 : 0.8);
        window.Assets.drawSprite(ctx, 'boss_mid_axe', e.x + (flipX ? -34 : 34), e.y + bob, 0.85, axeAng, flipX, white);
      }

      // 护盾光环
      if (e.shield > 0) {
        ctx.save();
        ctx.strokeStyle = '#00d9e8';
        ctx.fillStyle = 'rgba(0, 217, 232, 0.14)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 画地为牢定身枷锁特效
      if (e.rootTimer > 0) {
        ctx.save();
        ctx.strokeStyle = '#f7b519';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#ff2b4a';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(e.x - e.radius, e.y - e.radius);
        ctx.lineTo(e.x + e.radius, e.y + e.radius);
        ctx.moveTo(e.x + e.radius, e.y - e.radius);
        ctx.lineTo(e.x - e.radius, e.y + e.radius);
        ctx.stroke();
        ctx.restore();
      }

      // 精英 / 受伤小怪紧凑血条（普通满血小怪不画血条，保持画面干净！）
      if (!e.isBoss && (e.isElite || e.hp < e.maxHp)) {
        const bw = e.isElite ? 48 : 26;
        const bh = e.isElite ? 5 : 3.5;
        const bx = e.x - bw * 0.5;
        const by = e.y - e.radius - 11;
        ctx.fillStyle = '#101217';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = e.isElite ? '#f7b519' : '#ff2b4a';
        ctx.fillRect(bx, by, bw * U.clamp(e.hp / e.maxHp, 0, 1), bh);
        if (e.maxShield > 0 && e.shield > 0) {
          ctx.fillStyle = '#00d9e8';
          ctx.fillRect(bx, by - 4, bw * U.clamp(e.shield / e.maxShield, 0, 1), 2.5);
        }
      }
    }

    // 敌方弹幕
    for (let i = 0; i < enemyProjs.length; i++) {
      const p = enemyProjs[i];
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      ctx.fillStyle = '#101217';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius + 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x - 1.5, p.y - 1.5, p.radius * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return {
    enemies,
    enemyProjs,
    grid,
    stats,
    reset,
    clearEnemyProjectiles,
    spawn,
    damageEnemy,
    update,
    render
  };
})();
