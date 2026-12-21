// Módulo de física avanzada para el laboratorio de Probon.
// La simulación de juego usa física entera Q10; este laboratorio usa un paso
// fijo y cantidades cuantizadas para mantener el comportamiento repetible.
export const LAB_DT = 1 / 60;

export class Body {
  constructor(x = 0, y = 0, mass = 1) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.angle = 0;
    this.angularVelocity = 0;
    this.mass = mass;
    this.invMass = mass > 0 ? 1 / mass : 0;
    this.fixed = false;
    this.radius = 12;
  }

  applyImpulse(ix, iy) {
    if (this.fixed) return;
    this.vx += ix * this.invMass;
    this.vy += iy * this.invMass;
  }

  integrate(dt, gravity = 0) {
    if (this.fixed) return;
    this.vy += gravity * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  angleWrap() {
    if (this.angle > Math.PI) this.angle -= Math.PI * 2;
    else if (this.angle < -Math.PI) this.angle += Math.PI * 2;
  }
}

// Articulación de revolución simplificada: un cuerpo alrededor de un pivote,
// con límites angulares, motor, resorte y amortiguación. Se usa para puertas.
export class RevoluteJoint {
  constructor(body, anchorX, anchorY, options = {}) {
    this.body = body;
    this.anchorX = anchorX;
    this.anchorY = anchorY;
    this.minAngle = options.minAngle ?? -Math.PI * 0.5;
    this.maxAngle = options.maxAngle ?? Math.PI * 0.5;
    this.enableLimit = options.enableLimit ?? true;
    this.motorSpeed = options.motorSpeed ?? 0;
    this.motorTorque = options.motorTorque ?? 0;
    this.springStiffness = options.springStiffness ?? 0;
    this.springRest = options.springRest ?? 0;
    this.damping = options.damping ?? 2;
    this.length = options.length ?? 64;
    body.fixed = true;
    this.body.angle = options.startAngle ?? 0;
  }

  drive(speed, torque = 30) {
    this.motorSpeed = speed;
    this.motorTorque = torque;
  }

  applyImpulse(ix, iy) {
    if (!this.body.fixed) return;
    // En este laboratorio el cuerpo es cinemático y la gravedad angular no
    // aplica; se conserva el método para el API de empujes.
  }

  update(dt) {
    const b = this.body;
    let acc = 0;
    if (this.springStiffness) {
      acc += -(b.angle - this.springRest) * this.springStiffness;
    }
    if (this.motorTorque && this.motorSpeed !== 0) {
      if ((this.motorSpeed > 0 && b.angle < this.maxAngle) || (this.motorSpeed < 0 && b.angle > this.minAngle)) {
        b.angularVelocity = this.motorSpeed;
      }
    }
    b.angularVelocity += acc * dt;
    b.angularVelocity *= Math.exp(-this.damping * dt);
    b.angle += b.angularVelocity * dt;
    if (this.enableLimit) {
      if (b.angle < this.minAngle) {
        b.angle = this.minAngle;
        if (b.angularVelocity < 0) b.angularVelocity = 0;
      } else if (b.angle > this.maxAngle) {
        b.angle = this.maxAngle;
        if (b.angularVelocity > 0) b.angularVelocity = 0;
      }
    }
    // El cuerpo se mantiene anclado al pivote; la puerta se dibuja a partir
    // de este ángulo y la longitud.
    b.x = this.anchorX + Math.cos(b.angle) * this.length * 0.5;
    b.y = this.anchorY + Math.sin(b.angle) * this.length * 0.5;
    b.angleWrap();
  }
}

// Articulación prismática: desplazamiento sobre un eje con límites y motor
// lineal. Se usa para un deslizador/compuerta.
export class PrismaticJoint {
  constructor(body, anchorX, anchorY, options = {}) {
    this.body = body;
    this.anchorX = anchorX;
    this.anchorY = anchorY;
    this.axis = options.axis || { x: 1, y: 0 };
    const n = Math.hypot(this.axis.x, this.axis.y) || 1;
    this.axis = { x: this.axis.x / n, y: this.axis.y / n };
    this.minDistance = options.minDistance ?? -48;
    this.maxDistance = options.maxDistance ?? 48;
    this.enableLimit = options.enableLimit ?? true;
    this.motorSpeed = options.motorSpeed ?? 0;
    this.motorForce = options.motorForce ?? 40;
    this.springStiffness = options.springStiffness ?? 0;
    this.springRest = options.springRest ?? 0;
    this.damping = options.damping ?? 2;
    this.distance = options.startDistance ?? 0;
    this.velocity = 0;
    body.fixed = true;
    this._positionBody();
  }

  drive(speed, force = 40) {
    this.motorSpeed = speed * 60;
    this.motorForce = force;
  }

  _positionBody() {
    this.body.x = this.anchorX + this.axis.x * this.distance;
    this.body.y = this.anchorY + this.axis.y * this.distance;
  }

  update(dt) {
    let acc = 0;
    if (this.springStiffness) acc += -(this.distance - this.springRest) * this.springStiffness;
    if (this.motorForce && this.motorSpeed !== 0) {
      const dir = Math.sign(this.motorSpeed);
      // El motor avanza hacia su límite aunque empiece justo en el otro extremo.
      const inLimit = dir > 0 ? this.distance < this.maxDistance : this.distance > this.minDistance;
      if (inLimit) this.velocity = this.motorSpeed;
    }
    this.velocity += acc * dt;
    this.velocity *= Math.exp(-this.damping * dt);
    this.distance += this.velocity * dt;
    if (this.enableLimit) {
      if (this.distance < this.minDistance) { this.distance = this.minDistance; this.velocity = 0; }
      if (this.distance > this.maxDistance) { this.distance = this.maxDistance; this.velocity = 0; }
    }
    this._positionBody();
    this.body.angle += 0;
  }
}

// Resorte a distancia entre dos cuerpos. Es el "distance joint" + spring.
export class DistanceJoint {
  constructor(a, b, options = {}) {
    this.a = a;
    this.b = b;
    this.restLength = options.restLength ?? Math.hypot(b.x - a.x, b.y - a.y);
    this.stiffness = options.stiffness ?? 20;
    this.damping = options.damping ?? 1;
    this.enableSpring = options.enableSpring ?? true;
    this.gravity = options.gravity ?? 0;
  }

  update(dt) {
    const a = this.a, b = this.b;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    const nx = dx / dist;
    const ny = dy / dist;
    const stretch = dist - this.restLength;
    const relVx = b.vx - a.vx;
    const relVy = b.vy - a.vy;
    const relV = relVx * nx + relVy * ny;
    const force = this.stiffness * stretch + this.damping * relV;
    if (this.enableSpring) {
      a.applyImpulse(nx * force * dt, ny * force * dt);
      b.applyImpulse(-nx * force * dt, -ny * force * dt);
    }
    if (dist > this.restLength * 1.6) {
      const correction = (dist - this.restLength) * 0.3;
      if (!a.fixed) { a.x += nx * correction; a.y += ny * correction; }
      if (!b.fixed) { b.x -= nx * correction; b.y -= ny * correction; }
    }
  }
}

// Cuerpo blando por Verlet: tela y cuerda. Los puntos se integran con paso
// fijo, se restringen por barras y se pueden fijar clavos.
export class SoftBody {
  constructor() {
    this.points = [];
    this.sticks = [];
    this.gravity = 420;
    this.damping = 0.985;
    this.iterations = 4;
    this.bounds = { x: 0, y: 0, w: 320, h: 200 };
  }

  addPoint(x, y, pinned = false, radius = 3) {
    const p = { x, y, px: x, py: y, pinned, radius };
    this.points.push(p);
    return p;
  }

  addStick(a, b, stiffness = 1) {
    this.sticks.push({ a, b, length: Math.hypot(b.x - a.x, b.y - a.y), stiffness });
  }

  addCloth(x, y, w, h, segW, segH, pinCorners = true) {
    const rows = [];
    for (let j = 0; j <= segH; j++) {
      const row = [];
      for (let i = 0; i <= segW; i++) {
        const pinned = pinCorners && ((i === 0 || i === segW) && j === 0);
        row.push(this.addPoint(x + (w * i) / segW, y + (h * j) / segH, pinned));
      }
      rows.push(row);
    }
    for (let j = 0; j <= segH; j++) {
      for (let i = 0; i <= segW; i++) {
        if (i < segW) this.addStick(rows[j][i], rows[j][i + 1]);
        if (j < segH) this.addStick(rows[j][i], rows[j + 1][i]);
        if (i < segW && j < segH) {
          this.addStick(rows[j][i], rows[j + 1][i + 1], 0.5);
          this.addStick(rows[j][i + 1], rows[j + 1][i], 0.5);
        }
      }
    }
    return rows;
  }

  addRope(x, y, length, segments = 10, angle = Math.PI / 2) {
    let prev = null;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = this.addPoint(x + Math.cos(angle) * length * t, y + Math.sin(angle) * length * t, i === 0);
      if (prev) this.addStick(prev, p);
      prev = p;
    }
    return prev;
  }

  clear() {
    this.points.length = 0;
    this.sticks.length = 0;
  }

  update(dt, wind = { x: 0, y: 0 }) {
    const g = this.gravity;
    for (const p of this.points) {
      if (p.pinned) continue;
      const vx = (p.x - p.px) * this.damping;
      const vy = (p.y - p.py) * this.damping;
      p.px = p.x;
      p.py = p.y;
      p.x += vx + wind.x * dt * dt;
      p.y += vy + (g + wind.y) * dt * dt;
    }
    for (let it = 0; it < this.iterations; it++) {
      for (const s of this.sticks) {
        const a = s.a, b = s.b;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const diff = ((dist - s.length) / dist) * 0.5 * s.stiffness;
        dx *= diff;
        dy *= diff;
        if (!a.pinned) { a.x += dx; a.y += dy; }
        if (!b.pinned) { b.x -= dx; b.y -= dy; }
      }
      for (const p of this.points) {
        if (p.pinned) continue;
        if (p.x < this.bounds.x + p.radius) p.x = this.bounds.x + p.radius;
        if (p.x > this.bounds.x + this.bounds.w - p.radius) p.x = this.bounds.x + this.bounds.w - p.radius;
        if (p.y < this.bounds.y + p.radius) p.y = this.bounds.y + p.radius;
        if (p.y > this.bounds.y + this.bounds.h - p.radius) p.y = this.bounds.y + this.bounds.h - p.radius;
      }
    }
  }
}

// Aproximación ligera de fluidos: partículas con repulsión por densidad y
// límites. No pretende ser un solver SPH de producción, pero conserva presión
// y volumen suficiente para el laboratorio de líquidos.
export class FluidField {
  constructor(count = 120, bounds = { x: 0, y: 0, w: 320, h: 200 }) {
    this.bounds = bounds;
    this.particles = [];
    this.radius = 14;
    this.stiffness = 0.55;
    this.viscosity = 0.985;
    this.gravity = 260;
    this._seed = 0x51f15e;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: bounds.x + 60 + (i % 15) * 7,
        y: bounds.y + 20 + Math.floor(i / 15) * 6,
        vx: 0, vy: 0,
      });
    }
  }

  update(dt) {
    const b = this.bounds;
    const ps = this.particles;
    for (const p of ps) {
      p.vy += this.gravity * dt;
      p.vx *= this.viscosity;
      p.vy *= this.viscosity;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    // Fuerzas de presión por pares cercanos (O(n²), n pequeño).
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      for (let j = i + 1; j < ps.length; j++) {
        const c = ps[j];
        let dx = c.x - a.x;
        let dy = c.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > this.radius * this.radius || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const overlap = (this.radius - d) / this.radius;
        dx /= d;
        dy /= d;
        const push = overlap * this.stiffness;
        a.vx -= dx * push;
        a.vy -= dy * push;
        c.vx += dx * push;
        c.vy += dy * push;
        a.x -= dx * overlap * 0.35;
        a.y -= dy * overlap * 0.35;
        c.x += dx * overlap * 0.35;
        c.y += dy * overlap * 0.35;
      }
    }
    for (const p of ps) {
      const r = 3;
      if (p.x < b.x + r) { p.x = b.x + r; p.vx = Math.abs(p.vx) * 0.4; }
      if (p.x > b.x + b.w - r) { p.x = b.x + b.w - r; p.vx = -Math.abs(p.vx) * 0.4; }
      if (p.y < b.y + r) { p.y = b.y + r; p.vy = Math.abs(p.vy) * 0.3; }
      if (p.y > b.y + b.h - r) { p.y = b.y + b.h - r; p.vy = -Math.abs(p.vy) * 0.25; p.vx *= 0.92; }
    }
  }
}
