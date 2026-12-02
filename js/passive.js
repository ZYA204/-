/* ==========================================================================
 * 被动强化与升级选卡模块 (PassiveSys)
 * - 6 种被动（攻击力/冷却缩减/移动速度/墨迹强化/吸取范围/最大生命），最多 4 格，最高 5 级
 * - 统一重算玩家属性倍率（含局外永久成长加成）
 * - 生成“升级三选一”与“宝箱三选一”卡牌池（自动优先检测 2 种超武进化条件）
 * ========================================================================== */

window.PassiveSys = (function () {
  const C = () => window.CONFIG;
  const owned = []; // [{ id, level }]

  function reset() {
    owned.length = 0;
  }

  function getLevel(id) {
    for (let i = 0; i < owned.length; i++) {
      if (owned[i].id === id) return owned[i].level;
    }
    return 0;
  }

  function addOrUpgrade(id, player, meta) {
    let found = null;
    for (let i = 0; i < owned.length; i++) {
      if (owned[i].id === id) {
        found = owned[i];
        break;
      }
    }
    const prevMaxHp = player.maxHp;
    if (found) {
      if (found.level < C().GAME.PASSIVE_MAX_LEVEL) {
        found.level++;
      }
    } else if (owned.length < C().GAME.MAX_PASSIVE_SLOTS) {
      owned.push({ id, level: 1 });
    }
    recomputeStats(player, meta);
    // 升级最大生命时同步回复增加的血量上限
    if (id === 'max_hp' && player.maxHp > prevMaxHp) {
      player.hp = Math.min(player.maxHp, player.hp + (player.maxHp - prevMaxHp));
    }
  }

  function recomputeStats(player, meta) {
    const cfgP = C().PASSIVES;
    const plCfg = C().PLAYER;
    const mUp = (meta && meta.upgrades) || {};

    const metaHp = (mUp.hp || 0) * 18;
    const metaMight = (mUp.might || 0) * 0.08;
    const metaXp = (mUp.xp || 0) * 0.12;

    const lvMight = getLevel('might');
    const lvCd = getLevel('cooldown');
    const lvSpeed = getLevel('speed');
    const lvInk = getLevel('ink_duration');
    const lvPickup = getLevel('pickup');
    const lvHp = getLevel('max_hp');

    player.mightMult = (1 + metaMight + lvMight * cfgP.might.perLevel) * (player.bonusMightMult || 1);
    player.cooldownMult = Math.max(0.36, 1 - lvCd * cfgP.cooldown.perLevel);
    player.speed = plCfg.BASE_SPEED * (1 + lvSpeed * cfgP.speed.perLevel);
    player.inkDurationMult = 1 + lvInk * cfgP.ink_duration.durationPerLevel;
    player.inkWidthMult = 1 + lvInk * cfgP.ink_duration.widthPerLevel;
    player.inkBurstMult = 1 + lvInk * cfgP.ink_duration.burstPerLevel;
    player.pickupRadius = plCfg.PICKUP_RADIUS * (1 + lvPickup * cfgP.pickup.perLevel);
    player.maxHp = Math.round((plCfg.BASE_HP + metaHp) * (1 + lvHp * cfgP.max_hp.hpPerLevel));
    player.hpRegen = plCfg.HP_REGEN_BASE + lvHp * cfgP.max_hp.regenPerLevel;
    player.xpMult = 1 + metaXp;
    player.dashMaxCooldown = plCfg.DASH_COOLDOWN * player.cooldownMult;
    if (player.hp > player.maxHp) player.hp = player.maxHp;
  }

  // 生成三选一升级选项
  function generateChoices(weaponList) {
    const cfg = C();
    const evolutions = [];
    const pool = [];

    const hasWeapon = (id) => weaponList.find((w) => w.id === id);

    // 1. 优先检查可触发的超武进化（墨线→墨雨，墨鹤→鹤群）
    for (let i = 0; i < weaponList.length; i++) {
      const w = weaponList[i];
      const def = cfg.WEAPONS[w.id];
      if (!w.evolved && w.level >= cfg.GAME.WEAPON_MAX_LEVEL && def.evolvePassive && def.evolved) {
        if (getLevel(def.evolvePassive) >= 1) {
          evolutions.push({
            kind: 'evolve',
            id: w.id,
            title: def.evolved.name,
            badge: '超武进化',
            icon: def.evolved.icon,
            accent: '#f7b519',
            desc: def.evolved.desc,
            subHint: `${def.name} Lv.5 + ${cfg.PASSIVES[def.evolvePassive].name}`
          });
        }
      }
    }

    // 2. 武器升级 / 新武器
    for (const wid in cfg.WEAPONS) {
      const def = cfg.WEAPONS[wid];
      const cur = hasWeapon(wid);
      if (cur) {
        if (!cur.evolved && cur.level < cfg.GAME.WEAPON_MAX_LEVEL) {
          const nextLv = cur.level + 1;
          const lvDef = def.levels[nextLv - 1];
          let subHint = '';
          if (def.evolvePassive && nextLv === cfg.GAME.WEAPON_MAX_LEVEL) {
            subHint = `搭配被动【${cfg.PASSIVES[def.evolvePassive].name}】可进化`;
          }
          pool.push({
            kind: 'weapon',
            id: wid,
            title: def.name,
            badge: `Lv.${cur.level} → Lv.${nextLv}`,
            icon: def.icon,
            accent: def.accent,
            desc: lvDef.desc,
            subHint
          });
        }
      } else if (weaponList.length < cfg.GAME.MAX_WEAPON_SLOTS) {
        pool.push({
          kind: 'weapon',
          id: wid,
          title: def.name,
          badge: '新武器',
          icon: def.icon,
          accent: def.accent,
          desc: def.levels[0].desc,
          subHint: def.evolvePassive ? `进化搭档：${cfg.PASSIVES[def.evolvePassive].name}` : '与墨迹深度联动'
        });
      }
    }

    // 3. 被动升级 / 新被动
    for (const pid in cfg.PASSIVES) {
      const def = cfg.PASSIVES[pid];
      const curLv = getLevel(pid);
      if (curLv > 0) {
        if (curLv < cfg.GAME.PASSIVE_MAX_LEVEL) {
          const nextLv = curLv + 1;
          pool.push({
            kind: 'passive',
            id: pid,
            title: `${def.name} · ${def.statLabel}`,
            badge: `Lv.${curLv} → Lv.${nextLv}`,
            icon: def.icon,
            accent: def.accent,
            desc: def.descFn(nextLv),
            subHint: def.evolveHint || ''
          });
        }
      } else if (owned.length < cfg.GAME.MAX_PASSIVE_SLOTS) {
        pool.push({
          kind: 'passive',
          id: pid,
          title: `${def.name} · ${def.statLabel}`,
          badge: '新被动',
          icon: def.icon,
          accent: def.accent,
          desc: def.descFn(1),
          subHint: def.evolveHint || ''
        });
      }
    }

    // 洗牌 pool
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }

    const result = [];
    // 进化卡必出在第一位
    for (let i = 0; i < evolutions.length && result.length < 3; i++) {
      result.push(evolutions[i]);
    }
    for (let i = 0; i < pool.length && result.length < 3; i++) {
      result.push(pool[i]);
    }

    // 若全部武器与被动都已满级，补充保底强化选项，绝不出现空卡
    const fallbacks = [
      {
        kind: 'bonus_heal',
        id: 'bonus_heal',
        title: '墨露回春',
        badge: '补给',
        icon: '💧',
        accent: '#00d9e8',
        desc: '立即回复 40% 最大生命并额外获得 35 墨魂',
        subHint: '全部槽位已满'
      },
      {
        kind: 'bonus_might',
        id: 'bonus_might',
        title: '墨意精进',
        badge: '精进',
        icon: '✦',
        accent: '#f7b519',
        desc: '本局全局伤害永久 +8%',
        subHint: '可无限叠加'
      },
      {
        kind: 'bonus_souls',
        id: 'bonus_souls',
        title: '凝渊聚魂',
        badge: '墨魂',
        icon: '◈',
        accent: '#ff2b4a',
        desc: '立即获得 60 墨魂用于局外强化',
        subHint: '结算保留'
      }
    ];
    let fbIdx = 0;
    while (result.length < 3 && fbIdx < fallbacks.length) {
      result.push(fallbacks[fbIdx++]);
    }

    return result;
  }

  return {
    owned,
    reset,
    getLevel,
    addOrUpgrade,
    recomputeStats,
    generateChoices
  };
})();
