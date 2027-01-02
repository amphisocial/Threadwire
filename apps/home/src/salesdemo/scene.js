/* =========================================================================
   Sales demo hero scene (three.js): a low-poly twin-turbo V8 drawn like a
   digital twin, in the same style as the homepage shop floors: dark solid
   bodies, thin outline edges, and one teal "thread" linking numbered
   callouts. No model files or textures; three.js loads on demand.

   mountEngine(canvas, { anchors }) returns { project(), dispose() }:
   project() gives each callout's screen position so the page can place its
   numbered buttons over the canvas.
   ========================================================================= */

const C = {
  body: 0x18202b, body2: 0x222c39, dark: 0x0d1117, steel: 0x4a5869, steelLight: 0x8796a8,
  edge: 0x5f7d99, teal: 0x2bc4b0, amber: 0xf0a93b, hot: 0x8c3b2a, ground: 0x07090c,
};

export function buildEngine(THREE) {
  const root = new THREE.Group();
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.3, ...o });
  const edgeMat = new THREE.LineBasicMaterial({ color: C.edge, transparent: true, opacity: 0.55 });
  const add = (geo, mat, pos, rot, parent = root) => {
    const m = new THREE.Mesh(geo, mat);
    if (pos) m.position.set(...pos);
    if (rot) m.rotation.set(...rot);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), edgeMat);
    m.add(e);
    parent.add(m);
    return m;
  };
  const M = { body: std(C.body), body2: std(C.body2), dark: std(C.dark), steel: std(C.steel, { metalness: 0.6, roughness: 0.4 }), light: std(C.steelLight, { metalness: 0.7, roughness: 0.35 }), hot: std(C.hot, { roughness: 0.5 }) };

  // block, oil pan and the two cylinder banks of the V
  add(new THREE.BoxGeometry(2.4, 0.9, 1.3), M.body, [0, 0, 0]);
  add(new THREE.BoxGeometry(2.2, 0.35, 1.1), M.dark, [0, -0.62, 0]);
  for (const s of [-1, 1]) {
    const bank = add(new THREE.BoxGeometry(2.3, 0.5, 0.62), M.body2, [0, 0.62, s * 0.42], [s * 0.55, 0, 0]);
    add(new THREE.BoxGeometry(2.25, 0.12, 0.5), M.steel, [0, 0.3, 0], null, bank); // valve cover
    // exhaust manifold, glowing a little hot, running back to each turbo
    add(new THREE.BoxGeometry(1.9, 0.16, 0.16), M.hot, [0.05, 0.35, s * 0.92]);
  }
  // intake plenum on top
  add(new THREE.BoxGeometry(1.7, 0.28, 0.5), M.light, [0, 1.05, 0]);

  // two turbochargers behind the block: snail housing (torus) + compressor (cylinder)
  const turbos = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(-1.55, 0.25, s * 0.85);
    root.add(g);
    add(new THREE.TorusGeometry(0.26, 0.12, 10, 24), M.steel, [0, 0, 0], [0, Math.PI / 2, 0], g);
    add(new THREE.CylinderGeometry(0.24, 0.24, 0.26, 20), M.light, [0, 0, -s * 0.2], [Math.PI / 2, 0, 0], g);
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.22, 12), M.dark, [0.05, 0.36, 0], null, g); // wastegate actuator
    turbos.push(g);
  }

  // intercooler in front, with hoses ("ram's horns") from each turbo
  add(new THREE.BoxGeometry(0.16, 0.6, 1.8), M.body2, [2.0, 0.35, 0]);
  for (let i = -3; i <= 3; i++) add(new THREE.BoxGeometry(0.17, 0.56, 0.02), M.steel, [2.0, 0.35, i * 0.22]);
  const hoseMat = std(0x26303d, { roughness: 0.9, metalness: 0.05 });
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.55, 0.25, s * 0.62),
      new THREE.Vector3(-1.3, 1.25, s * 0.75),
      new THREE.Vector3(0.6, 1.4, s * 0.95),
      new THREE.Vector3(1.6, 0.9, s * 0.85),
      new THREE.Vector3(1.95, 0.5, s * 0.75),
    ]);
    add(new THREE.TubeGeometry(curve, 40, 0.07, 8, false), hoseMat);
  }
  // air filter box feeding the turbos
  add(new THREE.CylinderGeometry(0.32, 0.32, 0.5, 20), M.dark, [-2.3, 0.75, 0], [0, 0, Math.PI / 2]);

  // front belt drive: pulleys and the serpentine belt around them
  const pulleys = [[1.3, 0.0, 0], [1.3, 0.6, 0.38], [1.3, 0.6, -0.38], [1.3, -0.35, 0.45]];
  for (const [x, y, z] of pulleys) add(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 20), M.light, [x, y, z], [0, 0, Math.PI / 2]);
  const beltPts = [[0, 0.72, 0.42], [0, 0.72, -0.42], [0, -0.15, -0.2], [0, -0.48, 0.5], [0, 0.2, 0.58]].map(([x, y, z]) => new THREE.Vector3(1.36 + x, y, z));
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(beltPts, true), 60, 0.025, 6, true), std(0x10151c));

  // the six numbered callouts, matched to the parts groups in the catalogue
  const anchors = [
    new THREE.Vector3(-2.3, 1.15, 0),      // 1 air intake and filter
    new THREE.Vector3(2.0, 0.75, -0.95),   // 2 intercooler hoses
    new THREE.Vector3(0.6, 1.5, 0.95),     // 3 ram's horn connectors
    new THREE.Vector3(-1.5, 0.75, -0.85),  // 4 wastegate and boost
    new THREE.Vector3(0.05, 0.5, 1.05),    // 5 gaskets
    new THREE.Vector3(1.45, 0.75, 0.45),   // 6 belt drive and cooling
  ];

  // the thread: a teal line through every callout, with pulses running along it
  const threadCurve = new THREE.CatmullRomCurve3(anchors.map((a) => a.clone().add(new THREE.Vector3(0, 0.18, 0))));
  const thread = new THREE.Mesh(
    new THREE.TubeGeometry(threadCurve, 120, 0.012, 6, false),
    new THREE.MeshBasicMaterial({ color: C.teal, transparent: true, opacity: 0.7 })
  );
  root.add(thread);
  const pulses = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 12), new THREE.MeshBasicMaterial({ color: C.teal }));
    p.userData.t = i / 3;
    root.add(p);
    pulses.push(p);
  }
  const dots = anchors.map((a) => {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 14), new THREE.MeshBasicMaterial({ color: C.teal }));
    d.position.copy(a);
    root.add(d);
    return d;
  });

  // floor grid for depth
  const grid = new THREE.GridHelper(12, 24, 0x1a2633, 0x0f161f);
  grid.position.y = -0.82;
  root.add(grid);

  return { root, anchors, threadCurve, pulses, turbos, dots };
}

export async function mountEngine(canvas) {
  let THREE;
  try { THREE = await import("three"); } catch { return null; }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch { return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(C.ground, 9, 18);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
  scene.add(new THREE.HemisphereLight(0x9fb4c8, 0x05070a, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(4, 6, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0x2bc4b0, 0.9); rim.position.set(-5, 2, -4); scene.add(rim);

  const eng = buildEngine(THREE);
  scene.add(eng.root);

  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let yaw = -0.6, pitch = 0.42, dragging = false, lastX = 0, lastY = 0, idleSince = performance.now();
  const onDown = (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); };
  const onMove = (e) => {
    if (!dragging) return;
    yaw -= (e.clientX - lastX) * 0.008; pitch = Math.max(0.1, Math.min(1.1, pitch + (e.clientY - lastY) * 0.005));
    lastX = e.clientX; lastY = e.clientY; idleSince = performance.now();
  };
  const onUp = () => { dragging = false; idleSince = performance.now(); };
  canvas.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);

  let w = 0, h = 0;
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width === w && r.height === h) return;
    w = r.width; h = r.height;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  };

  let raf = 0, alive = true, visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0 });
  io.observe(canvas);
  const tick = (now) => {
    if (!alive) return;
    raf = requestAnimationFrame(tick);
    if (!visible) return;
    resize();
    if (!reduce && !dragging && now - idleSince > 1500) yaw += 0.0022;
    const dist = w < 520 ? 8.6 : 7.4;
    camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(0, 0.35, 0);
    if (!reduce) {
      for (const p of eng.pulses) { p.userData.t = (p.userData.t + 0.0025) % 1; p.position.copy(eng.threadCurve.getPointAt(p.userData.t)); }
      for (const t of eng.turbos) t.children[1] && (t.children[1].rotation.y += 0.2);
      const s = 1 + Math.sin(now / 420) * 0.18;
      for (const d of eng.dots) d.scale.setScalar(s);
    } else {
      eng.pulses.forEach((p, i) => p.position.copy(eng.threadCurve.getPointAt(i / 3)));
    }
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(tick);

  const v = new THREE.Vector3();
  return {
    // screen positions (CSS pixels inside the canvas) for each callout
    project() {
      return eng.anchors.map((a) => {
        v.copy(a).project(camera);
        return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, behind: v.z > 1 };
      });
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      scene.traverse((o) => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose && o.material.dispose(); });
      renderer.dispose();
    },
  };
}
