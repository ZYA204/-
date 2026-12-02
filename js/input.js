/* ==========================================================================
 * 双端输入模块 (Input)
 * - 电脑：WASD / 方向键移动，空格 / Shift 冲刺，Esc / P 暂停，1/2/3 快速选卡
 * - 手机：左半屏浮动虚拟摇杆（手指落点即摇杆中心），右下角独立冲刺按钮
 * - 支持多点触控（移动与冲刺完全独立追踪 pointerId，互不干扰）
 * - 首次交互自动解锁 AudioSys（兼容 iOS Safari）
 * ========================================================================== */

window.Input = (function () {
  const keys = Object.create(null);

  const state = {
    moveX: 0,
    moveY: 0,
    lastDirX: 1,
    lastDirY: 0,
    dashPressed: false,
    isTouchDevice: false,
    // 浮动虚拟摇杆状态（用于画布渲染）
    joy: {
      active: false,
      pointerId: null,
      originX: 0,
      originY: 0,
      currX: 0,
      currY: 0,
      dx: 0,
      dy: 0,
      maxRadius: 56,
      deadzone: 6
    }
  };

  let onPauseCallback = null;
  let onCardShortcutCallback = null;
  let isGameplayActiveFn = () => false;

  function detectTouch() {
    state.isTouchDevice =
      'ontouchstart' in window ||
      (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
      window.matchMedia('(pointer: coarse)').matches;
    if (state.isTouchDevice) {
      document.body.classList.add('is-touch');
    }
  }

  function unlockAudio() {
    if (window.AudioSys) window.AudioSys.unlock();
  }

  function handleKeyDown(e) {
    unlockAudio();
    const code = e.code;

    if (
      code === 'ArrowUp' || code === 'ArrowDown' ||
      code === 'ArrowLeft' || code === 'ArrowRight' ||
      code === 'Space'
    ) {
      if (isGameplayActiveFn()) e.preventDefault();
    }

    keys[code] = true;

    if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
      if (isGameplayActiveFn()) {
        state.dashPressed = true;
      }
    } else if (code === 'Escape' || code === 'KeyP') {
      if (onPauseCallback) onPauseCallback();
    } else if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') {
      if (onCardShortcutCallback) {
        onCardShortcutCallback(parseInt(code.slice(5), 10) - 1);
      }
    }
  }

  function handleKeyUp(e) {
    keys[e.code] = false;
  }

  function clearKeys() {
    for (const k in keys) keys[k] = false;
    state.joy.active = false;
    state.joy.pointerId = null;
    state.joy.dx = 0;
    state.joy.dy = 0;
    state.dashPressed = false;
  }

  function bindCanvasTouch(canvas, dashBtn) {
    // 禁止手势缩放与双指滚动
    canvas.addEventListener('touchstart', (e) => {
      if (isGameplayActiveFn()) e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      if (isGameplayActiveFn()) e.preventDefault();
    }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });

    // 左半屏浮动虚拟摇杆（Pointer Events 原生多点触控）
    canvas.addEventListener('pointerdown', (e) => {
      unlockAudio();
      if (!isGameplayActiveFn()) return;
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        state.isTouchDevice = true;
        document.body.classList.add('is-touch');
      }
      // 仅接收触摸/手写笔或左半屏落点作为摇杆（支持在模拟器鼠标拖曳测试手机摇杆！）
      const vw = window.innerWidth;
      const inLeftZone = e.clientX <= vw * 0.62;
      if (!inLeftZone) return;
      if (state.joy.active) return;

      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      state.joy.active = true;
      state.joy.pointerId = e.pointerId;
      state.joy.originX = e.clientX;
      state.joy.originY = e.clientY;
      state.joy.currX = e.clientX;
      state.joy.currY = e.clientY;
      state.joy.dx = 0;
      state.joy.dy = 0;
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!state.joy.active || e.pointerId !== state.joy.pointerId) return;
      e.preventDefault();
      const ox = state.joy.originX;
      const oy = state.joy.originY;
      const rx = e.clientX - ox;
      const ry = e.clientY - oy;
      const d = Math.hypot(rx, ry);
      const maxR = state.joy.maxRadius;

      if (d > maxR) {
        // 轻微跟随中心，大范围绕圈转向更顺手
        const pull = (d - maxR) * 0.35;
        state.joy.originX += (rx / d) * pull;
        state.joy.originY += (ry / d) * pull;
        state.joy.currX = state.joy.originX + (rx / d) * maxR;
        state.joy.currY = state.joy.originY + (ry / d) * maxR;
      } else {
        state.joy.currX = e.clientX;
        state.joy.currY = e.clientY;
      }

      const ndx = state.joy.currX - state.joy.originX;
      const ndy = state.joy.currY - state.joy.originY;
      const nd = Math.hypot(ndx, ndy);
      if (nd < state.joy.deadzone) {
        state.joy.dx = 0;
        state.joy.dy = 0;
      } else {
        const mag = Math.min(1, (nd - state.joy.deadzone) / (maxR - state.joy.deadzone));
        state.joy.dx = (ndx / nd) * mag;
        state.joy.dy = (ndy / nd) * mag;
      }
    });

    function releaseJoy(e) {
      if (state.joy.active && e.pointerId === state.joy.pointerId) {
        state.joy.active = false;
        state.joy.pointerId = null;
        state.joy.dx = 0;
        state.joy.dy = 0;
      }
    }

    canvas.addEventListener('pointerup', releaseJoy);
    canvas.addEventListener('pointercancel', releaseJoy);

    // 独立冲刺按钮：pointerdown 即瞬发，与左半屏摇杆多点触控完全无冲突
    if (dashBtn) {
      dashBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        unlockAudio();
        if (isGameplayActiveFn()) {
          state.dashPressed = true;
        }
      });
    }
  }

  function update() {
    let kx = 0;
    let ky = 0;
    if (keys['KeyW'] || keys['ArrowUp']) ky -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) ky += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) kx -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) kx += 1;

    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      state.moveX = kx / len;
      state.moveY = ky / len;
    } else if (state.joy.active) {
      state.moveX = state.joy.dx;
      state.moveY = state.joy.dy;
    } else {
      state.moveX = 0;
      state.moveY = 0;
    }

    if (Math.abs(state.moveX) > 0.05 || Math.abs(state.moveY) > 0.05) {
      const len = Math.hypot(state.moveX, state.moveY);
      state.lastDirX = state.moveX / len;
      state.lastDirY = state.moveY / len;
    }
  }

  function consumeDash() {
    if (state.dashPressed) {
      state.dashPressed = false;
      return true;
    }
    return false;
  }

  function renderJoystick(ctx) {
    const j = state.joy;
    if (!j.active) return;

    ctx.save();
    // 外圈墨环
    ctx.beginPath();
    ctx.arc(j.originX, j.originY, j.maxRadius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 18, 23, 0.14)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(16, 18, 23, 0.55)';
    ctx.stroke();

    // 内方向连线
    ctx.beginPath();
    ctx.moveTo(j.originX, j.originY);
    ctx.lineTo(j.currX, j.currY);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0, 217, 232, 0.65)';
    ctx.stroke();

    // 摇杆墨珠中心
    ctx.beginPath();
    ctx.arc(j.currX, j.currY, 22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 18, 23, 0.78)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#00d9e8';
    ctx.stroke();
    ctx.restore();
  }

  function init(opts) {
    detectTouch();
    onPauseCallback = opts.onPause || null;
    onCardShortcutCallback = opts.onCardShortcut || null;
    isGameplayActiveFn = opts.isGameplayActive || (() => false);

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearKeys);
    window.addEventListener('pointerdown', unlockAudio, { passive: true });

    if (opts.canvas) {
      bindCanvasTouch(opts.canvas, opts.dashBtn);
    }
  }

  return {
    state,
    init,
    update,
    consumeDash,
    clearKeys,
    renderJoystick
  };
})();
