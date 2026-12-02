/* ==========================================================================
 * 音频模块 (AudioSys)
 * - 首次用户交互后解锁 AudioContext（完全兼容 iOS Safari）
 * - 加载 Kenney RPG Sound Effects (CC0 OGG)，解码失败或缺失时自动回退至程序化 Web Audio 合成
 * - 为关键事件（画地为牢、进化、连吸墨珠、破盾、Boss 预警）叠加标志性水墨电子风合成音效
 * - 内置低耗、五声调式程序化背景音乐（支持 Boss 战氛围增强与一键静音）
 * ========================================================================== */

window.AudioSys = (function () {
  let ctx = null;
  let masterGain = null;
  let sfxGain = null;
  let bgmGain = null;
  let unlocked = false;
  let muted = false;
  let bgmEnabled = true;
  let bgmPlaying = false;
  let bgmTimer = null;
  let bgmStep = 0;
  let bossIntensity = false;

  const buffers = {};
  const lastPlayTime = {};

  // 五声音阶（D 小调水墨意境）：D3, F3, G3, A3, C4, D4, F4, G4, A4, C5, D5
  const PENTA = [146.83, 174.61, 196.00, 220.00, 261.63, 293.66, 349.23, 392.00, 440.00, 523.25, 587.33];

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.78;
      masterGain.connect(ctx.destination);

      sfxGain = ctx.createGain();
      sfxGain.gain.value = 0.85;
      sfxGain.connect(masterGain);

      bgmGain = ctx.createGain();
      bgmGain.gain.value = bgmEnabled ? 0.24 : 0;
      bgmGain.connect(masterGain);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function unlock() {
    const c = ensureContext();
    if (!c) return;
    if (!unlocked) {
      unlocked = true;
      // 播放极短静音脉冲以彻底唤醒 iOS Safari 音频管线
      try {
        const buf = c.createBuffer(1, 1, 22050);
        const src = c.createBufferSource();
        src.buffer = buf;
        src.connect(c.destination);
        src.start(0);
      } catch (_) {}
      loadCC0Buffers();
    }
  }

  function loadCC0Buffers() {
    if (!ctx || !window.Assets || !window.Assets.SFX_MANIFEST) return;
    const manifest = window.Assets.SFX_MANIFEST;
    for (const key in manifest) {
      const url = manifest[key];
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((arr) => {
          if (!arr || !ctx) return null;
          return new Promise((resolve) => {
            ctx.decodeAudioData(arr, resolve, () => resolve(null));
          });
        })
        .then((decoded) => {
          if (decoded) buffers[key] = decoded;
        })
        .catch(() => {
          // 静默回退到程序化音效，绝不报错
        });
    }
  }

  function throttle(key, minGap) {
    const now = performance.now();
    if (lastPlayTime[key] && now - lastPlayTime[key] < minGap) return true;
    lastPlayTime[key] = now;
    return false;
  }

  function playBuffer(key, volume, rateMin, rateMax) {
    if (!ctx || !unlocked || muted || !buffers[key]) return false;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffers[key];
      src.playbackRate.value = rateMin + Math.random() * ((rateMax || rateMin) - rateMin);
      const g = ctx.createGain();
      g.gain.value = volume || 0.5;
      src.connect(g);
      g.connect(sfxGain);
      src.start(0);
      return true;
    } catch (_) {
      return false;
    }
  }

  // 基础程序化音色工具
  function playTone(type, freqStart, freqEnd, duration, vol, delay) {
    if (!ctx || !unlocked || muted) return;
    const t0 = ctx.currentTime + (delay || 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(sfxGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function playNoise(duration, vol, filterFreq, delay) {
    if (!ctx || !unlocked || muted) return;
    const t0 = ctx.currentTime + (delay || 0);
    const frames = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(1, frames, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < frames; i++) {
      ch[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq || 900, t0);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(sfxGain);
    src.start(t0);
  }

  // === 游戏事件音效 ===
  function playShootLine(isEvolved) {
    if (throttle('line', 65)) return;
    const ok = playBuffer(Math.random() < 0.5 ? 'slice1' : 'slice2', 0.28, isEvolved ? 1.18 : 0.96, isEvolved ? 1.38 : 1.15);
    playTone('triangle', isEvolved ? 720 : 520, 170, 0.08, ok ? 0.08 : 0.16);
  }

  function playShootDrop() {
    if (throttle('drop', 90)) return;
    playBuffer('whoosh1', 0.35, 0.9, 1.1);
    playTone('sine', 260, 120, 0.14, 0.12);
  }

  function playDropExplode() {
    if (throttle('dropExp', 70)) return;
    playBuffer('impact1', 0.32, 0.85, 1.1);
    playTone('sine', 150, 42, 0.22, 0.24);
    playNoise(0.16, 0.15, 650);
  }

  function playCraneSpawn() {
    if (throttle('crane', 120)) return;
    playBuffer('whoosh2', 0.28, 1.1, 1.35);
    playTone('sine', 520, 880, 0.14, 0.1);
  }

  function playHit(onInk, isCrit) {
    if (throttle('hit', 42)) return;
    playBuffer('hit', isCrit ? 0.24 : 0.16, onInk ? 1.12 : 0.88, onInk ? 1.34 : 1.08);
    if (onInk || isCrit) {
      playTone('triangle', isCrit ? 880 : 620, 320, 0.06, 0.09);
    } else if (!buffers.hit) {
      playTone('square', 190, 90, 0.05, 0.08);
    }
  }

  function playKill(isElite) {
    if (throttle('kill', isElite ? 0 : 48)) return;
    if (isElite) {
      playBuffer('shieldBrk', 0.5, 0.9, 1.05);
      playTone('sine', 140, 38, 0.38, 0.35);
      playTone('triangle', 440, 880, 0.28, 0.18, 0.04);
    } else {
      playTone('sine', 220, 85, 0.08, 0.1);
    }
  }

  function playShieldHit() {
    if (throttle('shHit', 65)) return;
    const ok = playBuffer('shieldHit', 0.35, 1.0, 1.2);
    if (!ok) playTone('square', 780, 520, 0.07, 0.12);
  }

  function playShieldBreak() {
    playBuffer('shieldBrk', 0.55, 0.95, 1.1);
    playTone('sawtooth', 920, 240, 0.24, 0.18);
    playTone('sine', 1320, 660, 0.22, 0.14, 0.03);
  }

  function playDash() {
    playBuffer(Math.random() < 0.5 ? 'dash1' : 'dash2', 0.42, 1.05, 1.25);
    playNoise(0.18, 0.18, 1500);
    playTone('sine', 340, 680, 0.12, 0.12);
  }

  // 墨迹交叉点爆炸
  function playInkIntersection() {
    if (throttle('inkCross', 95)) return;
    playTone('sine', 300, 75, 0.16, 0.22);
    playTone('triangle', 680, 1180, 0.11, 0.12);
    playNoise(0.1, 0.12, 1100);
  }

  // 招牌高潮音效：画地为牢（闭合圈墨爆）
  function playInkLoopSeal(count) {
    playBuffer('impact2', 0.65, 0.72, 0.85);
    const power = Math.min(1.35, 0.85 + (count || 1) * 0.04);
    // 低频墨爆重击
    playTone('sine', 135, 34, 0.45, 0.38 * power);
    playNoise(0.28, 0.24 * power, 520);
    // 霓虹古琴五声和弦扫音
    const notes = [293.66, 440.00, 587.33, 880.00];
    for (let i = 0; i < notes.length; i++) {
      playTone('triangle', notes[i], notes[i] * 1.015, 0.36, 0.13 * power, 0.02 + i * 0.032);
    }
  }

  let xpCombo = 0;
  let lastXpTime = 0;
  function playXp() {
    if (throttle('xp', 42)) return;
    const now = performance.now();
    if (now - lastXpTime < 450) {
      xpCombo = Math.min(xpCombo + 1, PENTA.length - 1);
    } else {
      xpCombo = 3;
    }
    lastXpTime = now;
    playBuffer(Math.random() < 0.5 ? 'xp1' : 'xp2', 0.14, 1.0 + xpCombo * 0.04, 1.05 + xpCombo * 0.04);
    playTone('sine', PENTA[xpCombo] * 1.5, PENTA[xpCombo] * 1.54, 0.09, 0.12);
  }

  function playLevelUp() {
    playBuffer('levelUp', 0.48, 1.0, 1.05);
    const chord = [293.66, 349.23, 440.00, 587.33, 880.00];
    for (let i = 0; i < chord.length; i++) {
      playTone('triangle', chord[i], chord[i], 0.34, 0.16, i * 0.055);
    }
  }

  function playEvolve() {
    playBuffer('chest', 0.55, 0.9, 1.0);
    const chord = [293.66, 440.00, 587.33, 698.46, 880.00, 1174.66];
    for (let i = 0; i < chord.length; i++) {
      playTone('triangle', chord[i], chord[i] * 1.01, 0.55, 0.16, i * 0.05);
    }
    playTone('sine', 146.83, 73.42, 0.65, 0.32);
  }

  function playChest() {
    playBuffer('chest', 0.52, 1.0, 1.08);
    playTone('triangle', 523.25, 523.25, 0.25, 0.16, 0.0);
    playTone('triangle', 659.25, 659.25, 0.25, 0.16, 0.08);
    playTone('triangle', 783.99, 783.99, 0.38, 0.18, 0.16);
  }

  function playPlayerHit() {
    if (throttle('pHit', 140)) return;
    playBuffer('impact1', 0.5, 0.65, 0.78);
    playTone('sawtooth', 165, 58, 0.22, 0.24);
    playNoise(0.14, 0.2, 420);
  }

  function playBossWarn() {
    playBuffer('impact2', 0.65, 0.55, 0.62);
    playTone('sawtooth', 110, 73.42, 0.65, 0.22);
    playTone('sine', 73.42, 55, 0.8, 0.32, 0.12);
    playTone('triangle', 220, 196, 0.55, 0.14, 0.28);
  }

  function playRevive() {
    playTone('sine', 146.83, 587.33, 0.65, 0.28);
    const chord = [440, 587.33, 880, 1174.66];
    for (let i = 0; i < chord.length; i++) {
      playTone('triangle', chord[i], chord[i], 0.5, 0.16, i * 0.06);
    }
  }

  function playUiClick() {
    playBuffer('uiClick', 0.35, 1.0, 1.12);
    playTone('sine', 640, 480, 0.04, 0.08);
  }

  function playCardPick() {
    playBuffer('cardPick', 0.42, 1.0, 1.08);
    playTone('triangle', 440, 660, 0.12, 0.12);
  }

  function playPause() {
    playBuffer('pause', 0.35, 1.0, 1.05);
  }

  // === 程序化五声水墨电子风 BGM ===
  const BASS_SEQ = [0, -1, 0, 3, 2, -1, 1, 0];
  const LEAD_SEQ = [5, -1, 7, 8, -1, 7, 6, 5, 8, -1, 9, 8, 7, -1, 5, 3];

  function bgmTick() {
    if (!ctx || !unlocked || muted || !bgmEnabled || !bgmPlaying) return;
    if (ctx.state !== 'running') return;

    const t0 = ctx.currentTime + 0.02;
    const step = bgmStep++;

    // 深沉低音脉冲
    const bIdx = BASS_SEQ[step % BASS_SEQ.length];
    if (bIdx >= 0) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = bossIntensity ? 'sawtooth' : 'sine';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = bossIntensity ? 340 : 220;
      osc.frequency.setValueAtTime(PENTA[bIdx] * 0.5, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(bossIntensity ? 0.32 : 0.25, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.34);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bgmGain);
      osc.start(t0);
      osc.stop(t0 + 0.36);
    }

    // 古琴拨弦旋律（五声调式）
    const lIdx = LEAD_SEQ[step % LEAD_SEQ.length];
    if (lIdx >= 0 && (step % 2 === 0 || bossIntensity)) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const freq = PENTA[lIdx] * (step % 32 >= 16 ? 1 : 0.5);
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.38);
      osc.connect(g);
      g.connect(bgmGain);
      osc.start(t0);
      osc.stop(t0 + 0.4);
    }

    // 柔和节拍木鱼/电子鼓点
    if (step % 4 === 0 || (bossIntensity && step % 2 === 0)) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(step % 4 === 0 ? 96 : 130, t0);
      osc.frequency.exponentialRampToValueAtTime(36, t0 + 0.11);
      g.gain.setValueAtTime(step % 4 === 0 ? 0.28 : 0.14, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
      osc.connect(g);
      g.connect(bgmGain);
      osc.start(t0);
      osc.stop(t0 + 0.13);
    }
  }

  function startBgm() {
    bgmPlaying = true;
    if (bgmTimer) return;
    bgmTimer = setInterval(bgmTick, 240); // ~125 BPM 8分音符
  }

  function stopBgm() {
    bgmPlaying = false;
  }

  function setBossMusic(active) {
    bossIntensity = !!active;
  }

  function toggleMute() {
    muted = !muted;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.78, ctx.currentTime, 0.03);
    }
    return muted;
  }

  function isMuted() {
    return muted;
  }

  return {
    unlock,
    startBgm,
    stopBgm,
    setBossMusic,
    toggleMute,
    isMuted,
    playShootLine,
    playShootDrop,
    playDropExplode,
    playCraneSpawn,
    playHit,
    playKill,
    playShieldHit,
    playShieldBreak,
    playDash,
    playInkIntersection,
    playInkLoopSeal,
    playXp,
    playLevelUp,
    playEvolve,
    playChest,
    playPlayerHit,
    playBossWarn,
    playRevive,
    playUiClick,
    playCardPick,
    playPause
  };
})();
