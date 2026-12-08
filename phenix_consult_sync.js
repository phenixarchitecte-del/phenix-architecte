/* ═══════════════════════════════════════════════════════════════════════════════
   phenix_consult_sync.js — [Phénix Artisans → Chiffrage] 08/12/2026
   Chaque devis déposé par un artisan sur sa fiche (phenix_devis.html) arrive tout seul dans Chiffrage › « Offres reçues » :
   - DPGF chiffré en ligne → lignes avec prix unitaires (bouton « + Créer un lot ») ;
   - devis joint (PDF ou photo) → reconstitué depuis ses morceaux, rangé dans Storage, lien « Voir le PDF »
     (sans lignes : bouton « ✨ Lire le devis (IA) et créer le lot »).
   Lancé par Chiffrage (à l'ouverture, au retour sur l'onglet, toutes les 60 s) et par Phénix Artisans (à chaque réponse).
   Seul l'administrateur connecté peut le faire (règles Firestore). Un devis remplacé par l'artisan est réimporté.
   Données : phenix_consult_liens/{jeton} (reponse, importeLe) → phenix_chiffrage_import/consult-{jeton} (source 'consultation').
═══════════════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  const V = '10.12.2', G = 'https://www.gstatic.com/firebasejs/' + V + '/';
  const ADMIN = 'contact@phenixarchitecte.fr';
  let enCours = null;

  async function refs(){
    const A = await import(G + 'firebase-app.js'), F = await import(G + 'firebase-firestore.js'), U = await import(G + 'firebase-auth.js'), S = await import(G + 'firebase-storage.js');
    if (!A.getApps().length) return null;
    const app = A.getApp(), u = U.getAuth(app).currentUser;
    if (!u || String(u.email || '').toLowerCase() !== ADMIN) return null;
    return { app, F, S, db: F.getFirestore(app) };
  }

  /* Le devis joint : morceaux base64 → Storage → adresse */
  async function deposerDevis(R, jeton, L){
    const d = L.reponse && L.reponse.devis; if (!d) return null;
    const parts = await R.F.getDocs(R.F.collection(R.db, 'phenix_consult_liens', jeton, 'devis'));
    const m = {}; parts.forEach((p) => { m[p.id] = (p.data() || {}).d || ''; });
    let b64 = ''; for (let i = 0; i < d.n; i++) { const k = d.ver + '_' + i; if (!(k in m)) throw new Error('morceau manquant ' + k); b64 += m[k]; }
    const ext = /pdf/.test(d.type || '') ? 'pdf' : 'jpg';
    const r = R.S.ref(R.S.getStorage(R.app), 'financement/' + (L.projetId || 'consultations') + '/devis_' + (L.lotKey || 'lot') + '_' + jeton.slice(0, 8) + '_' + d.ver + '.' + ext);
    await R.S.uploadString(r, b64, 'base64', { contentType: d.type || 'application/pdf' });
    return { url: await R.S.getDownloadURL(r), nom: d.nom || ('devis.' + ext) };
  }

  /* Le DPGF chiffré en ligne : lignes au format des offres de Chiffrage */
  function lignesDe(L){
    const postes = (L.lot && L.lot.postes) || [], pu = (L.reponse && L.reponse.lignes) || [];
    if (!pu.length) return [];
    return postes.map((p, i) => { const x = pu.find((y) => y && y.i === i); const v = x && x.pu != null && x.pu !== '' ? Number(x.pu) : null;
      return { designation: p.n || '', quantite: Number(p.q) || 0, unite: p.u || 'u', prixUnitaire: v != null && isFinite(v) ? v : null }; });
  }

  async function synchroniser(){
    if (enCours) return enCours;
    enCours = (async () => {
      let n = 0;
      try {
        const R = await refs(); if (!R) return 0;
        const F = R.F, snap = await F.getDocs(F.query(F.collection(R.db, 'phenix_consult_liens'), F.where('reponse.statut', '==', 'devis')));
        const aFaire = []; snap.forEach((s) => { const L = s.data() || {}; if (!L.apercu && L.reponse && (!L.importeLe || L.importeLe < (L.reponse.le || 0))) aFaire.push([s.id, L]); });
        for (const [jeton, L] of aFaire) {
          try {
            const r = L.reponse, lignes = lignesDe(L), pdf = await deposerDevis(R, jeton, L);
            const totalLignes = lignes.reduce((t, l) => t + (l.prixUnitaire != null ? l.quantite * l.prixUnitaire : 0), 0);
            await F.setDoc(F.doc(R.db, 'phenix_chiffrage_import', 'consult-' + jeton), {
              source: 'consultation', origine: 'phenix-artisans', consultation: { cid: L.cid || '', jeton },
              projetId: L.projetId || '', chantierTitre: L.chantierTitre || (L.chantier && L.chantier.titre) || '',
              lot: (L.lot && (L.lot.num ? L.lot.num + ' — ' : '') + L.lot.nom) || '',
              artisan: { nom: (L.artisan && L.artisan.nom) || 'Artisan', tel: (L.artisan && L.artisan.tel) || '', email: (L.artisan && L.artisan.email) || '' },
              lignes, pdf: pdf || null, totalHT: r.montantHT || Math.round(totalLignes * 100) / 100 || 0, totalHtDevis: r.montantHT || 0,
              recuLe: new Date(r.le || Date.now()).toISOString(), disponibilite: r.dispo || '', commentaireGeneral: r.message || null,
              createdAt: new Date().toISOString() });
            await F.updateDoc(F.doc(R.db, 'phenix_consult_liens', jeton), { importeLe: Date.now() });
            n++;
          } catch (e) { console.warn('[Phénix Artisans] import du devis', jeton, e); }
        }
      } catch (e) { console.warn('[Phénix Artisans] synchronisation', e); }
      return n;
    })();
    try { return await enCours; } finally { enCours = null; }
  }

  window.PhenixConsultSync = { synchroniser, lignesDe };
})();
