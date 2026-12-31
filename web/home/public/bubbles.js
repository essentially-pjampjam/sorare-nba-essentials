// Every project is a dot that left its j: it rises to the top, stays afloat and can be thrown around.
// Without this script, or with reduced motion, the bubbles simply sit at the top.
const still = matchMedia("(prefers-reduced-motion: reduce)");
const links = [...document.querySelectorAll(".bubble")];
const start = document.getElementById("home");

if (!still.matches && links.length > 0 && start) {
  document.documentElement.classList.add("floating");

  const TOP = 14;
  const from = start.getBoundingClientRect();
  const balls = links.map((el, i) => {
    const size = el.offsetWidth;
    return {
      el, size,
      x: from.left + from.width / 2,
      y: from.top + from.height / 2,
      vx: (i % 2 === 0 ? 1 : -1) * 40,
      vy: 0,
      scale: from.width / size,
      phase: i * 1.7,
      drag: null,
    };
  });

  const place = (b) => {
    b.el.style.transform = `translate(${b.x - b.size / 2}px, ${b.y - b.size / 2}px) scale(${b.scale})`;
  };

  const bounce = (a, b) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const gap = Math.hypot(dx, dy) || 1;
    const near = (a.size * a.scale + b.size * b.scale) / 2 + 6;
    if (gap >= near) return;
    const nx = dx / gap;
    const ny = dy / gap;
    const push = (near - gap) / 2;
    a.x -= nx * push; a.y -= ny * push;
    b.x += nx * push; b.y += ny * push;
    const speed = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (speed < 0) {
      a.vx += speed * nx; a.vy += speed * ny;
      b.vx -= speed * nx; b.vy -= speed * ny;
    }
  };

  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.032, (now - last) / 1000);
    last = now;
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    for (const b of balls) {
      b.scale += (1 - b.scale) * Math.min(1, dt * 1.6);
      if (b.drag) continue;
      const r = (b.size * b.scale) / 2;
      // It wants to rest near the top, at its own share of the width.
      const rest = TOP + b.size / 2 + Math.sin(now / 1100 + b.phase) * 5;
      const home = (width * (balls.indexOf(b) + 1)) / (balls.length + 1);
      b.vy += (rest - b.y) * 5 * dt;
      b.vx += (home - b.x + Math.sin(now / 1900 + b.phase) * width * 0.06) * 0.9 * dt;
      const slow = Math.exp(-1.5 * dt);
      b.vx *= slow;
      b.vy *= slow;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < r) { b.x = r; b.vx = Math.abs(b.vx) * 0.7; }
      if (b.x > width - r) { b.x = width - r; b.vx = -Math.abs(b.vx) * 0.7; }
      if (b.y < r) { b.y = r; b.vy = Math.abs(b.vy) * 0.7; }
      if (b.y > height - r) { b.y = height - r; b.vy = -Math.abs(b.vy) * 0.7; }
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) bounce(balls[i], balls[j]);
    balls.forEach(place);
    requestAnimationFrame(frame);
  };

  for (const b of balls) {
    let moved = 0;
    b.el.draggable = false;
    b.el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      moved = 0;
      b.drag = { id: e.pointerId, dx: b.x - e.clientX, dy: b.y - e.clientY, x: e.clientX, y: e.clientY, at: e.timeStamp };
      b.vx = b.vy = 0;
    });
    b.el.addEventListener("pointermove", (e) => {
      if (b.drag?.id !== e.pointerId) return;
      moved += Math.hypot(e.clientX - b.drag.x, e.clientY - b.drag.y);
      // A plain click must stay a click, so the pointer is taken only once it really drags.
      if (moved > 8 && !b.el.hasPointerCapture(e.pointerId)) {
        b.el.setPointerCapture(e.pointerId);
        b.el.classList.add("held");
      }
      const dt = Math.max(0.008, (e.timeStamp - b.drag.at) / 1000);
      b.vx = b.vx * 0.6 + ((e.clientX - b.drag.x) / dt) * 0.4;
      b.vy = b.vy * 0.6 + ((e.clientY - b.drag.y) / dt) * 0.4;
      b.x = e.clientX + b.drag.dx;
      b.y = e.clientY + b.drag.dy;
      Object.assign(b.drag, { x: e.clientX, y: e.clientY, at: e.timeStamp });
    });
    const drop = (e) => {
      if (b.drag?.id !== e.pointerId) return;
      b.drag = null;
      b.el.classList.remove("held");
      const limit = (v) => Math.max(-1800, Math.min(1800, v));
      b.vx = limit(b.vx);
      b.vy = limit(b.vy);
    };
    b.el.addEventListener("pointerup", drop);
    b.el.addEventListener("pointercancel", drop);
    b.el.addEventListener("pointerleave", (e) => { if (!b.el.hasPointerCapture(e.pointerId)) drop(e); });
    // Letting go after a throw must not open the project. The Enter key (detail 0) always does.
    b.el.addEventListener("click", (e) => { if (moved > 8 && e.detail > 0) e.preventDefault(); });
    place(b);
  }

  addEventListener("resize", () => balls.forEach((b) => { b.size = b.el.offsetWidth; }));
  still.addEventListener("change", () => location.reload());
  requestAnimationFrame(frame);
}
