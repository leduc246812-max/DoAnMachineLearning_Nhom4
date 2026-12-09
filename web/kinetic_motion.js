(() => {
  "use strict";

  const TIER_PALETTE = {
    HOT: ["#0F766E", "#14B8A6", "#10B981"],
    WARM: ["#D97706", "#F59E0B", "#0F766E"],
    BATCH: ["#9F1239", "#0F766E", "#F59E0B"],
  };

  class KineticMotionEngine {
    constructor() {
      this.canvas = null;
      this.ctx = null;
      this.sakuraCanvas = null;
      this.sakuraCtx = null;
      this.sakuraEnabled = true;
      this.petals = [];
      this.sakuraRafId = null;
      this.particles = [];
      this.rafId = null;
      this.toastTimer = null;
    }

    init() {
      this.canvas = document.getElementById("kineticBurstCanvas");
      if (this.canvas) {
        this.ctx = this.canvas.getContext("2d");
      }
      this.sakuraCanvas = document.getElementById("sakuraAmbientCanvas");
      if (this.sakuraCanvas) {
        this.sakuraCtx = this.sakuraCanvas.getContext("2d");
        this._resizeSakura();
        this._seedPetals();
        window.addEventListener("resize", () => this._resizeSakura());
        this._startSakuraLoop();
      }
    }

    _resizeSakura() {
      if (!this.sakuraCanvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.sakuraCanvas.width = Math.floor(window.innerWidth * dpr);
      this.sakuraCanvas.height = Math.floor(window.innerHeight * dpr);
      this.sakuraCanvas.style.width = `${window.innerWidth}px`;
      this.sakuraCanvas.style.height = `${window.innerHeight}px`;
    }

    _seedPetals() {
      this.petals = [];
      const tints = ["#F9A8D4", "#FBCFE8", "#FDA4AF", "#FFE4E6"];
      for (let i = 0; i < 28; i++) {
        this.petals.push({
          x: Math.random() * window.innerWidth,
          y: Math.random() * window.innerHeight,
          vx: -14 - Math.random() * 22,
          vy: 20 + Math.random() * 28,
          size: 4.5 + Math.random() * 5.2,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 2.2,
          sway: Math.random() * Math.PI * 2,
          swaySpeed: 1.3 + Math.random() * 1.8,
          alpha: 0.42 + Math.random() * 0.36,
          tint: tints[i % tints.length],
        });
      }
    }

    setSakuraEnabled(enabled) {
      this.sakuraEnabled = Boolean(enabled);
      if (this.sakuraEnabled) {
        this._startSakuraLoop();
      } else {
        if (this.sakuraRafId !== null) {
          cancelAnimationFrame(this.sakuraRafId);
          this.sakuraRafId = null;
        }
        if (this.sakuraCtx && this.sakuraCanvas) {
          this.sakuraCtx.clearRect(0, 0, this.sakuraCanvas.width, this.sakuraCanvas.height);
        }
      }
    }

    _startSakuraLoop() {
      if (!this.sakuraCtx || !this.sakuraCanvas || this.sakuraRafId !== null) return;
      let last = performance.now();
      const tick = (now) => {
        if (!this.sakuraEnabled) {
          this.sakuraRafId = null;
          return;
        }
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = this.sakuraCanvas.width / dpr;
        const h = this.sakuraCanvas.height / dpr;
        const ctx = this.sakuraCtx;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        for (const p of this.petals) {
          p.sway += p.swaySpeed * dt;
          p.x += (p.vx + Math.sin(p.sway) * 20) * dt;
          p.y += p.vy * dt;
          p.rot += p.vrot * dt;

          if (p.y > h + 16) {
            p.y = -14;
            p.x = Math.random() * (w + 160);
          }
          if (p.x < -16) {
            p.x = w + 14;
          }

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.sway)));
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.tint;
          ctx.beginPath();
          ctx.moveTo(0, -p.size);
          ctx.bezierCurveTo(p.size * 0.9, -p.size * 0.4, p.size * 0.7, p.size * 0.8, 0, p.size);
          ctx.bezierCurveTo(-p.size * 0.7, p.size * 0.8, -p.size * 0.9, -p.size * 0.4, 0, -p.size);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();

        this.sakuraRafId = requestAnimationFrame(tick);
      };
      this.sakuraRafId = requestAnimationFrame(tick);
    }

    // 1. Smooth Number Rolling
    rollNumber(el, target, { decimals = 2, prefix = "", suffix = "", duration = 420 } = {}) {
      if (!el || !Number.isFinite(target)) return;
      const start = performance.now();
      const from = Number(el.dataset.lastVal || 0);
      el.dataset.lastVal = String(target);

      const step = (now) => {
        const p = Math.min(1, (now - start) / duration);
        const ease = 1 - Math.pow(1 - p, 3);
        const cur = from + (target - from) * ease;
        const formatted =
          decimals === 0
            ? Math.round(cur).toLocaleString("en-US")
            : cur.toFixed(decimals);
        el.textContent = `${prefix}${formatted}${suffix}`;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    // 2. Single-Shot Pulse Ring on Score Card
    triggerPulse(el, tierKey) {
      if (!el) return;
      el.classList.remove("pulse-hot", "pulse-warm");
      void el.offsetWidth;
      if (tierKey === "HOT") el.classList.add("pulse-hot");
      else if (tierKey === "WARM") el.classList.add("pulse-warm");
    }

    // 3. Decision Toast sliding from top-right
    showToast(tierKey, kicker, title, detail) {
      const toast = document.getElementById("decisionToast");
      if (!toast) return;
      const kEl = document.getElementById("toastKicker");
      const tEl = document.getElementById("toastTitle");
      const dEl = document.getElementById("toastDetail");
      if (kEl) kEl.textContent = kicker;
      if (tEl) tEl.textContent = title;
      if (dEl) dEl.textContent = detail;

      toast.className = `decision-toast show tier-${String(tierKey || "HOT").toLowerCase()}`;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => {
        toast.classList.remove("show");
      }, 3200);
    }

    // 4. Subtle 1-Second Confetti Burst
    fireSubtleBurst(x, y, tierKey = "WARM", count = 24) {
      if (!this.canvas || !this.ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.floor(window.innerWidth * dpr);
      this.canvas.height = Math.floor(window.innerHeight * dpr);
      this.canvas.style.width = `${window.innerWidth}px`;
      this.canvas.style.height = `${window.innerHeight}px`;

      const cols = TIER_PALETTE[tierKey] || TIER_PALETTE.WARM;
      for (let i = 0; i < count; i++) {
        const ang = -Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.4;
        const spd = 140 + Math.random() * 260;
        this.particles.push({
          x, y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 60,
          w: 4 + Math.random() * 5,
          h: 3 + Math.random() * 4,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 10,
          life: 0.7 + Math.random() * 0.35,
          maxLife: 1.05,
          color: cols[i % cols.length],
        });
      }

      if (this.rafId !== null) return;
      let last = performance.now();
      const tick = (now) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const ctx = this.ctx;
        const w = this.canvas.width / dpr;
        const h = this.canvas.height / dpr;
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        for (let i = this.particles.length - 1; i >= 0; i--) {
          const p = this.particles[i];
          p.life -= dt;
          if (p.life <= 0) {
            this.particles.splice(i, 1);
            continue;
          }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 520 * dt;
          p.vx *= 0.96;
          p.rot += p.vrot * dt;

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.min(1, p.life / 0.3);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
          ctx.restore();
        }
        ctx.restore();

        if (this.particles.length > 0) {
          this.rafId = requestAnimationFrame(tick);
        } else {
          this.rafId = null;
        }
      };
      this.rafId = requestAnimationFrame(tick);
    }
  }

  window.KineticMotion = new KineticMotionEngine();
})();
