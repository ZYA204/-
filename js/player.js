/* ==========================================================================
 * 玩家与掉落物模块 (Player)
 * - 执笔人移动、冲刺（无敌帧+残影+加粗墨迹）、受击无敌、自然回血、局外复活
 * - 经验墨珠池（超上限自动合并防卡顿、先外弹再加速磁吸手感）
 * - 精英/中 Boss 宝箱掉落与屏外金色方向指示
 * ========================================================================== */

window.Player = (function () {
  const C = () => window.CONFIG;
  const U = window.Utils;

  const state = {
    x: 0, y: 0,
    vx: 0, vy: 0,
    dirX: 1, dirY: 0,
    radius: 15,
    hp: 100,
    maxHp: 100,
    hpRegen: 0.25,
    speed: 210,
    mightMult: 1,
    bonusMightMult: 1,
    cooldownMult: 1,
    inkDurationMult: 1,
    inkWidthMult: 1,
    inkBurstMult: 1,
    pickupRadius: 82,
    xpMult: 1,

    xp: 0,
    xpToNext: 12,
    level: 1,
    bonusSouls: 0,

    dashTimer: 0,
    dashCooldown: 0,
    dashMaxCooldown: 2.35,
    dashDirX: 1,
    dashDirY: 0,

    invulnTimer: 0,
    hitFlashTimer: 0,
    levelGlowTimer: 0,
    walkPhase: 0,
    revivesLeft: 0,
    alive: true
  };

  // 冲刺水墨残影
  const afterimages = [];
  let afterimageTick = 0;

  // 经验墨珠对象池
  const gemPool = new U.ObjectPool(() => ({
    x: 0, y: 0,
    value: 3,
    radius: 5.5,
    color: '#1b1f29',
    accent: '#00d9e8',
    magnet: false,
    popTimer: 0,
    popVx: 0, popVy: 0,
    bobPhase: 0
  }), 340);
  const gems = [];

  // 宝箱列表
  const chests = [];

  function calcXpRequired(lv) {
    const x = C().XP;
    return Math.round(x.BASE_REQUIRED * Math.pow(x.GROWTH_MULT, lv - 1) + (lv - 1) * x.LINEAR_ADD);
  }

  function reset(meta) {
    const pl = C().PLAYER;
    const mUp = (meta && meta.upgrades) || {};

    state.x = 0;
    state.y = 0;
    state.vx = 0;
    state.vy = 0;
    state.dirX = 1;
    state.dirY = 0;
    state.radius = pl.RADIUS;
    state.bonusMightMult = 1;
    state.bonusSouls = 0;
    state.level = 1;
    state.xp = 0;
    state.xpToNext = calcXpRequired(1);
    state.dashTimer = 0;
    state.dashCooldown = 0;
    state.invulnTimer = 0;
    state.hitFlashTimer = 0;
    state.levelGlowTimer = 0;
    state.walkPhase = 0;
    state.revivesLeft = (mUp.revive || 0) > 0 ? 1 : 0;
    state.alive = true;

    window.PassiveSys.recomputeStats(state, meta);
    state.hp = state.maxHp;

    afterimages.length = 0;
    while (gems.length) gemPool.release(gems.pop());
    chests.length = 0;
  }

  function spawnGem(x, y, tierKey) {
    const xpCfg = C().XP;
    const tier = xpCfg.GEM_TIERS[tierKey] || xpCfg.GEM_TIERS.small;

    // 达到同屏墨珠上限时，把经验值合并到较旧的一颗普通墨珠中，既不丢经验也不掉帧
    if (gems.length >= xpCfg.MAX_GEMS) {
      const target = gems[Math.floor(Math.random() * Math.min(40, gems.length))];
      target.value += tier.value;
      if (target.value >= 25) {
        target.accent = xpCfg.GEM_TIERS.large.accent;
        target.radius = Math.max(target.radius, 8.5);
      }
      return;
    }

    const g = gemPool.acquire();
    g.x = x + (Math.random() - 0.5) * 14;
    g.y = y + (Math.random() - 0.5) * 14;
    g.value = tier.value;
    g.radius = tier.radius;
    g.color = tier.color;
    g.accent = tier.accent;
    g.magnet = false;
    g.popTimer = 0;
    g.bobPhase = Math.random() * Math.PI * 2;
    gems.push(g);
  }

  function spawnChest(x, y) {
    chests.push({
      x, y,
      radius: 22,
      bob: 0,
      age: 0
    });
    window.Effects.spawnRing(x, y, 8, 68, 0.55, '#f7b519', 4, 0.14);
    window.Effects.burstInk(x, y, 14, '#f7b519', 60, 180, 1.1);
  }

  function triggerDash() {
    const pl = C().PLAYER;
    if (state.dashCooldown > 0 || state.dashTimer > 0) return false;
    const inp = window.Input.state;
    const dx = Math.abs(inp.moveX) > 0.05 || Math.abs(inp.moveY) > 0.05 ? inp.moveX : state.dirX;
    const dy = Math.abs(inp.moveX) > 0.05 || Math.abs(inp.moveY) > 0.05 ? inp.moveY : state.dirY;
    const len = Math.hypot(dx, dy) || 1;
    state.dashDirX = dx / len;
    state.dashDirY = dy / len;
    state.dashTimer = pl.DASH_DURATION;
    state.dashCooldown = state.dashMaxCooldown;
    afterimageTick = 0;

    window.Effects.spawnRing(state.x, state.y, 10, 48, 0.25, '#00d9e8', 3.5, 0.12);
    window.Effects.burstInk(state.x, state.y, 10, '#00d9e8', 80, 200, 0.9);
    window.AudioSys.playDash();
    return true;
  }

  function takeDamage(amount) {
    if (!state.alive) return;
    if (state.invulnTimer > 0) return;
    if (state.dashTimer > 0 && C().PLAYER.DASH_INVULN) return;

    const dmg = Math.max(1, Math.round(amount));
    state.hp -= dmg;
    state.invulnTimer = C().PLAYER.INVULN_DURATION;
    state.hitFlashTimer = 0.22;

    window.Effects.spawnDamageText(state.x, state.y - 16, `-${dmg}`, 'player_hit');
    window.Effects.addShake(9);
    window.Effects.addScreenFlash('#ff2b4a', 0.22);
    window.Effects.burstInk(state.x, state.y, 12, '#ff2b4a', 80, 220, 1.0);
    window.AudioSys.playPlayerHit();

    if (state.hp <= 0) {
      if (state.revivesLeft > 0) {
        triggerRevive();
      } else {
        state.hp = 0;
        state.alive = false;
        window.Game.onPlayerDeath();
      }
    }
  }

  function triggerRevive() {
    const pl = C().PLAYER;
    state.revivesLeft--;
    state.hp = Math.round(state.maxHp * pl.REVIVE_HP_RATIO);
    state.invulnTimer = pl.REVIVE_INVULN;

    // 清除全部敌方子弹并大幅震退周围怪群
    window.EnemySys.clearEnemyProjectiles();
    const near = window.EnemySys.grid.queryRadius(state.x, state.y, pl.REVIVE_KNOCKBACK_RADIUS);
    for (let i = 0; i < near.length; i++) {
      const e = near[i];
      if (!e.alive) continue;
      const dx = e.x - state.x;
      const dy = e.y - state.y;
      const d = Math.hypot(dx, dy) || 1;
      e.kx += (dx / d) * 520;
      e.ky += (dy / d) * 520;
      window.EnemySys.damageEnemy(e, 95 * state.mightMult, { source: 'revive', style: 'loop' });
    }

    window.Effects.spawnRing(state.x, state.y, 14, pl.REVIVE_KNOCKBACK_RADIUS, 0.58, '#f7b519', 7, 0.22);
    window.Effects.burstInk(state.x, state.y, 34, '#f7b519', 100, 320, 1.3);
    window.Effects.addShake(15);
    window.Effects.addScreenFlash('#f7b519', 0.34);
    window.Effects.addCallout(state.x, state.y - 30, '墨魂续命！', '#f7b519', true);
    window.AudioSys.playRevive();
  }

  function gainXp(rawAmount) {
    state.xp += rawAmount * state.xpMult;
    while (state.xp >= state.xpToNext) {
      state.xp -= state.xpToNext;
      state.level++;
      state.xpToNext = calcXpRequired(state.level);
      state.levelGlowTimer = 0.85;
      // 升级微回血，提升容错爽感
      state.hp = Math.min(state.maxHp, state.hp + Math.round(state.maxHp * 0.08));

      window.Effects.spawnRing(state.x, state.y, 12, 130, 0.55, '#f7b519', 5, 0.16);
      window.Effects.spawnRing(state.x, state.y, 6, 90, 0.42, '#00d9e8', 3, 0);
      window.Effects.burstInk(state.x, state.y, 24, '#f7b519', 80, 260, 1.15);
      window.AudioSys.playLevelUp();
      window.Game.queueUpgrade('levelup');
    }
  }

  function update(dt) {
    if (!state.alive) return;

    // 冷却与无敌倒计时
    if (state.dashCooldown > 0) state.dashCooldown = Math.max(0, state.dashCooldown - dt);
    if (state.invulnTimer > 0) state.invulnTimer = Math.max(0, state.invulnTimer - dt);
    if (state.hitFlashTimer > 0) state.hitFlashTimer = Math.max(0, state.hitFlashTimer - dt);
    if (state.levelGlowTimer > 0) state.levelGlowTimer = Math.max(0, state.levelGlowTimer - dt);

    // 自然回血
    if (state.hp < state.maxHp && state.hpRegen > 0) {
      state.hp = Math.min(state.maxHp, state.hp + state.hpRegen * dt);
    }

    // 冲刺输入
    if (window.Input.consumeDash()) {
      triggerDash();
    }

    // 移动速度更新
    if (state.dashTimer > 0) {
      state.dashTimer -= dt;
      const spd = C().PLAYER.DASH_SPEED;
      state.vx = state.dashDirX * spd;
      state.vy = state.dashDirY * spd;
      afterimageTick -= dt;
      if (afterimageTick <= 0) {
        afterimageTick = 0.032;
        afterimages.push({ x: state.x, y: state.y, life: 0.24, maxLife: 0.24 });
      }
    } else {
      const inp = window.Input.state;
      state.vx = inp.moveX * state.speed;
      state.vy = inp.moveY * state.speed;
      if (Math.abs(inp.moveX) > 0.05 || Math.abs(inp.moveY) > 0.05) {
        const len = Math.hypot(inp.moveX, inp.moveY);
        state.dirX = inp.moveX / len;
        state.dirY = inp.moveY / len;
        state.walkPhase += dt * 11;
      }
    }

    state.x += state.vx * dt;
    state.y += state.vy * dt;

    // 更新残影
    for (let i = afterimages.length - 1; i >= 0; i--) {
      afterimages[i].life -= dt;
      if (afterimages[i].life <= 0) afterimages.splice(i, 1);
    }

    // 更新经验墨珠吸附
    const xpCfg = C().XP;
    const prSq = state.pickupRadius * state.pickupRadius;
    const collectR = state.radius + 12;
    const collectRSq = collectR * collectR;

    for (let i = gems.length - 1; i >= 0; i--) {
      const g = gems[i];
      g.bobPhase += dt * 4.5;
      const dx = state.x - g.x;
      const dy = state.y - g.y;
      const dSq = dx * dx + dy * dy;

      if (!g.magnet && dSq <= prSq) {
        g.magnet = true;
        g.popTimer = xpCfg.POP_OUT_TIME;
        const d = Math.sqrt(dSq) || 1;
        g.popVx = -(dx / d) * xpCfg.POP_OUT_SPEED;
        g.popVy = -(dy / d) * xpCfg.POP_OUT_SPEED;
      }

      if (g.magnet) {
        if (g.popTimer > 0) {
          g.popTimer -= dt;
          g.x += g.popVx * dt;
          g.y += g.popVy * dt;
        } else {
          const d = Math.sqrt(dSq) || 1;
          const step = xpCfg.MAGNET_SPEED * dt;
          g.x += (dx / d) * step;
          g.y += (dy / d) * step;
        }
        if (dSq <= collectRSq || (g.popTimer <= 0 && dSq <= (xpCfg.MAGNET_SPEED * dt + collectR) ** 2)) {
          const val = g.value;
          gemPool.release(g);
          gems[i] = gems[gems.length - 1];
          gems.pop();
          window.AudioSys.playXp();
          gainXp(val);
        }
      }
    }

    // 更新宝箱拾取
    for (let i = chests.length - 1; i >= 0; i--) {
      const ch = chests[i];
      ch.age += dt;
      ch.bob = Math.sin(ch.age * 4) * 3.5;
      const dSq = U.distSq(state.x, state.y, ch.x, ch.y);
      if (dSq <= (state.radius + ch.radius + 14) ** 2) {
        chests.splice(i, 1);
        window.Effects.spawnRing(state.x, state.y, 12, 120, 0.5, '#f7b519', 5, 0.2);
        window.Effects.burstInk(state.x, state.y, 26, '#f7b519', 90, 260, 1.2);
        window.AudioSys.playChest();
        window.Game.queueUpgrade('chest');
      }
    }
  }

  function renderGemsAndChests(ctx, camX, camY, viewW, viewH) {
    const pad = 40;
    const minX = camX - viewW * 0.5 - pad;
    const maxX = camX + viewW * 0.5 + pad;
    const minY = camY - viewH * 0.5 - pad;
    const maxY = camY + viewH * 0.5 + pad;

    // 经验墨珠
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i];
      if (g.x < minX || g.x > maxX || g.y < minY || g.y > maxY) continue;
      const by = g.y + Math.sin(g.bobPhase) * 2;
      // 墨核 + 霓虹微边
      ctx.fillStyle = g.color;
      ctx.beginPath();
      ctx.arc(g.x, by, g.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = g.accent;
      ctx.stroke();
      // 晶亮高光点
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(g.x - g.radius * 0.3, by - g.radius * 0.3, g.radius * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }

    // 精英/Boss 金色宝箱
    for (let i = 0; i < chests.length; i++) {
      const ch = chests[i];
      const pulse = 0.7 + 0.3 * Math.sin(ch.age * 6);
      ctx.save();
      ctx.globalAlpha = 0.26 * pulse;
      ctx.fillStyle = '#f7b519';
      ctx.beginPath();
      ctx.arc(ch.x, ch.y, 32 + pulse * 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      window.Assets.drawSprite(ctx, 'chest', ch.x, ch.y + ch.bob, 1.0, 0, false, false);
    }
  }

  function renderPlayer(ctx) {
    // 冲刺水墨青残影
    for (let i = 0; i < afterimages.length; i++) {
      const a = afterimages[i];
      const r = a.life / a.maxLife;
      ctx.save();
      ctx.globalAlpha = r * 0.42;
      ctx.fillStyle = '#00d9e8';
      ctx.beginPath();
      ctx.arc(a.x, a.y, 17 * r + 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 脚下淡墨影 + 高辨识度青白定位环（200+ 怪潮中一眼锁定角色中心）
    ctx.save();
    ctx.fillStyle = 'rgba(16, 18, 23, 0.24)';
    ctx.beginPath();
    ctx.ellipse(state.x, state.y + 16, 16, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0, 217, 232, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(state.x, state.y, state.radius + 5, 0, Math.PI * 2);
    ctx.stroke();

    // 升级金色光环
    if (state.levelGlowTimer > 0) {
      ctx.globalAlpha = state.levelGlowTimer * 0.7;
      ctx.strokeStyle = '#f7b519';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(state.x, state.y, 26 + (1 - state.levelGlowTimer) * 24, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 无敌闪烁
    const blink = state.invulnTimer > 0 && Math.floor(state.invulnTimer * 18) % 2 === 0;
    if (blink) ctx.globalAlpha = 0.5;

    const bobY = Math.sin(state.walkPhase) * 2.2;
    const tilt = Math.sin(state.walkPhase) * 0.06;
    const flipX = state.dirX < -0.1;

    // 执笔人主体（Kenney Scribble Dungeons 水墨化角色 + 手持墨笔）
    window.Assets.drawSprite(ctx, 'player_body', state.x, state.y + bobY, 0.86, tilt, flipX, state.hitFlashTimer > 0.12);

    // 手持旋转墨笔（朝向移动方向）
    const brushAngle = Math.atan2(state.dirY, state.dirX) + Math.PI * 0.5;
    const bx = state.x + state.dirX * 14;
    const by = state.y + state.dirY * 14 + bobY;
    window.Assets.drawSprite(ctx, 'player_brush', bx, by, 0.78, brushAngle, false, false);

    // 冲刺蓄满时角色周身微弱青色墨点提示
    if (state.dashCooldown <= 0) {
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = '#00d9e8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(state.x, state.y + bobY, 21, -Math.PI * 0.7, -Math.PI * 0.3);
      ctx.stroke();
    }

    // 角色脚下紧凑血条（随时可见，不需抬头看顶栏）
    const barW = 38;
    const barH = 5;
    const barX = state.x - barW * 0.5;
    const barY = state.y + 24;
    const hpRatio = U.clamp(state.hp / Math.max(1, state.maxHp), 0, 1);
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = '#101217';
    ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
    ctx.fillStyle = hpRatio > 0.35 ? '#00d9e8' : '#ff2b4a';
    ctx.fillRect(barX, barY, barW * hpRatio, barH);
    ctx.restore();
  }

  // 屏外宝箱金色指引箭头
  function renderChestIndicators(ctx, camX, camY, viewW, viewH) {
    const hw = viewW * 0.5 - 36;
    const hh = viewH * 0.5 - 48;
    for (let i = 0; i < chests.length; i++) {
      const ch = chests[i];
      const dx = ch.x - camX;
      const dy = ch.y - camY;
      if (Math.abs(dx) < hw && Math.abs(dy) < hh) continue;
      const ang = Math.atan2(dy, dx);
      const sx = viewW * 0.5 + U.clamp(Math.cos(ang) * hw, -hw, hw);
      const sy = viewH * 0.5 + U.clamp(Math.sin(ang) * hh, -hh, hh);

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(ang);
      ctx.fillStyle = '#f7b519';
      ctx.strokeStyle = '#101217';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-9, -9);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-9, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  return {
    state,
    gems,
    chests,
    reset,
    spawnGem,
    spawnChest,
    triggerDash,
    takeDamage,
    gainXp,
    update,
    renderGemsAndChests,
    renderPlayer,
    renderChestIndicators
  };
})();
