// About KeyBar. keybarAboutWindow.cjs calls initAbout() once the page has loaded.
// LICENSE.txt and THIRD-PARTY-NOTICES.txt sit next to this file (written by the
// keybar-license-files plugin in vite.config.ts).
(function () {
  'use strict';

  var api = null;
  var $ = function (id) {
    return document.getElementById(id);
  };

  function openExternal(url) {
    if (api && api.openExternal) api.openExternal(url);
  }

  document.querySelectorAll('a[data-href]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      openExternal(a.dataset.href);
    });
  });

  // The license file has hard line breaks every ~72 characters. Join the lines of
  // each paragraph (a numbered item starts a new one) so it wraps nicely.
  function reflow(text) {
    var out = [];
    var separator = /^[-=]{5,}$/;
    text.trim().split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      var last = out.length ? out[out.length - 1] : '';
      if (!line) out.push('');
      else if (!last || separator.test(last) || separator.test(line) || /^\d+\.\s/.test(line)) out.push(line);
      else out[out.length - 1] = last + ' ' + line;
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n');
  }

  // Views: the info text, the license (reflowed) or the third-party notices (as is).
  var docs = {
    license: { file: 'LICENSE.txt', button: 'licenseBtn', label: 'License', reflow: true },
    notices: { file: 'THIRD-PARTY-NOTICES.txt', button: 'noticesBtn', label: 'Third-Party Notices' },
  };
  var loaded = {};
  var current = 'info';

  function load(name) {
    if (loaded[name]) return;
    var doc = docs[name];
    fetch(doc.file)
      .then(function (res) {
        if (!res.ok) throw new Error(String(res.status));
        return res.text();
      })
      .then(function (text) {
        $(name).textContent = doc.reflow ? reflow(text) : text.trim();
        loaded[name] = true;
      })
      .catch(function () {
        $(name).textContent =
          doc.file + ' could not be loaded. It is also included in the KeyBar source code' +
          (name === 'license' ? ' and disk image.' : '.');
      });
  }

  function show(name) {
    current = name;
    $('info').classList.toggle('hide', name !== 'info');
    Object.keys(docs).forEach(function (key) {
      $(key).classList.toggle('hide', key !== name);
      $(docs[key].button).textContent = key === name ? 'Back' : docs[key].label;
    });
    if (name !== 'info') {
      $(name).scrollTop = 0;
      load(name);
    }
  }

  Object.keys(docs).forEach(function (key) {
    $(docs[key].button).addEventListener('click', function () {
      show(current === key ? 'info' : key);
    });
  });

  $('closeBtn').addEventListener('click', function () {
    if (api) api.close();
    else window.close();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') $('closeBtn').click();
  });

  window.initAbout = function (bridge) {
    api = bridge;
    if (bridge.version) $('version').textContent = 'Version ' + bridge.version;
  };
})();
