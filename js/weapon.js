/* ==========================================================================
 * 武器系统模块 (WeaponSys)
 * 4 种武器（各 5 级）+ 2 种视觉与机制大幅升级的超武进化：
 * 1. 墨线 (ink_line) → 进化【墨雨】(ink_rain, 需被动「疾笔」)
 * 2. 墨滴 (ink_drop) — 抛物线爆炸并留下联动墨池
 * 3. 墨鹤 (ink_crane) → 进化【鹤群】(crane_swarm, 需被动「滞墨」)
 * 4. 墨环 (ink_ring) — 围绕旋转，掠过地面墨迹时充能增伤
 * ========================================================================== */

window.WeaponSys = (function () {
  const C = () => window.CONFIG;
  const U = window.Utils;

  const equipped = []; // [{ id, level, evolved, timer, rainTimer }]

  // 墨线抛射物
  const lineProjs = [];
  // 墨雨天降箭矢
  const rainDrops = [];
  // 抛物线墨滴
  const lobDrops = [];
  // 追踪墨鹤 & 永续鹤群
  const cranes = [];
  // 墨环运行时状态（每个环独立充能与命中冷却）
  let ringAngle = 0;
  const ringOrbs = [];

  function reset(starterWeaponId) {
    equipped.length = 0;
    lineProjs.length = 0;
    rainDrops.length = 0;
    lobDrops.length = 0;
    cranes.length = 0;
    ringOrbs.length = 0;
    ringAngle = 0;

    const startId = C().WEAPONS[starterWeaponId] ? starterWeaponId : 'ink_line';
    addOrUpgrade(startId);
  }

  function getWeapon(id) {
    for (let i = 0; i < equipped.length; i++) {
      if (equipped[i].id === id) return equipped[i];
    }
    return null;
  }

  function addOrUpgrade(id) {
    const existing = getWeapon(id);
    if (existing) {
      if (existing.level < C().GAME.WEAPON_MAX_LEVEL) {
        existing.level++;
      }
    } else if (equipped.length < C().GAME.MAX_WEAPON_SLOTS) {
      equipped.push({ id, level: 1, evolved: false, timer: 0.15, rainTimer: 0.4 });
    }
    syncRingOrbs();
  }

  function evolveWeapon(id, player) {
    const w = getWeapon(id);
    if (!w || w.evolved) return;
    w.evolved = true;
    w.timer = 0.05;
    w.rainTimer = 0.1;

    const def = C().WEAPONS[id];
    const evoName = def && def.evolved ? def.evolved.name : id;

    // 若进化为鹤群，立即召齐 8 只永续鎏金灵鹤
    if (id === 'ink_crane') {
      cranes.length = 0;
      const evo = def.evolved;
      for (let i = 0; i < evo.count; i++) {
        const ang = (i / evo.count) * Math.PI * 2;
        cranes.push({
          x: player.x + Math.cos(ang) * 48,
          y: player.y + Math.sin(ang) * 48,
          vx: Math.cos(ang + 1.2) * evo.speed,
          vy: Math.sin(ang + 1.2) * evo.speed,
          angle: ang + 1.2,
          speed: evo.speed,
          turnRate: evo.turnRate,
          damage: evo.damage,
          hitsLeft: 999999,
          life: 999999,
          isSwarm: true,
          orbitPhase: ang,
          hitCooldowns: new Map(),
          trail: []
        });
      }
    }

    window.Effects.addScreenFlash('#f7b519', 0.28);
    window.Effects.addShake(11);
    window.Effects.spawnRing(player.x, player.y, 14, 180, 0.65, '#f7b519', 6, 0.18);
    window.Effects.burstInk(player.x, player.y, 32, '#f7b519', 100, 300, 1.3);
    window.Effects.addCallout(player.x, player.y - 32, `超武进化 · ${evoName}！`, '#f7b519', true);
    window.AudioSys.playEvolve();
  }

  function syncRingOrbs() {
    const rw = getWeapon('ink_ring');
    if (!rw) {
      ringOrbs.length = 0;
      return;
    }
    const lv = C().WEAPONS.ink_ring.levels[rw.level - 1];
    while (ringOrbs.length < lv.count) {
      ringOrbs.push({ x: 0, y: 0, chargeTimer: 0, hitMap: new Map() });
    }
    if (ringOrbs.length > lv.count) ringOrbs.length = lv.count;
  }

  // 查找距离玩家最近的敌人
  function findNearestEnemy(x, y, maxRange) {
    const candidates = window.EnemySys.grid.queryRadius(x, y, maxRange);
    let best = null;
    let bestD = maxRange * maxRange;
    for (let i = 0; i < candidates.length; i++) {
      const e = candidates[i];
      if (!e.alive) continue;
      const d = U.distSq(x, y, e.x, e.y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  // === 1. 墨线 & 进化【墨雨】 ===
  function fireInkLine(w, player) {
    const def = C().WEAPONS.ink_line;
    const stats = w.evolved ? def.evolved : def.levels[w.level - 1];
    const target = findNearestEnemy(player.x, player.y, stats.range);
    let baseAng = Math.atan2(player.dirY, player.dirX);
    if (target) {
      baseAng = Math.atan2(target.y - player.y, target.x - player.x);
    }

    const spreadStep = stats.count > 1 ? 0.13 : 0;
    const startAng = baseAng - spreadStep * (stats.count - 1) * 0.5;

    for (let i = 0; i < stats.count; i++) {
      const ang = startAng + i * spreadStep;
      const vx = Math.cos(ang) * stats.speed;
      const vy = Math.sin(ang) * stats.speed;
      lineProjs.push({
        x: player.x + Math.cos(ang) * 16,
        y: player.y + Math.sin(ang) * 16,
        vx, vy,
        angle: ang,
        width: stats.width,
        damage: stats.damage * player.mightMult,
        pierceLeft: stats.pierce,
        life: stats.range / stats.speed,
        isEvolved: w.evolved,
        hitSet: new Set()
      });
    }
    window.AudioSys.playShootLine(w.evolved);
  }

  function fireInkRain(w, player) {
    const evo = C().WEAPONS.ink_line.evolved;
    const alive = window.EnemySys.enemies;
    const viewSpanX = Math.min(460, window.innerWidth * 0.45);
    const viewSpanY = Math.min(320, window.innerHeight * 0.42);

    for (let i = 0; i < evo.rainCount; i++) {
      let tx, ty;
      if (alive.length > 0 && Math.random() < 0.72) {
        const pick = alive[Math.floor(Math.random() * alive.length)];
        tx = pick.x + (Math.random() - 0.5) * 65;
        ty = pick.y + (Math.random() - 0.5) * 65;
      } else {
        tx = player.x + (Math.random() * 2 - 1) * viewSpanX;
        ty = player.y + (Math.random() * 2 - 1) * viewSpanY;
      }
      // 斜向下倾盆墨雨
      const startX = tx + 135;
      const startY = ty - 340;
      const dur = 0.24 + Math.random() * 0.12;
      rainDrops.push({
        x: startX, y: startY,
        sx: startX, sy: startY,
        tx, ty,
        t: 0, dur,
        damage: evo.rainDamage * player.mightMult,
        radius: evo.rainRadius
      });
    }
    window.AudioSys.playShootLine(true);
  }

  // === 2. 墨滴 ===
  function fireInkDrop(w, player) {
    const stats = C().WEAPONS.ink_drop.levels[w.level - 1];
    const near = window.EnemySys.grid.queryRadius(player.x, player.y, stats.throwRange);

    for (let i = 0; i < stats.count; i++) {
      let tx, ty;
      if (near.length > 0) {
        const pick = near[Math.floor(Math.random() * near.length)];
        tx = pick.x + (Math.random() - 0.5) * 32;
        ty = pick.y + (Math.random() - 0.5) * 32;
      } else {
        const ang = Math.atan2(player.dirY, player.dirX) + (Math.random() - 0.5) * 1.4;
        const dist = 120 + Math.random() * (stats.throwRange - 120);
        tx = player.x + Math.cos(ang) * dist;
        ty = player.y + Math.sin(ang) * dist;
      }

      lobDrops.push({
        sx: player.x, sy: player.y,
        tx, ty,
        t: 0,
        dur: 0.44 + i * 0.06,
        damage: stats.damage * player.mightMult,
        radius: stats.radius,
        poolRadius: stats.poolRadius * (0.85 + 0.15 * player.inkWidthMult),
        poolDuration: stats.poolDuration * player.inkDurationMult
      });
    }
    window.AudioSys.playShootDrop();
  }

  // === 3. 墨鹤 ===
  function fireInkCrane(w, player) {
    const stats = C().WEAPONS.ink_crane.levels[w.level - 1];
    for (let i = 0; i < stats.count; i++) {
      const ang = (i / stats.count) * Math.PI * 2 + Math.random() * 0.8;
      cranes.push({
        x: player.x + Math.cos(ang) * 24,
        y: player.y + Math.sin(ang) * 24,
        vx: Math.cos(ang) * stats.speed,
        vy: Math.sin(ang) * stats.speed,
        angle: ang,
        speed: stats.speed,
        turnRate: stats.turnRate,
        damage: stats.damage * player.mightMult,
        hitsLeft: stats.hits,
        life: stats.life,
        isSwarm: false,
        hitCooldowns: new Map(),
        trail: []
      });
    }
    window.AudioSys.playCraneSpawn();
  }

  function update(dt, player) {
    if (!player.alive) return;

    // 1. 武器冷却触发
    for (let i = 0; i < equipped.length; i++) {
      const w = equipped[i];
      if (w.id === 'ink_line') {
        w.timer -= dt;
        const def = C().WEAPONS.ink_line;
        const stats = w.evolved ? def.evolved : def.levels[w.level - 1];
        if (w.timer <= 0) {
          w.timer = stats.cooldown * player.cooldownMult;
          fireInkLine(w, player);
        }
        if (w.evolved) {
          w.rainTimer -= dt;
          if (w.rainTimer <= 0) {
            w.rainTimer = def.evolved.rainCooldown * player.cooldownMult;
            fireInkRain(w, player);
          }
        }
      } else if (w.id === 'ink_drop') {
        w.timer -= dt;
        const stats = C().WEAPONS.ink_drop.levels[w.level - 1];
        if (w.timer <= 0) {
          w.timer = stats.cooldown * player.cooldownMult;
          fireInkDrop(w, player);
        }
      } else if (w.id === 'ink_crane' && !w.evolved) {
        w.timer -= dt;
        const stats = C().WEAPONS.ink_crane.levels[w.level - 1];
        if (w.timer <= 0) {
          w.timer = stats.cooldown * player.cooldownMult;
          fireInkCrane(w, player);
        }
      } else if (w.id === 'ink_ring') {
        updateInkRing(dt, w, player);
      }
    }

    // 2. 更新墨线抛射物
    for (let i = lineProjs.length - 1; i >= 0; i--) {
      const p = lineProjs[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.life <= 0) {
        lineProjs.splice(i, 1);
        continue;
      }

      const hits = window.EnemySys.grid.queryRadius(p.x, p.y, p.width + 26);
      for (let k = 0; k < hits.length; k++) {
        const e = hits[k];
        if (!e.alive || p.hitSet.has(e.uid)) continue;
        const r = e.radius + p.width;
        if (U.distSq(p.x, p.y, e.x, e.y) <= r * r) {
          p.hitSet.add(e.uid);
          p.pierceLeft--;
          const d = Math.hypot(p.vx, p.vy) || 1;
          window.EnemySys.damageEnemy(e, p.damage, {
            source: 'ink_line',
            knockX: (p.vx / d) * 115,
            knockY: (p.vy / d) * 115
          });
          if (p.pierceLeft <= 0) {
            lineProjs.splice(i, 1);
            break;
          }
        }
      }
    }

    // 3. 更新超武【墨雨】箭矢
    for (let i = rainDrops.length - 1; i >= 0; i--) {
      const r = rainDrops[i];
      r.t += dt;
      const prog = Math.min(1, r.t / r.dur);
      r.x = U.lerp(r.sx, r.tx, prog);
      r.y = U.lerp(r.sy, r.ty, prog);
      if (prog >= 1) {
        // 落地迸溅 AOE
        const hits = window.EnemySys.grid.queryRadius(r.tx, r.ty, r.radius + 32);
        for (let k = 0; k < hits.length; k++) {
          const e = hits[k];
          if (!e.alive) continue;
          if (U.distSq(r.tx, r.ty, e.x, e.y) <= (r.radius + e.radius) ** 2) {
            window.EnemySys.damageEnemy(e, r.damage, { source: 'ink_rain', style: 'crit' });
          }
        }
        window.Effects.spawnRing(r.tx, r.ty, 4, r.radius, 0.24, '#f7b519', 2.8, 0.12);
        window.Effects.burstInk(r.tx, r.ty, 5, '#f7b519', 50, 150, 0.75);
        rainDrops.splice(i, 1);
      }
    }

    // 4. 更新抛物线墨滴
    for (let i = lobDrops.length - 1; i >= 0; i--) {
      const d = lobDrops[i];
      d.t += dt;
      if (d.t >= d.dur) {
        // 落地爆炸 + 留下地面联动墨池
        const hits = window.EnemySys.grid.queryRadius(d.tx, d.ty, d.radius + 36);
        for (let k = 0; k < hits.length; k++) {
          const e = hits[k];
          if (!e.alive) continue;
          const dist2 = U.distSq(d.tx, d.ty, e.x, e.y);
          if (dist2 <= (d.radius + e.radius) ** 2) {
            const dx = e.x - d.tx;
            const dy = e.y - d.ty;
            const len = Math.hypot(dx, dy) || 1;
            window.EnemySys.damageEnemy(e, d.damage, {
              source: 'ink_drop',
              knockX: (dx / len) * 140,
              knockY: (dy / len) * 140
            });
          }
        }
        window.InkTrail.addPool(d.tx, d.ty, d.poolRadius, d.poolDuration, false);
        window.Effects.spawnRing(d.tx, d.ty, 10, d.radius, 0.34, '#101217', 5, 0.2);
        window.Effects.spawnRing(d.tx, d.ty, 6, d.radius * 0.82, 0.28, '#ff2b4a', 3, 0);
        window.Effects.burstInk(d.tx, d.ty, 16, '#ff2b4a', 70, 220, 1.0);
        window.Effects.addShake(4);
        window.AudioSys.playDropExplode();
        lobDrops.splice(i, 1);
      }
    }

    // 5. 更新追踪墨鹤 & 永续鹤群
    updateCranes(dt, player);
  }

  function updateCranes(dt, player) {
    const evoDef = C().WEAPONS.ink_crane.evolved;

    for (let i = cranes.length - 1; i >= 0; i--) {
      const c = cranes[i];
      if (!c.isSwarm) {
        c.life -= dt;
        if (c.life <= 0 || c.hitsLeft <= 0) {
          window.Effects.burstInk(c.x, c.y, 6, '#00d9e8', 40, 120, 0.7);
          cranes.splice(i, 1);
          continue;
        }
      }

      // 清理命中冷却
      for (const [uid, rem] of c.hitCooldowns) {
        if (rem - dt <= 0) c.hitCooldowns.delete(uid);
        else c.hitCooldowns.set(uid, rem - dt);
      }

      // 寻找未在命中冷却中的最近敌人；无敌人则优雅环绕玩家盘旋
      const searchR = c.isSwarm ? 460 : 380;
      const cands = window.EnemySys.grid.queryRadius(c.x, c.y, searchR);
      let target = null;
      let bestD = searchR * searchR;
      for (let k = 0; k < cands.length; k++) {
        const e = cands[k];
        if (!e.alive || c.hitCooldowns.has(e.uid)) continue;
        // 鹤群尽量不跑离玩家屏幕太远
        if (c.isSwarm && U.distSq(player.x, player.y, e.x, e.y) > 520 * 520) continue;
        const d2 = U.distSq(c.x, c.y, e.x, e.y);
        if (d2 < bestD) {
          bestD = d2;
          target = e;
        }
      }

      let desiredAng;
      if (target) {
        desiredAng = Math.atan2(target.y - c.y, target.x - c.x);
      } else {
        // 环绕执笔人盘旋待命
        c.orbitPhase = (c.orbitPhase || 0) + dt * 2.6;
        const ox = player.x + Math.cos(c.orbitPhase) * 95;
        const oy = player.y + Math.sin(c.orbitPhase) * 95;
        desiredAng = Math.atan2(oy - c.y, ox - c.x);
      }

      let diff = desiredAng - c.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const maxTurn = c.turnRate * dt;
      c.angle += U.clamp(diff, -maxTurn, maxTurn);

      c.vx = Math.cos(c.angle) * c.speed;
      c.vy = Math.sin(c.angle) * c.speed;
      c.x += c.vx * dt;
      c.y += c.vy * dt;

      // 尾部拖曳丝带点
      c.trail.push({ x: c.x, y: c.y });
      if (c.trail.length > (c.isSwarm ? 10 : 7)) c.trail.shift();

      // 碰撞检测
      const hitCands = window.EnemySys.grid.queryRadius(c.x, c.y, 32);
      for (let k = 0; k < hitCands.length; k++) {
        const e = hitCands[k];
        if (!e.alive || c.hitCooldowns.has(e.uid)) continue;
        const hr = e.radius + (c.isSwarm ? 16 : 13);
        if (U.distSq(c.x, c.y, e.x, e.y) <= hr * hr) {
          c.hitCooldowns.set(e.uid, c.isSwarm ? evoDef.hitCooldown : 0.28);
          const dmg = (c.isSwarm ? evoDef.damage * player.mightMult : c.damage);
          window.EnemySys.damageEnemy(e, dmg, {
            source: c.isSwarm ? 'crane_swarm' : 'ink_crane',
            knockX: Math.cos(c.angle) * 85,
            knockY: Math.sin(c.angle) * 85,
            style: c.isSwarm ? 'loop' : undefined
          });

          if (c.isSwarm) {
            // 鹤群超武特效：贯穿敌人时滴落鎏金墨池并引爆小范围墨爆
            window.InkTrail.addPool(e.x, e.y, evoDef.poolRadius, evoDef.poolDuration * player.inkDurationMult, true);
            const spCands = window.EnemySys.grid.queryRadius(e.x, e.y, evoDef.splashRadius + 24);
            for (let m = 0; m < spCands.length; m++) {
              const se = spCands[m];
              if (!se.alive || se === e) continue;
              if (U.distSq(e.x, e.y, se.x, se.y) <= (evoDef.splashRadius + se.radius) ** 2) {
                window.EnemySys.damageEnemy(se, evoDef.splashDamage * player.mightMult, { source: 'crane_splash' });
              }
            }
            window.Effects.spawnRing(e.x, e.y, 6, evoDef.splashRadius, 0.24, '#f7b519', 2.5, 0.1);
            window.Effects.burstInk(e.x, e.y, 6, '#f7b519', 50, 140, 0.8);
          } else {
            c.hitsLeft--;
            window.Effects.burstInk(e.x, e.y, 5, '#00d9e8', 40, 120, 0.7);
            if (c.hitsLeft <= 0) break;
          }
        }
      }
    }
  }

  function updateInkRing(dt, w, player) {
    const def = C().WEAPONS.ink_ring;
    const stats = def.levels[w.level - 1];
    ringAngle += stats.rotSpeed * dt;

    for (let i = 0; i < ringOrbs.length; i++) {
      const orb = ringOrbs[i];
      const ang = ringAngle + (i / ringOrbs.length) * Math.PI * 2;
      orb.x = player.x + Math.cos(ang) * stats.orbitRadius;
      orb.y = player.y + Math.sin(ang) * stats.orbitRadius;

      // 与地面墨迹联动：掠过墨迹充能发光并增伤！
      if (window.InkTrail.isPointOnInk(orb.x, orb.y, stats.orbRadius * 0.7)) {
        orb.chargeTimer = 0.75;
      } else if (orb.chargeTimer > 0) {
        orb.chargeTimer = Math.max(0, orb.chargeTimer - dt);
      }

      for (const [uid, rem] of orb.hitMap) {
        if (rem - dt <= 0) orb.hitMap.delete(uid);
        else orb.hitMap.set(uid, rem - dt);
      }

      const charged = orb.chargeTimer > 0;
      const orbR = stats.orbRadius * (charged ? 1.24 : 1);
      const hits = window.EnemySys.grid.queryRadius(orb.x, orb.y, orbR + 30);
      for (let k = 0; k < hits.length; k++) {
        const e = hits[k];
        if (!e.alive || orb.hitMap.has(e.uid)) continue;
        if (U.distSq(orb.x, orb.y, e.x, e.y) <= (orbR + e.radius) ** 2) {
          orb.hitMap.set(e.uid, stats.hitCd * player.cooldownMult);
          const dx = e.x - player.x;
          const dy = e.y - player.y;
          const len = Math.hypot(dx, dy) || 1;
          const mult = charged ? (1 + def.inkChargeBonus) : 1;
          window.EnemySys.damageEnemy(e, stats.damage * player.mightMult * mult, {
            source: 'ink_ring',
            knockX: (dx / len) * stats.knockback,
            knockY: (dy / len) * stats.knockback,
            style: charged ? 'ink_bonus' : undefined
          });
        }
      }
    }
  }

  function render(ctx) {
    // 1. 墨环
    const rw = getWeapon('ink_ring');
    if (rw && ringOrbs.length > 0) {
      const stats = C().WEAPONS.ink_ring.levels[rw.level - 1];
      // 淡墨轨道虚线
      ctx.save();
      ctx.strokeStyle = 'rgba(16, 18, 23, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.arc(window.Player.state.x, window.Player.state.y, stats.orbitRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 0; i < ringOrbs.length; i++) {
        const orb = ringOrbs[i];
        const charged = orb.chargeTimer > 0;
        const r = stats.orbRadius * (charged ? 1.22 : 1);

        if (charged) {
          ctx.fillStyle = 'rgba(0, 217, 232, 0.25)';
          ctx.beginPath();
          ctx.arc(orb.x, orb.y, r + 7, 0, Math.PI * 2);
          ctx.fill();
        }
        // 太极水墨环外观
        ctx.fillStyle = '#101217';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = charged ? '#00d9e8' : '#f7b519';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#f6f2e8';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. 墨线抛射物（凌厉书法笔锋）
    for (let i = 0; i < lineProjs.length; i++) {
      const p = lineProjs[i];
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      const len = p.isEvolved ? 48 : 36;
      // 霓虹尾光
      ctx.strokeStyle = p.isEvolved ? '#f7b519' : '#00d9e8';
      ctx.lineWidth = p.width + 4;
      ctx.globalAlpha = 0.55;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.lineTo(10, 0);
      ctx.stroke();
      // 浓黑锋刃
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#101217';
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(-len * 0.5, -p.width * 0.65);
      ctx.lineTo(-len, 0);
      ctx.lineTo(-len * 0.5, p.width * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-4, -2);
      ctx.lineTo(-4, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 3. 超武【墨雨】倾盆箭雨
    for (let i = 0; i < rainDrops.length; i++) {
      const r = rainDrops[i];
      // 落点预警微圈
      ctx.save();
      ctx.strokeStyle = 'rgba(247, 181, 25, 0.45)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(r.tx, r.ty, r.radius * 0.55, 0, Math.PI * 2);
      ctx.stroke();

      // 倾泻墨锋
      const ang = Math.atan2(r.ty - r.sy, r.tx - r.sx);
      ctx.translate(r.x, r.y);
      ctx.rotate(ang);
      ctx.strokeStyle = '#f7b519';
      ctx.lineWidth = 6;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(-42, 0);
      ctx.lineTo(8, 0);
      ctx.stroke();
      ctx.strokeStyle = '#101217';
      ctx.lineWidth = 3.2;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(-34, 0);
      ctx.lineTo(12, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 4. 抛物线墨滴（带地面投影与抛物线高度）
    for (let i = 0; i < lobDrops.length; i++) {
      const d = lobDrops[i];
      const prog = Math.min(1, d.t / d.dur);
      const gx = U.lerp(d.sx, d.tx, prog);
      const gy = U.lerp(d.sy, d.ty, prog);
      const arcH = Math.sin(prog * Math.PI) * 76;

      // 落点范围提示虚圈
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 43, 74, 0.35)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(d.tx, d.ty, d.radius * prog, 0, Math.PI * 2);
      ctx.stroke();

      // 地面影子
      ctx.fillStyle = 'rgba(16, 18, 23, 0.28)';
      ctx.beginPath();
      ctx.ellipse(gx, gy, 10, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // 空中墨球
      ctx.fillStyle = '#101217';
      ctx.beginPath();
      ctx.arc(gx, gy - arcH, 10 + Math.sin(prog * Math.PI) * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff2b4a';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }

    // 5. 追踪墨鹤 & 超武【鹤群】
    for (let i = 0; i < cranes.length; i++) {
      const c = cranes[i];
      ctx.save();
      // 飘逸墨尾
      if (c.trail.length > 1) {
        ctx.beginPath();
        ctx.moveTo(c.trail[0].x, c.trail[0].y);
        for (let t = 1; t < c.trail.length; t++) {
          ctx.lineTo(c.trail[t].x, c.trail[t].y);
        }
        ctx.strokeStyle = c.isSwarm ? 'rgba(247, 181, 25, 0.55)' : 'rgba(0, 217, 232, 0.52)';
        ctx.lineWidth = c.isSwarm ? 5 : 3.2;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // 折纸水墨灵鹤剪影
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle);
      const flap = Math.sin(performance.now() * 0.018 + i) * 4;
      const sc = c.isSwarm ? 1.25 : 0.95;
      ctx.scale(sc, sc);
      ctx.fillStyle = '#f6f2e8';
      ctx.strokeStyle = '#101217';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(15, 0);          // 鹤喙
      ctx.lineTo(2, -4);
      ctx.lineTo(-4, -15 + flap); // 左翼
      ctx.lineTo(-8, -3);
      ctx.lineTo(-14, 0);         // 鹤尾
      ctx.lineTo(-8, 3);
      ctx.lineTo(-4, 15 - flap);  // 右翼
      ctx.lineTo(2, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 霓虹额冠点色
      ctx.fillStyle = c.isSwarm ? '#f7b519' : '#00d9e8';
      ctx.beginPath();
      ctx.arc(6, 0, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  return {
    equipped,
    reset,
    getWeapon,
    addOrUpgrade,
    evolveWeapon,
    update,
    render
  };
})();
