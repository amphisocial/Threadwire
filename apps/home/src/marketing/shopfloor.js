/* =========================================================================
   Shop-floor scenes for the marketing site (three.js).
   Three procedural, low-poly scenes drawn like a digital twin: dark solid
   bodies, thin outline edges, and one teal "thread" that links the stations
   of the job, with pulses running along it. No textures or model files, so
   nothing extra is downloaded beyond three.js itself.

   buildScenes(THREE) builds the scene graphs (no WebGL needed, so it can be
   tested in Node). mountShopFloor(canvas, opts) loads three.js on demand,
   renders, and returns a small control object.
   ========================================================================= */

export const SCENES = [
  {
    key: "repair", label: "Auto repair", sub: "Three bays, one late part",
    callouts: [
      { tone: "red", kind: "Blocker", title: "Brake part delayed by supplier", line: "Owner assigned · promise moved to Thursday" },
      { tone: "teal", kind: "On track", title: "Bay 3 · ready by Friday", line: "Customer updated" },
    ],
  },
  {
    key: "roofing", label: "Roofing", sub: "Roll-former to roof install",
    callouts: [
      { tone: "red", kind: "Blocker", title: "Permit on install #64 pending", line: "Crew moved to the next ready site" },
      { tone: "amber", kind: "At risk", title: "Shingle delivery", line: "2 open jobs waiting on it" },
    ],
  },
  {
    key: "print", label: "3D printing", sub: "Print farm and machining cell",
    callouts: [
      { tone: "red", kind: "Blocker", title: "Check failed at inspection", line: "Blocker raised on job #1042 · owner named" },
      { tone: "teal", kind: "On track", title: "Print run · 6 of 8 parts", line: "Promise date holds" },
    ],
  },
];

const C = {
  ground: 0x07090c,
  body: 0x18202b,
  body2: 0x222c39,
  dark: 0x0d1117,
  steel: 0x4a5869,
  steelLight: 0x8796a8,
  edge: 0x5f7d99,
  teal: 0x2bc4b0,
  amber: 0xf0a93b,
  red: 0xe5484d,
  blue: 0x3f7fc0,
  paintBlue: 0x2c5f8f,
  paintSilver: 0x7a8696,
  paintRed: 0x8c2a33,
  glass: 0x0b1520,
};

/* ---------------------------------------------------------------- helpers */
function kit(THREE) {
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.25, ...o });
  const glow = (color, intensity = 1.4) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });
  const M = {
    body: std(C.body),
    body2: std(C.body2),
    dark: std(C.dark, { roughness: 0.9 }),
    steel: std(C.steel, { metalness: 0.65, roughness: 0.38 }),
    steelLight: std(C.steelLight, { metalness: 0.7, roughness: 0.3 }),
    tire: std(0x0b0d10, { roughness: 0.95, metalness: 0 }),
    glass: std(C.glass, { roughness: 0.15, metalness: 0.6, transparent: true, opacity: 0.85 }),
    glassThin: std(0x9fd8ff, { roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.08, depthWrite: false }),
    paintBlue: std(C.paintBlue, { metalness: 0.55, roughness: 0.32 }),
    paintSilver: std(C.paintSilver, { metalness: 0.6, roughness: 0.3 }),
    paintRed: std(C.paintRed, { metalness: 0.55, roughness: 0.34 }),
    teal: glow(C.teal, 1.2),
    amber: glow(C.amber, 1.3),
    red: glow(C.red, 1.4),
    white: glow(0xdfe8f2, 0.9),
    coil: std(0x9aa7b6, { metalness: 0.85, roughness: 0.22 }),
    panel: std(0x55687c, { metalness: 0.7, roughness: 0.3 }),
  };
  const edgeMat = new THREE.LineBasicMaterial({ color: C.edge, transparent: true, opacity: 0.38 });
  const edgeTeal = new THREE.LineBasicMaterial({ color: C.teal, transparent: true, opacity: 0.55 });

  const withEdges = (mesh, mat = edgeMat, threshold = 20) => {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, threshold), mat);
    mesh.add(e);
    return mesh;
  };
  // box with its base at y
  const box = (w, h, d, mat, x = 0, y = 0, z = 0, edges = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    m.castShadow = true; m.receiveShadow = true;
    return edges ? withEdges(m, edges === "teal" ? edgeTeal : edgeMat) : m;
  };
  const cyl = (rt, rb, h, mat, seg = 20) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  };
  // flat ring on the floor that marks a station
  const marker = (color, r = 0.9) => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.82, r, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    const halo = new THREE.Mesh(new THREE.RingGeometry(r, r * 1.5, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
    halo.rotation.x = -Math.PI / 2;
    g.add(ring); g.add(halo);
    g.position.y = 0.02;
    g.userData.halo = halo;
    return g;
  };
  return { M, edgeMat, edgeTeal, withEdges, box, cyl, marker };
}

// A plain car: chassis, cabin profile, wheels, lights. Faces +x.
function makeCar(THREE, K, paint) {
  const g = new THREE.Group();
  const chassis = K.box(4.2, 0.62, 1.8, paint, 0, 0.32, 0);
  g.add(chassis);
  const s = new THREE.Shape();
  s.moveTo(-1.45, 0); s.lineTo(1.0, 0); s.lineTo(0.45, 0.62); s.lineTo(-1.0, 0.62); s.lineTo(-1.45, 0);
  const cabGeo = new THREE.ExtrudeGeometry(s, { depth: 1.56, bevelEnabled: false });
  cabGeo.translate(0, 0, -0.78);
  const cab = new THREE.Mesh(cabGeo, K.M.glass);
  cab.position.set(-0.15, 0.94, 0);
  cab.castShadow = true;
  K.withEdges(cab);
  g.add(cab);
  const roof = K.box(1.35, 0.06, 1.5, paint, -0.42, 1.56, 0, false);
  g.add(roof);
  const wheels = [];
  for (const [x, z] of [[1.35, 0.86], [1.35, -0.86], [-1.35, 0.86], [-1.35, -0.86]]) {
    const w = K.cyl(0.4, 0.4, 0.3, K.M.tire, 22);
    w.rotation.x = Math.PI / 2;
    w.position.set(x, 0.4, z);
    const hub = K.cyl(0.2, 0.2, 0.32, K.M.steelLight, 14);
    w.add(hub);
    g.add(w);
    wheels.push(w);
  }
  for (const z of [0.6, -0.6]) {
    const l = K.box(0.04, 0.12, 0.36, K.M.white, 2.11, 0.62, z, false);
    g.add(l);
    g.add(K.box(0.04, 0.1, 0.3, K.M.red, -2.11, 0.64, z, false));
  }
  g.userData.wheels = wheels;
  return g;
}

// A two-post lift centred on x, z (car runs along x)
function makeLift(THREE, K, x, z) {
  const g = new THREE.Group();
  for (const dz of [-1.45, 1.45]) {
    g.add(K.box(0.42, 4.4, 0.42, K.M.steel, 0, 0, dz));
    g.add(K.box(0.7, 0.12, 0.7, K.M.dark, 0, 0, dz));
  }
  g.add(K.box(0.3, 0.3, 3.3, K.M.steel, 0, 4.4, 0));
  const carriage = new THREE.Group();
  for (const dz of [-1.2, 1.2]) {
    for (const dx of [-1.1, 1.1]) carriage.add(K.box(1.0, 0.1, 0.18, K.M.amber, dx * 0.6, 0, dz, false));
  }
  g.add(carriage);
  g.position.set(x, 0, z);
  g.userData.carriage = carriage;
  return g;
}

// Thread line through stations, with pulses that run along it
function makeThread(THREE, K, points, pulses = 4) {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], 0.06, p[1])), false, "catmullrom", 0.35);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 220, 0.035, 8, false), new THREE.MeshBasicMaterial({ color: C.teal, transparent: true, opacity: 0.9 }));
  g.add(tube);
  const wide = new THREE.Mesh(new THREE.TubeGeometry(curve, 220, 0.12, 8, false), new THREE.MeshBasicMaterial({ color: C.teal, transparent: true, opacity: 0.12, depthWrite: false }));
  g.add(wide);
  const dots = [];
  for (let i = 0; i < pulses; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshBasicMaterial({ color: 0xbff7ef }));
    g.add(d);
    dots.push(d);
  }
  const update = (t) => {
    dots.forEach((d, i) => {
      const u = (t * 0.06 + i / dots.length) % 1;
      curve.getPointAt(u, d.position);
      d.position.y = 0.1;
    });
  };
  return { group: g, update };
}

function pulseMarker(m, t, speed = 2.2) {
  const s = 1 + 0.35 * (0.5 + 0.5 * Math.sin(t * speed));
  m.userData.halo.scale.set(s, s, s);
  m.userData.halo.material.opacity = 0.28 - 0.16 * (s - 1) / 0.35;
}

/* ----------------------------------------------------- scene: auto repair */
function repairScene(THREE, K) {
  const g = new THREE.Group();
  // back wall with three roll-up doors
  g.add(K.box(30, 7, 0.3, K.M.body, 0, 0, -8));
  for (const x of [-9, 0, 9]) {
    const door = K.box(6, 5, 0.12, K.M.body2, x, 0, -7.8);
    g.add(door);
    const pts = [];
    for (let y = 0.4; y < 5; y += 0.4) pts.push(x - 3, y, -7.72, x + 3, y, -7.72);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(geo, K.edgeMat));
  }
  // bay outlines on the floor
  for (const x of [-9, 0, 9]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 11), new THREE.MeshBasicMaterial({ visible: false }));
    b.rotation.x = -Math.PI / 2;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(b.geometry), new THREE.LineBasicMaterial({ color: C.amber, transparent: true, opacity: 0.3 }));
    e.rotation.x = -Math.PI / 2;
    e.position.set(x, 0.015, -1.5);
    g.add(e);
  }
  // bay 1: lift going up and down
  const lift1 = makeLift(THREE, K, -9, -1.5);
  g.add(lift1);
  const car1 = makeCar(THREE, K, K.M.paintSilver);
  car1.position.set(-9, 0, -1.5);
  g.add(car1);
  // bay 2: car on stands, front-left wheel off (the brake job)
  const car2 = makeCar(THREE, K, K.M.paintRed);
  car2.position.set(0, 0.55, -1.5);
  car2.rotation.y = 0.0;
  const off = car2.userData.wheels[0];
  off.visible = false;
  g.add(car2);
  for (const [x, z] of [[1.35, 0.7], [1.35, -0.7], [-1.35, 0.7], [-1.35, -0.7]]) g.add(K.cyl(0.08, 0.16, 0.6, K.M.steel, 8).translateX(x).translateY(0.3).translateZ(z - 1.5));
  const looseWheel = K.cyl(0.4, 0.4, 0.3, K.M.tire, 22);
  looseWheel.position.set(2.4, 0.15, 0.6);
  g.add(looseWheel);
  const caliper = K.box(0.36, 0.3, 0.22, K.M.red, 1.35, 0.78, -0.62, false);
  g.add(caliper);
  // bay 3: car up high
  const lift3 = makeLift(THREE, K, 9, -1.5);
  lift3.userData.carriage.position.y = 2.0;
  g.add(lift3);
  const car3 = makeCar(THREE, K, K.M.paintBlue);
  car3.position.set(9, 2.05, -1.5);
  g.add(car3);
  // tools, tyres, bench
  for (const [x, z] of [[-13.5, -6], [-4.6, -6.6], [4.5, -6.6], [13.5, -6]]) {
    g.add(K.box(1.4, 1.3, 0.7, K.M.paintRed, x, 0, z));
    g.add(K.box(1.4, 0.06, 0.7, K.M.steelLight, x, 1.3, z, false));
  }
  for (let i = 0; i < 4; i++) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.17, 10, 24), K.M.tire);
    t.rotation.x = Math.PI / 2;
    t.position.set(-13.4, 0.17 + i * 0.34, 2.8);
    g.add(t);
  }
  g.add(K.box(3.2, 0.95, 1.0, K.M.body2, 13.2, 0, 2.5));
  // stations on the thread
  const mA = K.marker(C.teal); mA.position.set(-9, 0.02, 4.2); g.add(mA);
  const mB = K.marker(C.red); mB.position.set(0, 0.02, 4.2); g.add(mB);
  const mC = K.marker(C.teal); mC.position.set(9, 0.02, 4.2); g.add(mC);
  const thread = makeThread(THREE, K, [[-16, 7], [-9, 4.2], [-4.5, 5.6], [0, 4.2], [4.5, 5.6], [9, 4.2], [16, 7]]);
  g.add(thread.group);

  const update = (t) => {
    const lift = 0.95 + 0.95 * Math.sin(t * 0.35);
    lift1.userData.carriage.position.y = lift + 0.42;
    car1.position.y = lift + 0.47;
    pulseMarker(mA, t, 1.4); pulseMarker(mB, t, 3.2); pulseMarker(mC, t, 1.4);
    thread.update(t);
  };
  const callouts = [
    { at: [0, 2.3, -0.6] },
    { at: [9, 4.4, -1.5] },
  ];
  return { group: g, update, callouts, center: [0, 1.4, -1.5], radius: 27, height: 11 };
}

/* -------------------------------------------------------- scene: roofing */
function roofingScene(THREE, K) {
  const g = new THREE.Group();
  // coil on its uncoiler
  const stand = K.box(1.0, 1.6, 2.0, K.M.body2, -13, 0, 0);
  g.add(stand);
  const coil = new THREE.Group();
  const c1 = K.cyl(1.25, 1.25, 1.3, K.M.coil, 40); c1.rotation.x = Math.PI / 2; coil.add(c1);
  const c2 = K.cyl(0.45, 0.45, 1.34, K.M.dark, 24); c2.rotation.x = Math.PI / 2; coil.add(c2);
  coil.position.set(-13, 2.3, 0);
  g.add(coil);
  // strip feeding the line
  g.add(K.box(3.2, 0.03, 1.1, K.M.coil, -10.4, 1.08, 0, false));
  // roll-former bed and rollers
  g.add(K.box(11, 1.0, 1.9, K.M.body, -3.3, 0, 0));
  const rollers = [];
  for (let i = 0; i < 9; i++) {
    const x = -8 + i * 1.1;
    for (const y of [1.18, 1.62]) {
      const r = K.cyl(0.16, 0.16, 1.5, K.M.steelLight, 14);
      r.rotation.x = Math.PI / 2;
      r.position.set(x, y, 0);
      g.add(r);
      rollers.push(r);
    }
    g.add(K.box(0.12, 1.2, 0.12, K.M.steel, x, 1.0, 0.85, false));
    g.add(K.box(0.12, 1.2, 0.12, K.M.steel, x, 1.0, -0.85, false));
  }
  g.add(K.box(1.4, 1.6, 2.1, K.M.body2, 2.9, 1.0, 0)); // shear
  g.add(K.box(0.5, 0.08, 0.5, K.M.amber, 2.9, 2.6, 0.6, false));
  // a ribbed roof panel
  const makePanel = () => {
    const p = new THREE.Group();
    p.add(K.box(5.2, 0.04, 1.2, K.M.panel, 0, 0, 0, false));
    for (let i = -2; i <= 2; i++) p.add(K.box(5.2, 0.1, 0.06, K.M.panel, 0, 0.02, i * 0.27, false));
    return p;
  };
  const moving = makePanel();
  g.add(moving);
  // finished stack on a pallet
  g.add(K.box(5.6, 0.25, 1.6, K.M.dark, 9.2, 0, 0));
  const stack = [];
  for (let i = 0; i < 10; i++) { const p = makePanel(); p.position.set(9.2, 0.27 + i * 0.12, 0); p.visible = false; g.add(p); stack.push(p); }
  // forklift
  const fork = new THREE.Group();
  fork.add(K.box(1.4, 0.9, 2.2, K.M.amber, 0, 0.25, 0, false));
  fork.add(K.box(1.3, 0.9, 1.2, K.M.body2, 0, 1.15, -0.3));
  fork.add(K.box(0.12, 2.6, 0.12, K.M.steel, -0.5, 0.2, 1.15));
  fork.add(K.box(0.12, 2.6, 0.12, K.M.steel, 0.5, 0.2, 1.15));
  fork.add(K.box(0.15, 0.06, 1.3, K.M.steelLight, -0.35, 0.3, 1.85, false));
  fork.add(K.box(0.15, 0.06, 1.3, K.M.steelLight, 0.35, 0.3, 1.85, false));
  for (const [x, z] of [[0.75, 0.75], [-0.75, 0.75], [0.75, -0.75], [-0.75, -0.75]]) { const w = K.cyl(0.3, 0.3, 0.25, K.M.tire, 16); w.rotation.z = Math.PI / 2; w.position.set(x, 0.3, z); fork.add(w); }
  g.add(fork);
  // install site: a house getting its roof
  const house = new THREE.Group();
  house.add(K.box(7, 3.2, 5.2, K.M.body2, 0, 0, 0));
  const roofPanels = [];
  for (const side of [-1, 1]) {
    const plane = new THREE.Group();
    plane.position.set(0, 5.1, 0);
    plane.rotation.x = side * 0.62;
    const deck = K.box(7.6, 0.08, 3.4, K.M.body, 0, 0, side * 1.62);
    plane.add(deck);
    for (let i = 0; i < 6; i++) {
      const p = K.box(1.15, 0.1, 3.4, K.M.panel, -3.2 + i * 1.28, 0.08, side * 1.62, false);
      for (let r = -1; r <= 1; r++) p.add(K.box(0.05, 0.12, 3.4, K.M.panel, r * 0.35, 0, 0, false).translateY(-0.06));
      plane.add(p);
      roofPanels.push(p);
    }
    house.add(plane);
  }
  house.add(K.box(0.45, 1.4, 0.45, K.M.body, 2.2, 4.4, -0.9)); // chimney
  house.position.set(4.5, 0, -9.5);
  g.add(house);
  // scaffold
  for (let i = 0; i < 4; i++) g.add(K.box(0.08, 3.4, 0.08, K.M.steel, 1 + i * 2.3, 0, -6.4, false));
  g.add(K.box(7.0, 0.08, 0.9, K.M.steelLight, 4.45, 3.0, -6.4, false));
  // flatbed delivery truck waiting
  const truck = new THREE.Group();
  truck.add(K.box(2.0, 2.2, 2.3, K.M.paintSilver, 3.6, 0.45, 0));
  truck.add(K.box(6.2, 0.35, 2.3, K.M.body2, -0.6, 0.6, 0));
  truck.add(K.box(4.8, 0.7, 1.6, K.M.dark, -0.9, 0.95, 0));
  for (const x of [2.9, -1.6, -2.8]) for (const z of [1.1, -1.1]) { const w = K.cyl(0.45, 0.45, 0.3, K.M.tire, 18); w.rotation.x = Math.PI / 2; w.position.set(x, 0.45, z); truck.add(w); }
  truck.position.set(-9, 0, -8.5);
  g.add(truck);

  const mA = K.marker(C.teal); mA.position.set(-3.3, 0.02, 3.4); g.add(mA);
  const mB = K.marker(C.amber); mB.position.set(-9, 0.02, -4.6); g.add(mB);
  const mC = K.marker(C.red); mC.position.set(4.5, 0.02, -4.4); g.add(mC);
  const thread = makeThread(THREE, K, [[-16, 5], [-3.3, 3.4], [6, 3.4], [9.5, -1.5], [4.5, -4.4], [-1.5, -5.6], [-9, -4.6], [-15, -3]]);
  g.add(thread.group);

  const update = (t) => {
    coil.rotation.z = -t * 0.6;
    rollers.forEach((r, i) => { r.rotation.y = (i % 2 ? 1 : -1) * t * 3; });
    const cycle = 7;
    const u = (t % cycle) / cycle;
    const n = Math.floor(t / cycle) % (stack.length + 1);
    stack.forEach((p, i) => { p.visible = i < n; });
    if (u < 0.7) { moving.visible = true; moving.position.set(-6 + (u / 0.7) * 11.5, 1.82, 0); }
    else { moving.visible = true; const k = (u - 0.7) / 0.3; moving.position.set(5.5 + k * 3.7, 1.82 - k * (1.55 - Math.min(n, stack.length - 1) * 0.12), 0); }
    fork.position.set(14.2 + Math.sin(t * 0.3) * 1.1, 0, 0.3);
    fork.rotation.y = -Math.PI / 2;
    const shown = 3 + Math.floor((t / 3) % (roofPanels.length - 2));
    roofPanels.forEach((p, i) => { p.visible = i < shown; });
    pulseMarker(mA, t, 1.4); pulseMarker(mB, t, 2.4); pulseMarker(mC, t, 3.2);
    thread.update(t);
  };
  const callouts = [
    { at: [4.5, 7.2, -9.5] },
    { at: [-9.5, 3.4, -8.5] },
  ];
  return { group: g, update, callouts, center: [-1.5, 1.6, -3.5], radius: 28, height: 12 };
}

/* ---------------------------------------------- scene: 3D printing shop */
function printScene(THREE, K) {
  const g = new THREE.Group();
  const printers = [];
  const makePrinter = (x, z, i) => {
    const p = new THREE.Group();
    p.add(K.box(1.9, 0.9, 1.9, K.M.body2, 0, 0, 0));                 // cabinet
    const frame = K.box(1.9, 1.9, 1.9, K.M.glassThin, 0, 0.9, 0, "teal"); // enclosure
    frame.castShadow = false;
    p.add(frame);
    const bed = K.box(1.3, 0.06, 1.3, K.M.steelLight, 0, 1.0, 0, false);
    p.add(bed);
    const part = new THREE.Mesh(i % 2 ? new THREE.CylinderGeometry(0.32, 0.38, 1, 8) : new THREE.BoxGeometry(0.62, 1, 0.48), i % 3 ? K.M.teal : K.M.amber);
    part.material = (i % 3 ? K.M.teal : K.M.amber).clone();
    part.material.emissiveIntensity = 0.35;
    part.position.y = 1.06;
    p.add(part);
    const gantry = K.box(1.7, 0.08, 0.1, K.M.steel, 0, 2.3, 0, false);
    p.add(gantry);
    const head = K.box(0.22, 0.24, 0.22, K.M.body, 0, 2.15, 0, false);
    const nozzle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), K.M.amber);
    nozzle.position.y = -0.14; head.add(nozzle);
    p.add(head);
    const lamp = K.box(0.3, 0.08, 0.08, i === 5 ? K.M.red : K.M.teal, 0, 0.62, 0.96, false);
    p.add(lamp);
    p.position.set(x, 0, z);
    g.add(p);
    printers.push({ part, head, gantry, phase: i * 1.7, speed: 0.045 + (i % 3) * 0.012 });
  };
  let i = 0;
  for (const z of [-1.2, 2.6]) for (const x of [-9, -6.4, -3.8, -1.2]) makePrinter(x, z, i++);
  // machining cell with status tower
  g.add(K.box(3.4, 2.7, 2.6, K.M.body, 5.5, 0, -0.5));
  g.add(K.box(1.6, 1.2, 0.05, K.M.glass, 5.0, 1.0, 0.81, false));
  const spindle = K.cyl(0.14, 0.14, 0.7, K.M.steelLight, 12); spindle.position.set(5.0, 1.75, 0.2); g.add(spindle);
  const tower = new THREE.Group();
  const towerMats = [K.M.teal.clone(), K.M.amber.clone(), K.M.red.clone()];
  towerMats.forEach((m, j) => { const s = K.cyl(0.13, 0.13, 0.2, m, 14); s.position.y = 2.85 + j * 0.22; tower.add(s); });
  tower.position.set(6.9, 0, 0.5);
  g.add(tower);
  g.add(K.box(2.2, 0.9, 1.1, K.M.body2, 5.5, 0, 2.5)); // inspection bench
  const gauge = K.box(0.5, 0.45, 0.4, K.M.steelLight, 5.0, 0.9, 2.5, false); g.add(gauge);
  // racks of finished parts
  for (const x of [10.5, 13]) {
    for (let lvl = 0; lvl < 4; lvl++) g.add(K.box(2.2, 0.06, 1.0, K.M.steel, x, lvl * 0.9, -5.5, false));
    for (const dx of [-1.05, 1.05]) for (const dz of [-0.45, 0.45]) g.add(K.box(0.07, 3.0, 0.07, K.M.steel, x + dx, 0, -5.5 + dz, false));
    for (let lvl = 0; lvl < 3; lvl++) for (let k = 0; k < 4; k++) {
      const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 8), K.M.steelLight);
      gear.position.set(x - 0.75 + k * 0.5, lvl * 0.9 + 0.12, -5.5);
      g.add(gear);
    }
  }
  g.add(K.box(30, 6, 0.3, K.M.body, 0, 0, -8));
  for (let k = 0; k < 6; k++) g.add(K.box(3.2, 1.0, 0.06, K.M.glass, -12 + k * 4.8, 3.6, -7.82, false));

  const mA = K.marker(C.teal); mA.position.set(-5.1, 0.02, 5.6); g.add(mA);
  const mB = K.marker(C.red); mB.position.set(5.5, 0.02, 4.6); g.add(mB);
  const mC = K.marker(C.teal); mC.position.set(11.8, 0.02, -2.6); g.add(mC);
  const thread = makeThread(THREE, K, [[-15, 6], [-5.1, 5.6], [0.5, 5.8], [5.5, 4.6], [9.5, 1.4], [11.8, -2.6], [16, -4]]);
  g.add(thread.group);

  const update = (t) => {
    printers.forEach((p) => {
      const prog = ((t + p.phase * 10) * p.speed) % 1;
      p.part.scale.y = Math.max(0.02, prog * 0.9);
      p.part.position.y = 1.03 + p.part.scale.y * 0.5;
      const top = 1.06 + p.part.scale.y + 0.2;
      p.head.position.set(Math.sin(t * 2.1 + p.phase) * 0.38, top, Math.cos(t * 1.6 + p.phase) * 0.36);
      p.gantry.position.y = top + 0.08;
      p.gantry.position.z = p.head.position.z;
    });
    spindle.rotation.y = t * 12;
    const blink = Math.sin(t * 4) > 0;
    towerMats[2].emissiveIntensity = blink ? 1.8 : 0.25;
    towerMats[1].emissiveIntensity = 0.25; towerMats[0].emissiveIntensity = 0.25;
    pulseMarker(mA, t, 1.4); pulseMarker(mB, t, 3.2); pulseMarker(mC, t, 1.4);
    thread.update(t);
  };
  const callouts = [
    { at: [5.5, 3.8, -0.5] },
    { at: [-5.1, 3.1, -1.2] },
  ];
  return { group: g, update, callouts, center: [1.5, 1.2, -1], radius: 25, height: 10.5 };
}

/* ------------------------------------------------------------ the builder */
export function buildScenes(THREE) {
  const K = kit(THREE);
  return [repairScene(THREE, K), roofingScene(THREE, K), printScene(THREE, K)];
}

/* ------------------------------------------------------------- renderer */
/**
 * mountShopFloor(canvas, opts) -> Promise<controller | null>
 * opts: scene (index), callouts (array of HTMLElements to position, or null),
 *       shiftX (fraction of width to push the scene right, for hero copy),
 *       orbit ("sway" | "full"), reducedMotion (bool), shadows (bool)
 */
export async function mountShopFloor(canvas, opts = {}) {
  let THREE;
  try { THREE = await import("three"); } catch { return null; }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  } catch { return null; }
  if (!renderer.getContext()) return null;

  const shadows = opts.shadows !== false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(C.ground, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(C.ground, 26, 58);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);

  scene.add(new THREE.HemisphereLight(0x9fb6d0, 0x05070a, 0.55));
  const key = new THREE.DirectionalLight(0xfff1dc, 1.6);
  key.position.set(-12, 22, 14);
  key.castShadow = shadows;
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, { left: -22, right: 22, top: 18, bottom: -18, near: 1, far: 70 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -0.0005;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x3fb8c9, 0.65);
  rim.position.set(16, 8, -18);
  scene.add(rim);
  const warm = new THREE.PointLight(0xffb46b, 18, 30, 1.6);
  warm.position.set(0, 7, 2);
  scene.add(warm);

  // floor and grid
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ color: 0x0b0f14, roughness: 0.92, metalness: 0.1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(140, 140, 0x1d2a38, 0x141c26);
  grid.position.y = 0.005;
  scene.add(grid);

  const built = buildScenes(THREE);
  built.forEach((b) => { b.group.visible = false; scene.add(b.group); });
  let current = Math.max(0, Math.min(built.length - 1, opts.scene || 0));
  built[current].group.visible = true;

  const calloutEls = opts.callouts || null;
  const reduced = !!opts.reducedMotion;
  const orbit = opts.orbit || "sway";
  let shiftX = opts.shiftX || 0;
  let w = 1, h = 1;
  const v = new THREE.Vector3();
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const narrow = w < 760;
    if (shiftX && !narrow) camera.setViewOffset(w, h, -w * shiftX, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  resize();

  const placeCamera = (t) => {
    const b = built[current];
    const narrow = w < 760;
    const R = b.radius * (narrow ? 1.35 : 1);
    let ang;
    if (orbit === "full") ang = t * 0.08;
    else ang = 0.55 * Math.sin(t * 0.045) + 0.12;
    ang += mouse.x * 0.12;
    camera.position.set(b.center[0] + Math.sin(ang) * R, b.height + mouse.y * 1.2, b.center[2] + Math.cos(ang) * R);
    camera.lookAt(b.center[0], b.center[1], b.center[2]);
  };

  const placeCallouts = () => {
    if (!calloutEls) return;
    const list = built[current].callouts;
    calloutEls.forEach((el, i) => {
      if (!el) return;
      const c = list[i];
      if (!c) { el.style.opacity = "0"; return; }
      v.set(c.at[0], c.at[1], c.at[2]).project(camera);
      const vis = v.z < 1 && v.x > -1.1 && v.x < 1.1 && v.y > -1.1 && v.y < 1.1;
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      el.style.opacity = vis ? "1" : "0";
    });
  };

  let raf = 0, running = false, visible = true, last = performance.now(), clock = 8;
  const frame = (now) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!reduced) clock += dt;
    mouse.x += (mouse.tx - mouse.x) * 0.04;
    mouse.y += (mouse.ty - mouse.y) * 0.04;
    built[current].update(clock);
    placeCamera(clock);
    renderer.render(scene, camera);
    placeCallouts();
    if (running && visible && !reduced) raf = requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };

  const onMove = (e) => {
    if (reduced) return;
    const r = canvas.getBoundingClientRect();
    mouse.tx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2;
    mouse.ty = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * -2;
  };
  if (opts.parallax !== false) window.addEventListener("pointermove", onMove, { passive: true });
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { resize(); kick(); }) : null;
  ro ? ro.observe(canvas) : window.addEventListener("resize", resize);
  const io = typeof IntersectionObserver !== "undefined"
    ? new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) kick(); }, { threshold: 0.01 })
    : null;
  io && io.observe(canvas);
  const onVis = () => { if (!document.hidden) kick(); };
  document.addEventListener("visibilitychange", onVis);

  running = true;
  kick();

  return {
    count: built.length,
    setScene(i) {
      const n = ((i % built.length) + built.length) % built.length;
      built[current].group.visible = false;
      current = n;
      built[current].group.visible = true;
      kick();
    },
    setPaused(p) { running = !p; if (!p) kick(); },
    dispose() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      ro ? ro.disconnect() : window.removeEventListener("resize", resize);
      io && io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose()); else if (m) m.dispose();
      });
      renderer.dispose();
    },
  };
}
