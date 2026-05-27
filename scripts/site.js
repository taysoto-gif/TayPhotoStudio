(function () {
  var hasContent = !!document.querySelector('[data-content]');

  var fetches = [
    fetch('data/site-settings.json').then(function (r) { return r.json(); }).catch(function () { return null; }),
    fetch('data/social-links.json').then(function (r) { return r.json(); }).catch(function () { return null; })
  ];
  if (hasContent) {
    fetches.push(fetch('data/page-content.json').then(function (r) { return r.json(); }).catch(function () { return null; }));
  }

  Promise.all(fetches).then(function (results) {
    var settings    = results[0];
    var socialLinks = results[1];
    var pageContent = results[2] || null;

    if (settings) {
      applyLogo(settings.logo);
      applySlotImages(settings.siteImages);
    }
    if (socialLinks) applySocialLinks(socialLinks);
    if (pageContent) applyPageContent(pageContent);
  });

  /* ── Logo ──────────────────────────────────────── */
  function applyLogo(logo) {
    if (!logo || logo.type === 'text') return;
    document.querySelectorAll('.nav__logo, .footer__logo').forEach(function (el) {
      var originalText = el.textContent.trim();
      el.innerHTML = '';
      if (logo.image && (logo.type === 'image' || logo.type === 'both')) {
        var img = document.createElement('img');
        img.src = 'images/site/' + logo.image;
        img.alt = logo.text || originalText;
        img.className = 'nav__logo-img';
        el.appendChild(img);
      }
      if (logo.type === 'both') {
        var span = document.createElement('span');
        span.className = 'nav__logo-text';
        span.textContent = logo.text || originalText;
        el.appendChild(span);
      }
    });
  }

  /* ── Slot images ────────────────────────────────── */
  function applySlotImages(siteImages) {
    if (!siteImages) return;
    document.querySelectorAll('[data-slot]').forEach(function (el) {
      var val = siteImages[el.dataset.slot];
      if (!val) return;
      if (el.tagName === 'IMG') {
        el.src = 'images/site/' + val;
      } else {
        el.style.backgroundImage = "url('images/site/" + val + "')";
      }
    });
  }

  /* ── Social links ───────────────────────────────── */
  function applySocialLinks(links) {
    if (!Array.isArray(links) || !links.length) return;
    document.querySelectorAll('[data-social-links]').forEach(function (nav) {
      nav.innerHTML = '';
      links.forEach(function (link) {
        var a = document.createElement('a');
        a.href = link.url || '#';
        a.textContent = link.label || '';
        a.target = '_blank';
        a.rel = 'noopener';
        nav.appendChild(a);
      });
    });
  }

  /* ── Page content ───────────────────────────────── */
  function applyPageContent(content) {
    document.querySelectorAll('[data-content]').forEach(function (el) {
      var key = el.dataset.content;

      /* multi-paragraph text fields */
      if (key === 'about.bio' || key === 'services.introBody') {
        var parts = key.split('.');
        var text = content[parts[0]] && content[parts[0]][parts[1]];
        if (!text) return;
        el.innerHTML = text.split(/\n\n+/).map(function (p) {
          return '<p>' + renderInline(p.trim()) + '</p>';
        }).join('');
        return;
      }

      /* stats array */
      if (key === 'about.stats') {
        var stats = content.about && content.about.stats;
        if (!Array.isArray(stats) || !stats.length) return;
        el.innerHTML = stats.map(function (s) {
          return '<div class="stat-block fade-in">' +
            '<div class="stat-number">' + esc(s.number) + '</div>' +
            '<div class="stat-label">' + esc(s.label) + '</div>' +
            '</div>';
        }).join('');
        return;
      }

      /* pricing array */
      if (key === 'services.pricing') {
        var pricing = content.services && content.services.pricing;
        var section = document.querySelector('[data-pricing-section]');
        if (!Array.isArray(pricing) || !pricing.some(function (r) { return r.price; })) return;
        var rows = pricing.filter(function (r) { return r.price; });
        if (section) section.style.display = '';
        el.innerHTML = rows.map(function (r) {
          return '<div class="pricing-card">' +
            '<div class="pricing-card__session">' + esc(r.session) + '</div>' +
            '<div class="pricing-card__price">' + esc(r.price) + '</div>' +
            (r.duration ? '<div class="pricing-card__duration">' + esc(r.duration) + '</div>' : '') +
            (r.note ? '<div class="pricing-card__note">' + esc(r.note) + '</div>' : '') +
            '</div>';
        }).join('');
        return;
      }

      /* simple dot-path fields (storyHeading, quote, quoteCite, introQuote, customNote) */
      var pathParts = key.split('.');
      var val = content;
      for (var i = 0; i < pathParts.length; i++) {
        if (val == null) return;
        val = val[pathParts[i]];
      }
      if (val == null || val === '') return;
      el.textContent = String(val);
    });
  }

  function renderInline(str) {
    return esc(str).replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  }

  function esc(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
})();
