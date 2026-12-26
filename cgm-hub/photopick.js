/* Glyco Quest: 📷 pick a photo. One small chooser: Take a photo (opens the camera) or Choose from
 * your photos. Used by the nutrition label reader and Lumi chat, so you never have to leave the app
 * to take a picture. Two file inputs: one with capture (camera), one without (gallery / files). */
(function () {
  'use strict';
  let cam = null, lib = null, modal = null, cb = null;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function input (capture) {
    const i = el('input'); i.type = 'file'; i.accept = 'image/*'; i.hidden = true;
    if (capture) i.setAttribute('capture', 'environment');
    i.addEventListener('change', () => { const f = i.files && i.files[0]; i.value = ''; close(); if (f && cb) cb(f); });
    document.body.appendChild(i);
    return i;
  }
  function close () { if (modal) modal.hidden = true; }
  function build () {
    cam = input(true); lib = input(false);
    modal = el('div', 'modal photo-pick'); modal.hidden = true;
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-label', 'Add a photo');
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    const card = el('div', 'modal-card photo-pick-card');
    card.appendChild(el('h2', null, 'Add a photo'));
    const b1 = el('button', 'btn primary', '📷 Take a photo'); b1.type = 'button'; b1.addEventListener('click', () => cam.click());
    const b2 = el('button', 'btn', '🖼️ Choose from my photos'); b2.type = 'button'; b2.addEventListener('click', () => lib.click());
    const x = el('button', 'link', 'Cancel'); x.type = 'button'; x.addEventListener('click', close);
    card.append(b1, b2, x);
    modal.appendChild(card);
    document.body.appendChild(modal);
  }
  // pick(onFile): show the chooser; onFile(File) runs with the photo
  function pick (onFile) {
    if (!modal) build();
    cb = onFile;
    modal.hidden = false;
  }
  window.CGMHubPhoto = { pick };
})();
