// ── Globals ──────────────────────────────────────────────────────────────────
let tokens = [];
let charts = {};
let currentStep = 0;
const TOTAL_STEPS = 7;

// ── Color palette ───────────────────────────────────────────────────────────
const COLORS = [
  '#2563eb', '#7c3aed', '#db2777', '#d97706', '#059669',
  '#0891b2', '#dc2626', '#65a30d', '#ea580c', '#4f46e5',
  '#0d9488', '#c026d3', '#ca8a04', '#0891b2', '#ea580c',
  '#7c3aed', '#059669', '#db2777', '#d97706', '#0d9488',
];

function colorFor(i) { return COLORS[i % COLORS.length]; }
function bgFor(i) { return colorFor(i) + '18'; }

// ── Embeddings ──────────────────────────────────────────────────────────────
const EMBED_DIM = 16;

function seededRandom(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tokenEmbedding(tokenId) {
  const rng = seededRandom(tokenId * 7919);
  return Array.from({ length: EMBED_DIM }, () => +(rng() * 2 - 1).toFixed(4));
}

function positionalEmbedding(pos) {
  return Array.from({ length: EMBED_DIM }, (_, i) => {
    const freq = 1 / Math.pow(10000, (2 * Math.floor(i / 2)) / EMBED_DIM);
    return +(i % 2 === 0 ? Math.sin(pos * freq) : Math.cos(pos * freq)).toFixed(4);
  });
}

function addVectors(a, b) {
  return a.map((v, i) => +(v + b[i]).toFixed(4));
}

// ── Tokenization ────────────────────────────────────────────────────────────
function tokenize(text) {
  const encoder = window.GPTTokenizer_r50k_base;
  if (!encoder) { alert('gpt-tokenizer not loaded.'); return []; }
  const ids = encoder.encode(text);
  return ids.map((id) => ({ text: encoder.decode([id]), id }));
}

// ── Intro ──────────────────────────────────────────────────────────────────
const intro = document.getElementById('intro');
const stage = document.getElementById('stage');

document.getElementById('btn-start').addEventListener('click', () => {
  gsap.to(intro, {
    opacity: 0,
    duration: 0.35,
    ease: 'power2.in',
    onComplete: () => {
      intro.classList.add('hidden');
      stage.classList.remove('hidden');
      gsap.fromTo(stage, { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'power2.out' });
    },
  });
});

// ── Step IDs in order ───────────────────────────────────────────────────────
const STEP_SECTIONS = [
  'step-input', 'step-tokens', 'step-token-ids', 'step-sliding-window',
  'step-token-embed', 'step-pos-embed', 'step-input-embed',
];

// Track which steps have been rendered (so we don't re-render on back)
const rendered = new Set([0]); // step 0 (input) is always rendered

// ── Navigation ──────────────────────────────────────────────────────────────
const nav = document.getElementById('step-nav');
const btnBack = document.getElementById('btn-back');
const btnNext = document.getElementById('btn-next');
const dotsContainer = document.getElementById('progress-dots');

// Build dots
for (let i = 0; i < TOTAL_STEPS; i++) {
  const dot = document.createElement('div');
  dot.className = 'dot' + (i === 0 ? ' active' : '');
  dotsContainer.appendChild(dot);
}

function updateNav() {
  btnBack.disabled = currentStep === 0;
  // Can only go forward if tokens exist (past step 0) and not at end
  btnNext.disabled = currentStep >= TOTAL_STEPS - 1 || (currentStep === 0 && !tokens.length);

  const dots = dotsContainer.querySelectorAll('.dot');
  dots.forEach((d, i) => {
    d.classList.toggle('active', i === currentStep);
    d.classList.toggle('visited', i < currentStep);
  });
}

function goToStep(targetStep, direction) {
  if (targetStep < 0 || targetStep >= TOTAL_STEPS) return;

  const currentEl = document.getElementById(STEP_SECTIONS[currentStep]);
  const targetEl = document.getElementById(STEP_SECTIONS[targetStep]);

  // Animate out current
  gsap.to(currentEl, {
    opacity: 0,
    x: direction === 'forward' ? -40 : 40,
    duration: 0.25,
    ease: 'power2.in',
    onComplete: () => {
      currentEl.classList.remove('active');
      gsap.set(currentEl, { clearProps: 'all' });

      // Render step content if first time
      if (!rendered.has(targetStep)) {
        rendered.add(targetStep);
        renderStep(targetStep);
      }

      // Show and animate in target
      targetEl.classList.add('active');
      gsap.fromTo(targetEl,
        { opacity: 0, x: direction === 'forward' ? 40 : -40 },
        { opacity: 1, x: 0, duration: 0.3, ease: 'power2.out' }
      );

      currentStep = targetStep;
      updateNav();
    },
  });
}

function renderStep(step) {
  switch (step) {
    case 1: renderTokensStep(); break;
    case 2: renderTokenIdsStep(); break;
    case 3: renderSlidingWindow(); break;
    case 4: renderTokenEmbedPicks(); break;
    case 5: renderPosEmbedPicks(); break;
    case 6: renderInputEmbedPicks(); break;
  }
}

// ── GSAP helpers ────────────────────────────────────────────────────────────
function animateInlineTokens(container) {
  const els = container.querySelectorAll('.inline-token, .inline-token-id');
  gsap.fromTo(els,
    { opacity: 0, y: 5 },
    { opacity: 1, y: 0, duration: 0.3, stagger: 0.03, ease: 'power2.out' }
  );
}

function animateCountUp(element, targetValue) {
  const proxy = { val: 0 };
  gsap.to(proxy, {
    val: targetValue,
    duration: 0.4,
    ease: 'power2.out',
    onUpdate: () => { element.textContent = Math.round(proxy.val); },
  });
}

// ── DOM helpers ─────────────────────────────────────────────────────────────
function createInlineToken(token, index) {
  const span = document.createElement('span');
  span.className = 'inline-token';
  span.style.background = bgFor(index);
  span.style.borderBottomColor = colorFor(index);
  span.textContent = token.text.trim();
  return span;
}

function createInlineTokenId(token, index, opts = {}) {
  const wrapper = document.createElement('span');
  wrapper.className = 'inline-token-id' + (opts.clickable ? ' clickable' : '');
  wrapper.style.background = bgFor(index);
  wrapper.style.borderBottomColor = colorFor(index);

  const text = document.createElement('span');
  text.className = 'it-text';
  text.textContent = token.text.trim();

  const id = document.createElement('span');
  id.className = 'it-id';
  id.textContent = opts.animateId ? '0' : token.id;

  wrapper.appendChild(text);
  wrapper.appendChild(id);

  if (opts.onClick) {
    wrapper.addEventListener('click', () => opts.onClick(wrapper, token, index));
  }

  return wrapper;
}

// ── Chart helpers ───────────────────────────────────────────────────────────
const dimLabels = Array.from({ length: EMBED_DIM }, (_, i) => `d${i}`);

function makeBarChart(canvasId, data, label, color) {
  if (charts[canvasId]) charts[canvasId].destroy();
  const ctx = document.getElementById(canvasId).getContext('2d');

  charts[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: dimLabels,
      datasets: [{
        label,
        data: data.map(() => 0),
        backgroundColor: color + '66',
        borderColor: color,
        borderWidth: 1,
        borderRadius: 2,
      }],
    },
    options: {
      responsive: true,
      animation: false,
      scales: {
        y: {
          min: -1.5, max: 1.5,
          ticks: { color: '#6b7280', font: { size: 10 } },
          grid: { color: 'rgba(0,0,0,0.06)' },
        },
        x: {
          ticks: { color: '#6b7280', font: { size: 9 } },
          grid: { display: false },
        },
      },
      plugins: {
        legend: { display: true, labels: { color: '#374151', font: { size: 11 } } },
      },
    },
  });

  const proxy = { t: 0 };
  gsap.to(proxy, {
    t: 1,
    duration: 0.4,
    ease: 'power2.out',
    onUpdate: () => {
      charts[canvasId].data.datasets[0].data = data.map((v) => v * proxy.t);
      charts[canvasId].update('none');
    },
  });
}

// ── Step renderers ──────────────────────────────────────────────────────────

function renderTokensStep() {
  const container = document.getElementById('tokens-display');
  container.innerHTML = '';
  tokens.forEach((tok, i) => container.appendChild(createInlineToken(tok, i)));
  animateInlineTokens(container);
}

function renderTokenIdsStep() {
  const container = document.getElementById('token-ids-display');
  container.innerHTML = '';
  tokens.forEach((tok, i) => {
    container.appendChild(createInlineTokenId(tok, i, { animateId: true }));
  });
  animateInlineTokens(container);
  const idSpans = container.querySelectorAll('.it-id');
  idSpans.forEach((span, i) => {
    gsap.delayedCall(i * 0.05, () => animateCountUp(span, tokens[i].id));
  });

  // Render KaTeX vector
  const ids = tokens.map(t => t.id);
  const latex = `\\begin{bmatrix} ${ids.join(' & ')} \\end{bmatrix}`;
  katex.render(latex, document.getElementById('ids-matrix'), { displayMode: true });
}

function renderSlidingWindow() {
  const maxLen = +document.getElementById('slider-maxlen').value;
  const stride = +document.getElementById('slider-stride').value;
  document.getElementById('val-maxlen').textContent = maxLen;
  document.getElementById('val-stride').textContent = stride;

  const container = document.getElementById('sliding-window-display');
  container.innerHTML = '';

  if (tokens.length < 2) {
    container.innerHTML = '<p class="text-gray-400 text-sm">Need at least 2 tokens.</p>';
    return;
  }

  for (let start = 0; start + maxLen < tokens.length; start += stride) {
    const inputTokens = tokens.slice(start, start + maxLen);
    const targetTokens = tokens.slice(start + 1, start + maxLen + 1);

    const pair = document.createElement('div');
    pair.className = 'sw-pair';

    const inputLabel = document.createElement('span');
    inputLabel.className = 'sw-label text-blue-600';
    inputLabel.textContent = 'Input';
    pair.appendChild(inputLabel);

    inputTokens.forEach((tok, j) => {
      const span = document.createElement('span');
      span.className = 'sw-token';
      span.style.background = bgFor(start + j);
      span.style.color = colorFor(start + j);
      span.style.borderBottomColor = colorFor(start + j);
      const text = document.createElement('span');
      text.textContent = tok.text.trim();
      const id = document.createElement('span');
      id.className = 'sw-token-id';
      id.textContent = tok.id;
      span.appendChild(text);
      span.appendChild(id);
      pair.appendChild(span);
    });

    const arrow = document.createElement('span');
    arrow.className = 'sw-arrow';
    arrow.textContent = ' \u2192 ';
    pair.appendChild(arrow);

    const targetLabel = document.createElement('span');
    targetLabel.className = 'sw-label text-emerald-600';
    targetLabel.textContent = 'Target';
    pair.appendChild(targetLabel);

    targetTokens.forEach((tok, j) => {
      const span = document.createElement('span');
      span.className = 'sw-token';
      span.style.background = bgFor(start + 1 + j);
      span.style.color = colorFor(start + 1 + j);
      span.style.borderBottomColor = colorFor(start + 1 + j);
      const text = document.createElement('span');
      text.textContent = tok.text.trim();
      const id = document.createElement('span');
      id.className = 'sw-token-id';
      id.textContent = tok.id;
      span.appendChild(text);
      span.appendChild(id);
      pair.appendChild(span);
    });

    container.appendChild(pair);
  }

  const pairs = container.querySelectorAll('.sw-pair');
  gsap.fromTo(pairs,
    { opacity: 0, x: -20 },
    { opacity: 1, x: 0, duration: 0.3, stagger: 0.05, ease: 'power2.out' }
  );

  // Build KaTeX matrices
  const inputRows = [];
  const targetRows = [];
  for (let start = 0; start + maxLen < tokens.length; start += stride) {
    inputRows.push(tokens.slice(start, start + maxLen).map(t => t.id));
    targetRows.push(tokens.slice(start + 1, start + maxLen + 1).map(t => t.id));
  }

  const matricesEl = document.getElementById('sw-matrices');
  if (inputRows.length) {
    matricesEl.classList.remove('hidden');
    renderKatexMatrix('matrix-input', inputRows);
    renderKatexMatrix('matrix-target', targetRows);
  } else {
    matricesEl.classList.add('hidden');
  }
}

function renderKatexMatrix(containerId, rows) {
  const body = rows.map(r => r.join(' & ')).join(' \\\\ ');
  const latex = `\\begin{bmatrix} ${body} \\end{bmatrix}`;
  katex.render(latex, document.getElementById(containerId), { displayMode: true });
}

function renderTokenEmbedPicks() {
  const container = document.getElementById('token-embed-picks');
  container.innerHTML = '';
  tokens.forEach((tok, i) => {
    container.appendChild(createInlineTokenId(tok, i, {
      clickable: true,
      onClick: (el, token) => {
        container.querySelectorAll('.inline-token-id').forEach((c) => c.classList.remove('selected'));
        el.classList.add('selected');
        document.getElementById('token-embed-chart-wrap').classList.remove('hidden');
        document.getElementById('token-embed-label').textContent =
          `Token "${token.text.trim()}" (ID ${token.id}) \u2014 illustrative 16-d embedding`;
        makeBarChart('chart-token-embed', tokenEmbedding(token.id), `Token ${token.id}`, colorFor(i));
      },
    }));
  });
  animateInlineTokens(container);
}

function renderPosEmbedPicks() {
  const container = document.getElementById('pos-embed-picks');
  container.innerHTML = '';
  tokens.forEach((tok, i) => {
    container.appendChild(createInlineTokenId(tok, i, {
      clickable: true,
      onClick: (el, token) => {
        container.querySelectorAll('.inline-token-id').forEach((c) => c.classList.remove('selected'));
        el.classList.add('selected');
        document.getElementById('pos-embed-charts').classList.remove('hidden');

        const posA = 0;
        const posB = Math.min(7, tokens.length - 1);

        document.getElementById('pos-label-a').textContent =
          `"${token.text.trim()}" at position ${posA} \u2014 positional embedding`;
        document.getElementById('pos-label-b').textContent =
          `"${token.text.trim()}" at position ${posB} \u2014 positional embedding`;

        makeBarChart('chart-pos-a', positionalEmbedding(posA), `Position ${posA}`, '#2563eb');
        makeBarChart('chart-pos-b', positionalEmbedding(posB), `Position ${posB}`, '#7c3aed');
      },
    }));
  });
  animateInlineTokens(container);
}

function renderInputEmbedPicks() {
  const container = document.getElementById('input-embed-picks');
  container.innerHTML = '';
  tokens.forEach((tok, i) => {
    container.appendChild(createInlineTokenId(tok, i, {
      clickable: true,
      onClick: (el, token, index) => {
        container.querySelectorAll('.inline-token-id').forEach((c) => c.classList.remove('selected'));
        el.classList.add('selected');
        document.getElementById('input-embed-charts').classList.remove('hidden');

        const tokEmb = tokenEmbedding(token.id);
        const posEmb = positionalEmbedding(index);
        const finalEmb = addVectors(tokEmb, posEmb);

        makeBarChart('chart-ie-token', tokEmb, `Token "${token.text.trim()}" (ID ${token.id})`, colorFor(index));
        makeBarChart('chart-ie-pos', posEmb, `Position ${index}`, '#7c3aed');
        makeBarChart('chart-ie-final', finalEmb, 'Input Embedding', '#059669');
      },
    }));
  });
  animateInlineTokens(container);
}

// ── Event listeners ─────────────────────────────────────────────────────────

// Tokenize: go to step 1
document.getElementById('btn-tokenize').addEventListener('click', () => {
  const text = document.getElementById('input-text').value.trim();
  if (!text) return;

  // Reset rendered steps (keep step 0)
  rendered.clear();
  rendered.add(0);
  Object.keys(charts).forEach((k) => { charts[k].destroy(); delete charts[k]; });

  // Hide sub-panels
  document.getElementById('token-embed-chart-wrap').classList.add('hidden');
  document.getElementById('pos-embed-charts').classList.add('hidden');
  document.getElementById('input-embed-charts').classList.add('hidden');

  tokens = tokenize(text);
  if (!tokens.length) return;

  // Show nav and go to step 1
  nav.classList.remove('hidden');
  goToStep(1, 'forward');
});

btnNext.addEventListener('click', () => goToStep(currentStep + 1, 'forward'));
btnBack.addEventListener('click', () => goToStep(currentStep - 1, 'back'));

// Keyboard navigation
document.addEventListener('keydown', (e) => {
  if (!intro.classList.contains('hidden')) {
    if (e.key === 'Enter') document.getElementById('btn-start').click();
    return;
  }
  if (e.key === 'ArrowRight' && currentStep > 0) {
    btnNext.click();
  } else if (e.key === 'ArrowLeft' && currentStep > 0) {
    btnBack.click();
  } else if (e.key === 'Enter' && currentStep === 0 && !e.shiftKey) {
    document.getElementById('btn-tokenize').click();
  }
});

document.getElementById('slider-maxlen').addEventListener('input', renderSlidingWindow);
document.getElementById('slider-stride').addEventListener('input', renderSlidingWindow);

// ── Debug mode ─────────────────────────────────────────────────────────────
if (new URLSearchParams(window.location.search).has('debug') || window.location.hash === '#debug') {
  document.body.classList.add('debug');
  stage.classList.remove('hidden');

  // Auto-tokenize the default text and render all steps
  tokens = tokenize(document.getElementById('input-text').value.trim());
  for (let i = 1; i < TOTAL_STEPS; i++) {
    rendered.add(i);
    renderStep(i);
  }
}

// Init
updateNav();
