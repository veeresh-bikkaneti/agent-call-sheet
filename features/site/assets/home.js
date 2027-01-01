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

  function chat() {
    var items = all('#chat > li'), timer;
    // Five messages at a time, newest last, as a chat window would show them.
    function render(count) {
      items.forEach(function (li, i) {
        var on = i < count && i >= count - 5;
        if (on && li.hasAttribute('data-off')) { li.classList.add('pop'); }
        li.toggleAttribute('data-off', !on);
      });
    }
    function play() {
      clearInterval(timer);
      if (reduce.matches) { items.forEach(function (li) { li.removeAttribute('data-off'); }); return; }
      var count = 1;
      render(0); render(count);
      timer = setInterval(function () {
        if (count >= items.length) { clearInterval(timer); return; }
        render(++count);
      }, 1700);
    }
    document.getElementById('replay').addEventListener('click', play);
    if (reduce.matches || !('IntersectionObserver' in window)) { return; }
    var seen = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { seen.disconnect(); play(); }
    }, { threshold: 0.15 });
    seen.observe(document.getElementById('talk'));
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
