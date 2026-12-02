/* ==========================================================================
 * 招牌机制：墨迹系统 (InkTrail)
 * - 玩家移动留下持续约 4 秒的浓墨轨迹（冲刺期间更粗更久，带霓虹青流光）
 * - 地面墨迹与墨滴生成的墨池共同注册到独立空间哈希 inkGrid，实现 O(1) 敌怪墨染判定
 * - 墨迹上的敌人：持续受伤 + 减速 + 受到武器伤害 +35%
 * - 墨迹交叉点：立即引发墨滴爆炸（AOE 伤害 + 粒子 + 音效）
 * - 墨迹首尾相接围成闭合圈：触发招牌绝技【画地为牢】
 *   → 圈内敌人定身 + 高额墨爆伤害 + 结界符文闪光 + 震屏 + 短暂慢动作 + 专属音效
 * ========================================================================== */

window.InkTrail = (function () {
  const C = () => window.CONFIG;
  const U = window.Utils;

  const nodePool = new U.ObjectPool(() => ({
    x: 0, y: 0,
    width: 24,
    life: 0, maxLife: 4.2,
    isDash: false,
    chainId: 0,
    seq: 0,
    consumed: false,
    fleckDx: 0, fleckDy: 0, fleckR: 0,
    _shTag: 0
  }), 440);

  const nodes = [];
  const pools = [];       // 墨滴/鹤群生成的临时墨池 { x, y, radius, life, maxLife, isGold, _shTag }
  const activeSeals = []; // 画地为牢结界动画 { poly, cx, cy, count, life, maxLife }

  const inkGrid = new U.SpatialHash(72);
  const queryBuf = [];

  let chainSeq = 1;
  let nodeSeq = 1;
  let loopCooldown = 0;
  let intersectCooldown = 0;
  let lastIntersectX = 0;
  let lastIntersectY = 0;
  let totalLoops = 0;
  let totalLoopCaught = 0;
  let totalIntersections = 0;

  function reset() {
    while (nodes.length) nodePool.release(nodes.pop());
    pools.length = 0;
    activeSeals.length = 0;
    inkGrid.clear();
    chainSeq = 1;
    loopCooldown = 0;
    intersectCooldown = 0;
    totalLoops = 0;
    totalLoopCaught = 0;
    totalIntersections = 0;
  }

  function addPool(x, y, radius, duration, isGold) {
    const maxP = C().INK.MAX_POOLS;
    if (pools.length >= maxP) pools.shift();
    pools.push({
      x, y,
      radius,
      life: duration,
      maxLife: duration,
      isGold: !!isGold,
      _shTag: 0
    });
  }

  // 每帧记录玩家移动轨迹
  function recordPlayer(player) {
    const cfg = C().INK;
    const last = nodes.length > 0 ? nodes[nodes.length - 1] : null;
    const isMoving = Math.abs(player.vx) > 4 || Math.abs(player.vy) > 4 || player.dashTimer > 0;
    if (!isMoving && last && last.chainId === chainSeq) return;

    if (last && last.chainId === chainSeq && !last.consumed) {
      const d = U.dist(last.x, last.y, player.x, player.y);
      const step = player.dashTimer > 0 ? cfg.SAMPLE_DIST * 0.85 : cfg.SAMPLE_DIST;
      if (d < step) return;
    }

    // 控制上限
    if (nodes.length >= cfg.MAX_NODES) {
      nodePool.release(nodes.shift());
    }

    const isDash = player.dashTimer > 0;
    const durMult = player.inkDurationMult * (isDash ? cfg.DASH_DURATION_MULT : 1);
    const widMult = player.inkWidthMult * (isDash ? cfg.DASH_WIDTH_MULT : 1);

    const n = nodePool.acquire();
    n.x = player.x;
    n.y = player.y;
    n.width = cfg.BASE_WIDTH * widMult;
    n.maxLife = cfg.DURATION * durMult;
    n.life = n.maxLife;
    n.isDash = isDash;
    n.chainId = chainSeq;
    n.seq = nodeSeq++;
    n.consumed = false;
    // 预设飞白墨点偏移，零随机闪烁
    const ang = Math.random() * Math.PI * 2;
    const r = n.width * (0.45 + Math.random() * 0.35);
    n.fleckDx = Math.cos(ang) * r;
    n.fleckDy = Math.sin(ang) * r;
    n.fleckR = 1.6 + Math.random() * 2.8;
    nodes.push(n);

    // 若同链已有足够节点，执行自交与闭合圈检测
    if (nodes.length >= 2) {
      const prev = nodes[nodes.length - 2];
      if (prev.chainId === n.chainId && prev.seq + 1 === n.seq && !prev.consumed) {
        checkIntersectionsAndLoops(prev, n, player);
      }
    }
  }

  function checkIntersectionsAndLoops(segA, segB, player) {
    const cfg = C().INK;
    const lastIdx = nodes.length - 1;
    const skip = cfg.SKIP_RECENT_SEGMENTS;

    let loopFoundIdx = -1;
    let loopHit = null;
    let crossHit = null;

    // 1. 逆向遍历更早的活跃线段，优先查找同链闭环或跨链交叉
    for (let i = lastIdx - 2 - skip; i >= 0; i--) {
      const c = nodes[i];
      const d = nodes[i + 1];
      if (c.consumed || d.consumed) continue;
      if (c.chainId !== d.chainId || c.seq + 1 !== d.seq) continue;

      const hit = U.segmentIntersect(segA.x, segA.y, segB.x, segB.y, c.x, c.y, d.x, d.y);
      if (hit) {
        // 确保闭环区间内节点序列连续无断裂
        let contiguous = c.chainId === segB.chainId && (lastIdx - i) >= cfg.MIN_LOOP_NODES;
        if (contiguous) {
          for (let m = i; m < lastIdx; m++) {
            if (nodes[m].chainId !== nodes[m + 1].chainId || nodes[m].seq + 1 !== nodes[m + 1].seq) {
              contiguous = false;
              break;
            }
          }
        }
        if (contiguous) {
          loopFoundIdx = i;
          loopHit = hit;
          break; // 取最近围合出的清晰闭合圈
        } else if (!crossHit) {
          crossHit = hit;
        }
      }
    }

    // 2. 贴近磁吸容差：若玩家绕圈时笔锋非常贴近同链早期节点，也视作闭合（极大提升手机与键鼠画圈手感！）
    if (loopFoundIdx < 0 && loopCooldown <= 0) {
      const snapLimit = lastIdx - cfg.MIN_LOOP_NODES - 1;
      for (let i = lastIdx - 1; i >= 0; i--) {
        if (nodes[i].chainId !== nodes[i + 1].chainId || nodes[i].seq + 1 !== nodes[i + 1].seq) {
          break; // 链条已断开，不再向前追溯
        }
        if (i > snapLimit) continue;
        const c = nodes[i];
        if (c.consumed) continue;
        const snapR = (segB.width + c.width) * 0.48;
        if (U.distSq(segB.x, segB.y, c.x, c.y) <= snapR * snapR) {
          loopFoundIdx = i;
          loopHit = { x: (segB.x + c.x) * 0.5, y: (segB.y + c.y) * 0.5 };
          break;
        }
      }
    }

    // 3. 校验闭合圈面积，决定触发“画地为牢”还是“交叉墨爆”
    if (loopFoundIdx >= 0 && loopHit && loopCooldown <= 0) {
      const poly = [{ x: loopHit.x, y: loopHit.y }];
      for (let k = loopFoundIdx + 1; k < lastIdx; k++) {
        poly.push({ x: nodes[k].x, y: nodes[k].y });
      }
      poly.push({ x: loopHit.x, y: loopHit.y });

      const area = U.polygonArea(poly);
      if (area >= cfg.MIN_LOOP_AREA) {
        triggerLoopSeal(poly, loopFoundIdx, lastIdx, player);
        return;
      } else if (!crossHit) {
        crossHit = loopHit;
      }
    }

    // 4. 墨迹交叉点爆炸
    if (crossHit && intersectCooldown <= 0) {
      if (U.distSq(crossHit.x, crossHit.y, lastIntersectX, lastIntersectY) >= cfg.INTERSECTION_MIN_DIST * cfg.INTERSECTION_MIN_DIST) {
        triggerIntersectionBurst(crossHit.x, crossHit.y, player);
      }
    }
  }

  // 触发交叉点墨滴爆炸
  function triggerIntersectionBurst(ix, iy, player) {
    const cfg = C().INK;
    intersectCooldown = cfg.INTERSECTION_COOLDOWN;
    lastIntersectX = ix;
    lastIntersectY = iy;
    totalIntersections++;

    const rad = cfg.INTERSECTION_RADIUS * (0.85 + 0.15 * player.inkWidthMult);
    const dmg = cfg.INTERSECTION_DAMAGE * player.mightMult * player.inkBurstMult;

    // 伤害范围内敌人
    const candidates = window.EnemySys.grid.queryRadius(ix, iy, rad + 42);
    for (let i = 0; i < candidates.length; i++) {
      const e = candidates[i];
      if (!e.alive) continue;
      if (U.distSq(ix, iy, e.x, e.y) <= (rad + e.radius) * (rad + e.radius)) {
        const dx = e.x - ix;
        const dy = e.y - iy;
        const d = Math.hypot(dx, dy) || 1;
        window.EnemySys.damageEnemy(e, dmg, {
          source: 'ink_cross',
          knockX: (dx / d) * 145,
          knockY: (dy / d) * 145,
          style: 'ink_bonus'
        });
      }
    }

    window.Effects.spawnRing(ix, iy, 8, rad, 0.34, '#00d9e8', 4, 0.18);
    window.Effects.spawnRing(ix, iy, 4, rad * 0.72, 0.28, '#101217', 5, 0.12);
    window.Effects.burstInk(ix, iy, 16, '#00d9e8', 70, 230, 1.05);
    window.Effects.addShake(4.5);
    window.AudioSys.playInkIntersection();
  }

  // 触发招牌机制：【画地为牢】
  function triggerLoopSeal(poly, startIdx, endIdx, player) {
    const cfg = C().INK;
    loopCooldown = cfg.LOOP_COOLDOWN;
    totalLoops++;

    // 计算包围盒与质心
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let sumX = 0, sumY = 0;
    for (let i = 0; i < poly.length - 1; i++) {
      const p = poly[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      sumX += p.x;
      sumY += p.y;
    }
    const vertCount = Math.max(1, poly.length - 1);
    const cx = sumX / vertCount;
    const cy = sumY / vertCount;
    const approxR = Math.max(48, Math.hypot(maxX - minX, maxY - minY) * 0.5);

    // 筛选多边形内部（含紧贴边缘）的所有敌人
    const candidates = window.EnemySys.grid.queryAABB(minX - 48, minY - 48, maxX + 48, maxY + 48);
    const caught = [];
    for (let i = 0; i < candidates.length; i++) {
      const e = candidates[i];
      if (!e.alive) continue;
      let inside = U.pointInPolygon(e.x, e.y, poly);
      if (!inside) {
        // 宽松边缘容差：敌人身体压在墨圈边界上也能被画地为牢捕获
        const marginSq = (e.radius + 14) * (e.radius + 14);
        for (let k = 0; k < poly.length - 1; k++) {
          if (U.pointToSegmentDistSq(e.x, e.y, poly[k].x, poly[k].y, poly[k + 1].x, poly[k + 1].y) <= marginSq) {
            inside = true;
            break;
          }
        }
      }
      if (inside) caught.push(e);
    }

    // 消耗构成本圈的旧墨迹节点并切换新链，防止下一帧重复误触发
    for (let k = startIdx; k <= endIdx; k++) {
      if (nodes[k]) {
        nodes[k].consumed = true;
        nodes[k].life = Math.min(nodes[k].life, 0.28);
      }
    }
    chainSeq++;

    const count = caught.length;
    totalLoopCaught += count;

    // 结算定身 + 高额墨爆伤害
    const extraDmg = Math.min(cfg.LOOP_DAMAGE_EXTRA_CAP, count * cfg.LOOP_DAMAGE_PER_ENEMY);
    const burstDmg = (cfg.LOOP_DAMAGE_BASE + extraDmg) * player.mightMult * player.inkBurstMult;

    for (let i = 0; i < count; i++) {
      const e = caught[i];
      const rootDur = cfg.LOOP_ROOT_DURATION * (e.isBoss ? cfg.LOOP_BOSS_ROOT_MULT : 1);
      e.rootTimer = Math.max(e.rootTimer, rootDur);
      const dx = e.x - cx;
      const dy = e.y - cy;
      const d = Math.hypot(dx, dy) || 1;
      window.EnemySys.damageEnemy(e, burstDmg, {
        source: 'ink_loop',
        knockX: (dx / d) * 95,
        knockY: (dy / d) * 95,
        style: 'loop',
        bypassInkBonus: false
      });
      window.Effects.burstInk(e.x, e.y, 7, '#f7b519', 60, 210, 1.1);
    }

    // 添加结界动画
    activeSeals.push({
      poly,
      cx, cy,
      approxR,
      count,
      life: count > 0 ? 0.72 : 0.45,
      maxLife: count > 0 ? 0.72 : 0.45
    });

    // 沿多边形边缘喷发水墨霓虹粒子
    const step = Math.max(1, Math.floor(poly.length / 18));
    for (let i = 0; i < poly.length - 1; i += step) {
      window.Effects.burstInk(poly[i].x, poly[i].y, count > 0 ? 4 : 2, count > 0 ? '#f7b519' : '#00d9e8', 50, 180, 1.0);
    }

    window.Effects.spawnRing(cx, cy, approxR * 0.25, approxR * 1.35, 0.48, count > 0 ? '#f7b519' : '#00d9e8', count > 0 ? 6 : 3.5, 0.14);
    window.Effects.spawnRing(cx, cy, approxR * 0.1, approxR * 0.95, 0.36, '#ff2b4a', 3, 0);

    if (count > 0) {
      window.Effects.addShake(Math.min(19, 8.5 + count * 0.65));
      window.Effects.addHitstop(C().FEEL.HITSTOP_LOOP);
      window.Effects.addSlowmo(cfg.LOOP_SLOWMO_SCALE, cfg.LOOP_SLOWMO_DURATION);
      window.Effects.addScreenFlash('#f7b519', 0.14);
      window.Effects.addCallout(cx, cy - 18, count >= 8 ? `画地为牢 · 墨囚 ×${count}！` : `画地为牢 ×${count}`, '#f7b519', false);
      window.AudioSys.playInkLoopSeal(count);
    } else {
      // 空圈也给轻量优雅提示，教玩家认识闭环机制
      window.Effects.addShake(3.5);
      window.Effects.addCallout(cx, cy - 10, '成阵！', '#00d9e8', false);
      window.AudioSys.playInkIntersection();
    }
  }

  function update(dt, player) {
    if (loopCooldown > 0) loopCooldown -= dt;
    if (intersectCooldown > 0) intersectCooldown -= dt;

    recordPlayer(player);

    // 衰减并重建墨迹空间网格
    inkGrid.clear();

    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      n.life -= dt;
      if (n.life <= 0) {
        nodePool.release(n);
        nodes.splice(i, 1);
        continue;
      }
      if (!n.consumed) {
        inkGrid.insert(n, n.x, n.y, n.width * 0.55);
      }
    }

    for (let i = pools.length - 1; i >= 0; i--) {
      const p = pools[i];
      p.life -= dt;
      if (p.life <= 0) {
        pools.splice(i, 1);
        continue;
      }
      inkGrid.insert(p, p.x, p.y, p.radius);
    }

    for (let i = activeSeals.length - 1; i >= 0; i--) {
      activeSeals[i].life -= dt;
      if (activeSeals[i].life <= 0) {
        activeSeals.splice(i, 1);
      }
    }
  }

  // O(1) 查询指定点/圆形是否处于玩家墨迹或墨池上
  function isPointOnInk(x, y, extraRadius) {
    const r = extraRadius || 0;
    const hits = inkGrid.queryRadius(x, y, r + 48, queryBuf);
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      const hr = h.radius !== undefined ? h.radius : h.width * 0.55;
      const tot = hr + r;
      if (U.distSq(x, y, h.x, h.y) <= tot * tot) {
        return true;
      }
    }
    return false;
  }

  function render(ctx, camX, camY, viewW, viewH) {
    const pad = 120;
    const minX = camX - viewW * 0.5 - pad;
    const maxX = camX + viewW * 0.5 + pad;
    const minY = camY - viewH * 0.5 - pad;
    const maxY = camY + viewH * 0.5 + pad;

    // 1. 墨滴生成的地面墨池
    for (let i = 0; i < pools.length; i++) {
      const p = pools[i];
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const fade = Math.min(1, p.life / Math.min(0.9, p.maxLife * 0.35));
      ctx.save();
      ctx.globalAlpha = 0.72 * fade;
      ctx.fillStyle = '#12151c';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      // 墨池边缘水墨晕染 + 霓虹微边
      ctx.globalAlpha = 0.45 * fade;
      ctx.strokeStyle = p.isGold ? '#f7b519' : '#00d9e8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 0.88, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2. 玩家移动墨迹（变宽毛笔路径 + 冲刺霓虹青边 + 飞白点缀）
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 第一遍：外层冲刺青色流光与淡墨晕染
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1];
      const b = nodes[i];
      if (a.chainId !== b.chainId || a.seq + 1 !== b.seq) continue;
      if ((a.x < minX && b.x < minX) || (a.x > maxX && b.x > maxX) ||
          (a.y < minY && b.y < minY) || (a.y > maxY && b.y > maxY)) continue;

      const r = Math.min(a.life / a.maxLife, b.life / b.maxLife);
      const alpha = r < 0.35 ? r / 0.35 : 1;
      const w = (a.width + b.width) * 0.5 * (0.45 + 0.55 * alpha);

      if (a.isDash || b.isDash) {
        ctx.globalAlpha = alpha * 0.48;
        ctx.strokeStyle = '#00d9e8';
        ctx.lineWidth = w + 10;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else {
        ctx.globalAlpha = alpha * 0.16;
        ctx.strokeStyle = '#101217';
        ctx.lineWidth = w + 8;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    // 第二遍：主干浓黑笔触与飞白飞点
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1];
      const b = nodes[i];
      if (a.chainId !== b.chainId || a.seq + 1 !== b.seq) continue;
      if ((a.x < minX && b.x < minX) || (a.x > maxX && b.x > maxX) ||
          (a.y < minY && b.y < minY) || (a.y > maxY && b.y > maxY)) continue;

      const r = Math.min(a.life / a.maxLife, b.life / b.maxLife);
      const alpha = r < 0.35 ? r / 0.35 : 1;
      const w = (a.width + b.width) * 0.5 * (0.4 + 0.6 * alpha);

      ctx.globalAlpha = alpha * (b.consumed ? 0.45 : 0.88);
      ctx.strokeStyle = '#101217';
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // 飞白墨点（间隔绘制保持轻量）
      if ((i & 1) === 0 && !b.consumed) {
        ctx.globalAlpha = alpha * 0.62;
        ctx.fillStyle = b.isDash ? '#00d9e8' : '#181b22';
        ctx.beginPath();
        ctx.arc(b.x + b.fleckDx, b.y + b.fleckDy, b.fleckR * alpha, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 3. 画地为牢结界爆发特效
    for (let i = 0; i < activeSeals.length; i++) {
      const s = activeSeals[i];
      const ratio = s.life / s.maxLife;
      const poly = s.poly;
      if (poly.length < 3) continue;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let k = 1; k < poly.length; k++) {
        ctx.lineTo(poly[k].x, poly[k].y);
      }
      ctx.closePath();

      // 结界内部墨染与金红闪耀
      ctx.globalAlpha = ratio * (s.count > 0 ? 0.42 : 0.22);
      ctx.fillStyle = s.count > 0 ? '#101217' : '#00d9e8';
      ctx.fill();

      // 霓虹边框
      ctx.globalAlpha = Math.min(1, ratio * 1.4);
      ctx.lineWidth = 4 + ratio * 6;
      ctx.strokeStyle = s.count > 0 ? '#f7b519' : '#00d9e8';
      ctx.stroke();

      ctx.lineWidth = 2;
      ctx.strokeStyle = s.count > 0 ? '#ff2b4a' : '#ffffff';
      ctx.stroke();

      // 中心水墨篆印圈
      if (s.count > 0) {
        ctx.globalAlpha = ratio * 0.85;
        ctx.strokeStyle = '#f7b519';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(s.cx, s.cy, 22 + (1 - ratio) * 28, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  return {
    reset,
    addPool,
    update,
    isPointOnInk,
    render,
    getStats: () => ({
      loops: totalLoops,
      loopCaught: totalLoopCaught,
      intersections: totalIntersections,
      activeNodes: nodes.length
    })
  };
})();
