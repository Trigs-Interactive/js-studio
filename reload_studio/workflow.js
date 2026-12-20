// workflow.js — Lightweight Node-Based Animation Workflow Engine for Reload Studio
// Zero external dependencies: draggable DOM nodes, smooth SVG cubic Bezier wires,
// pan/zoom canvas, EN/RO localization, preset reload graph, and direct compilation
// into Reload Studio quaternion-slerp / stop-motion keyframe tracks.

const NODE_DEFS = {
  part: {
    color: '#e59648',
    hasIn: false,
    hasOut: true,
    title: { en: 'Part', ro: 'Piesă' },
    defaults: () => ({ role: 'Magazine', partName: '' }),
  },
  move: {
    color: '#4cd964',
    hasIn: true,
    hasOut: true,
    title: { en: 'Move (XYZ)', ro: 'Mișcare (XYZ)' },
    defaults: () => ({ x: 0, y: -150, z: 0, dur: 0.35, interp: 'ease' }),
  },
  rotate: {
    color: '#f5b642',
    hasIn: true,
    hasOut: true,
    title: { en: 'Rotate', ro: 'Rotație' },
    defaults: () => ({ rx: 0, ry: 0, rz: -25, dur: 0.30, interp: 'ease' }),
  },
  transform: {
    color: '#b58cff',
    hasIn: true,
    hasOut: true,
    title: { en: 'Transform (6DoF)', ro: 'Transform (6DoF)' },
    defaults: () => ({ x: 35, y: -200, z: 0, rx: 0, ry: 0, rz: -30, dur: 0.40, interp: 'ease' }),
  },
  wait: {
    color: '#48d1ff',
    hasIn: true,
    hasOut: true,
    title: { en: 'Wait / Hold', ro: 'Pauză / Hold' },
    defaults: () => ({ dur: 0.30 }),
  },
  reset: {
    color: '#ff6b7b',
    hasIn: true,
    hasOut: true,
    title: { en: 'Reset Pose', ro: 'Reset Poziție' },
    defaults: () => ({ dur: 0.30, interp: 'ease' }),
  },
  output: {
    color: '#38c976',
    hasIn: true,
    hasOut: false,
    title: { en: 'Output Timeline', ro: 'Ieșire Timeline' },
    defaults: () => ({}),
  },
};

const LABELS = {
  en: {
    addPart: '+ Part',
    addMove: '+ Move',
    addRotate: '+ Rotate',
    addTransform: '+ 6DoF',
    addWait: '+ Wait',
    addReset: '+ Reset',
    preset: 'Preset: Reload',
    arrange: 'Auto-Layout',
    clear: 'Clear',
    exportGraph: 'Save Graph',
    importGraph: 'Load Graph',
    buildPlay: '⚡ Build & Play',
    buildOnly: 'Build Keys',
    hint: 'Drag nodes • Drag dot → dot to wire • Click wire to remove • Drag background to pan • Wheel to zoom • Ctrl+Enter = Build & Play',
    partLabel: 'Target',
    autoRole: '(Auto by role)',
    dur: 'Time (s)',
    mode: 'Mode',
    step: 'Stepped',
    linear: 'Linear',
    ease: 'Ease',
    delTitle: 'Delete node',
    noOut: 'Connect at least one Part chain to the green Output node.',
    built: (chains, keys, dur) => `Compiled ${chains} chain(s) → ${keys} keyframes (${dur.toFixed(2)}s)!`,
  },
  ro: {
    addPart: '+ Piesă',
    addMove: '+ Mișcare',
    addRotate: '+ Rotație',
    addTransform: '+ 6DoF',
    addWait: '+ Pauză',
    addReset: '+ Reset',
    preset: 'Preset: Reload',
    arrange: 'Auto-Aranjare',
    clear: 'Golește',
    exportGraph: 'Salvează Graf',
    importGraph: 'Încarcă Graf',
    buildPlay: '⚡ Compilează & Play',
    buildOnly: 'Doar Keys',
    hint: 'Trage noduri • Trage punct → punct pt legătură • Click pe fir pt ștergere • Trage fundalul pt pan • Scroll pt zoom • Ctrl+Enter = Play',
    partLabel: 'Țintă',
    autoRole: '(Auto după rol)',
    dur: 'Timp (s)',
    mode: 'Mod',
    step: 'Stepped',
    linear: 'Linear',
    ease: 'Ease',
    delTitle: 'Șterge nodul',
    noOut: 'Conectează cel puțin un lanț Piesă → ... → Ieșire Timeline.',
    built: (chains, keys, dur) => `Compilat ${chains} lanț(uri) → ${keys} keyframes (${dur.toFixed(2)}s)!`,
  },
};

export function createWorkflowEditor({ container, getParts, getLang, onCompile, onToast }) {
  let nodes = [];
  let edges = []; // [{ id, from, to }]
  let nextId = 1;
  let selectedNodeId = null;

  // Viewport pan & zoom
  let panX = 36;
  let panY = 36;
  let zoom = 1.0;

  let dragNode = null;
  let dragPan = null;
  let wireDrag = null; // { fromId, curX, curY }

  const t = (k) => (LABELS[getLang()] || LABELS.en)[k];

  // ---- Build Workspace DOM ----
  container.innerHTML = '';
  const root = document.createElement('div');
  root.className = 'wf-root';
  root.innerHTML = `
    <div class="wf-toolbar">
      <div class="wf-group">
        <button data-wf-add="part"></button>
        <button data-wf-add="move"></button>
        <button data-wf-add="rotate"></button>
        <button data-wf-add="transform"></button>
        <button data-wf-add="wait"></button>
        <button data-wf-add="reset"></button>
      </div>
      <div class="wf-group">
        <button data-wf-act="preset"></button>
        <button data-wf-act="arrange"></button>
        <button data-wf-act="clear"></button>
        <button data-wf-act="export"></button>
        <button data-wf-act="import"></button>
        <button data-wf-act="build"></button>
        <button data-wf-act="buildPlay" class="wf-primary"></button>
      </div>
    </div>
    <div class="wf-canvas" id="wf-canvas">
      <div class="wf-stage" id="wf-stage">
        <svg class="wf-svg" id="wf-svg"></svg>
        <div class="wf-nodes" id="wf-nodes"></div>
      </div>
      <div class="wf-hint" id="wf-hint"></div>
    </div>
    <input type="file" id="wf-import-file" accept=".json" style="display:none;" />
  `;
  container.appendChild(root);

  const canvasEl = root.querySelector('#wf-canvas');
  const stageEl = root.querySelector('#wf-stage');
  const svgEl = root.querySelector('#wf-svg');
  const nodesEl = root.querySelector('#wf-nodes');
  const hintEl = root.querySelector('#wf-hint');
  const importInput = root.querySelector('#wf-import-file');

  function updateToolbarLabels() {
    root.querySelector('[data-wf-add="part"]').textContent = t('addPart');
    root.querySelector('[data-wf-add="move"]').textContent = t('addMove');
    root.querySelector('[data-wf-add="rotate"]').textContent = t('addRotate');
    root.querySelector('[data-wf-add="transform"]').textContent = t('addTransform');
    root.querySelector('[data-wf-add="wait"]').textContent = t('addWait');
    root.querySelector('[data-wf-add="reset"]').textContent = t('addReset');
    root.querySelector('[data-wf-act="preset"]').textContent = t('preset');
    root.querySelector('[data-wf-act="arrange"]').textContent = t('arrange');
    root.querySelector('[data-wf-act="clear"]').textContent = t('clear');
    root.querySelector('[data-wf-act="export"]').textContent = t('exportGraph');
    root.querySelector('[data-wf-act="import"]').textContent = t('importGraph');
    root.querySelector('[data-wf-act="build"]').textContent = t('buildOnly');
    root.querySelector('[data-wf-act="buildPlay"]').textContent = t('buildPlay');
    hintEl.textContent = t('hint');
  }

  function applyStageTransform() {
    stageEl.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  }

  function addNode(type, x, y, dataOverride = {}) {
    const def = NODE_DEFS[type];
    if (!def) return null;
    const node = {
      id: `n${nextId++}`,
      type,
      x,
      y,
      data: { ...def.defaults(), ...dataOverride },
    };
    nodes.push(node);
    renderNodes();
    renderWires();
    return node;
  }

  function removeNode(id) {
    const node = nodes.find((n) => n.id === id);
    if (!node || node.type === 'output') return;
    nodes = nodes.filter((n) => n.id !== id);
    edges = edges.filter((e) => e.from !== id && e.to !== id);
    if (selectedNodeId === id) selectedNodeId = null;
    renderNodes();
    renderWires();
  }

  function connectNodes(fromId, toId) {
    if (fromId === toId) return;
    const fromN = nodes.find((n) => n.id === fromId);
    const toN = nodes.find((n) => n.id === toId);
    if (!fromN || !toN) return;
    if (!NODE_DEFS[fromN.type].hasOut || !NODE_DEFS[toN.type].hasIn) return;
    // Prevent immediate duplicate edge
    if (edges.some((e) => e.from === fromId && e.to === toId)) return;
    // Non-output nodes accept a single incoming chain; Output accepts multiple parallel chains!
    if (toN.type !== 'output') {
      edges = edges.filter((e) => e.to !== toId);
    }
    // Single outgoing wire per source node keeps execution order unambiguous
    edges = edges.filter((e) => e.from !== fromId);
    edges.push({ id: `e${nextId++}`, from: fromId, to: toId });
    renderWires();
  }

  function getSocketStagePos(nodeId, kind) {
    const dot = nodesEl.querySelector(`[data-socket="${nodeId}:${kind}"]`);
    if (!dot) return null;
    const dRect = dot.getBoundingClientRect();
    const sRect = stageEl.getBoundingClientRect();
    return {
      x: (dRect.left + dRect.width * 0.5 - sRect.left) / zoom,
      y: (dRect.top + dRect.height * 0.5 - sRect.top) / zoom,
    };
  }

  function bezierPath(a, b) {
    const dx = Math.max(55, Math.abs(b.x - a.x) * 0.5);
    return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
  }

  function renderWires() {
    svgEl.innerHTML = '';
    const ns = 'http://www.w3.org/2000/svg';

    for (const e of edges) {
      const a = getSocketStagePos(e.from, 'out');
      const b = getSocketStagePos(e.to, 'in');
      if (!a || !b) continue;
      const fromN = nodes.find((n) => n.id === e.from);
      const col = fromN ? NODE_DEFS[fromN.type].color : '#e59648';

      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', bezierPath(a, b));
      path.setAttribute('stroke', col);
      path.setAttribute('class', 'wf-wire');
      path.setAttribute('title', 'Click to disconnect');
      path.addEventListener('click', (ev) => {
        ev.stopPropagation();
        edges = edges.filter((x) => x.id !== e.id);
        renderWires();
      });
      svgEl.appendChild(path);
    }

    if (wireDrag) {
      const a = getSocketStagePos(wireDrag.fromId, 'out');
      if (a) {
        const temp = document.createElementNS(ns, 'path');
        temp.setAttribute('d', bezierPath(a, { x: wireDrag.curX, y: wireDrag.curY }));
        temp.setAttribute('stroke', '#ffffff');
        temp.setAttribute('stroke-dasharray', '6 5');
        temp.setAttribute('class', 'wf-wire-temp');
        svgEl.appendChild(temp);
      }
    }
  }

  function makeNumField(node, key, label, step = 1) {
    const row = document.createElement('label');
    row.className = 'wf-field';
    row.innerHTML = `<span>${label}</span>`;
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.step = String(step);
    inp.value = String(node.data[key]);
    inp.addEventListener('input', () => {
      const v = Number(inp.value);
      if (Number.isFinite(v)) node.data[key] = v;
    });
    inp.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    row.appendChild(inp);
    return row;
  }

  function makeInterpField(node) {
    const row = document.createElement('label');
    row.className = 'wf-field';
    row.innerHTML = `<span>${t('mode')}</span>`;
    const sel = document.createElement('select');
    for (const [val, txt] of [['step', t('step')], ['linear', t('linear')], ['ease', t('ease')]]) {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = txt;
      if (node.data.interp === val) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener('change', () => { node.data.interp = sel.value; });
    sel.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    row.appendChild(sel);
    return row;
  }

  function renderNodes() {
    const curLang = getLang();
    const parts = getParts();
    nodesEl.innerHTML = '';

    for (const node of nodes) {
      const def = NODE_DEFS[node.type];
      const card = document.createElement('div');
      card.className = 'wf-node' + (selectedNodeId === node.id ? ' selected' : '');
      card.style.left = `${node.x}px`;
      card.style.top = `${node.y}px`;
      card.style.setProperty('--node-color', def.color);
      card.dataset.nodeId = node.id;

      // Header (drag handle)
      const head = document.createElement('div');
      head.className = 'wf-node-head';
      head.innerHTML = `<span class="wf-node-title">${def.title[curLang] || def.title.en}</span>`;
      if (node.type !== 'output') {
        const delBtn = document.createElement('button');
        delBtn.className = 'wf-node-del';
        delBtn.textContent = '×';
        delBtn.title = t('delTitle');
        delBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        delBtn.addEventListener('click', (ev) => { ev.stopPropagation(); removeNode(node.id); });
        head.appendChild(delBtn);
      }
      head.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
        selectedNodeId = node.id;
        dragNode = {
          node,
          startMouseX: ev.clientX,
          startMouseY: ev.clientY,
          startX: node.x,
          startY: node.y,
        };
        nodesEl.querySelectorAll('.wf-node').forEach((el) =>
          el.classList.toggle('selected', el.dataset.nodeId === node.id)
        );
      });
      card.appendChild(head);

      // Sockets
      if (def.hasIn) {
        const sIn = document.createElement('div');
        sIn.className = 'wf-socket wf-in';
        sIn.dataset.socket = `${node.id}:in`;
        sIn.addEventListener('pointerup', (ev) => {
          if (wireDrag) {
            ev.stopPropagation();
            connectNodes(wireDrag.fromId, node.id);
            wireDrag = null;
            renderWires();
          }
        });
        card.appendChild(sIn);
      }
      if (def.hasOut) {
        const sOut = document.createElement('div');
        sOut.className = 'wf-socket wf-out';
        sOut.dataset.socket = `${node.id}:out`;
        sOut.addEventListener('pointerdown', (ev) => {
          ev.stopPropagation();
          const sRect = stageEl.getBoundingClientRect();
          wireDrag = {
            fromId: node.id,
            curX: (ev.clientX - sRect.left) / zoom,
            curY: (ev.clientY - sRect.top) / zoom,
          };
          renderWires();
        });
        card.appendChild(sOut);
      }

      // Body fields
      const body = document.createElement('div');
      body.className = 'wf-node-body';

      if (node.type === 'part') {
        const row = document.createElement('label');
        row.className = 'wf-field';
        row.innerHTML = `<span>${t('partLabel')}</span>`;
        const sel = document.createElement('select');
        const roles = ['Root', 'Magazine', 'BoltCarrier', 'DustCover', 'Stock', 'Optic', 'Handguard', 'Foregrip', 'Flashlight', 'PistolGrip', 'Barrel', 'Muzzle', 'Trigger', 'Receiver'];
        const ogR = document.createElement('optgroup');
        ogR.label = t('autoRole');
        for (const r of roles) {
          const o = document.createElement('option');
          o.value = `role:${r}`;
          o.textContent = r;
          if (!node.data.partName && node.data.role === r) o.selected = true;
          ogR.appendChild(o);
        }
        sel.appendChild(ogR);

        if (parts.length) {
          const ogP = document.createElement('optgroup');
          ogP.label = 'Loaded Model Parts';
          for (const p of parts) {
            const o = document.createElement('option');
            o.value = `name:${p.name}`;
            o.textContent = `${p.name} [${p.role}]`;
            if (node.data.partName === p.name) o.selected = true;
            ogP.appendChild(o);
          }
          sel.appendChild(ogP);
        }
        sel.addEventListener('change', () => {
          if (sel.value.startsWith('role:')) {
            node.data.role = sel.value.slice(5);
            node.data.partName = '';
          } else {
            node.data.partName = sel.value.slice(5);
          }
        });
        sel.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        row.appendChild(sel);
        body.appendChild(row);
      } else if (node.type === 'move') {
        body.appendChild(makeNumField(node, 'x', 'ΔX mm', 5));
        body.appendChild(makeNumField(node, 'y', 'ΔY mm', 5));
        body.appendChild(makeNumField(node, 'z', 'ΔZ mm', 5));
        body.appendChild(makeNumField(node, 'dur', t('dur'), 0.05));
        body.appendChild(makeInterpField(node));
      } else if (node.type === 'rotate') {
        body.appendChild(makeNumField(node, 'rz', 'Pitch Z°', 1));
        body.appendChild(makeNumField(node, 'ry', 'Yaw Y°', 1));
        body.appendChild(makeNumField(node, 'rx', 'Roll X°', 1));
        body.appendChild(makeNumField(node, 'dur', t('dur'), 0.05));
        body.appendChild(makeInterpField(node));
      } else if (node.type === 'transform') {
        body.appendChild(makeNumField(node, 'x', 'ΔX mm', 5));
        body.appendChild(makeNumField(node, 'y', 'ΔY mm', 5));
        body.appendChild(makeNumField(node, 'z', 'ΔZ mm', 5));
        body.appendChild(makeNumField(node, 'rz', 'Pitch Z°', 1));
        body.appendChild(makeNumField(node, 'ry', 'Yaw Y°', 1));
        body.appendChild(makeNumField(node, 'rx', 'Roll X°', 1));
        body.appendChild(makeNumField(node, 'dur', t('dur'), 0.05));
        body.appendChild(makeInterpField(node));
      } else if (node.type === 'wait') {
        body.appendChild(makeNumField(node, 'dur', t('dur'), 0.05));
      } else if (node.type === 'reset') {
        body.appendChild(makeNumField(node, 'dur', t('dur'), 0.05));
        body.appendChild(makeInterpField(node));
      } else if (node.type === 'output') {
        const info = document.createElement('div');
        info.className = 'wf-out-info';
        info.textContent = '→ Reload Studio';
        body.appendChild(info);
      }

      card.appendChild(body);
      nodesEl.appendChild(card);
    }

    // Recompute wire coords after layout pass
    requestAnimationFrame(renderWires);
  }

  // ---- Compiler: Walks every Part -> ... -> Output chain into keyframe tracks ----
  function compileGraph() {
    const outNode = nodes.find((n) => n.type === 'output');
    if (!outNode) return null;

    const parts = getParts();
    const resolvePart = (pNode) => {
      if (pNode.data.partName) {
        return parts.find((p) => p.name === pNode.data.partName) || null;
      }
      return parts.find((p) => p.role === pNode.data.role) || null;
    };

    const nextOf = (id) => {
      const e = edges.find((x) => x.from === id);
      return e ? nodes.find((n) => n.id === e.to) : null;
    };

    const tracks = {};
    let chains = 0;
    let totalKeys = 0;
    let maxDur = 0;

    for (const startNode of nodes.filter((n) => n.type === 'part')) {
      const chain = [];
      let cur = nextOf(startNode.id);
      let guard = 0;
      let reachesOut = false;

      while (cur && guard++ < 64) {
        if (cur.type === 'output') { reachesOut = true; break; }
        chain.push(cur);
        cur = nextOf(cur.id);
      }
      if (!reachesOut || chain.length === 0) continue;

      const target = resolvePart(startNode);
      if (!target) continue;

      let state = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
      let time = 0;
      const keys = [{ t: 0, ...state, interp: chain[0].data.interp || 'ease' }];

      for (const step of chain) {
        const dur = Math.max(0.02, Number(step.data.dur) || 0.02);
        const mode = step.data.interp || 'ease';
        if (step.type === 'wait') {
          // Stamp hold pose at end of wait window
          keys[keys.length - 1].interp = 'step';
          time += dur;
          keys.push({ t: Math.round(time * 1000) / 1000, ...state, interp: mode });
        } else {
          if (step.type === 'move') {
            state = {
              ...state,
              x: state.x + (Number(step.data.x) || 0),
              y: state.y + (Number(step.data.y) || 0),
              z: state.z + (Number(step.data.z) || 0),
            };
          } else if (step.type === 'rotate') {
            state = {
              ...state,
              rx: state.rx + (Number(step.data.rx) || 0),
              ry: state.ry + (Number(step.data.ry) || 0),
              rz: state.rz + (Number(step.data.rz) || 0),
            };
          } else if (step.type === 'transform') {
            state = {
              x: state.x + (Number(step.data.x) || 0),
              y: state.y + (Number(step.data.y) || 0),
              z: state.z + (Number(step.data.z) || 0),
              rx: state.rx + (Number(step.data.rx) || 0),
              ry: state.ry + (Number(step.data.ry) || 0),
              rz: state.rz + (Number(step.data.rz) || 0),
            };
          } else if (step.type === 'reset') {
            state = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
          }
          keys[keys.length - 1].interp = mode;
          time += dur;
          keys.push({ t: Math.round(time * 1000) / 1000, ...state, interp: mode });
        }
      }

      tracks[target.name] = keys;
      chains++;
      totalKeys += keys.length;
      if (time > maxDur) maxDur = time;
    }

    if (chains === 0) {
      onToast(t('noOut'));
      return null;
    }

    return { tracks, duration: Math.max(0.5, Math.ceil(maxDur * 10) / 10), chains, totalKeys };
  }

  function runCompile(switchAndPlay) {
    const res = compileGraph();
    if (!res) return;
    onCompile(res.tracks, res.duration, switchAndPlay);
    onToast(t('built')(res.chains, res.totalKeys, res.duration));
  }

  // ---- Built-in Tactical Reload Workflow Preset ----
  function loadPresetReload() {
    nodes = [];
    edges = [];
    nextId = 1;
    panX = 24;
    panY = 24;
    zoom = 0.88;
    applyStageTransform();

    const out = addNode('output', 1100, 220);

    // Chain 1: Whole Weapon subtle cant + recoil settle
    const r0 = addNode('part', 20, 20, { role: 'Root', partName: '' });
    const r1 = addNode('rotate', 240, 20, { rx: -18, ry: -8, rz: 14, dur: 0.35, interp: 'ease' });
    const r2 = addNode('wait', 460, 20, { dur: 1.15 });
    const r3 = addNode('rotate', 670, 20, { rx: 24, ry: 8, rz: -18, dur: 0.35, interp: 'ease' });
    const r4 = addNode('reset', 880, 20, { dur: 0.45, interp: 'ease' });
    connectNodes(r0.id, r1.id);
    connectNodes(r1.id, r2.id);
    connectNodes(r2.id, r3.id);
    connectNodes(r3.id, r4.id);
    connectNodes(r4.id, out.id);

    // Chain 2: Magazine drop + tilt + insert
    const m0 = addNode('part', 20, 240, { role: 'Magazine', partName: '' });
    const m1 = addNode('wait', 240, 240, { dur: 0.30 });
    const m2 = addNode('transform', 450, 240, { x: 45, y: -240, z: 0, rx: 0, ry: 0, rz: -34, dur: 0.45, interp: 'ease' });
    const m3 = addNode('wait', 670, 240, { dur: 0.25 });
    const m4 = addNode('reset', 880, 240, { dur: 0.45, interp: 'ease' });
    connectNodes(m0.id, m1.id);
    connectNodes(m1.id, m2.id);
    connectNodes(m2.id, m3.id);
    connectNodes(m3.id, m4.id);
    connectNodes(m4.id, out.id);

    // Chain 3: Bolt Carrier rack & slam
    const b0 = addNode('part', 20, 490, { role: 'BoltCarrier', partName: '' });
    const b1 = addNode('wait', 240, 490, { dur: 1.65 });
    const b2 = addNode('move', 450, 490, { x: -82, y: 0, z: 0, dur: 0.22, interp: 'linear' });
    const b3 = addNode('reset', 680, 490, { dur: 0.16, interp: 'linear' });
    connectNodes(b0.id, b1.id);
    connectNodes(b1.id, b2.id);
    connectNodes(b2.id, b3.id);
    connectNodes(b3.id, out.id);

    renderNodes();
    renderWires();
  }

  function autoArrange() {
    const startNodes = nodes.filter((n) => n.type === 'part');
    let rowY = 20;
    const out = nodes.find((n) => n.type === 'output');
    let maxCol = 1;
    const visited = new Set();

    for (const st of startNodes) {
      let cur = st;
      let col = 0;
      while (cur && cur.type !== 'output' && col < 16) {
        cur.x = 20 + col * 218;
        cur.y = rowY;
        visited.add(cur.id);
        const e = edges.find((x) => x.from === cur.id);
        cur = e ? nodes.find((n) => n.id === e.to) : null;
        col++;
      }
      if (col > maxCol) maxCol = col;
      rowY += 230;
    }
    if (out) {
      out.x = 20 + maxCol * 218;
      out.y = Math.max(20, (rowY - 230) * 0.5);
      visited.add(out.id);
    }
    let strayX = 20;
    for (const n of nodes) {
      if (!visited.has(n.id)) { n.x = strayX; n.y = rowY; strayX += 218; }
    }
    renderNodes();
    renderWires();
  }

  // ---- Events: Pan, Zoom, Drag Nodes, Draw Wires ----
  canvasEl.addEventListener('pointerdown', (ev) => {
    if (ev.target === canvasEl || ev.target === stageEl || ev.target === svgEl) {
      selectedNodeId = null;
      nodesEl.querySelectorAll('.wf-node').forEach((el) => el.classList.remove('selected'));
      dragPan = { sx: ev.clientX, sy: ev.clientY, px: panX, py: panY };
    }
  });

  window.addEventListener('pointermove', (ev) => {
    if (dragNode) {
      dragNode.node.x = Math.round(dragNode.startX + (ev.clientX - dragNode.startMouseX) / zoom);
      dragNode.node.y = Math.round(dragNode.startY + (ev.clientY - dragNode.startMouseY) / zoom);
      const el = nodesEl.querySelector(`[data-node-id="${dragNode.node.id}"]`);
      if (el) { el.style.left = `${dragNode.node.x}px`; el.style.top = `${dragNode.node.y}px`; }
      renderWires();
    } else if (wireDrag) {
      const sRect = stageEl.getBoundingClientRect();
      wireDrag.curX = (ev.clientX - sRect.left) / zoom;
      wireDrag.curY = (ev.clientY - sRect.top) / zoom;
      renderWires();
    } else if (dragPan) {
      panX = dragPan.px + (ev.clientX - dragPan.sx);
      panY = dragPan.py + (ev.clientY - dragPan.sy);
      applyStageTransform();
    }
  });

  window.addEventListener('pointerup', () => {
    dragNode = null;
    dragPan = null;
    if (wireDrag) { wireDrag = null; renderWires(); }
  });

  canvasEl.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const delta = ev.deltaY > 0 ? 0.92 : 1.08;
    zoom = Math.max(0.42, Math.min(1.8, zoom * delta));
    applyStageTransform();
    renderWires();
  }, { passive: false });

  // Toolbar buttons
  root.querySelectorAll('[data-wf-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.wfAdd;
      const cx = (canvasEl.clientWidth * 0.42 - panX) / zoom;
      const cy = (canvasEl.clientHeight * 0.35 - panY) / zoom;
      addNode(type, Math.round(cx + Math.random() * 40 - 20), Math.round(cy + Math.random() * 40 - 20));
    });
  });

  root.querySelector('[data-wf-act="preset"]').addEventListener('click', loadPresetReload);
  root.querySelector('[data-wf-act="arrange"]').addEventListener('click', autoArrange);
  root.querySelector('[data-wf-act="clear"]').addEventListener('click', () => {
    nodes = []; edges = []; nextId = 1;
    addNode('output', 820, 200);
    renderNodes(); renderWires();
  });
  root.querySelector('[data-wf-act="build"]').addEventListener('click', () => runCompile(false));
  root.querySelector('[data-wf-act="buildPlay"]').addEventListener('click', () => runCompile(true));

  root.querySelector('[data-wf-act="export"]').addEventListener('click', () => {
    const payload = { version: 1, type: 'js-studio-workflow', nodes, edges };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'reload_workflow.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  root.querySelector('[data-wf-act="import"]').addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (Array.isArray(data.nodes) && Array.isArray(data.edges)) {
        nodes = data.nodes;
        edges = data.edges;
        nextId = nodes.length + edges.length + 10;
        renderNodes(); renderWires();
      }
    } catch (err) {
      onToast(String(err));
    }
    ev.target.value = '';
  });

  window.addEventListener('keydown', (ev) => {
    if (container.style.display === 'none') return;
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      runCompile(true);
    } else if (ev.key === 'Delete' && selectedNodeId && ev.target.tagName !== 'INPUT') {
      removeNode(selectedNodeId);
    }
  });

  updateToolbarLabels();
  loadPresetReload();

  return {
    refresh: () => { updateToolbarLabels(); renderNodes(); renderWires(); },
    compile: (play) => runCompile(play),
    loadPreset: loadPresetReload,
  };
}
