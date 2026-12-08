/* ═══════════════════════════════════════════════════════════════════════
   phenix_maquette3d.js — MOTEUR 3D PARTAGÉ (PXModel) — 30/10/2026 [Moteur partagé]
   Écrit UNE fois, chargé par le Carnet (phenix_carnet.html) ET par le Chantier.
   Extrait tel quel de phenix_carnet.html ; seul ajout : attribut data-state sur les pastilles.
   Prérequis de la page hôte : <script type="importmap"> pour « three » (0.160) et « three/addons/ »,
   puis <script type="module" src="phenix_maquette3d.js">. API : init, update, setLook, setStage, setMode,
   focus, goView, views, overview, zoomIn, setActive. La page fournit PXModel.loader (→ ArrayBuffer .glb) et PXModel.cfg.
   08/12/2026 [Téléphone] PXModel.leger = 2 (carnet client sur téléphone) : sans ombres portées ni lissage, budget de pixels réduit.
   27/11/2026 [Pointage] camionnettes : nom de l'entreprise peint sur les flancs (v.nom) ; v.absent = attendue mais pas pointée → silhouette en pointillés or.
   22/11/2026 [Fluidité] maquette importée : morceaux fusionnés par catégorie et statut (une dizaine de dessins au lieu de centaines).
   22/11/2026 [Existant/Projet] statut de rénovation par élément (userData.reno ou réglage de l'Atelier) ; M.hasReno(), M.setReno('existant'|'projet').
   22/11/2026 [Visite chantier] PXModel.stagesUtiles() : étapes qui changent quelque chose sur la maquette ; ce qui n'est pas encore construit
   reste visible en fantôme ; l'étape 26 (extérieurs) revient en vue dehors.
   22/11/2026 [Fluidité] tablettes : netteté plafonnée par un budget de pixels et abaissée d'elle-même si ça saccade ; ombres recalculées
   seulement quand la maquette change (pas à chaque image pendant qu'on la tourne).
   22/11/2026 [Poché] en coupe (vue intérieure, murs qui montent pendant la visite du chantier), les éléments coupés apparaissent en noir.
   01/12/2026 [Coupe pleine] bouchon au pochoir (stencil) à la hauteur de coupe : murs, dalles, cloisons coupés en aplat NOIR plein, sans scintillement entre volumes qui se touchent.
   16/11/2026 [Plateau de jeu] option PXModel.setDecor(d) : décor de chantier de nuit comme la Synthèse 3D (parcelle à néons, camionnettes,
   cônes, barrière, grue, voisins, lampadaires) + PXModel.anchors() (positions à l'écran) + PXModel.onRender. Le Carnet ne l'appelle pas : rien ne change pour lui.
   ═══════════════════════════════════════════════════════════════════════ */
/* Maquette 3D par projet — charge le .glb exporté d'ArchiCAD (three.js). Même API que PXHouse (maison phare). */
(async function(){
  var THREE, OrbitControls, GLTFLoader;
  try{
    THREE = await import('three');
    OrbitControls = (await import('three/addons/controls/OrbitControls.js')).OrbitControls;
    GLTFLoader = (await import('three/addons/loaders/GLTFLoader.js')).GLTFLoader;
  }catch(e){ window.dispatchEvent(new Event('px3d-fail')); return; }

  /* [Multi-instances] tout l'état est dans la fonction make() : PXModel (instance par défaut, inchangée pour le Carnet et le Terrain)
     et PXModel.create() (autres instances, ex. miniatures de la page de garde du Chantier). Le moteur reste écrit UNE seule fois. */
  function make(){
  var M = { ready:false, isModel:true, rooms:[], loader:null, cfg:null };
  var host, renderer, scene, camera, controls, root, spots = {}, zones = [], onPick = function(){}, flb = null, ldr = null;
  var mode = 'out', active = false, dirty = true, loopOn = false, anim = null, forceId = null, floorI = 0, states = {};
  var renoMode = 'projet', MAT = {}, meshes = [], stage = null, growH = 999, growPl = new THREE.Plane(new THREE.Vector3(0,-1,0), 999), baseH = .3, topH = 6, growAnim = null, stageIn = false;
  var roofNodes = [], plane = new THREE.Plane(new THREE.Vector3(0,-1,0), 999), cuts = [1.4], box = new THREE.Box3(), ctr = new THREE.Vector3(), size = new THREE.Vector3();
  var v3 = new THREE.Vector3(), cd = new THREE.Vector3(), mp = new THREE.Vector3(), mn = new THREE.Vector3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  var KEYS = [ ['couverture',/toit|couv|charp|comble/i], ['menuiseries',/menuis|fenetr|fenêtr|baie|vitr/i], ['porte',/porte/i], ['volets',/volet/i], ['plancher',/dalle|plancher|soubass/i], ['cloture',/cloture|clôture/i], ['portail',/portail/i], ['allee',/allee|allée/i], ['murs',/mur|fa[cç]ade|bardage|enduit/i] ];
  var RE_GLASS = /vitr|verre|glass|fenetre_v/i, RE_GROUND = /terrain|^sol$|jardin|voirie|site/i, RE_TERR = /grave|herbe|gazon|pelouse/i, RE_ROOF = /toit|couv|charp|comble/i;

  /* [Fluidité 22/11/2026] tablettes (Surface Pro, écran très dense) : la netteté est plafonnée par un budget de pixels, et baisse d'elle-même
     si les images mettent trop de temps à venir pendant qu'on tourne la maquette (elle ne remonte qu'au rechargement). */
  var Q = 1, fts = [];
  function prFor(w, h){
    var dpr = window.devicePixelRatio || 1, coarse = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    var budget = (coarse ? 1.6e6 : 2.4e6) * Q * (M.leger === 2 ? .4 : M.leger ? .55 : 1);   /* [Téléphone 08/12/2026] leger = 2 : téléphone */   /* [Allègement 30/11/2026] Chantier : moins de pixels à calculer */
    return Math.max(.75, Math.min(dpr, 2, Math.sqrt(budget / Math.max(1, w*h))));
  }
  function mesure(dt){
    if(!(dt > 0 && dt < 500)) return; fts.push(dt); if(fts.length < 24) return;
    var m = fts.slice().sort(function(a,b){ return a-b; })[12]; fts = [];
    if(m > 30 && Q > .35){ Q *= .7; var w = host.clientWidth || 600, h = host.clientHeight || 420; renderer.setPixelRatio(prFor(w, h)); renderer.setSize(w, h, false);
      if(Q < .5 && renderer.shadowMap.type !== THREE.BasicShadowMap){ renderer.shadowMap.type = THREE.BasicShadowMap; renderer.shadowMap.needsUpdate = true; scene.traverse(function(o){ if(o.material) o.material.needsUpdate = true; }); } }
  }
  function ombres(){ if(renderer) renderer.shadowMap.needsUpdate = true; }
  function kick(){ if(loopOn || !active) return; loopOn = true; requestAnimationFrame(frame); }
  /* [Poché 22/11/2026] en coupe, l'épaisseur des éléments coupés (murs, dalles, cloisons, menuiseries…) apparaît en NOIR, comme sur un plan :
     on voit l'intérieur d'un volume fermé par ses faces arrière, que l'on peint en noir tant que la coupe est active (uPoche = 1). */
  var POCHE = { value:0 }, POCHE_CATS = { wall:1, dalle:1, cloison:1, escalier:1, frame:1, door:1, gate:1, charpente:1 };
  function poche(mat){
    if(!mat || mat.userData.poche) return; mat.userData.poche = true; mat.side = THREE.DoubleSide;
    var prev = mat.onBeforeCompile;
    mat.onBeforeCompile = function(sh, r){ if(prev) prev(sh, r); sh.uniforms.uPoche = POCHE;
      sh.fragmentShader = 'uniform float uPoche;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if(uPoche > .5 && !gl_FrontFacing) gl_FragColor = vec4(.035, .04, .05, 1.);'); };
    mat.customProgramCacheKey = function(){ return 'px-poche'; }; mat.needsUpdate = true;
  }
  /* [Coupe pleine 01/12/2026] Maxime : les murs coupés doivent être NOIRS et PLEINS, sans scintillement.
     Le poché seul (faces arrière en noir) scintille quand deux volumes se touchent (couches d'un mur composite ArchiCAD, jonctions de murs) :
     une face avant et une face arrière au même endroit se battent. On bouche donc la coupe par la technique du « bouchon » au pochoir (stencil) :
     chaque volume découpé compte +1 par ses faces arrière et −1 par ses faces avant ; là où le compte n'est pas nul, on est DANS la matière,
     et un plan noir posé à la hauteur de coupe y est dessiné. Résultat : un aplat noir net, comme sur un plan. */
  var CAP_CATS = { wall:1, dalle:1, cloison:1, escalier:1, charpente:1 }, capPlane = null, capOn = false;
  function stencilMat(side, op, cp){ return new THREE.MeshBasicMaterial({ side:side, colorWrite:false, depthWrite:false, depthTest:false, clippingPlanes:cp,
    stencilWrite:true, stencilFunc:THREE.AlwaysStencilFunc, stencilFail:op, stencilZFail:op, stencilZPass:op }); }
  function buildCaps(){
    var n = 0;
    meshes.forEach(function(o){
      if(!o.isMesh || !CAP_CATS[o.userData.cat] || !o.material || o.material.transparent || o.material === MAT.ghost || o.userData.capDone) return;
      var cp = o.material.clippingPlanes || [plane];
      var b = new THREE.Mesh(o.geometry, stencilMat(THREE.BackSide, THREE.IncrementWrapStencilOp, cp)), f = new THREE.Mesh(o.geometry, stencilMat(THREE.FrontSide, THREE.DecrementWrapStencilOp, cp));
      [b, f].forEach(function(m){ m.renderOrder = 5; m.castShadow = false; m.receiveShadow = false; m.userData.isCap = true; m.raycast = function(){}; o.add(m); });
      o.userData.capDone = true; n++;
    });
    if(!n) return;
    var w = Math.max(size.x, size.z, 10) * 3;
    capPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, w), new THREE.MeshBasicMaterial({ color:0x090a0d, stencilWrite:true, stencilRef:0, stencilFunc:THREE.NotEqualStencilFunc, stencilFail:THREE.ReplaceStencilOp, stencilZFail:THREE.ReplaceStencilOp, stencilZPass:THREE.ReplaceStencilOp }));
    capPlane.rotation.x = -Math.PI / 2; capPlane.position.set(ctr.x, 999, ctr.z); capPlane.renderOrder = 6; capPlane.visible = false; capPlane.userData.isCap = true; capPlane.raycast = function(){};
    capPlane.onAfterRender = function(r){ r.clearStencil(); };
    scene.add(capPlane); capOn = true;
  }
  function capUpdate(){
    if(!capPlane) return;
    var h = Math.min(plane.constant, growPl.constant), on = POCHE.value > .5 && h < 900;
    capPlane.visible = on; if(on) capPlane.position.y = h - .0005;
  }
  function ease(t){ return t<.5 ? 2*t*t : 1-Math.pow(-2*t+2,2)/2; }
  function fly(pos, tgt, ms){
    anim = { t0:performance.now(), ms:ms||800, p0:camera.position.clone(), t0v:controls.target.clone(), p1:pos, t1:tgt }; dirty = true; kick();
  }
  /* [Atelier] vue d'accueil réglée dans l'Atelier ; en portrait (téléphone) on recule pour garder la maison entière */
  function overviewPose(){
    if(decorReq) return autoPose();
    var hv = (M.cfg && M.cfg.views || []).filter(function(v){ return v.home && v.p && v.tg; })[0];
    if(!hv) return autoPose();
    var p = new THREE.Vector3(hv.p[0], hv.p[1], hv.p[2]), t = new THREE.Vector3(hv.tg[0], hv.tg[1], hv.tg[2]);
    if((host.clientWidth||600)/(host.clientHeight||420) < .8) p.sub(t).multiplyScalar(1.9).add(t);
    return { p:p, t:t };
  }
  function autoPose(){
    var r = Math.max(size.x, size.z, size.y*1.2, decorR) || 10, k = (host.clientWidth||600)/(host.clientHeight||420) > .8 ? 1 : 1.55;
    var d = r*1.55*k;
    return { p:new THREE.Vector3(ctr.x + d*.78, size.y*.9 + d*.38, ctr.z + d*.78), t:new THREE.Vector3(ctr.x, size.y*.38, ctr.z) };
  }
  function inPose(){
    var o = autoPose(); o.p.set(ctr.x + (o.p.x-ctr.x)*.55, size.y*1.1 + (o.p.y-size.y*.9)*1.5, ctr.z + (o.p.z-ctr.z)*.55); o.t.y = Math.min(size.y*.3, 1.5); return o;
  }

  function prepare(gltf){
    root = gltf.scene; scene.add(root);
    var cfg = M.cfg || {}, keep = !!cfg.keepMaterials;
    var COL = cfg.colors || {}, colOf = function(k, d){ return COL[k] != null ? COL[k] : d; };
    var mWall = new THREE.MeshStandardMaterial({ color:colOf('wall',0xf4f6fa), roughness:.92, metalness:0, side:THREE.DoubleSide });
    var mRoof = new THREE.MeshStandardMaterial({ color:colOf('roof',0xdde3ec), roughness:.9, metalness:0, side:THREE.DoubleSide });
    var mGrd = new THREE.MeshStandardMaterial({ color:colOf('terr',0x2a3e5d), roughness:1, metalness:0 });
    var mGls = new THREE.MeshStandardMaterial({ color:0x9fb9d6, roughness:.15, metalness:.1, transparent:true, opacity:.38, depthWrite:false, side:THREE.DoubleSide });
    var mk = function(c){ return new THREE.MeshStandardMaterial({ color:c, roughness:.85, metalness:0, side:THREE.DoubleSide }); };
    MAT = { wall:mWall, roof:mRoof, frame:mk(colOf('frame',0x9fb2c6)), door:mk(colOf('door',0xb9c6da)), gate:mk(colOf('gate',0xb9c6da)), allee:mk(colOf('allee',0xc6cedc)), glass:mGls, ground:mGrd, terr:mGrd,
      charpente:mk(colOf('charpente',0xd9cbb5)), mobilier:mk(colOf('mobilier',0xc9d2de)) };
    ['dalle','cloison','escalier','vrd'].forEach(function(k){ MAT[k] = COL[k] != null ? mk(COL[k]) : mWall; }); /* [Atelier] */
    MAT.ghost = new THREE.MeshStandardMaterial({ color:0xdde3ec, roughness:.9, transparent:true, opacity:.28, depthWrite:false, side:THREE.DoubleSide });
    var reRoof = cfg.roofRe ? new RegExp(cfg.roofRe,'i') : RE_ROOF;
    var named = {}, drop = [], LY = cfg.layers || {};
    var CZ = { roof:'couverture', wall:'murs', glass:'menuiseries', frame:'menuiseries', door:'porte', dalle:'plancher', vrd:'cloture', gate:'portail', allee:'allee' };
    root.traverse(function(o){
      if(!o.isMesh) return;
      var path = o.name, p = o.parent; while(p && p !== root){ path = p.name + '/' + path; p = p.parent; }
      /* [Atelier] catégorie réglée dans l'Atelier, sinon celle écrite dans le .glb, sinon devinée d'après le nom */
      var ud = o.userData || {}, ov = LY[ud.layer || o.name] || null, cat = (ov && ov.cat) || ud.cat || null, isGlass, isGrd, isRoof, isTerr = false, zone = null;
      if(cat === 'hide' || (ov && ov.hide)){ drop.push(o); return; }
      if(cat){ isGlass = cat === 'glass'; isGrd = cat === 'ground'; isRoof = cat === 'roof'; isTerr = cat === 'terr'; zone = CZ[cat] || null; }
      else {
        isGlass = RE_GLASS.test(path) || (o.material && o.material.transparent && o.material.opacity < .8);
        isGrd = RE_GROUND.test(path); isRoof = reRoof.test(path);
        cat = isGlass ? 'glass' : isGrd ? 'ground' : isRoof ? 'roof' : /portail/i.test(path) ? 'gate' : /porte|door/i.test(path) ? 'door' : /allee|allée/i.test(path) ? 'allee' : /volet|menuis|cadre|fenetr|fenêtr|baie/i.test(path) ? 'frame' : /dalle|plancher|soubass/i.test(path) ? 'dalle' : /cloison|doublage/i.test(path) ? 'cloison' : /cloture|clôture/i.test(path) ? 'vrd' : 'wall';
        isTerr = !isGrd && (cfg.terrRe ? new RegExp(cfg.terrRe,'i') : RE_TERR).test(path); if(isTerr) cat = 'terr';
      }
      o.userData.cat = cat; o.userData.reno = (ov && ov.reno != null) ? (ov.reno === 'exist' ? '' : ov.reno) : (ud.reno || ''); meshes.push(o);   /* [Existant/Projet] */
      if(!keep) o.material = MAT[cat] || (cat==='terr' ? mGrd : mWall);
      else { o.material = o.material.clone(); if(o.material.color && !(o.material.transparent && o.material.opacity < .8)) o.material.color.convertLinearToSRGB(); o.material.roughness = Math.max(o.material.roughness || 0, .75); o.material.metalness = Math.min(o.material.metalness || 0, .1); }   /* [Vrais matériaux 02/12/2026] les couleurs d'ArchiCAD sortent très sombres : éclaircies (même teinte), matières mates */
      o.castShadow = !isGrd && !isTerr && !isGlass; o.receiveShadow = !isGlass;
      o.userData.isRoof = isRoof; o.userData.isGrd = isGrd || isTerr;
      if(isRoof) roofNodes.push(o);
      if(zone) (named[zone] = named[zone] || []).push(o);
      else if(!ud.cat) for(var i=0;i<KEYS.length;i++){ if(KEYS[i][1].test(path)){ (named[KEYS[i][0]] = named[KEYS[i][0]] || []).push(o); break; } }
    });
    /* normalisation : centré en x/z, posé à y = 0 (le dessin d'ArchiCAD peut être loin de l'origine).
       [Atelier] fichier converti par l'Atelier : déjà dans le bon repère, on n'y touche pas (les pastilles et vues y sont réglées). */
    if(cfg.baked){ root.position.set(0,0,0); root.updateMatrixWorld(true); }
    else {
      box.setFromObject(root); box.getCenter(ctr);
      root.position.set(-ctr.x, -box.min.y, -ctr.z); root.updateMatrixWorld(true);
      var gb = new THREE.Box3(); meshes.forEach(function(o){ if(o.userData.cat === 'ground') gb.expandByObject(o); });
      if(!gb.isEmpty()){ root.position.y -= gb.max.y; root.updateMatrixWorld(true); }
    }
    drop.forEach(function(o){ if(o.parent) o.parent.remove(o); }); root.updateMatrixWorld(true);
    box.setFromObject(root); box.getCenter(ctr); box.getSize(size);
    /* hauteur du bâti hors terrain/toiture, pour le nombre de niveaux */
    /* [Fluidité 22/11/2026] une maquette ArchiCAD arrive en 100 à 400 morceaux (un par calque × matière) : autant d'appels de dessin, doublés
       par les ombres. On fusionne les morceaux de même catégorie et même statut (existant / projet) : une dizaine de dessins au lieu de centaines. */
    if(cfg.baked && !keep){
      var grp = {}, ordre = [], inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), m4 = new THREE.Matrix4(), n3 = new THREE.Matrix3(), vv = new THREE.Vector3();
      meshes.forEach(function(o){ var k = o.userData.cat + '|' + (o.userData.reno || '') + '|' + (o.userData.isRoof ? 1 : 0); if(!grp[k]){ grp[k] = []; ordre.push(k); } grp[k].push(o); });
      var neuf = [];
      ordre.forEach(function(k){
        var L = grp[k]; if(L.length < 2){ neuf.push(L[0]); return; }
        var nv = 0, ni = 0; L.forEach(function(o){ var g = o.geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; });
        var P = new Float32Array(nv*3), N = new Float32Array(nv*3), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), base = 0, pi = 0, ii = 0;
        L.forEach(function(o){
          var g = o.geometry, pa = g.attributes.position, na = g.attributes.normal; o.updateMatrixWorld(true); m4.multiplyMatrices(inv, o.matrixWorld); n3.getNormalMatrix(m4);
          for(var i = 0; i < pa.count; i++){ vv.fromBufferAttribute(pa, i).applyMatrix4(m4); P[pi] = vv.x; P[pi+1] = vv.y; P[pi+2] = vv.z;
            if(na){ vv.fromBufferAttribute(na, i).applyMatrix3(n3).normalize(); N[pi] = vv.x; N[pi+1] = vv.y; N[pi+2] = vv.z; } else N[pi+1] = 1; pi += 3; }
          if(g.index){ var ia = g.index.array; for(var j = 0; j < ia.length; j++) I[ii++] = ia[j] + base; } else for(var j2 = 0; j2 < pa.count; j2++) I[ii++] = j2 + base;
          base += pa.count;
        });
        var G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3)); G.setIndex(new THREE.BufferAttribute(I, 1));
        G.computeBoundingBox(); G.computeBoundingSphere();
        var o0 = L[0], mm = new THREE.Mesh(G, o0.material); mm.name = 'fusion|' + k; mm.userData = Object.assign({}, o0.userData, { layer:'fusion|' + k });
        mm.castShadow = o0.castShadow; mm.receiveShadow = o0.receiveShadow; root.add(mm);
        L.forEach(function(o){ if(o.parent) o.parent.remove(o); try{ o.geometry.dispose(); }catch(x){} });
        neuf.push(mm);
      });
      meshes = neuf; roofNodes = meshes.filter(function(o){ return o.userData.isRoof; });
      named = {}; meshes.forEach(function(o){ var z = CZ[o.userData.cat]; if(z) (named[z] = named[z] || []).push(o); });
      root.updateMatrixWorld(true);
    }
    var bb = new THREE.Box3(), has = false;
    root.traverse(function(o){ if(o.isMesh && !o.userData.isGrd && !o.userData.isRoof && !(o.material && o.material.transparent)){ bb.expandByObject(o); has = true; } });
    var bf = new THREE.Box3(); root.traverse(function(o){ if(o.isMesh && !o.userData.isGrd) bf.expandByObject(o); });
    if(!bf.isEmpty()){ bf.getCenter(ctr); bf.getSize(size); }
    var top = has ? bb.max.y : size.y, etY = cfg.etY || 2.8;
    var fd = Math.max(size.x, size.z, 8); scene.fog = new THREE.Fog(0x0a1628, fd*1.6, fd*4.2);
    topH = top; var sl = 1e9; meshes.forEach(function(o){ if(o.userData.cat === 'dalle'){ var b2 = new THREE.Box3().setFromObject(o); sl = Math.min(sl, b2.max.y); } }); baseH = (sl < 1e8 ? sl : .3) + .02;
    cuts = (cfg.cuts && cfg.cuts.length) ? cfg.cuts.slice() : (top > 5.2 ? [1.4, etY + 1.4] : [Math.max(1.2, Math.min(1.4, top*.5))]);
    M.cuts = cuts; cutsSaved = null;   /* [Coupe réglable 29/10] nouvelle maquette : hauteurs de référence relues */
    /* matériaux découpables */
    var seen = [];
    root.traverse(function(o){ if(o.isMesh && seen.indexOf(o.material) < 0){ seen.push(o.material); o.material.clippingPlanes = (o.material === MAT.wall) ? [plane, growPl] : [plane]; o.material.clipShadows = true; } });
    root.traverse(function(o){ if(o.isMesh && POCHE_CATS[o.userData.cat] && o.material !== MAT.ghost && !o.material.transparent) poche(o.material); });   /* [Poché] */
    try{ buildCaps(); }catch(e){ capPlane = null; }   /* [Coupe pleine] */
    meshes.forEach(function(o){ o.userData.mat0 = o.material; });   /* [Visite chantier] matière d'origine, rendue après le « fantôme » */
    /* pastilles : celles du projet, sinon automatiques d'après les noms de calques */
    var list = (cfg.spots && cfg.spots.length) ? cfg.spots : autoSpots(named);
    var layer = host.querySelector('.h3-layer');
    list.forEach(function(s){
      var z = null; zones.forEach(function(q){ if(q.id === s.id) z = q; }); if(!z) return;
      var m = s.m || z.m; if(m === 'room') m = 'in';
      var p = new THREE.Vector3(s.p[0], s.p[1], s.p[2]);
      var n = s.n ? new THREE.Vector3(s.n[0], s.n[1], s.n[2]) : new THREE.Vector3(p.x-ctr.x, 0, p.z-ctr.z);
      if(n.lengthSq() < 1e-6) n.set(0,1,0); n.normalize();
      var el = document.createElement('div'); el.className = 'h3-sp'; el.setAttribute('data-z', s.id);
      el.innerHTML = '<button class="h3-dot" type="button" aria-label="'+z.t+'"></button><span class="h3-line"></span><button class="h3-lab" type="button"><b>'+z.t+'</b><small></small><em>Toucher pour choisir ›</em></button>';
      layer.appendChild(el);
      var key = s.id + (spots[s.id] ? '_' + Object.keys(spots).length : '');
      spots[key] = { el:el, z:z, p:p, n:n, m:m, fl:(s.fl|0) };
      el.querySelector('.h3-dot').addEventListener('click', function(ev){ ev.stopPropagation(); activate(key); });
      el.querySelector('.h3-lab').addEventListener('click', function(ev){ ev.stopPropagation(); onPick(z.id); });
    });
    var o = overviewPose(); camera.position.copy(o.p); controls.target.copy(o.t);
    controls.minDistance = Math.max(2, size.length()*.12); controls.maxDistance = size.length()*3.2;
    var L = scene.getObjectByName('px-sun'); if(L){ var e = Math.max(size.x, size.z)*.9 + 6; L.shadow.camera.left = -e; L.shadow.camera.right = e; L.shadow.camera.top = e; L.shadow.camera.bottom = -e; L.shadow.camera.far = size.length()*4 + 60; L.shadow.camera.updateProjectionMatrix(); L.position.set(ctr.x + size.length()*.8, size.length()*1.1, ctr.z + size.length()*.5); L.target.position.copy(ctr); L.target.updateMatrixWorld(); }
    MAT.ghost.clippingPlanes = [plane]; applyLook();
    if(decorReq) buildDecor();
    updFl(); applyStates(); ombres(); dirty = true; kick();
  }
  function autoSpots(named){
    var out = [];
    Object.keys(named).forEach(function(id){
      var b = new THREE.Box3(); named[id].forEach(function(o){ b.expandByObject(o); }); var c = b.getCenter(new THREE.Vector3());
      var p = [c.x, c.y, c.z], n = null;
      if(id === 'couverture'){ p = [c.x, b.max.y, c.z]; n = [0,1,0]; }
      else if(id === 'plancher'){ p = [b.max.x, b.max.y, c.z]; }
      else { var d = new THREE.Vector3(c.x-ctr.x, 0, c.z-ctr.z); if(d.lengthSq() > .01){ d.normalize(); p = [c.x + d.x*(b.max.x-b.min.x)*.5, Math.max(1.1, Math.min(c.y, 2.4)), c.z + d.z*(b.max.z-b.min.z)*.5]; } }
      out.push({ id:id, p:p, n:n, m:'out' });
    });
    return out;
  }
  function activate(key){
    var s = spots[key]; if(!s) return;
    if(forceId === key){ onPick(s.z.id); return; }
    forceId = key; dirty = true; kick();
    var d = camera.position.clone().sub(controls.target), len = Math.max(d.length()*.62, controls.minDistance*1.6);
    var tg = s.p.clone(); d.normalize().multiplyScalar(len); fly(tg.clone().add(d), tg, 700);
  }
  function placeSpots(){
    if(!host) return;
    var w = host.clientWidth, h = host.clientHeight, cand = [];
    Object.keys(spots).forEach(function(k){
      var s = spots[k], el = s.el;
      var show = stage == null && (s.m === mode) && (mode === 'out' || s.fl === floorI);
      v3.copy(s.p).project(camera);
      var behind = v3.z > 1;
      cd.copy(camera.position).sub(mp.copy(s.p)); var dist = cd.length();
      var facing = cd.normalize().dot(mn.copy(s.n)) > .12;
      if(!show || behind){ el.style.display = 'none'; return; }
      el.style.display = '';
      var sx = (v3.x*.5+.5)*w, sy = (-v3.y*.5+.5)*h;
      el.style.transform = 'translate('+sx.toFixed(1)+'px,'+sy.toFixed(1)+'px)';
      el.classList.toggle('back', !facing); el.classList.toggle('flip', sy < 110);
      s.sx = sx; el.style.zIndex = String(1000 - Math.round(dist));
    });
    Object.keys(spots).forEach(function(k){ var s = spots[k], o = (forceId === k && s.el.style.display !== 'none'); s.el.classList.toggle('open', o);
      if(o){ var lab = s.el.querySelector('.h3-lab'), lw = lab.offsetWidth, x = s.sx - lw/2, nx = Math.max(8, Math.min(x, w - 8 - lw)); lab.style.marginLeft = (nx - x).toFixed(0) + 'px'; } });
  }
  function applyStates(){
    Object.keys(spots).forEach(function(k){
      var s = spots[k], st = states[s.z.id] || {};
      s.el.classList.toggle('done', st.state === 'done'); s.el.classList.toggle('imp', st.state === 'imposed');
      s.el.setAttribute('data-state', st.state || '');   /* [Moteur partagé] état exposé en attribut : le Chantier colore ses pastilles (à faire / en cours / fait / réserve) */
      var sm = s.el.querySelector('small'); if(sm) sm.textContent = st.sub || '';
    });
    dirty = true; kick();
  }
  /* [Coupe réglable 29/10] en vue intérieure : niveaux (si plusieurs) + hauteur de coupe ▼ ▲ par pas de 10 cm.
     Tout le monde peut régler sa vue ; Phénix peut « Enregistrer » la hauteur pour ce projet (fiche.maquette.cuts). */
  var cutsSaved = null;
  function cutTxt(v){ return (Math.round(v*100)/100).toFixed(2).replace('.', ',') + ' m'; }
  function cutMove(d){
    var i = Math.min(floorI, cuts.length-1), lo = (i > 0 ? cuts[i-1] + .3 : baseH + .15), hi = (i < cuts.length-1 ? cuts[i+1] - .3 : topH + .3);
    cuts[i] = Math.max(lo, Math.min(hi, Math.round((cuts[i] + d)*10)/10)); M.cuts = cuts; applyCut(); updFl();
  }
  function cutSave(){
    var P = window.PXC; if(!P || !P.S || !P.S.owner || !P.saveFiche) return;
    var m = P.S.fiche.maquette = P.S.fiche.maquette || {}; m.cuts = cuts.map(function(x){ return Math.round(x*100)/100; });
    if(M.cfg) M.cfg.cuts = m.cuts.slice(); cutsSaved = m.cuts.join('|'); P.S.dirty = true; P.saveFiche();
    try{ if(P.logJ) P.logJ('fiche', 'Hauteur de coupe de la maquette réglée : ' + m.cuts.map(cutTxt).join(' / ') + '.'); }catch(x){}
    updFl();
  }
  function updFl(){
    if(!flb) return;
    if(cutsSaved == null) cutsSaved = cuts.map(function(x){ return Math.round(x*100)/100; }).join('|');
    flb.style.display = (mode === 'in') ? 'flex' : 'none'; flb.style.flexWrap = 'wrap'; flb.style.alignItems = 'stretch'; flb.style.background = '#fff';
    var names = ['RDC','Étage','Étage 2','Étage 3'], i = Math.min(floorI, cuts.length-1);
    var P = window.PXC, own = !!(P && P.S && P.S.owner), chg = cuts.map(function(x){ return Math.round(x*100)/100; }).join('|') !== cutsSaved;
    var B = 'border:0;padding:9px 12px;font:600 13px system-ui,sans-serif;cursor:pointer;background:#fff;color:#1f2a44;';
    var h = (cuts.length > 1 ? cuts.map(function(c,k){ return '<button type="button" data-f="'+k+'" aria-pressed="'+(k===i)+'">'+(names[k]||('Niv. '+k))+'</button>'; }).join('') : '') +
      '<span style="'+B+'cursor:default;border-left:'+(cuts.length > 1 ? '1px solid #d6deea' : '0')+';font-weight:500">Coupe</span>' +
      '<button type="button" data-c="-1" aria-label="Descendre la coupe de 10 cm" title="Descendre la coupe">▼</button>' +
      '<span style="'+B+'cursor:default;min-width:64px;text-align:center;font-variant-numeric:tabular-nums" aria-live="polite">'+cutTxt(cuts[i])+'</span>' +
      '<button type="button" data-c="1" aria-label="Monter la coupe de 10 cm" title="Monter la coupe">▲</button>' +
      (own && chg ? '<button type="button" data-s="1" title="Garder cette hauteur de coupe pour ce projet" style="">Enregistrer</button>' : '');
    flb.innerHTML = h;
    [].forEach.call(flb.querySelectorAll('button'),function(b){
      var f = b.getAttribute('data-f'), on = f != null && +f === i, sv = b.getAttribute('data-s');
      b.style.cssText = B + (on ? 'background:#1f2a44;color:#fff;' : '') + (sv ? 'background:#4da3f0;color:#0a1628;border-left:1px solid #d6deea;' : '');
      b.addEventListener('click',function(ev){ ev.stopPropagation(); if(f != null) setFloor(+f); else if(sv) cutSave(); else cutMove(+b.getAttribute('data-c') * .1); });
    });
  }
  function applyCut(){
    var inside = (mode === 'in'), st = stage, keep = !!(M.cfg && M.cfg.keepMaterials);
    plane.constant = inside ? cuts[Math.min(floorI, cuts.length-1)] : 999;
    POCHE.value = (inside || (st != null && st < 9)) ? 1 : 0;   /* [Poché] coupe active : épaisseurs coupées en noir */
    ombres();
    meshes.forEach(function(o){
      var c = o.userData.cat, v = true, mat = null;
      if(st != null){ /* [Atelier] étape d'apparition par catégorie (réglable dans l'Atelier) */
        var need = stOf(c);
        if(c === 'terr' || c === 'ground' || need <= 0) v = true;
        else if(c === 'roof'){ v = st >= Math.min(need, stOf('charpente')); mat = st >= need ? MAT.roof : MAT.ghost; }
        else v = st >= need;
        /* [Visite chantier 22/11/2026] ce qui n'est pas encore construit reste visible en « fantôme » : on voit toujours la maison à venir */
        if(!v && c !== 'mobilier' && c !== 'roof' && !inside){ v = true; mat = MAT.ghost; }
        else if(c !== 'roof') mat = o.userData.mat0 || null;
      } else mat = (c === 'roof' && !keep) ? MAT.roof : (o.userData.mat0 || null);
      if(c === 'roof' && inside) v = false;
      var rn = o.userData.reno; if((renoMode === 'existant' && rn === 'neuf') || (renoMode !== 'existant' && rn === 'demol')) v = false;   /* [Existant/Projet] */
      o.visible = v; if(mat && (!keep || mat === MAT.ghost || mat === o.userData.mat0)) o.material = mat;
    });
    dirty = true; kick();
  }
  function stOf(c){ var s = M.cfg && M.cfg.stages && M.cfg.stages[c]; if(s != null) return s; var d = (window.PXCATS || []).filter(function(x){ return x[0] === c; })[0]; return d ? d[2] : 6; }
  function applyLook(){
    if(!MAT.wall || (M.cfg && M.cfg.keepMaterials)) return; var l = M._look || {};
    var N = { wall:0xf4f6fa, roof:0xdfe5ee, frame:0x9fb2c6, door:0xb9c6da, gate:0xb9c6da, allee:0xc6cedc }, CC = (M.cfg && M.cfg.colors) || {};
    Object.keys(N).forEach(function(k){ if(CC[k] != null) N[k] = CC[k]; });
    Object.keys(N).forEach(function(k){ if(MAT[k]) MAT[k].color.setHex(l[k] != null ? l[k] : N[k]); });
    if(l.wallTex === 'brique') MAT.wall.color.setHex(0xffffff);
    dirty = true; kick();
  }
  function setFloor(i){ floorI = Math.max(0, Math.min(cuts.length-1, i)); forceId = null; applyCut(); updFl(); }
  function setMode(m){
    if(m === 'room') m = 'in'; if(m !== 'in') m = 'out';
    mode = m; forceId = null; host.setAttribute('data-mode', mode);
    if(m === 'in'){ floorI = 0; } applyCut(); updFl();
    var o = (m === 'in') ? inPose() : overviewPose(); fly(o.p, o.t, 900);
  }
  function resize(){
    if(!host || !renderer) return; var w = host.clientWidth || 600, h = host.clientHeight || 420;
    renderer.setPixelRatio(prFor(w, h)); renderer.setSize(w, h, false); camera.aspect = w/h; if(offX) camera.setViewOffset(w, h, -offX, 0, w, h); else camera.clearViewOffset(); camera.updateProjectionMatrix(); dirty = true; kick();
  }
  function frame(now){
    loopOn = false; if(!active) return;
    var busy = false;
    if(M._lastT && (loopOn === false)) mesure(now - M._lastT); M._lastT = now;
    if(growAnim){ ombres(); var tg = Math.min(1, (now-growAnim.t0)/700); growH = growAnim.a + (growAnim.b-growAnim.a)*ease(tg); growPl.constant = growH; busy = true; dirty = true; if(tg >= 1){ growH = growAnim.b >= topH + 1 ? 999 : growAnim.b; growPl.constant = growH; growAnim = null; } }
    if(anim){ var t = Math.min(1, (now-anim.t0)/anim.ms), e = ease(t); camera.position.lerpVectors(anim.p0, anim.p1, e); controls.target.lerpVectors(anim.t0v, anim.t1, e); if(t >= 1) anim = null; busy = true; dirty = true; }
    var moved = controls.update(); if(moved) dirty = true;
    if(dirty){ capUpdate(); renderer.render(scene, camera); placeSpots(); if(M.onRender) try{ M.onRender(); }catch(e){} dirty = false; if(moved || busy){ loopOn = true; requestAnimationFrame(frame); } else M._lastT = 0; }
    else M._lastT = 0;
  }
  function pickAt(cx, cy){
    var r = renderer.domElement.getBoundingClientRect();
    ndc.set(((cx-r.left)/r.width)*2-1, -((cy-r.top)/r.height)*2+1); ray.setFromCamera(ndc, camera);
    var best = null, bd = 1e9;
    Object.keys(spots).forEach(function(k){ var s = spots[k]; if(s.el.style.display === 'none') return; var dx = (s.sx||0) - (cx-r.left); if(Math.abs(dx) < 1e9){ v3.copy(s.p).project(camera); var sy = (-v3.y*.5+.5)*r.height, d = Math.hypot(dx, sy-(cy-r.top)); if(d < 28 && d < bd){ bd = d; best = k; } } });
    if(best){ activate(best); return true; } return false;
  }

  M.init = function(el, zs, pick){
    if(M.ready) return; host = el; zones = zs; onPick = pick;
    try{ renderer = new THREE.WebGLRenderer({ antialias:M.leger !== 2, alpha:false, powerPreference:'high-performance' }); }
    catch(e){ try{ renderer = new THREE.WebGLRenderer({ antialias:false, alpha:false }); } catch(e2){ if(!M.quiet) window.dispatchEvent(new Event('px3d-fail')); if(M.onfail) M.onfail(e2); return; } }
    renderer.setPixelRatio(prFor(host.clientWidth || 600, host.clientHeight || 420));
    renderer.localClippingEnabled = true; renderer.shadowMap.enabled = M.leger !== 2;   /* [Téléphone] sans ombres portées ni lissage : la maquette suit le doigt */
    renderer.shadowMap.type = M.leger ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;   /* [Fluidité] ombres recalculées seulement quand la maquette change, pas à chaque image */
    renderer.setClearColor(0x0a1628, 1);
    var cv = renderer.domElement; cv.className = 'h3-cv'; cv.setAttribute('aria-label','Maquette 3D de votre projet'); cv.setAttribute('role','img'); host.appendChild(cv);
    var layer = document.createElement('div'); layer.className = 'h3-layer'; host.appendChild(layer);
    ldr = document.createElement('div'); ldr.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:600 14px system-ui,sans-serif;color:#1f2a44;pointer-events:none;z-index:5'; ldr.textContent = 'Chargement de votre maquette…'; host.appendChild(ldr);
    flb = document.createElement('div'); flb.style.cssText = 'position:absolute;left:12px;top:54px;display:none;z-index:6;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.4);pointer-events:auto'; host.appendChild(flb);
    scene = new THREE.Scene(); scene.background = new THREE.Color(0x0a1628);
    camera = new THREE.PerspectiveCamera(38, 1.4, .1, 600);
    scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x1c2a44, 1.0));
    var sun = new THREE.DirectionalLight(0xffe7c4, 2.3); sun.name = 'px-sun'; sun.castShadow = true; sun.shadow.mapSize.set(M.leger ? 1024 : 2048, M.leger ? 1024 : 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .05;
    sun.position.set(14,18,10); scene.add(sun); scene.add(sun.target);
    controls = new OrbitControls(camera, cv); controls.enableDamping = true; controls.dampingFactor = .08; controls.maxPolarAngle = Math.PI/2 - .03; controls.screenSpacePanning = false;
    controls.addEventListener('change', function(){ dirty = true; kick(); });
    controls.addEventListener('start', function(){ anim = null; forceId = null; dirty = true; kick(); if(!M._touched){ M._touched = true; if(!M.quiet) window.dispatchEvent(new Event('px3d-touch')); } var t = document.getElementById('h3-hint'); if(t) t.style.display = 'none'; });
    resize(); if(window.ResizeObserver) new ResizeObserver(resize).observe(host); else window.addEventListener('resize', resize);
    var down = null;
    cv.addEventListener('pointerdown', function(ev){ down = { x:ev.clientX, y:ev.clientY, t:performance.now() }; });
    cv.addEventListener('pointerup', function(ev){ if(!down) return; var mv = Math.hypot(ev.clientX-down.x, ev.clientY-down.y), dt = performance.now()-down.t; down = null;
      if(mv < 7 && dt < 600){ if(!pickAt(ev.clientX, ev.clientY) && forceId){ forceId = null; dirty = true; kick(); } } });
    cv.addEventListener('webglcontextlost', function(ev){ ev.preventDefault(); });
    cv.addEventListener('webglcontextrestored', function(){ dirty = true; kick(); });
    document.addEventListener('visibilitychange', function(){ if(!document.hidden){ dirty = true; kick(); } });
    M.ready = true;
    Promise.resolve(M.loader ? M.loader() : null).then(function(buf){
      if(!buf) throw new Error('modèle absent');
      return new Promise(function(ok, ko){ new GLTFLoader().parse(buf, '', ok, ko); });
    }).then(function(g){ prepare(g); if(ldr){ ldr.remove(); ldr = null; } renderer.render(scene, camera); placeSpots(); if(!M.quiet) window.dispatchEvent(new Event('px3d-model-ok')); if(M.onload) M.onload(); })
      .catch(function(e){ try{ console.error('PXMODEL '+(e&&e.message||e)); }catch(_){} if(!M.quiet) window.dispatchEvent(new Event('px3d-fail')); if(M.onfail) M.onfail(e); });
  };
  M.setLook = function(l){ M._look = l; applyLook(); };
  M.setStage = function(n){
    if(!(M.ready && root)) return; var prev = stage; stage = (n == null) ? null : n;
    var tgt = stage == null ? 999 : stage < 6 ? baseH : stage >= 9 ? 999 : baseH + (topH - baseH)*((stage-5)/4);
    var a = growH >= 999 ? topH + 5 : growH, b = tgt >= 999 ? topH + 5 : tgt;
    growAnim = { a:a, b:b, t0:performance.now() }; if(prev == null){ growH = a; growPl.constant = a; }
    forceId = null;
    var wantIn = stage != null && stage >= 16 && stage < 26;   /* [Visite chantier] 26 = extérieurs : vue dehors */
    if(wantIn && mode !== 'in'){ stageIn = true; setMode('in'); }
    else if(!wantIn && stageIn){ stageIn = false; setMode('out'); }
    else if(prev == null && stage != null && mode === 'out'){ var o = overviewPose(); fly(o.p, o.t, 800); }
    applyCut(); dirty = true; kick();
  };
  /* [Visite chantier 22/11/2026] étapes qui changent quelque chose sur CETTE maquette (les autres sont sautées par la visite du Carnet) */
  M.stagesUtiles = function(){
    if(!(M.ready && root)) return null; var set = { 1:1 }, has = {};
    meshes.forEach(function(o){ has[o.userData.cat] = 1; });
    Object.keys(has).forEach(function(c){ if(c === 'terr' || c === 'ground' || c === 'hide') return; var n = stOf(c); if(n > 0) set[n] = 1; });
    if(has.wall){ set[7] = 1; set[9] = 1; delete set[6]; delete set[8]; }
    return Object.keys(set).map(Number).sort(function(a, b){ return a - b; });
  };
  /* [Existant/Projet 22/11/2026] maquette de rénovation : « existant » montre ce qui sera démoli et cache le nouveau ; « projet » l'inverse */
  M.hasReno = function(){ return meshes.some(function(o){ return o.userData.reno === 'neuf' || o.userData.reno === 'demol'; }); };
  M.setReno = function(m){ renoMode = m === 'existant' ? 'existant' : 'projet'; if(M.ready && root) applyCut(); };
  M.getReno = function(){ return renoMode; };
  M.setSun = function(){}; M.vent = function(){ if(M.ready) setMode('in'); };
  M.setActive = function(on){ active = !!on; if(on){ resize(); dirty = true; kick(); } };
  M.update = function(s){ states = s || {}; if(M.ready) applyStates(); };
  M.room = function(){}; M.setMode = function(m){ if(M.ready && root) setMode(m); }; M.getMode = function(){ return mode; };
  M.coupe = function(){ if(M.ready && root) setMode('in'); };
  M.overview = function(){ if(!(M.ready && root)) return; forceId = null; var o = (mode === 'in') ? inPose() : overviewPose(); fly(o.p, o.t, 800); };
  M.focus = function(id){ if(!(M.ready && root)) return; Object.keys(spots).forEach(function(k){ if(spots[k].z.id === id){ if(spots[k].m !== mode) setMode(spots[k].m); activate(k); } }); };
  M.views = function(){ return (M.cfg && M.cfg.views) || []; };
  M.goView = function(id){ if(!(M.ready && root)) return; var v = M.views().filter(function(x){ return x.id === id; })[0]; if(v) fly(new THREE.Vector3(v.p[0],v.p[1],v.p[2]), new THREE.Vector3(v.tg[0],v.tg[1],v.tg[2]), 900); };
  M.zoomIn = function(f){ if(!M.ready) return; var d = camera.position.clone().sub(controls.target); d.multiplyScalar(f); camera.position.copy(controls.target).add(d); dirty = true; kick(); };
  /* image de la maquette telle qu'affichée (JPEG), pour les miniatures ; libération du contexte WebGL */
  /* ═══ [Plateau de jeu] décor de chantier ═══ */
  var offX = 0, decor = null, decorReq = null, decorPts = {}, decorR = 0, GLOWT = null, decorPosed = false;
  M.setDecor = function(d){ decorReq = d || null; if(root) { buildDecor(); dirty = true; kick(); } };
  M.setOffset = function(px){ offX = px || 0; resize(); };   /* [Plateau de jeu] décale la scène quand un panneau couvre un côté */
  M.anchors = function(){
    var out = {}; if(!camera || !host) return out; var w = host.clientWidth, h = host.clientHeight;
    Object.keys(decorPts).forEach(function(k){ v3.copy(decorPts[k]).project(camera); out[k] = [Math.round((v3.x*.5+.5)*w), Math.round((-v3.y*.5+.5)*h), v3.z < 1 && Math.abs(v3.x) < 1.15 && Math.abs(v3.y) < 1.15]; });
    return out;
  };
  function glowTex(){ if(GLOWT) return GLOWT; var c = document.createElement('canvas'); c.width = c.height = 64; var x = c.getContext('2d'), g = x.createRadialGradient(32,32,0,32,32,32);
    g.addColorStop(0,'rgba(255,255,255,1)'); g.addColorStop(.25,'rgba(255,255,255,.45)'); g.addColorStop(1,'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0,0,64,64); GLOWT = new THREE.CanvasTexture(c); return GLOWT; }
  function buildDecor(){
    if(decor){ scene.remove(decor); decor.traverse(function(o){ if(o.geometry) o.geometry.dispose(); }); decor = null; }
    decorPts = {}; var d = decorReq; if(!d || !root) return;
    var G = decor = new THREE.Group(); G.name = 'px-decor'; scene.add(G);
    var MS = function(c, o){ return new THREE.MeshStandardMaterial(Object.assign({ color:c, roughness:.85, metalness:0, flatShading:true }, o||{})); };
    var EM = function(c, i){ return new THREE.MeshStandardMaterial({ color:c, emissive:c, emissiveIntensity:i == null ? 1.4 : i, roughness:1 }); };
    var bx = function(w, h, dd, m, x, y, z, par){ var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), m); o.position.set(x, y + h/2, z); (par || G).add(o); return o; };
    var glow = function(x, y, z, col, sc){ var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map:glowTex(), color:col, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false })); sp.position.set(x, y, z); sp.scale.set(sc, sc, 1); G.add(sp); };
    /* nuit, lune froide (comme la ville de la Synthèse) ; la maison garde sa couleur claire grâce à un peu d'émission */
    scene.background = new THREE.Color(0x0b1424);
    scene.traverse(function(o){ if(o.isHemisphereLight){ o.color.setHex(0x9db8ff); o.groundColor.setHex(0x0b1424); o.intensity = .85; } if(o.isDirectionalLight){ o.color.setHex(0xcfe0ff); o.intensity = 1.5; } });
    G.add(new THREE.AmbientLight(0x4a5f8f, .5));
    ['wall','roof','frame','door','gate','allee','charpente','mobilier','dalle','cloison','escalier','vrd'].forEach(function(k){ var m = MAT[k]; if(m && m.emissive){ m.emissive.copy(m.color); m.emissiveIntensity = (k === 'roof') ? .3 : .4; } });
    /* emprise du bâti → parcelle */
    var hb = new THREE.Box3(); root.traverse(function(o){ if(o.isMesh && !o.userData.isGrd) hb.expandByObject(o); }); if(hb.isEmpty()) hb.setFromObject(root);
    var hs = hb.getSize(new THREE.Vector3()), hc = hb.getCenter(new THREE.Vector3());
    var W = Math.max(hs.x + 16, 26), Dp = Math.max(hs.z + 15, 21), px = hc.x, pz = hc.z + 2.2, x0 = px - W/2, x1 = px + W/2, z0 = pz - Dp/2, z1 = pz + Dp/2;
    decorR = Math.max(W, Dp) * .92;
    var sol = new THREE.Mesh(new THREE.PlaneGeometry(W*8, Dp*8), MS(0x111b2c)); sol.rotation.x = -Math.PI/2; sol.position.set(px, -.2, pz); sol.receiveShadow = true; G.add(sol);
    var slab = bx(W, .17, Dp, MS(0x1f4a47), px, -.2, pz); slab.receiveShadow = true;
    var neon = EM(0x2dd4bf, 1.0);
    for(var x = x0; x < x1 - .6; x += 1.3){ bx(.75, .06, .14, neon, x + .5, -.03, z0); bx(.75, .06, .14, neon, x + .5, -.03, z1); }
    for(var z = z0; z < z1 - .6; z += 1.3){ bx(.14, .06, .75, neon, x0, -.03, z + .5); bx(.14, .06, .75, neon, x1, -.03, z + .5); }
    /* routes (devant et à droite) */
    var rd = MS(0x1a2436), dash = EM(0xdbe4f0, .35);
    bx(W*8, .03, 5, rd, px, -.2, z1 + 3.6); bx(5, .03, Dp*8, rd, x1 + 3.6, -.2, pz);
    for(var i = -40; i < 40; i++){ bx(1.4, .04, .16, dash, px + i*3, -.18, z1 + 3.6); bx(.16, .04, 1.4, dash, x1 + 3.6, -.18, pz + i*3); }
    /* voisins (plus sombres, hors projet), arbres, lampadaires : seulement de l'ambiance, rien de cliquable */
    var roofs = [0x5b3f7a, 0x7a3b55, 0x3d4f6e, 0x6a4a8a, 0x8a3d5c];
    [[x0 - 9, pz - 4], [x0 - 9, pz + 7], [x1 + 12, pz - 6], [x1 + 12, pz + 6], [px - 8, z0 - 9], [px + 7, z0 - 9], [px - 4, z1 + 12], [px + 10, z1 + 12], [x0 - 9, z1 + 12], [x1 + 12, z0 - 9]].forEach(function(q, k){
      var w = 6 + (k % 3), dd = 5 + (k % 2), h = 2.8 + (k % 3)*.3; bx(w, h, dd, MS(0x2a3346), q[0], -.2, q[1]);
      var rf = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w, dd)/2*1.02, 1.8, 4), MS(roofs[k % 5])); rf.rotation.y = Math.PI/4; rf.scale.set(w/Math.hypot(w,dd)*1.41, 1, dd/Math.hypot(w,dd)*1.41); rf.position.set(q[0], h - .2 + .9, q[1]); G.add(rf);
      bx(.8, .7, .05, EM(0xffc27a, 1.1), q[0] - w/4, h*.42, q[1] + dd/2 + .03); glow(q[0] - w/4, h*.42 + .35, q[1] + dd/2 + .4, 0xffb35c, 1.5);
    });
    var tree = function(x, z, sc){ bx(.25*sc, 1.2*sc, .25*sc, MS(0x4a3726), x, -.2, z); var t = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1*sc, 0), MS(0x2f7a4a)); t.position.set(x, 1.7*sc, z); t.castShadow = true; G.add(t); };
    [[x0 + 1.6, z0 + 1.6], [x0 + 4, z0 + 1.2], [x1 - 1.6, z0 + 1.8], [x1 - 1.4, z0 + 4.5], [x1 - 1.8, z1 - 2.5], [x0 + 1.5, z1 - 6]].forEach(function(q){ tree(q[0], q[1], 1); });
    [[x0 - 4, z1 + 9], [x1 + 8, z0 + 2], [x0 - 5, z0 - 3], [x1 + 7, z1 + 8], [px, z0 - 5]].forEach(function(q){ tree(q[0], q[1], 1.15); });
    [[x0 + 1, z1 + 1.2], [px, z1 + 1.2], [x1 - 1, z1 + 1.2], [x1 + 1.2, pz - Dp/4], [x1 + 1.2, pz + Dp/4]].forEach(function(q){ bx(.12, 3.2, .12, MS(0x3b4a60), q[0], -.2, q[1]); var b = new THREE.Mesh(new THREE.SphereGeometry(.22, 10, 8), EM(0xffd08a, 3)); b.position.set(q[0], 3.1, q[1]); G.add(b); glow(q[0], 3.1, q[1], 0xffc27a, 2.6); });
    /* grue (chantier en cours) */
    if(d.crane){ var cm = MS(0xf2b705, { roughness:.5 }), ch = Math.max(12, hs.y*2.4), cx = x0 + 3, cz = z0 + 3;
      bx(.5, ch, .5, cm, cx, -.2, cz); bx(Math.min(W*.5, 13), .4, .4, cm, cx + Math.min(W*.5, 13)/2 - 1.5, ch - .2, cz); bx(2.4, .8, .6, MS(0x3b4a60), cx - 2.4, ch - .7, cz);
      glow(cx, ch + .2, cz, 0xfff1c1, 2.2); decorPts.crane = new THREE.Vector3(cx, ch + 1, cz); }
    /* camionnettes des artisans (une par lot en cours) et places vides (artisan attendu, sans entreprise) */
    var rowZ = z1 - 2.7, rx = x0 + 3.2;
    /* [Pointage] 27/11/2026 : nom de l'entreprise peint sur les deux flancs ; « absente » (attendue, pas pointée) = camionnette fantôme en pointillés */
    var nomTex = function(t){ var cv = document.createElement('canvas'); cv.width = 640; cv.height = 200; var x = cv.getContext('2d');
      x.fillStyle = '#f4f6fa'; x.fillRect(0, 0, 640, 200); x.strokeStyle = '#0b1f4a'; x.lineWidth = 8; x.strokeRect(6, 6, 628, 188); x.fillStyle = '#0b1f4a'; var fs = 96; x.font = '600 ' + fs + 'px Jost, Arial, sans-serif';
      while (x.measureText(t).width > 590 && fs > 34) { fs -= 4; x.font = '600 ' + fs + 'px Jost, Arial, sans-serif'; }
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 320, 104); var tx = new THREE.CanvasTexture(cv); tx.anisotropy = 4; return tx; };
    var van = function(x, z, sel, nom, absent){ var g = new THREE.Group(); g.position.set(x, -.03, z); g.rotation.y = -Math.PI/2; G.add(g);
      bx(2, 1.9, 3.4, MS(0xf4f6fa, { roughness:.5, emissive:0xf4f6fa, emissiveIntensity:.25 }), 0, .25, -.5, g); bx(2, 1.3, 1.3, MS(0xe3e9f1, { emissive:0xe3e9f1, emissiveIntensity:.2 }), 0, .25, 1.8, g);
      bx(1.9, .55, .06, MS(0x1e2a3a), 0, .95, 2.47, g); bx(.06, .25, 3.3, EM(0xfcd34d, .9), 1.02, 1.15, -.5, g); bx(.06, .25, 3.3, EM(0xfcd34d, .9), -1.02, 1.15, -.5, g);
      [[-1, 1.6], [1, 1.6], [-1, -1.6], [1, -1.6]].forEach(function(w){ var c = new THREE.Mesh(new THREE.CylinderGeometry(.34, .34, .25, 14), MS(0x111827)); c.rotation.z = Math.PI/2; c.position.set(w[0], .34, w[1]); g.add(c); });
      [-.65, .65].forEach(function(hx){ var s2 = new THREE.Mesh(new THREE.SphereGeometry(.12, 8, 6), EM(0xfff3c4, 3)); s2.position.set(hx, .75, 2.48); g.add(s2); });
      if(nom){ var tx = nomTex(String(nom).replace(/^\[|\]$/g, '')); var mt = new THREE.MeshBasicMaterial({ map:tx, transparent:!!absent, opacity:absent ? .7 : 1, depthWrite:!absent });
        [1.06, -1.06].forEach(function(sx){ var pl = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 1.03), mt); pl.position.set(sx, 1.25, -.5); pl.rotation.y = sx > 0 ? Math.PI/2 : -Math.PI/2; g.add(pl); });
        var tt = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 1.03), mt); tt.position.set(0, 2.19, -.5); tt.rotation.set(-Math.PI/2, 0, Math.PI/2); g.add(tt); /* aussi sur le toit : lisible depuis la vue plongeante */ }
      if(absent){ /* attendue mais pas sur place : silhouette en pointillés or, presque transparente */
        g.traverse(function(o){ if(o.isMesh && !(o.material && o.material.map)) o.material = new THREE.MeshBasicMaterial({ color:0xfcd34d, transparent:true, opacity:.07, depthWrite:false }); });
        [[2, 1.9, 3.4, .25, -.5], [2, 1.3, 1.3, .25, 1.8]].forEach(function(q){ var e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(q[0], q[1], q[2])), new THREE.LineDashedMaterial({ color:0xfcd34d, dashSize:.28, gapSize:.2 })); e.computeLineDistances(); e.position.set(0, q[3] + q[1]/2, q[4]); g.add(e); }); }
      if(sel){ var ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 2.9, 40), new THREE.MeshBasicMaterial({ color:0xfcd34d, side:THREE.DoubleSide })); ring.rotation.x = -Math.PI/2; ring.position.y = .03; g.add(ring); }
    };
    (d.vans || []).slice(0, Math.max(1, Math.floor((W - 6) / 5.8))).forEach(function(v){ van(rx + 2.3, rowZ, d.sel === 'van:' + v.id, v.nom, v.absent); decorPts['van:' + v.id] = new THREE.Vector3(rx + 2.3, 2.9, rowZ); rx += 5.8; });
    var gold = EM(0xfcd34d, 1.6);
    (d.slots || []).slice(0, 3).forEach(function(v){ if(rx + 4.6 > x1) return; var sx = rx + 2.3;
      for(var a = -1.6; a < 1.6; a += .6){ bx(.32, .04, .09, gold, sx + a + .15, -.02, rowZ - 1.15); bx(.32, .04, .09, gold, sx + a + .15, -.02, rowZ + 1.15); }
      for(var b2 = -1.1; b2 < 1.1; b2 += .6){ bx(.09, .04, .32, gold, sx - 1.75, -.02, rowZ + b2 + .15); bx(.09, .04, .32, gold, sx + 1.75, -.02, rowZ + b2 + .15); }
      decorPts['slot:' + v.id] = new THREE.Vector3(sx, .9, rowZ); rx += 5.2; });
    /* cônes (réserves), posés au pied de la zone concernée ou sur le toit */
    var spotOf = function(zid){ var f = null; Object.keys(spots).forEach(function(k){ if(!f && spots[k].z.id === zid) f = spots[k]; }); return f; };
    var around = 0, footOf = function(zid){
      var s = zid && spotOf(zid);
      if(s){ if(zid === 'couverture') return s.p.clone(); var q = s.p.clone().addScaledVector(s.n, .9); q.y = Math.max(0, hb.min.y); return q; }
      var a = .6 + (around++)*.9; return new THREE.Vector3(hc.x + Math.cos(a)*(hs.x/2 + 1), Math.max(0, hb.min.y), hc.z + Math.sin(a)*(hs.z/2 + 1));
    };
    (d.cones || []).forEach(function(cn){ var q = footOf(cn.zone);
      var c = new THREE.Mesh(new THREE.ConeGeometry(.32, .9, 16), MS(0xff7a1a, { flatShading:false, emissive:0xff6a00, emissiveIntensity:.35 })); c.position.set(q.x, q.y + .45, q.z); G.add(c);
      var bd = new THREE.Mesh(new THREE.CylinderGeometry(.2, .24, .14, 16), MS(0xffffff)); bd.position.set(q.x, q.y + .5, q.z); G.add(bd);
      if(d.sel === 'cone:' + cn.id){ var rg = new THREE.Mesh(new THREE.RingGeometry(.8, 1, 32), new THREE.MeshBasicMaterial({ color:0xfcd34d, side:THREE.DoubleSide })); rg.rotation.x = -Math.PI/2; rg.position.set(q.x, q.y + .03, q.z); G.add(rg); }
      decorPts['cone:' + cn.id] = new THREE.Vector3(q.x, q.y + 1.3, q.z); });
    /* barrière (blocage) devant la zone en retard */
    if(d.barrier){ var q = footOf(d.barrier.zone), s3 = d.barrier.zone && spotOf(d.barrier.zone); if(s3 && d.barrier.zone !== 'couverture') q.addScaledVector(s3.n, 1.2); else q.z += 1.5;
      var post = MS(0x3b4a60); bx(.12, 1, .12, post, q.x - 1.2, q.y, q.z); bx(.12, 1, .12, post, q.x + 1.2, q.y, q.z);
      for(var k2 = 0; k2 < 6; k2++) bx(.4, .22, .1, k2 % 2 ? MS(0xffffff) : EM(0xef4444, .8), q.x - 1 + k2*.4, q.y + .75, q.z);
      decorPts.barrier = new THREE.Vector3(q.x, q.y + 1.6, q.z); }
    decorPts.fl = new THREE.Vector3(x0, 0, z1); decorPts.fr = new THREE.Vector3(x1, 0, z1);
    var fd = Math.max(W, Dp); scene.fog = new THREE.Fog(0x0b1424, fd*1.8, fd*5);
    controls.maxDistance = Math.max(controls.maxDistance, fd*2.6);
    if(!decorPosed){ decorPosed = true; var o = autoPose(); camera.position.copy(o.p); controls.target.copy(o.t); }
  }
  M.snapshot = function(){ if(!(M.ready && root)) return ''; try{ renderer.render(scene, camera); return renderer.domElement.toDataURL('image/jpeg', .85); }catch(e){ return ''; } };
  M.dispose = function(){ try{ active = false; var gl = renderer.getContext(), ext = gl && gl.getExtension('WEBGL_lose_context'); renderer.dispose(); if(ext) ext.loseContext(); if(host) host.innerHTML = ''; }catch(e){} };
  return M;
  }
  var M0 = make(); M0.create = make; window.PXModel = M0;
  window.dispatchEvent(new Event('px3dm-ready'));
})();
