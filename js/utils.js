/* ==========================================================================
 * 工具模块：对象池、空间哈希网格、2D 几何（线段相交/多边形面积/点在多边形内）
 * ========================================================================== */

window.Utils = (function () {
  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function randRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function randInt(min, max) {
    return Math.floor(min + Math.random() * (max - min + 1));
  }

  function distSq(ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    return dx * dx + dy * dy;
  }

  function dist(ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  }

  // 确定性整数坐标哈希（用于无限地图的随机装饰物，零内存开销）
  function hash2D(ix, iy) {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  // 2D 线段相交判定：返回交点 { x, y, t, u } 或 null
  function segmentIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
    const rX = bx - ax;
    const rY = by - ay;
    const sX = dx - cx;
    const sY = dy - cy;
    const denom = rX * sY - rY * sX;
    if (Math.abs(denom) < 1e-6) return null;

    const qpX = cx - ax;
    const qpY = cy - ay;
    const t = (qpX * sY - qpY * sX) / denom;
    const u = (qpX * rY - qpY * rX) / denom;

    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      return {
        x: ax + t * rX,
        y: ay + t * rY,
        t: t,
        u: u
      };
    }
    return null;
  }

  // 多边形有符号面积绝对值（鞋带公式）
  function polygonArea(pts) {
    let sum = 0;
    const n = pts.length;
    if (n < 3) return 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) * 0.5;
  }

  // 射线法判断点是否在多边形内部
  function pointInPolygon(px, py, pts) {
    let inside = false;
    const n = pts.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = pts[i].x, yi = pts[i].y;
      const xj = pts[j].x, yj = pts[j].y;
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // 点到线段距离平方（用于墨束激光、墨线等判定）
  function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    if (lenSq < 1e-6) return distSq(px, py, ax, ay);
    let t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    const cx = ax + t * abx;
    const cy = ay + t * aby;
    return distSq(px, py, cx, cy);
  }

  // 轻量级对象池（零 GC 分配）
  class ObjectPool {
    constructor(factory, initialSize) {
      this.factory = factory;
      this.pool = [];
      for (let i = 0; i < (initialSize || 0); i++) {
        this.pool.push(factory());
      }
    }
    acquire() {
      return this.pool.length > 0 ? this.pool.pop() : this.factory();
    }
    release(obj) {
      this.pool.push(obj);
    }
  }

  // 高性能二维空间哈希网格（复用内部桶数组，避免每帧产生 GC 垃圾）
  class SpatialHash {
    constructor(cellSize) {
      this.cellSize = cellSize || 96;
      this.invCell = 1 / this.cellSize;
      this.buckets = new Map();
      this._usedKeys = [];
      this._queryBuf = [];
    }

    _key(cx, cy) {
      // 将两个有符号 16-bit 格子坐标打包为单一整型键，无字符串分配！
      return ((cx + 32768) << 16) | ((cy + 32768) & 0xffff);
    }

    clear() {
      for (let i = 0; i < this._usedKeys.length; i++) {
        const arr = this.buckets.get(this._usedKeys[i]);
        if (arr) arr.length = 0;
      }
      this._usedKeys.length = 0;
    }

    insert(item, x, y, radius) {
      const r = radius || 0;
      const minX = Math.floor((x - r) * this.invCell);
      const maxX = Math.floor((x + r) * this.invCell);
      const minY = Math.floor((y - r) * this.invCell);
      const maxY = Math.floor((y + r) * this.invCell);
      for (let cy = minY; cy <= maxY; cy++) {
        for (let cx = minX; cx <= maxX; cx++) {
          const k = this._key(cx, cy);
          let arr = this.buckets.get(k);
          if (!arr) {
            arr = [];
            this.buckets.set(k, arr);
          }
          if (arr.length === 0) this._usedKeys.push(k);
          arr.push(item);
        }
      }
    }

    insertPoint(item, x, y) {
      const cx = Math.floor(x * this.invCell);
      const cy = Math.floor(y * this.invCell);
      const k = this._key(cx, cy);
      let arr = this.buckets.get(k);
      if (!arr) {
        arr = [];
        this.buckets.set(k, arr);
      }
      if (arr.length === 0) this._usedKeys.push(k);
      arr.push(item);
    }

    // 查圆形附近候选对象（通过 queryTag 去重，返回复用数组）
    queryRadius(x, y, radius, outArray) {
      const out = outArray || this._queryBuf;
      out.length = 0;
      const minX = Math.floor((x - radius) * this.invCell);
      const maxX = Math.floor((x + radius) * this.invCell);
      const minY = Math.floor((y - radius) * this.invCell);
      const maxY = Math.floor((y + radius) * this.invCell);
      const tag = ++SpatialHash._tagSeq;
      for (let cy = minY; cy <= maxY; cy++) {
        for (let cx = minX; cx <= maxX; cx++) {
          const arr = this.buckets.get(this._key(cx, cy));
          if (!arr || arr.length === 0) continue;
          for (let i = 0; i < arr.length; i++) {
            const it = arr[i];
            if (it._shTag !== tag) {
              it._shTag = tag;
              out.push(it);
            }
          }
        }
      }
      return out;
    }

    queryAABB(minPx, minPy, maxPx, maxPy, outArray) {
      const out = outArray || this._queryBuf;
      out.length = 0;
      const minX = Math.floor(minPx * this.invCell);
      const maxX = Math.floor(maxPx * this.invCell);
      const minY = Math.floor(minPy * this.invCell);
      const maxY = Math.floor(maxPy * this.invCell);
      const tag = ++SpatialHash._tagSeq;
      for (let cy = minY; cy <= maxY; cy++) {
        for (let cx = minX; cx <= maxX; cx++) {
          const arr = this.buckets.get(this._key(cx, cy));
          if (!arr || arr.length === 0) continue;
          for (let i = 0; i < arr.length; i++) {
            const it = arr[i];
            if (it._shTag !== tag) {
              it._shTag = tag;
              out.push(it);
            }
          }
        }
      }
      return out;
    }
  }
  SpatialHash._tagSeq = 1;

  return {
    clamp,
    lerp,
    randRange,
    randInt,
    distSq,
    dist,
    hash2D,
    formatTime,
    segmentIntersect,
    polygonArea,
    pointInPolygon,
    pointToSegmentDistSq,
    ObjectPool,
    SpatialHash
  };
})();
