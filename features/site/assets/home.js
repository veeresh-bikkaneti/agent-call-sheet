// Enhancement only. Without this file every panel, message and card is already on the page.
(function () {
  'use strict';
  document.documentElement.classList.add('js');
  var all = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  function tabs() {
    var bar = document.querySelector('.tabs'), picks = all('.tab', bar), panels = all('.panel');
    function show(i) {
      bar.setAttribute('data-on', i);
      picks.forEach(function (b, n) { b.setAttribute('aria-pressed', n === i ? 'true' : 'false'); });
      panels.forEach(function (p, n) { p.toggleAttribute('data-off', n !== i); });
    }
    picks.forEach(function (b, i) { b.addEventListener('click', function () { show(i); }); });
    show(0);
  }

  function copy() {
    all('.copy').forEach(function (btn) {
      var label = btn.textContent, timer;
      btn.addEventListener('click', function () {
        var code = btn.parentNode.querySelector('code');
        var select = function () { window.getSelection().selectAllChildren(code); };
        var done = function () {
          btn.textContent = btn.getAttribute('data-done');
          clearTimeout(timer);
          timer = setTimeout(function () { btn.textContent = label; }, 1600);
        };
        if (navigator.clipboard) { navigator.clipboard.writeText(code.textContent).then(done, select); } else { select(); }
      });
    });
  }

  // All messages are on the page. A replay starts only on request, can be paused, and keeps its space.
  function chat() {
    var items = all('#chat > li'), button = document.getElementById('replay');
    var labels = button.dataset, idle = button.textContent, count = items.length, timer = null;
    function render() {
      items.forEach(function (li, i) {
        var on = i < count;
        if (on && li.hasAttribute('data-off') && !reduce.matches) { li.classList.add('pop'); }
        li.toggleAttribute('data-off', !on);
      });
    }
    function stop(label) { clearInterval(timer); timer = null; button.textContent = label; }
    function run() {
      button.textContent = labels.pause;
      timer = setInterval(function () {
        count += 1;
        render();
        if (count >= items.length) { stop(idle); }
      }, 1700);
    }
    button.addEventListener('click', function () {
      if (timer) { stop(labels.resume); return; }
      if (reduce.matches) { return; }
      if (count >= items.length) { items.forEach(function (li) { li.classList.remove('pop'); }); count = 1; render(); }
      run();
    });
  }

  function board() {
    var labels = document.getElementById('controls').dataset, step = document.getElementById('step');
    var note = document.getElementById('lineNote'), lines = all('#lines > li').map(function (li) { return li.dataset; });
    var cards = all('.agent'), n = 0;
    function text(card, sel, value) { card.querySelector(sel).textContent = value || ''; }
    function render() {
      var latest = {};
      lines.slice(0, n).forEach(function (l) { latest[l.agent] = l; });
      cards.forEach(function (card) {
        var l = latest[card.dataset.agent] || {};
        card.className = 'agent ' + (l.status ? 's-' + l.status : 'idle');
        text(card, '.badge', l.status || labels.notReported);
        text(card, '.phase', l.phase);
        text(card, '.task', l.task);
        text(card, '.say', l.say);
        text(card, '.extra', [['artifact', l.artifact], ['waiting_on', l.waitingOn], ['blocked_by', l.blockedBy]]
          .filter(function (p) { return p[1]; }).map(function (p) { return p[0] + ': ' + p[1]; }).join('  ·  '));
      });
      step.textContent = n >= lines.length ? labels.end : (n ? labels.next : labels.start);
      note.textContent = labels.line + ' ' + n + ' ' + labels.of + ' ' + lines.length;
    }
    step.addEventListener('click', function () { n = Math.min(n + 1, lines.length); render(); });
    document.getElementById('reset').addEventListener('click', function () { n = 0; render(); });
    render();
  }

  tabs(); copy(); chat(); board();
})();
