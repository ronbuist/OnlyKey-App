// KeyBar's small unlock window. keybarUnlockWindow.cjs calls initUnlock() once the
// page has loaded and updateUnlock() whenever the key's state changes. The PIN is
// handed to the main window, which sends it to the key; it is not kept here.
(function () {
  'use strict';

  var api = null;
  var busy = false;
  var busyTimer = null;
  var submitted = false;
  var isDuo = false;

  var $ = function (id) {
    return document.getElementById(id);
  };
  var pin = $('pin');
  var unlockBtn = $('unlockBtn');
  var message = $('message');

  function setMessage(text, isError) {
    message.textContent = text || '';
    message.classList.toggle('error', !!isError);
  }

  function setBusy(on) {
    busy = on;
    pin.disabled = on;
    unlockBtn.disabled = on;
    clearTimeout(busyTimer);
    if (on) {
      // Never leave the form disabled if the key does not answer.
      busyTimer = setTimeout(function () {
        setBusy(false);
        setMessage('No answer from the OnlyKey. Please try again.', true);
      }, 8000);
    } else if (isDuo) {
      setTimeout(function () {
        pin.focus();
      }, 0);
    }
  }

  $('pinForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!api || busy) return;
    var value = pin.value;
    if (!value) return;
    pin.value = '';
    submitted = true;
    setMessage('Checking PIN…');
    setBusy(true);
    Promise.resolve(api.submitPin(value)).then(
      function (sent) {
        if (sent === false) {
          setBusy(false);
          setMessage('The PIN could not be sent. Is the OnlyKey still connected?', true);
        }
      },
      function () {
        setBusy(false);
        setMessage('The PIN could not be sent. Please try again.', true);
      }
    );
  });

  $('openMain').addEventListener('click', function () {
    if (api) api.openMainWindow();
  });
  $('cancel').addEventListener('click', function () {
    if (api) api.notNow();
    else window.close();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') $('cancel').click();
  });

  window.initUnlock = function (bridge) {
    api = bridge;
  };

  /** @param {{ duo: boolean, pinProblem: null | 'incorrect' | 'max-attempts' }} state */
  window.updateUnlock = function (state) {
    isDuo = !!(state && state.duo);
    $('title').textContent = isDuo ? 'Your OnlyKey DUO is locked' : 'Your OnlyKey is locked';
    $('duo').classList.toggle('hide', !isDuo);
    $('classic').classList.toggle('hide', isDuo);

    var problem = state && state.pinProblem;
    if (problem === 'max-attempts') {
      setBusy(false);
      pin.disabled = true;
      unlockBtn.disabled = true;
      setMessage('Too many failed attempts. Remove and reinsert the OnlyKey to try again.', true);
      return;
    }
    if (problem === 'incorrect' && submitted && busy) {
      setBusy(false);
      setMessage('Incorrect PIN. Please try again.', true);
      return;
    }
    if (isDuo && !busy) pin.focus();
  };
})();
