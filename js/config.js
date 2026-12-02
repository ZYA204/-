/* ==========================================================================
 * 《墨渊》(Ink Abyss) 全局集中配置 (CONFIG)
 * 所有游戏数值（角色、墨迹、武器、进化、被动、敌人、波次、局外成长、手感）
 * 均集中在此文件，方便直接调参。
 * ========================================================================== */

window.CONFIG = {
  GAME: {
    TITLE: '墨渊',
    SUBTITLE: 'INK ABYSS',
    DURATION_SECONDS: 600,      // 局内总时长：10 分钟（出终极 Boss）
    MID_BOSS_TIME: 300,         // 第 5 分钟出中 Boss
    FINAL_BOSS_TIME: 600,       // 第 10 分钟出终极 Boss
    ELITE_INTERVAL: 120,        // 每 2 分钟刷出 1 只带护盾精英怪
    FIXED_DT: 1 / 60,           // 固定物理时间步长 60Hz
    MAX_FRAME_DT: 0.1,          // 单帧最大时间片，防止切后台瞬移
    MAX_DPR: 2,                 // 限制最大 DPR，防止高分屏掉帧
    MAX_RENDER_PIXELS: 2600000, // 最大画布像素预算 (~1600x1600)
    MAX_ENEMIES: 280,           // 同屏敌人数上限（支持 200+ 流畅战斗）
    SPATIAL_CELL_SIZE: 96,      // 空间哈希网格尺寸 (px)
    MAX_WEAPON_SLOTS: 4,        // 武器栏上限
    MAX_PASSIVE_SLOTS: 4,       // 被动栏上限
    WEAPON_MAX_LEVEL: 5,        // 武器最高普通等级
    PASSIVE_MAX_LEVEL: 5,       // 被动最高等级
    SAVE_KEY: 'ink_abyss_save_v1'
  },

  PALETTE: {
    PAPER_BG: '#dcd6c8',        // 宣纸主底色
    PAPER_ALT: '#d3ccbc',       // 宣纸暗纹
    PAPER_WHITE: '#f6f2e8',     // 高光宣白
    INK_PURE: '#101217',        // 浓墨纯黑
    INK_DARK: '#1c1f28',        // 深墨灰
    INK_MID: '#464a56',         // 中墨灰
    INK_LIGHT: '#8a867c',       // 淡墨灰
    NEON_RED: '#ff2b4a',        // 霓虹朱红（危险/预警/暴击/Boss）
    NEON_RED_DARK: '#9e1026',
    NEON_CYAN: '#00d9e8',       // 霓虹青（冲刺/墨染易伤/灵鹤/经验）
    NEON_CYAN_DARK: '#006d7a',
    NEON_GOLD: '#f7b519',       // 霓虹金（进化/宝箱/结界引爆）
    NEON_GOLD_DARK: '#9c6600'
  },

  PLAYER: {
    BASE_HP: 100,
    BASE_SPEED: 210,            // 移动速度 (px/s)
    RADIUS: 15,                 // 受击碰撞半径
    PICKUP_RADIUS: 82,          // 经验墨珠基础吸附半径
    INVULN_DURATION: 0.55,      // 受伤后无敌时间 (s)
    HP_REGEN_BASE: 0.25,        // 基础生命回复 (/s)
    DASH_SPEED: 575,            // 冲刺速度 (px/s)
    DASH_DURATION: 0.22,        // 冲刺持续时间 (s)
    DASH_COOLDOWN: 2.35,        // 冲刺冷却 (s)
    DASH_INVULN: true,          // 冲刺期间是否无敌
    REVIVE_HP_RATIO: 0.65,      // 复活回复最大生命比例
    REVIVE_INVULN: 2.6,         // 复活后无敌时间 (s)
    REVIVE_KNOCKBACK_RADIUS: 340
  },

  // 招牌机制：墨迹 & 画地为牢
  INK: {
    DURATION: 4.2,              // 普通墨迹持续时间 (s)
    BASE_WIDTH: 24,             // 普通墨迹笔触宽度 (px)
    SAMPLE_DIST: 15,            // 墨迹采样间距 (px)
    DASH_WIDTH_MULT: 1.75,      // 冲刺期间墨迹宽度倍率
    DASH_DURATION_MULT: 1.65,   // 冲刺期间墨迹时长倍率
    DOT_DPS: 16,                // 敌人站在墨迹上每秒持续伤害
    DOT_TICK: 0.28,             // 墨迹 DoT 结算周期 (s)
    SLOW_FACTOR: 0.38,          // 墨迹减速比例 (0.38 = 减速 38%)
    WEAPON_DAMAGE_BONUS: 0.35,  // 武器命中站在墨迹上的敌人增伤 (+35%)
    MIN_LOOP_NODES: 5,          // 闭合圈最少顶点数
    SKIP_RECENT_SEGMENTS: 4,    // 自交检测跳过最近的线段数，避免误判
    MIN_LOOP_AREA: 3600,        // 触发“画地为牢”最小面积 (px²)
    LOOP_COOLDOWN: 0.32,        // 闭合圈触发防抖冷却 (s)
    LOOP_DAMAGE_BASE: 72,       // “画地为牢”基础墨爆伤害
    LOOP_DAMAGE_PER_ENEMY: 3.5, // 每多围住 1 只敌人附加伤害（最高 +70）
    LOOP_DAMAGE_EXTRA_CAP: 70,
    LOOP_ROOT_DURATION: 1.9,    // “画地为牢”定身时长 (s)
    LOOP_BOSS_ROOT_MULT: 0.4,   // Boss 吃定身时长系数
    LOOP_SLOWMO_SCALE: 0.28,    // 画地为牢瞬间慢动作倍率
    LOOP_SLOWMO_DURATION: 0.14, // 慢动作真实持续时间 (s)
    INTERSECTION_RADIUS: 58,    // 墨迹交叉点墨滴爆炸半径
    INTERSECTION_DAMAGE: 36,    // 交叉点墨滴爆炸伤害
    INTERSECTION_COOLDOWN: 0.22,// 交叉爆墨防抖间隔 (s)
    INTERSECTION_MIN_DIST: 34,  // 与上次交叉点最小间距 (px)
    MAX_NODES: 420,             // 轨迹节点池容量
    MAX_POOLS: 48,              // 墨滴生成的地面墨池最大数量
    POOL_DOT_DPS: 15            // 墨池每秒持续伤害
  },

  XP: {
    BASE_REQUIRED: 12,
    GROWTH_MULT: 1.22,
    LINEAR_ADD: 8,
    MAGNET_SPEED: 590,
    POP_OUT_SPEED: 130,         // 吸附初期反向微弹速度（增加手感）
    POP_OUT_TIME: 0.11,
    MAX_GEMS: 320,              // 同屏经验墨珠上限（超出自动合并，不丢经验）
    GEM_TIERS: {
      small:  { value: 3,  radius: 5.5, color: '#1b1f29', accent: '#00d9e8' },
      medium: { value: 10, radius: 7.2, color: '#101217', accent: '#00f0ff' },
      large:  { value: 28, radius: 9.2, color: '#101217', accent: '#f7b519' },
      elite:  { value: 70, radius: 11.5,color: '#101217', accent: '#ff2b4a' }
    }
  },

  // 4 种武器（各 5 级）+ 2 种进化形态
  WEAPONS: {
    ink_line: {
      id: 'ink_line',
      name: '墨线',
      shortName: '墨线',
      icon: '✒',
      accent: '#00d9e8',
      desc: '向最近敌人射出凌厉穿透墨线',
      evolvePassive: 'cooldown',
      evolveId: 'ink_rain',
      levels: [
        { damage: 22, cooldown: 0.92, count: 1, pierce: 2, speed: 690, width: 6,  range: 560, desc: '发射 1 道穿透墨线，击穿沿途敌人' },
        { damage: 28, cooldown: 0.85, count: 2, pierce: 3, speed: 720, width: 7,  range: 590, desc: '伤害提升，同时发射 2 道墨线，穿透 +1' },
        { damage: 35, cooldown: 0.78, count: 2, pierce: 4, speed: 760, width: 8,  range: 620, desc: '冷却缩短，墨线加粗，穿透提升至 4' },
        { damage: 43, cooldown: 0.72, count: 3, pierce: 5, speed: 800, width: 9,  range: 650, desc: '扇形齐发 3 道墨线，穿透提升至 5' },
        { damage: 54, cooldown: 0.64, count: 4, pierce: 7, speed: 850, width: 10, range: 700, desc: '满级：齐发 4 道浓墨锋线，极速穿透清阵' }
      ],
      evolved: {
        id: 'ink_rain',
        name: '墨雨',
        icon: '🌧',
        accent: '#f7b519',
        desc: '【超武进化】墨线连发 + 全屏倾盆穿透墨雨，落点迸溅墨芒！',
        damage: 64,
        cooldown: 0.42,
        count: 5,
        pierce: 10,
        speed: 920,
        width: 11,
        range: 760,
        rainCooldown: 0.55,
        rainCount: 9,
        rainDamage: 56,
        rainRadius: 34
      }
    },

    ink_drop: {
      id: 'ink_drop',
      name: '墨滴',
      shortName: '墨滴',
      icon: '💧',
      accent: '#ff2b4a',
      desc: '抛投爆炸墨滴，落地留下联动墨池',
      evolvePassive: null,
      evolveId: null,
      levels: [
        { damage: 28, cooldown: 1.55, count: 1, radius: 56, poolRadius: 50, poolDuration: 3.4, throwRange: 300, desc: '抛出 1 颗爆裂墨滴，落地生成墨池' },
        { damage: 36, cooldown: 1.42, count: 1, radius: 68, poolRadius: 60, poolDuration: 4.0, throwRange: 330, desc: '爆炸与墨池范围扩大，持续时间延长' },
        { damage: 44, cooldown: 1.32, count: 2, radius: 74, poolRadius: 65, poolDuration: 4.4, throwRange: 350, desc: '同时抛出 2 颗墨滴，大面积铺墨联动' },
        { damage: 55, cooldown: 1.20, count: 2, radius: 86, poolRadius: 74, poolDuration: 5.0, throwRange: 380, desc: '爆炸威力与墨池面积显著增强' },
        { damage: 70, cooldown: 1.05, count: 3, radius: 96, poolRadius: 84, poolDuration: 5.8, throwRange: 410, desc: '满级：齐抛 3 颗巨墨，覆盖全场减速增伤' }
      ]
    },

    ink_crane: {
      id: 'ink_crane',
      name: '墨鹤',
      shortName: '墨鹤',
      icon: '🕊',
      accent: '#00d9e8',
      desc: '召唤环绕执笔人并追踪敌人的灵墨飞鹤',
      evolvePassive: 'ink_duration',
      evolveId: 'crane_swarm',
      levels: [
        { damage: 20, cooldown: 1.85, count: 1, speed: 370, hits: 3, turnRate: 7.5, life: 4.5, desc: '召唤 1 只追踪墨鹤，连续贯穿敌人' },
        { damage: 26, cooldown: 1.65, count: 2, speed: 400, hits: 4, turnRate: 8.2, life: 4.8, desc: '墨鹤数量增至 2 只，速度与穿刺提升' },
        { damage: 33, cooldown: 1.48, count: 2, speed: 435, hits: 5, turnRate: 9.0, life: 5.2, desc: '伤害与追踪灵敏度大幅提高' },
        { damage: 42, cooldown: 1.32, count: 3, speed: 465, hits: 6, turnRate: 9.8, life: 5.6, desc: '同时唤出 3 只墨鹤巡猎周围怪群' },
        { damage: 52, cooldown: 1.15, count: 4, speed: 500, hits: 8, turnRate: 11.0, life: 6.2, desc: '满级：4 只疾影墨鹤往复穿刺，清怪如风' }
      ],
      evolved: {
        id: 'crane_swarm',
        name: '鹤群',
        icon: '✨',
        accent: '#f7b519',
        desc: '【超武进化】永续 8 只鎏金墨鹤编队猎杀，贯穿敌身即引爆墨斑并铺墨！',
        damage: 54,
        count: 8,
        speed: 550,
        turnRate: 12.5,
        hitCooldown: 0.36,
        splashRadius: 46,
        splashDamage: 28,
        poolRadius: 34,
        poolDuration: 2.6
      }
    },

    ink_ring: {
      id: 'ink_ring',
      name: '墨环',
      shortName: '墨环',
      icon: '◎',
      accent: '#f7b519',
      desc: '围绕自身旋转的护体墨环，掠过墨迹时充能增伤',
      evolvePassive: null,
      evolveId: null,
      levels: [
        { damage: 17, count: 2, orbitRadius: 72,  orbRadius: 15, rotSpeed: 2.8, hitCd: 0.36, knockback: 120, desc: '召唤 2 枚旋转墨环，击退近身敌人' },
        { damage: 23, count: 3, orbitRadius: 80,  orbRadius: 16, rotSpeed: 3.2, hitCd: 0.32, knockback: 140, desc: '墨环增至 3 枚，转速与护体范围提高' },
        { damage: 30, count: 3, orbitRadius: 90,  orbRadius: 18, rotSpeed: 3.6, hitCd: 0.28, knockback: 165, desc: '墨环扩大，接触伤害与击退显著提升' },
        { damage: 38, count: 4, orbitRadius: 98,  orbRadius: 19, rotSpeed: 4.0, hitCd: 0.25, knockback: 185, desc: '墨环增至 4 枚，掠过墨迹充能增伤 +45%' },
        { damage: 48, count: 5, orbitRadius: 108, orbRadius: 21, rotSpeed: 4.5, hitCd: 0.21, knockback: 210, desc: '满级：5 枚太极墨环高速绞杀，近身禁区' }
      ],
      inkChargeBonus: 0.45      // 墨环经过墨迹时的充能增伤倍率
    }
  },

  // 6 种被动（最多装备 4 个，每个最高 5 级）
  PASSIVES: {
    might: {
      id: 'might',
      name: '浓墨',
      statLabel: '攻击力',
      icon: '⚔',
      accent: '#ff2b4a',
      perLevel: 0.16,
      descFn: (lv) => `全局伤害 +${Math.round(lv * 16)}%`
    },
    cooldown: {
      id: 'cooldown',
      name: '疾笔',
      statLabel: '冷却缩减',
      icon: '⚡',
      accent: '#00d9e8',
      perLevel: 0.10,
      evolveHint: '可与满级【墨线】进化为【墨雨】',
      descFn: (lv) => `武器与冲刺冷却 -${Math.round(lv * 10)}%`
    },
    speed: {
      id: 'speed',
      name: '轻毫',
      statLabel: '移动速度',
      icon: '💨',
      accent: '#00d9e8',
      perLevel: 0.10,
      descFn: (lv) => `移动速度 +${Math.round(lv * 10)}%，画圈更迅捷`
    },
    ink_duration: {
      id: 'ink_duration',
      name: '滞墨',
      statLabel: '墨迹强化',
      icon: '🖌',
      accent: '#f7b519',
      durationPerLevel: 0.25,
      widthPerLevel: 0.12,
      burstPerLevel: 0.16,
      evolveHint: '可与满级【墨鹤】进化为【鹤群】',
      descFn: (lv) => `墨迹持续 +${Math.round(lv * 25)}%、宽度 +${Math.round(lv * 12)}%、墨爆 +${Math.round(lv * 16)}%`
    },
    pickup: {
      id: 'pickup',
      name: '聚渊',
      statLabel: '吸取范围',
      icon: '🧲',
      accent: '#00d9e8',
      perLevel: 0.32,
      descFn: (lv) => `经验墨珠吸取范围 +${Math.round(lv * 32)}%`
    },
    max_hp: {
      id: 'max_hp',
      name: '厚纸',
      statLabel: '最大生命',
      icon: '♥',
      accent: '#ff2b4a',
      hpPerLevel: 0.22,
      regenPerLevel: 0.45,
      descFn: (lv) => `最大生命 +${Math.round(lv * 22)}%，每秒回血 +${(lv * 0.45).toFixed(1)}`
    }
  },

  // 5 种普通/精英敌人 + 2 个 Boss
  ENEMIES: {
    chaser: {
      id: 'chaser',
      name: '墨卒',
      hp: 26,
      speed: 86,
      damage: 9,
      radius: 14,
      xpTier: 'small',
      knockbackResist: 0,
      score: 1
    },
    charger: {
      id: 'charger',
      name: '墨影',
      hp: 32,
      speed: 108,
      chargeSpeed: 315,
      chargeTriggerDist: 215,
      chargeWindup: 0.55,
      chargeDuration: 0.42,
      chargeCooldown: 2.6,
      damage: 13,
      radius: 13,
      xpTier: 'small',
      knockbackResist: 0.15,
      score: 2
    },
    ranged: {
      id: 'ranged',
      name: '墨鸦',
      hp: 36,
      speed: 74,
      preferredDist: 245,
      shootWindup: 0.65,
      shootCooldown: 2.75,
      projSpeed: 230,
      projDamage: 12,
      projRadius: 6,
      damage: 9,
      radius: 15,
      xpTier: 'medium',
      knockbackResist: 0.1,
      score: 2
    },
    splitter: {
      id: 'splitter',
      name: '墨茧',
      hp: 64,
      speed: 68,
      damage: 12,
      radius: 19,
      splitCount: 3,
      xpTier: 'medium',
      knockbackResist: 0.25,
      score: 3
    },
    splitling: {
      id: 'splitling',
      name: '墨屑',
      hp: 15,
      speed: 132,
      damage: 7,
      radius: 10,
      xpTier: 'small',
      knockbackResist: 0,
      score: 1
    },
    elite: {
      id: 'elite',
      name: '墨甲精英',
      hp: 340,
      shield: 150,
      speed: 96,
      damage: 18,
      radius: 26,
      xpTier: 'elite',
      knockbackResist: 0.72,
      dropsChest: true,
      isElite: true,
      score: 25
    },
    boss_mid: {
      id: 'boss_mid',
      name: '墨魁·断毫',
      title: '第五分钟 · 中 Boss',
      hp: 3400,
      shield: 480,
      speed: 102,
      damage: 24,
      radius: 38,
      xpTier: 'elite',
      knockbackResist: 0.92,
      isBoss: true,
      dropsChest: true,
      score: 120
    },
    boss_final: {
      id: 'boss_final',
      name: '渊主·永夜墨龙',
      title: '终极 Boss · 击败即通关',
      hp: 14500,
      shield: 1200,
      speed: 112,
      damage: 30,
      radius: 48,
      xpTier: 'elite',
      knockbackResist: 0.96,
      isBoss: true,
      isFinalBoss: true,
      score: 350
    }
  },

  // 10 分钟波次曲线（按分钟平滑插值，后期同屏可稳定突破 200+ 敌人）
  SPAWN_CURVE: [
    // minute, spawnPerSec, maxActive, hpMult, dmgMult, weights { chaser, charger, ranged, splitter }
    { min: 0,  rate: 2.2,  maxActive: 38,  hpMult: 0.85, dmgMult: 0.90, weights: { chaser: 1.00, charger: 0.00, ranged: 0.00, splitter: 0.00 } },
    { min: 1,  rate: 3.8,  maxActive: 65,  hpMult: 1.00, dmgMult: 1.00, weights: { chaser: 0.78, charger: 0.22, ranged: 0.00, splitter: 0.00 } },
    { min: 2,  rate: 5.8,  maxActive: 95,  hpMult: 1.20, dmgMult: 1.08, weights: { chaser: 0.62, charger: 0.22, ranged: 0.16, splitter: 0.00 } },
    { min: 3,  rate: 8.2,  maxActive: 130, hpMult: 1.45, dmgMult: 1.15, weights: { chaser: 0.50, charger: 0.22, ranged: 0.16, splitter: 0.12 } },
    { min: 4,  rate: 11.0, maxActive: 165, hpMult: 1.75, dmgMult: 1.25, weights: { chaser: 0.45, charger: 0.24, ranged: 0.17, splitter: 0.14 } },
    { min: 5,  rate: 13.5, maxActive: 195, hpMult: 2.10, dmgMult: 1.35, weights: { chaser: 0.42, charger: 0.24, ranged: 0.18, splitter: 0.16 } },
    { min: 6,  rate: 16.5, maxActive: 225, hpMult: 2.50, dmgMult: 1.45, weights: { chaser: 0.40, charger: 0.25, ranged: 0.18, splitter: 0.17 } },
    { min: 7,  rate: 20.0, maxActive: 248, hpMult: 2.95, dmgMult: 1.58, weights: { chaser: 0.38, charger: 0.26, ranged: 0.18, splitter: 0.18 } },
    { min: 8,  rate: 23.5, maxActive: 265, hpMult: 3.45, dmgMult: 1.72, weights: { chaser: 0.36, charger: 0.26, ranged: 0.19, splitter: 0.19 } },
    { min: 9,  rate: 27.0, maxActive: 280, hpMult: 4.00, dmgMult: 1.88, weights: { chaser: 0.35, charger: 0.27, ranged: 0.19, splitter: 0.19 } },
    { min: 10, rate: 18.0, maxActive: 220, hpMult: 4.40, dmgMult: 2.00, weights: { chaser: 0.40, charger: 0.25, ranged: 0.18, splitter: 0.17 } }
  ],

  // 局外永久成长（消耗「墨魂」）
  META: {
    SOULS_PER_MINUTE: 22,
    SOULS_PER_10_KILLS: 3,
    SOULS_ELITE_BONUS: 25,
    SOULS_MID_BOSS_BONUS: 90,
    SOULS_VICTORY_BONUS: 260,
    UPGRADES: [
      {
        id: 'hp',
        name: '宣纸增厚',
        icon: '♥',
        maxLevel: 5,
        costs: [35, 75, 130, 210, 310],
        valuePerLevel: 18,
        descFn: (lv) => `初始最大生命 +${lv * 18}`
      },
      {
        id: 'might',
        name: '浓墨研铸',
        icon: '⚔',
        maxLevel: 5,
        costs: [45, 95, 160, 245, 360],
        valuePerLevel: 0.08,
        descFn: (lv) => `永久全局伤害 +${Math.round(lv * 8)}%`
      },
      {
        id: 'xp',
        name: '聚灵吸墨',
        icon: '◈',
        maxLevel: 5,
        costs: [40, 85, 145, 225, 330],
        valuePerLevel: 0.12,
        descFn: (lv) => `经验获取倍率 +${Math.round(lv * 12)}%`
      },
      {
        id: 'starter_weapon',
        name: '初始执笔',
        icon: '✒',
        maxLevel: 3,
        costs: [55, 115, 190],
        unlocks: ['ink_line', 'ink_drop', 'ink_crane', 'ink_ring'],
        descFn: (lv) => {
          const names = ['墨线', '墨滴', '墨鹤', '墨环'];
          return `已解锁开局武器：${names.slice(0, lv + 1).join(' / ')}`;
        }
      },
      {
        id: 'revive',
        name: '墨魂续命',
        icon: '✦',
        maxLevel: 1,
        costs: [240],
        valuePerLevel: 1,
        descFn: (lv) => lv > 0 ? '每局获得 1 次濒死复活并震退敌群' : '解锁每局 1 次濒死复活'
      }
    ]
  },

  // 打击感与自适应性能预算
  FEEL: {
    HITSTOP_CRIT: 0.016,
    HITSTOP_ELITE_KILL: 0.055,
    HITSTOP_LOOP: 0.042,
    HITSTOP_BOSS_KILL: 0.12,
    FLASH_DURATION: 0.085,
    SHAKE_DECAY: 18,
    MAX_PARTICLES_HIGH: 380,
    MAX_PARTICLES_MID: 220,
    MAX_PARTICLES_LOW: 110,
    MAX_DAMAGE_TEXTS: 110
  }
};
