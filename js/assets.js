/* ==========================================================================
 * 素材管理模块 (Assets)
 * - 统一管理 /assets 下全部精灵与音效路径、尺寸、锚点、点色风格
 * - 对 Scribble Dungeons 与 Tiny Dungeon 素材进行离屏水墨黑白化 + 点色统一处理
 * - 预生成受击纯白剪影缓存（零运行时 filter 开销，保证 200+ 敌人 60 FPS）
 * - 任何素材缺失或加载失败时自动无缝回退到高质量程序化水墨精灵，绝不报错
 * ========================================================================== */

window.Assets = (function () {
  const P = () => window.CONFIG.PALETTE;

  // 精灵素材清单：统一路径、目标逻辑尺寸、锚点与水墨点色策略
  const SPRITE_MANIFEST = {
    player_body:    { path: 'assets/sprites/player_body.png',    w: 52, h: 52, ax: 0.5, ay: 0.5, pixelArt: false, accent: '#00d9e8', tintMode: 'ink_cyan',   fallback: 'player' },
    player_brush:   { path: 'assets/sprites/player_brush.png',   w: 44, h: 44, ax: 0.5, ay: 0.7, pixelArt: false, accent: '#00d9e8', tintMode: 'ink_dark',   fallback: 'brush' },
    player_wizard:  { path: 'assets/sprites/player_wizard.png',  w: 48, h: 48, ax: 0.5, ay: 0.5, pixelArt: true,  accent: '#00d9e8', tintMode: 'ink_cyan',   fallback: 'player' },
    proj_ink_line:  { path: 'assets/sprites/proj_ink_line.png',  w: 40, h: 40, ax: 0.5, ay: 0.5, pixelArt: false, accent: '#00d9e8', tintMode: 'ink_dark',   fallback: 'arrow' },
    enemy_bow:      { path: 'assets/sprites/enemy_bow.png',      w: 36, h: 36, ax: 0.5, ay: 0.5, pixelArt: false, accent: '#ff2b4a', tintMode: 'ink_red',    fallback: 'bow' },
    elite_shield:   { path: 'assets/sprites/elite_shield.png',   w: 42, h: 42, ax: 0.5, ay: 0.5, pixelArt: false, accent: '#00d9e8', tintMode: 'ink_cyan',   fallback: 'shield' },
    boss_mid_axe:   { path: 'assets/sprites/boss_mid_axe.png',   w: 64, h: 64, ax: 0.5, ay: 0.6, pixelArt: false, accent: '#ff2b4a', tintMode: 'ink_red',    fallback: 'axe' },
    boss_dragon:    { path: 'assets/sprites/boss_dragon.png',    w: 120,h: 120,ax: 0.5, ay: 0.5, pixelArt: false, accent: '#ff2b4a', tintMode: 'ink_red',    fallback: 'dragon' },
    chest:          { path: 'assets/sprites/chest.png',          w: 46, h: 46, ax: 0.5, ay: 0.5, pixelArt: false, accent: '#f7b519', tintMode: 'ink_gold',   fallback: 'chest' },

    // 地面与环境装饰（低对比度淡墨）
    ground_tile:    { path: 'assets/sprites/ground_tile.png',    w: 128,h: 128,ax: 0.0, ay: 0.0, pixelArt: false, accent: null,      tintMode: 'paper_tile', fallback: 'ground' },
    decor_cracked:  { path: 'assets/sprites/decor_cracked.png',  w: 76, h: 76, ax: 0.5, ay: 0.5, pixelArt: false, accent: null,      tintMode: 'decor_soft', fallback: 'decor' },
    decor_glyph:    { path: 'assets/sprites/decor_glyph.png',    w: 72, h: 72, ax: 0.5, ay: 0.5, pixelArt: false, accent: '#00d9e8', tintMode: 'decor_soft', fallback: 'decor' },
    decor_puddle:   { path: 'assets/sprites/decor_puddle.png',   w: 74, h: 74, ax: 0.5, ay: 0.5, pixelArt: false, accent: null,      tintMode: 'decor_soft', fallback: 'decor' },
    decor_plants:   { path: 'assets/sprites/decor_plants.png',   w: 58, h: 58, ax: 0.5, ay: 0.5, pixelArt: false, accent: null,      tintMode: 'decor_soft', fallback: 'decor' },
    decor_tree:     { path: 'assets/sprites/decor_tree.png',     w: 84, h: 84, ax: 0.5, ay: 0.5, pixelArt: false, accent: null,      tintMode: 'decor_soft', fallback: 'decor' },
    decor_stele:    { path: 'assets/sprites/decor_stele.png',    w: 66, h: 66, ax: 0.5, ay: 0.5, pixelArt: false, accent: null,      tintMode: 'decor_soft', fallback: 'decor' },
    decor_ruin:     { path: 'assets/sprites/decor_ruin.png',     w: 68, h: 68, ax: 0.5, ay: 0.5, pixelArt: false, accent: '#ff2b4a', tintMode: 'decor_soft', fallback: 'decor' },

    // 怪物精灵（Tiny Dungeon 16x16 → 统一高清黑白水墨化 + 墨边描边 + 霓虹点色）
    enemy_chaser:    { path: 'assets/sprites/enemy_chaser.png',    w: 44, h: 44, ax: 0.5, ay: 0.5, pixelArt: true, accent: '#101217', tintMode: 'enemy_mono', fallback: 'chaser' },
    enemy_charger:   { path: 'assets/sprites/enemy_charger.png',   w: 44, h: 44, ax: 0.5, ay: 0.5, pixelArt: true, accent: '#ff2b4a', tintMode: 'enemy_red',  fallback: 'charger' },
    enemy_ranged:    { path: 'assets/sprites/enemy_ranged.png',    w: 48, h: 48, ax: 0.5, ay: 0.5, pixelArt: true, accent: '#ff2b4a', tintMode: 'enemy_red',  fallback: 'ranged' },
    enemy_splitter:  { path: 'assets/sprites/enemy_splitter.png',  w: 56, h: 56, ax: 0.5, ay: 0.5, pixelArt: true, accent: '#00d9e8', tintMode: 'enemy_cyan', fallback: 'splitter' },
    enemy_splitling: { path: 'assets/sprites/enemy_splitling.png', w: 34, h: 34, ax: 0.5, ay: 0.5, pixelArt: true, accent: '#00d9e8', tintMode: 'enemy_cyan', fallback: 'splitling' },
    enemy_elite:     { path: 'assets/sprites/enemy_elite.png',     w: 68, h: 68, ax: 0.5, ay: 0.5, pixelArt: true, accent: '#f7b519', tintMode: 'enemy_gold', fallback: 'elite' },
    boss_mid:        { path: 'assets/sprites/boss_mid.png',        w: 96, h: 96, ax: 0.5, ay: 0.5, pixelArt: true, accent: '#ff2b4a', tintMode: 'enemy_red',  fallback: 'boss_mid' }
  };

  // 音效素材清单（Kenney 50 RPG Sound Effects，缺失或解码失败时 AudioSys 自动合成回退）
  const SFX_MANIFEST = {
    slice1:    'assets/sfx/knifeSlice.ogg',
    slice2:    'assets/sfx/knifeSlice2.ogg',
    dash1:     'assets/sfx/drawKnife1.ogg',
    dash2:     'assets/sfx/drawKnife2.ogg',
    hit:       'assets/sfx/chop.ogg',
    whoosh1:   'assets/sfx/cloth1.ogg',
    whoosh2:   'assets/sfx/cloth2.ogg',
    xp1:       'assets/sfx/handleCoins.ogg',
    xp2:       'assets/sfx/handleCoins2.ogg',
    uiClick:   'assets/sfx/metalClick.ogg',
    shieldHit: 'assets/sfx/metalLatch.ogg',
    chest:     'assets/sfx/metalPot1.ogg',
    shieldBrk: 'assets/sfx/metalPot2.ogg',
    impact1:   'assets/sfx/doorClose_1.ogg',
    impact2:   'assets/sfx/doorClose_2.ogg',
    levelUp:   'assets/sfx/bookOpen.ogg',
    cardPick:  'assets/sfx/bookFlip1.ogg',
    pause:     'assets/sfx/bookClose.ogg'
  };

  const sprites = {};       // key -> HTMLCanvasElement (已做水墨统一处理)
  const whiteSprites = {};  // key -> HTMLCanvasElement (纯白受击闪白剪影)
  const meta = {};          // key -> manifest entry
  const loadStatus = { loaded: 0, fallback: 0, total: Object.keys(SPRITE_MANIFEST).length };

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ];
  }

  // 创建纯白剪影（用于敌人受击闪白，0 性能损耗）
  function buildWhiteSilhouette(srcCanvas) {
    const c = document.createElement('canvas');
    c.width = srcCanvas.width;
    c.height = srcCanvas.height;
    const g = c.getContext('2d');
    g.drawImage(srcCanvas, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    return c;
  }

  // 将加载的 CC0 图片统一转换为《墨渊》水墨黑白 + 霓虹点色风格
  function processImageToInk(img, def) {
    const pad = def.tintMode === 'paper_tile' ? 0 : (def.pixelArt ? 6 : 2);
    const c = document.createElement('canvas');
    c.width = def.w + pad * 2;
    c.height = def.h + pad * 2;
    const g = c.getContext('2d');

    if (def.pixelArt) {
      g.imageSmoothingEnabled = false;
    }

    // 先绘制原始图片
    g.drawImage(img, pad, pad, def.w, def.h);

    let imgData;
    try {
      imgData = g.getImageData(0, 0, c.width, c.height);
    } catch (e) {
      // 若在 file:// 协议下遭遇 tainted canvas，直接返回未读像素的干净画布
      return c;
    }

    const d = imgData.data;
    const accentRgb = def.accent ? hexToRgb(def.accent) : null;
    const mode = def.tintMode;

    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a < 16) {
        d[i + 3] = 0;
        continue;
      }
      const r = d[i], gr = d[i + 1], b = d[i + 2];
      const lum = (0.299 * r + 0.587 * gr + 0.114 * b) / 255;
      const maxC = Math.max(r, gr, b);
      const minC = Math.min(r, gr, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

      if (mode === 'paper_tile') {
        // 宣纸平铺底纹：极低对比度，保留细微手绘笔触质感
        const v = 208 + (lum - 0.5) * 20;
        d[i] = Math.min(255, Math.max(0, v + 8));
        d[i + 1] = Math.min(255, Math.max(0, v + 3));
        d[i + 2] = Math.min(255, Math.max(0, v - 8));
        d[i + 3] = Math.round(a * 0.28);
      } else if (mode === 'decor_soft') {
        // 地面散落装饰：淡墨线稿，绝不干扰战斗前景视线
        if (lum < 0.38) {
          d[i] = 35; d[i + 1] = 38; d[i + 2] = 46;
          d[i + 3] = Math.round(a * 0.34);
        } else {
          d[i] = 195; d[i + 1] = 189; d[i + 2] = 176;
          d[i + 3] = Math.round(a * 0.22);
        }
      } else if (mode === 'ink_gold' || mode === 'ink_cyan' || mode === 'ink_red') {
        // Scribble Dungeons 前景物体：保留黑墨线，亮部转宣白，有色区映射为对应霓虹点色
        if (lum < 0.32) {
          d[i] = 16; d[i + 1] = 18; d[i + 2] = 24;
        } else if (sat > 0.26 && accentRgb) {
          d[i] = Math.round(accentRgb[0] * 0.88 + 25);
          d[i + 1] = Math.round(accentRgb[1] * 0.88 + 25);
          d[i + 2] = Math.round(accentRgb[2] * 0.88 + 25);
        } else {
          const p = 228 + lum * 22;
          d[i] = p; d[i + 1] = p - 4; d[i + 2] = p - 12;
        }
      } else if (mode === 'ink_dark') {
        if (lum < 0.5) {
          d[i] = 14; d[i + 1] = 16; d[i + 2] = 22;
        } else {
          d[i] = 240; d[i + 1] = 236; d[i + 2] = 226;
        }
      } else {
        // Tiny Dungeon 敌人：高对比度深墨轮廓 + 灰白纸感躯体 + 饱和区域映射为霓虹点色
        if (lum < 0.26) {
          d[i] = 14; d[i + 1] = 16; d[i + 2] = 22;
        } else if (sat > 0.38 && lum > 0.32 && accentRgb && mode !== 'enemy_mono') {
          d[i] = accentRgb[0];
          d[i + 1] = accentRgb[1];
          d[i + 2] = accentRgb[2];
        } else if (lum < 0.55) {
          d[i] = 52; d[i + 1] = 56; d[i + 2] = 66;
        } else {
          d[i] = 244; d[i + 1] = 240; d[i + 2] = 230;
        }
      }
    }

    g.putImageData(imgData, 0, 0);

    // 给像素风敌人加一层手绘感粗墨描边，与 Scribble Dungeons 浑然一体
    if (def.pixelArt) {
      const outlined = document.createElement('canvas');
      outlined.width = c.width;
      outlined.height = c.height;
      const og = outlined.getContext('2d');
      // 生成黑色描边模板
      const sil = document.createElement('canvas');
      sil.width = c.width;
      sil.height = c.height;
      const sg = sil.getContext('2d');
      sg.drawImage(c, 0, 0);
      sg.globalCompositeOperation = 'source-in';
      sg.fillStyle = '#101217';
      sg.fillRect(0, 0, sil.width, sil.height);

      const offsets = [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, -1], [-1, 1], [1, 1]];
      for (let k = 0; k < offsets.length; k++) {
        og.drawImage(sil, offsets[k][0], offsets[k][1]);
      }
      og.drawImage(c, 0, 0);
      return outlined;
    }

    return c;
  }

  // 高质量程序化水墨占位回退精灵（当对应素材文件缺失时无缝启用）
  function buildProceduralFallback(def) {
    const c = document.createElement('canvas');
    c.width = def.w + 8;
    c.height = def.h + 8;
    const g = c.getContext('2d');
    const cx = c.width / 2;
    const cy = c.height / 2;
    const r = Math.min(def.w, def.h) * 0.38;
    const pal = P();

    g.lineCap = 'round';
    g.lineJoin = 'round';

    switch (def.fallback) {
      case 'player':
        g.fillStyle = pal.PAPER_WHITE;
        g.strokeStyle = pal.INK_PURE;
        g.lineWidth = 3.5;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        // 青色额印与笔尖
        g.fillStyle = pal.NEON_CYAN;
        g.beginPath();
        g.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = pal.INK_PURE;
        g.lineWidth = 2;
        g.stroke();
        break;

      case 'brush':
        g.strokeStyle = pal.INK_PURE;
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(cx, cy + r);
        g.lineTo(cx, cy - r * 0.4);
        g.stroke();
        g.fillStyle = pal.NEON_CYAN;
        g.beginPath();
        g.moveTo(cx, cy - r * 1.15);
        g.quadraticCurveTo(cx + 7, cy - r * 0.35, cx, cy - r * 0.2);
        g.quadraticCurveTo(cx - 7, cy - r * 0.35, cx, cy - r * 1.15);
        g.fill();
        g.stroke();
        break;

      case 'chaser':
        g.fillStyle = pal.PAPER_WHITE;
        g.strokeStyle = pal.INK_PURE;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(cx, cy - 2, r * 0.85, Math.PI, 0);
        g.lineTo(cx + r * 0.85, cy + r * 0.8);
        g.lineTo(cx + r * 0.3, cy + r * 0.45);
        g.lineTo(cx, cy + r * 0.85);
        g.lineTo(cx - r * 0.3, cy + r * 0.45);
        g.lineTo(cx - r * 0.85, cy + r * 0.8);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillStyle = pal.INK_PURE;
        g.fillRect(cx - 6, cy - 5, 4, 5);
        g.fillRect(cx + 2, cy - 5, 4, 5);
        break;

      case 'charger':
        g.fillStyle = pal.INK_DARK;
        g.strokeStyle = pal.INK_PURE;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(cx, cy - r);
        g.lineTo(cx + r, cy + r * 0.6);
        g.lineTo(cx, cy + r * 0.25);
        g.lineTo(cx - r, cy + r * 0.6);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillStyle = pal.NEON_RED;
        g.beginPath();
        g.arc(cx, cy - 2, 4, 0, Math.PI * 2);
        g.fill();
        break;

      case 'ranged':
        g.fillStyle = pal.PAPER_WHITE;
        g.strokeStyle = pal.INK_PURE;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(cx, cy - r);
        g.lineTo(cx + r * 0.9, cy);
        g.lineTo(cx, cy + r);
        g.lineTo(cx - r * 0.9, cy);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillStyle = pal.NEON_RED;
        g.beginPath();
        g.arc(cx, cy, r * 0.38, 0, Math.PI * 2);
        g.fill();
        break;

      case 'splitter':
      case 'splitling':
        g.fillStyle = pal.INK_DARK;
        g.strokeStyle = pal.INK_PURE;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.strokeStyle = pal.NEON_CYAN;
        g.lineWidth = 2.5;
        g.beginPath();
        g.arc(cx - r * 0.28, cy, r * 0.32, 0, Math.PI * 2);
        g.arc(cx + r * 0.28, cy, r * 0.32, 0, Math.PI * 2);
        g.stroke();
        break;

      case 'elite':
      case 'boss_mid':
        g.fillStyle = pal.PAPER_WHITE;
        g.strokeStyle = pal.INK_PURE;
        g.lineWidth = 4;
        g.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
          const px = cx + Math.cos(ang) * r * 1.05;
          const py = cy + Math.sin(ang) * r * 1.05;
          if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.closePath();
        g.fill();
        g.stroke();
        g.fillStyle = def.accent || pal.NEON_GOLD;
        g.beginPath();
        g.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        break;

      case 'dragon':
        g.fillStyle = pal.INK_PURE;
        g.strokeStyle = pal.NEON_RED;
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(cx, cy - r * 1.1);
        g.lineTo(cx + r * 1.1, cy - r * 0.1);
        g.lineTo(cx + r * 0.55, cy + r);
        g.lineTo(cx, cy + r * 0.65);
        g.lineTo(cx - r * 0.55, cy + r);
        g.lineTo(cx - r * 1.1, cy - r * 0.1);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillStyle = pal.NEON_RED;
        g.beginPath();
        g.arc(cx - 14, cy - 8, 6, 0, Math.PI * 2);
        g.arc(cx + 14, cy - 8, 6, 0, Math.PI * 2);
        g.fill();
        break;

      case 'chest':
        g.fillStyle = pal.NEON_GOLD;
        g.strokeStyle = pal.INK_PURE;
        g.lineWidth = 3;
        g.fillRect(cx - r, cy - r * 0.72, r * 2, r * 1.44);
        g.strokeRect(cx - r, cy - r * 0.72, r * 2, r * 1.44);
        g.fillStyle = pal.INK_PURE;
        g.fillRect(cx - 4, cy - 3, 8, 9);
        break;

      case 'ground':
        g.strokeStyle = 'rgba(20,22,28,0.08)';
        g.lineWidth = 1.5;
        g.strokeRect(2, 2, c.width - 4, c.height - 4);
        break;

      default:
        g.strokeStyle = 'rgba(20,22,28,0.22)';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(cx, cy, r * 0.6, 0, Math.PI * 2);
        g.stroke();
        break;
    }

    return c;
  }

  function loadSingleSprite(key, def) {
    return new Promise((resolve) => {
      meta[key] = def;
      const img = new Image();
      img.onload = () => {
        try {
          sprites[key] = processImageToInk(img, def);
          whiteSprites[key] = buildWhiteSilhouette(sprites[key]);
          loadStatus.loaded++;
        } catch (err) {
          sprites[key] = buildProceduralFallback(def);
          whiteSprites[key] = buildWhiteSilhouette(sprites[key]);
          loadStatus.fallback++;
        }
        resolve();
      };
      img.onerror = () => {
        sprites[key] = buildProceduralFallback(def);
        whiteSprites[key] = buildWhiteSilhouette(sprites[key]);
        loadStatus.fallback++;
        resolve();
      };
      img.src = def.path;
    });
  }

  // 立即初始化回退精灵，确保即使在异步加载完成前也不会出现 null 引用
  function initFallbacksSync() {
    for (const key in SPRITE_MANIFEST) {
      const def = SPRITE_MANIFEST[key];
      meta[key] = def;
      if (!sprites[key]) {
        sprites[key] = buildProceduralFallback(def);
        whiteSprites[key] = buildWhiteSilhouette(sprites[key]);
      }
    }
  }

  function loadAll() {
    initFallbacksSync();
    const promises = [];
    for (const key in SPRITE_MANIFEST) {
      promises.push(loadSingleSprite(key, SPRITE_MANIFEST[key]));
    }
    return Promise.all(promises);
  }

  function drawSprite(ctx, key, x, y, scale, rotation, flipX, useWhite) {
    const spr = useWhite ? whiteSprites[key] : sprites[key];
    if (!spr) return;
    const def = meta[key];
    const s = scale || 1;
    const ax = def ? def.ax : 0.5;
    const ay = def ? def.ay : 0.5;
    const dw = spr.width * s;
    const dh = spr.height * s;

    ctx.save();
    ctx.translate(x, y);
    if (rotation) ctx.rotate(rotation);
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(spr, -dw * ax, -dh * ay, dw, dh);
    ctx.restore();
  }

  return {
    SPRITE_MANIFEST,
    SFX_MANIFEST,
    sprites,
    whiteSprites,
    meta,
    loadStatus,
    loadAll,
    drawSprite
  };
})();
