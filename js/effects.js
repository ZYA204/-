/* ==========================================================================
 * 打击感与特效模块 (Effects)
 * - 对象池化粒子系统（根据实时 FPS 自动分级降级预算，确保 200+ 敌人稳 60 FPS）
 * - 伤害跳字（普通 / 墨染增伤青字 / 暴击与墨爆金红大字 / 破盾提示）
 * - 屏幕震动（带方向冲击与衰减）
 * - 命中停顿 (Hitstop) 与画地为牢短暂慢动作 (Slow-Mo)
 * - 冲击波圆环、全屏水墨闪光、书法浮字横幅
 * ========================================================================== */

window.Effects = (function () {
  const C = () => window.CONFIG;

  // 粒子对象池
  const particlePool = new window.Utils.ObjectPool(() => ({
    x: 0, y: 0, vx: 0, vy: 0,
    size: 4, life: 0, maxLife: 0.4,
    color: '#101217', drag: 0.92,
    shape: 0, // 0=圆墨滴 1=菱形霓虹碎片 2=细长飞白线
    rot: 0, vrot: 0, gravity: 0
  }), 360);
  const particles = [];

  // 伤害跳字对象池
  const textPool = new window.Utils.ObjectPool(() => ({
    x: 0, y: 0, vy: -45, vx: 0,
    text: '', color: '#101217', stroke: '#f6f2e8',
    size: 16, life: 0, maxLife: 0.62, scale: 1
  }), 120);
  const dmgTexts = [];

  // 扩散冲击波圆环
  const rings = [];

  // 书法浮字提示（如“画地为牢 ×14！”、“超武进化：墨雨！”）
  const callouts = [];

  // 震屏、停顿、慢动作、全屏闪光状态
  const state = {
    shakeMag: 0,
    shakeX: 0,
    shakeY: 0,
    hitstopTimer: 0,
    slowmoTimer: 0,
    slowmoScale: 1,
    flashAlpha: 0,
    flashColor: '#00d9e8',
    perfTier: 'high', // 'high' | 'mid' | 'low'
    fpsAvg: 60
  };

  function reset() {
    while (particles.length) particlePool.release(particles.pop());
    while (dmgTexts.length) textPool.release(dmgTexts.pop());
    rings.length = 0;
    callouts.length = 0;
    state.shakeMag = 0;
    state.shakeX = 0;
    state.shakeY = 0;
    state.hitstopTimer = 0;
    state.slowmoTimer = 0;
    state.slowmoScale = 1;
    state.flashAlpha = 0;
  }

  function updatePerfTier(rawDt) {
    if (rawDt > 0.001 && rawDt < 0.25) {
      const instFps = 1 / rawDt;
      state.fpsAvg = state.fpsAvg * 0.94 + instFps * 0.06;
    }
    if (state.fpsAvg < 44) {
      state.perfTier = 'low';
    } else if (state.fpsAvg < 54) {
      state.perfTier = 'mid';
    } else {
      state.perfTier = 'high';
    }
  }

  function getMaxParticles() {
    const f = C().FEEL;
    if (state.perfTier === 'low') return f.MAX_PARTICLES_LOW;
    if (state.perfTier === 'mid') return f.MAX_PARTICLES_MID;
    return f.MAX_PARTICLES_HIGH;
  }

  function getParticleRate() {
    if (state.perfTier === 'low') return 0.42;
    if (state.perfTier === 'mid') return 0.72;
    return 1.0;
  }

  function addShake(mag) {
    state.shakeMag = Math.min(28, Math.max(state.shakeMag, mag));
  }

  function addHitstop(sec) {
    state.hitstopTimer = Math.max(state.hitstopTimer, sec);
  }

  function addSlowmo(scale, realSec) {
    state.slowmoScale = Math.min(state.slowmoScale, scale);
    state.slowmoTimer = Math.max(state.slowmoTimer, realSec);
  }

  function addScreenFlash(color, alpha) {
    state.flashColor = color;
    state.flashAlpha = Math.max(state.flashAlpha, alpha);
  }

  function spawnParticle(x, y, vx, vy, size, life, color, shape, drag) {
    if (particles.length >= getMaxParticles()) return;
    const p = particlePool.acquire();
    p.x = x; p.y = y;
    p.vx = vx; p.vy = vy;
    p.size = size;
    p.life = life;
    p.maxLife = life;
    p.color = color;
    p.shape = shape || 0;
    p.drag = drag !== undefined ? drag : 0.91;
    p.rot = Math.random() * Math.PI * 2;
    p.vrot = (Math.random() - 0.5) * 10;
    particles.push(p);
  }

  function burstInk(x, y, count, accentColor, speedMin, speedMax, sizeScale) {
    const scaled = Math.max(1, Math.round(count * getParticleRate()));
    const sMin = speedMin || 60;
    const sMax = speedMax || 220;
    const sc = sizeScale || 1;
    for (let i = 0; i < scaled; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = sMin + Math.random() * (sMax - sMin);
      const isAccent = accentColor && Math.random() < 0.36;
      spawnParticle(
        x + (Math.random() - 0.5) * 8,
        y + (Math.random() - 0.5) * 8,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        (2.6 + Math.random() * 4.4) * sc,
        0.24 + Math.random() * 0.34,
        isAccent ? accentColor : (Math.random() < 0.72 ? '#101217' : '#3a3e4a'),
        isAccent ? 1 : 0,
        0.90
      );
    }
  }

  function spawnRing(x, y, startR, endR, life, color, lineWidth, fillAlpha) {
    if (rings.length > 40) rings.shift();
    rings.push({
      x, y,
      startR, endR,
      life, maxLife: life,
      color: color || '#101217',
      lineWidth: lineWidth || 4,
      fillAlpha: fillAlpha || 0
    });
  }

  function spawnDamageText(x, y, amount, style) {
    const maxT = C().FEEL.MAX_DAMAGE_TEXTS;
    if (dmgTexts.length >= maxT) {
      textPool.release(dmgTexts.shift());
    }
    const t = textPool.acquire();
    t.x = x + (Math.random() - 0.5) * 18;
    t.y = y - 12 + (Math.random() - 0.5) * 8;
    t.vx = (Math.random() - 0.5) * 28;
    t.vy = -56 - Math.random() * 24;
    t.text = typeof amount === 'string' ? amount : String(Math.max(1, Math.round(amount)));
    t.life = 0.58;
    t.maxLife = 0.58;
    t.scale = 1.0;

    if (style === 'loop') {
      t.color = '#f7b519';
      t.stroke = '#101217';
      t.size = 22;
      t.life = 0.82;
      t.maxLife = 0.82;
      t.vy = -74;
    } else if (style === 'ink_bonus') {
      t.color = '#00e5ff';
      t.stroke = '#101217';
      t.size = 18;
      t.scale = 1.1;
    } else if (style === 'crit') {
      t.color = '#ff2b4a';
      t.stroke = '#101217';
      t.size = 20;
    } else if (style === 'shield') {
      t.color = '#88f4ff';
      t.stroke = '#0d2228';
      t.size = 15;
    } else if (style === 'dot') {
      t.color = '#2b2f3a';
      t.stroke = '#ece6d8';
      t.size = 13;
      t.life = 0.42;
      t.maxLife = 0.42;
      t.vy = -36;
    } else if (style === 'heal') {
      t.color = '#00c97e';
      t.stroke = '#101217';
      t.size = 17;
    } else if (style === 'player_hit') {
      t.color = '#ff2b4a';
      t.stroke = '#ffffff';
      t.size = 21;
      t.life = 0.72;
      t.maxLife = 0.72;
    } else {
      t.color = '#14161d';
      t.stroke = '#f6f2e8';
      t.size = 15;
    }
    dmgTexts.push(t);
  }

  function addCallout(x, y, text, accentColor, isScreenSpace) {
    callouts.push({
      x, y, text,
      color: accentColor || '#f7b519',
      isScreenSpace: !!isScreenSpace,
      life: 1.15,
      maxLife: 1.15
    });
  }

  // 每真实帧更新停顿与慢动作，返回本帧逻辑时间缩放倍率
  function stepTimeModifiers(realDt) {
    updatePerfTier(realDt);

    if (state.flashAlpha > 0) {
      state.flashAlpha = Math.max(0, state.flashAlpha - realDt * 2.8);
    }

    if (state.shakeMag > 0.1) {
      state.shakeX = (Math.random() * 2 - 1) * state.shakeMag;
      state.shakeY = (Math.random() * 2 - 1) * state.shakeMag;
      state.shakeMag *= Math.exp(-C().FEEL.SHAKE_DECAY * realDt);
    } else {
      state.shakeMag = 0;
      state.shakeX = 0;
      state.shakeY = 0;
    }

    if (state.hitstopTimer > 0) {
      state.hitstopTimer -= realDt;
      return 0;
    }

    if (state.slowmoTimer > 0) {
      state.slowmoTimer -= realDt;
      if (state.slowmoTimer <= 0) {
        state.slowmoScale = 1;
        return 1;
      }
      return state.slowmoScale;
    }

    return 1;
  }

  function update(dt) {
    // 粒子更新
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particlePool.release(p);
        particles[i] = particles[particles.length - 1];
        particles.pop();
        continue;
      }
      const dragPow = Math.pow(p.drag, dt * 60);
      p.vx *= dragPow;
      p.vy *= dragPow;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }

    // 冲击波圆环更新
    for (let i = rings.length - 1; i >= 0; i--) {
      rings[i].life -= dt;
      if (rings[i].life <= 0) {
        rings[i] = rings[rings.length - 1];
        rings.pop();
      }
    }

    // 伤害跳字更新
    for (let i = dmgTexts.length - 1; i >= 0; i--) {
      const t = dmgTexts[i];
      t.life -= dt;
      if (t.life <= 0) {
        textPool.release(t);
        dmgTexts[i] = dmgTexts[dmgTexts.length - 1];
        dmgTexts.pop();
        continue;
      }
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.vy *= Math.pow(0.92, dt * 60);
    }

    // 书法浮字更新
    for (let i = callouts.length - 1; i >= 0; i--) {
      const c = callouts[i];
      c.life -= dt;
      c.y -= 28 * dt;
      if (c.life <= 0) {
        callouts.splice(i, 1);
      }
    }
  }

  function renderWorld(ctx, camX, camY, viewW, viewH) {
    const pad = 80;
    const minX = camX - viewW * 0.5 - pad;
    const maxX = camX + viewW * 0.5 + pad;
    const minY = camY - viewH * 0.5 - pad;
    const maxY = camY + viewH * 0.5 + pad;

    // 1. 冲击波圆环
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      const prog = 1 - r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - prog, 3);
      const rad = r.startR + (r.endR - r.startR) * ease;
      const alpha = Math.max(0, 1 - prog);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(1, rad), 0, Math.PI * 2);
      if (r.fillAlpha > 0) {
        ctx.fillStyle = r.color;
        ctx.globalAlpha = alpha * r.fillAlpha;
        ctx.fill();
        ctx.globalAlpha = alpha;
      }
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, r.lineWidth * (1 - prog * 0.6));
      ctx.stroke();
      ctx.restore();
    }

    // 2. 粒子
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const a = Math.max(0, p.life / p.maxLife);
      const sz = p.size * (0.4 + 0.6 * a);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      if (p.shape === 1) {
        // 霓虹菱形碎片
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.moveTo(0, -sz * 1.3);
        ctx.lineTo(sz * 0.8, 0);
        ctx.lineTo(0, sz * 1.3);
        ctx.lineTo(-sz * 0.8, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        // 水墨飞点
        ctx.beginPath();
        ctx.arc(p.x, p.y, sz, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // 3. 伤害跳字
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < dmgTexts.length; i++) {
      const t = dmgTexts[i];
      if (t.x < minX || t.x > maxX || t.y < minY || t.y > maxY) continue;
      const ratio = t.life / t.maxLife;
      const pop = ratio > 0.82 ? 1 + (ratio - 0.82) * 2.2 : 1;
      const alpha = ratio < 0.28 ? ratio / 0.28 : 1;
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${Math.round(t.size * pop * t.scale)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = t.stroke;
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }

    // 4. 世界坐标书法浮字
    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i];
      if (c.isScreenSpace) continue;
      const r = c.life / c.maxLife;
      const alpha = r < 0.25 ? r / 0.25 : 1;
      const pop = r > 0.84 ? 1 + (r - 0.84) * 2.4 : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${Math.round(26 * pop)}px "STKaiti", "KaiTi", "PingFang SC", serif`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#101217';
      ctx.strokeText(c.text, c.x, c.y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, c.y);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function renderScreenOverlay(ctx, viewW, viewH) {
    if (state.flashAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = state.flashAlpha;
      ctx.fillStyle = state.flashColor;
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i];
      if (!c.isScreenSpace) continue;
      const r = c.life / c.maxLife;
      const alpha = r < 0.25 ? r / 0.25 : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '900 30px "STKaiti", "KaiTi", "PingFang SC", serif';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#101217';
      ctx.strokeText(c.text, viewW * 0.5, viewH * 0.26 - (1 - r) * 24);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, viewW * 0.5, viewH * 0.26 - (1 - r) * 24);
      ctx.restore();
    }
  }

  return {
    state,
    reset,
    stepTimeModifiers,
    addShake,
    addHitstop,
    addSlowmo,
    addScreenFlash,
    spawnParticle,
    burstInk,
    spawnRing,
    spawnDamageText,
    addCallout,
    update,
    renderWorld,
    renderScreenOverlay,
    getParticleCount: () => particles.length
  };
})();
