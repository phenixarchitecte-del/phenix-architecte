// ════════════════════════════════════════════════════════════════════════════
//  phenix_heic.js — [30/11/2026] Photos iPhone (.heic / .heif) acceptées PARTOUT dans la suite Phénix
//  Règle de Maxime : chaque ajout de photo, dans n'importe quel module, doit accepter le format HEIC des iPhone.
//  Fonctionnement, sans toucher au code des modules :
//   • chaque bouton de choix de fichier qui prend des images accepte aussi .heic / .heif ;
//   • quand une photo HEIC est choisie (bouton, appareil photo) ou glissée-déposée, elle est convertie en JPEG
//     dans le navigateur AVANT que le module ne la reçoive ; le module voit un fichier .jpg ordinaire ;
//   • le convertisseur (heic-to, libheif récent, le même que Chiffrage) n'est chargé qu'à la première photo HEIC.
//  À charger tôt dans la page : <script src="phenix_heic.js?v=20261130"></script>
// ════════════════════════════════════════════════════════════════════════════
(function (g) {
  if (g.PhenixHEIC) return;
  var URL_LIB = 'https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/iife/heic-to.js';
  var charge = null;
  function estHeic(f) { return !!f && (/\.(heic|heif)$/i.test(f.name || '') || /image\/hei[cf]/i.test(f.type || '')); }
  function lib() {
    if (g.HeicTo) return Promise.resolve(g.HeicTo);
    if (charge) return charge;
    charge = new Promise(function (ok, ko) {
      var s = document.createElement('script'); s.src = URL_LIB;
      s.onload = function () { if (g.HeicTo) ok(g.HeicTo); else { charge = null; ko(new Error('convertisseur HEIC indisponible')); } };
      s.onerror = function () { charge = null; ko(new Error('convertisseur HEIC indisponible (réseau)')); };
      document.head.appendChild(s);
    });
    return charge;
  }
  function versJpeg(f) {
    if (!estHeic(f)) return Promise.resolve(f);
    return lib().then(function (h) { return h({ blob: f, type: 'image/jpeg', quality: 0.88 }); })
      .then(function (b) { return new File([b], String(f.name || 'photo.heic').replace(/\.(heic|heif)$/i, '') + '.jpg', { type: 'image/jpeg', lastModified: f.lastModified || Date.now() }); });
  }
  function liste(files) {
    var l = Array.prototype.slice.call(files || []), out = [], err = [];
    return l.reduce(function (p, f) { return p.then(function () { return versJpeg(f).then(function (x) { out.push(x); }, function (e) { err.push(f.name + ' : ' + (e && e.message || e)); out.push(f); }); }); }, Promise.resolve())
      .then(function () { return { files: out, erreurs: err }; });
  }

  // petit bandeau discret pendant la conversion (une photo HEIC de 4 Mo prend 1 à 3 secondes)
  var band = null;
  function bandeau(txt) {
    if (!txt) { if (band) { band.remove(); band = null; } return; }
    if (!band) { band = document.createElement('div'); band.setAttribute('role', 'status');
      band.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483000;background:#0b1f4a;color:#f3dca6;border:1px solid #d4b26a;border-radius:14px;padding:10px 16px;font:500 14px/1.3 Jost,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35);max-width:90vw';
      document.body.appendChild(band); }
    band.textContent = txt;
  }
  function signaler(err) {
    if (!err.length) return;
    bandeau('⚠️ Photo iPhone non convertie (' + err[0] + '). Sur l’iPhone : Réglages › Appareil photo › Formats › « Le plus compatible ».');
    setTimeout(function () { bandeau(''); }, 7000);
  }
  function aDesHeic(files) { return Array.prototype.some.call(files || [], estHeic); }

  // ── 1) choix de fichier : on retient l'événement, on convertit, puis on le relance avec les JPEG ──
  function surChange(e) {
    var t = e.target;
    if (!t || t.type !== 'file' || e.__phxHeic || t.__phxHeicEnCours) return;
    if (!aDesHeic(t.files)) return;
    e.stopImmediatePropagation(); e.preventDefault();
    t.__phxHeicEnCours = true; bandeau('Conversion de la photo iPhone (HEIC) en JPEG…');
    liste(t.files).then(function (r) {
      try { var dt = new DataTransfer(); r.files.forEach(function (f) { dt.items.add(f); }); t.files = dt.files; } catch (x) {}
      bandeau(''); signaler(r.erreurs);
    }).catch(function () { bandeau(''); }).then(function () {
      var ev = new Event('change', { bubbles: true }); ev.__phxHeic = true;
      t.__phxHeicEnCours = false; t.dispatchEvent(ev);
      var ev2 = new Event('input', { bubbles: true }); ev2.__phxHeic = true; t.dispatchEvent(ev2);
    });
  }
  function surInput(e) { var t = e.target; if (t && t.type === 'file' && !e.__phxHeic && (t.__phxHeicEnCours || aDesHeic(t.files))) e.stopImmediatePropagation(); }
  g.addEventListener('change', surChange, true);
  g.addEventListener('input', surInput, true);

  // ── 2) glisser-déposer : même principe, avec un nouvel événement « drop » portant les JPEG ──
  g.addEventListener('drop', function (e) {
    if (e.__phxHeic || !e.dataTransfer || !aDesHeic(e.dataTransfer.files)) return;
    var cible = e.target, x = e.clientX, y = e.clientY;
    e.stopImmediatePropagation(); e.preventDefault();
    bandeau('Conversion de la photo iPhone (HEIC) en JPEG…');
    liste(e.dataTransfer.files).then(function (r) {
      bandeau(''); signaler(r.erreurs);
      var dt = new DataTransfer(); r.files.forEach(function (f) { dt.items.add(f); });
      var ev; try { ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }); } catch (z) { return; }
      ev.__phxHeic = true; cible.dispatchEvent(ev);
    });
  }, true);

  // ── 3) les boutons de fichier « images » acceptent aussi .heic / .heif (même ceux créés à la volée) ──
  function ouvrir(inp) {
    if (!inp || inp.type !== 'file') return;
    var a = inp.getAttribute('accept');
    if (a && /image|\.jpe?g|\.png|\.webp/i.test(a) && !/heic/i.test(a)) inp.setAttribute('accept', a + ',.heic,.heif,image/heic,image/heif');
    if (!inp.isConnected && !inp.__phxHeicLie) { inp.__phxHeicLie = true; inp.addEventListener('change', surChange, true); inp.addEventListener('input', surInput, true); }   // champ hors de la page : on écoute sur lui
  }
  var clic = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () { try { ouvrir(this); } catch (x) {} return clic.apply(this, arguments); };
  if (HTMLInputElement.prototype.showPicker) { var sp = HTMLInputElement.prototype.showPicker; HTMLInputElement.prototype.showPicker = function () { try { ouvrir(this); } catch (x) {} return sp.apply(this, arguments); }; }
  function balayer(r) { try { (r.querySelectorAll ? r : document).querySelectorAll('input[type=file]').forEach(ouvrir); } catch (x) {} }
  function demarrer() {
    balayer(document);
    try { new MutationObserver(function (ms) { ms.forEach(function (m) { if (m.type === 'attributes') ouvrir(m.target); else m.addedNodes.forEach(function (n) { if (n.nodeType === 1) { if (n.matches && n.matches('input[type=file]')) ouvrir(n); else if (n.querySelector) balayer(n); } }); }); })
      .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['accept', 'type'] }); } catch (x) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer); else demarrer();

  g.PhenixHEIC = { estHeic: estHeic, versJpeg: versJpeg, liste: liste };
})(window);
