/*! OIA Analytics — script de mesure d'audience. Sans cookie. © Oolala. */
(function (w, d) {
  var s = d.currentScript, L = w.location, N = w.navigator;
  var cle = s.getAttribute("data-site");
  var point = s.getAttribute("data-api") || new URL(s.src).origin + "/e";
  var avance = s.getAttribute("data-mode") == "avance";
  var consentementRequis = avance && s.getAttribute("data-consentement") != "non";
  var depart = s.getAttribute("data-depart") == "oui", parti = 1;
  var consenti = !consentementRequis, premiere = 1, dernier, attente = 0;

  // Opposition du visiteur : seule lecture de stockage, posée par lui seul.
  function refuse() { try { return w.localStorage.getItem("oia_refus") == "1"; } catch (e) { return 0; } }
  function inerte() {
    return refuse() || !consenti || !cle || w._phantom || w.__nightmare || N.webdriver || w.Cypress ||
      /^(localhost|127\.|\[::1\])/.test(L.hostname) || L.protocol == "file:";
  }
  function id() {
    return w.crypto.randomUUID ? w.crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, function (c) {
      return (c ^ w.crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16);
    });
  }
  // Aucune donnée personnelle dans l'adresse : requête et fragment écartés, segments sensibles remplacés.
  function net(seg) {
    var t = seg; try { t = decodeURIComponent(seg); } catch (e) {}
    return /@|%40/.test(t) && /\.[a-z]{2,}/i.test(t) || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(t) || /^[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}$/.test(t) ||
      /^[0-9a-f]{16,}$/i.test(t) || /\d{7,}/.test(t) || /^\+?[\d\s().-]{9,}$/.test(t) || /^(?=.*\d)(?=.*[a-z])[\w=+~-]{24,}$/i.test(t) ? ":x" : seg;
  }
  function adresse() {
    var u = L.origin + L.pathname.split("/").map(net).join("/"), q = [], p, k;
    if (avance) {
      p = new URLSearchParams(L.search);
      for (k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "source", "ref"])
        if (p.get(k)) q.push(k + "=" + encodeURIComponent(p.get(k).slice(0, 120)));
    }
    return u + (q.length ? "?" + q.join("&") : "");
  }
  function poster(corps, encore) {
    w.fetch(point, { method: "POST", body: corps, keepalive: true, credentials: "omit", headers: { "Content-Type": "text/plain" } })
      .then(function (r) { if (r.status >= 500) throw 0; })
      .catch(function () {
        // Un seul renvoi, même identifiant ; abandonné si le consentement est retiré entre-temps.
        if (encore) attente = setTimeout(function () { if (!inerte()) poster(corps, 0); }, 2000);
      });
  }
  function envoyer(type, nom, props) {
    if (inerte()) return;
    var c = { k: cle, i: id(), t: type, u: adresse() };
    // Référent externe : lu dans document.referrer, avec la première page seulement.
    if (premiere && d.referrer && d.referrer.indexOf(L.origin) != 0) c.r = d.referrer.split(/[?#]/)[0];
    premiere = 0;
    if (nom) c.n = nom;
    if (avance && props) c.p = props;
    if (consentementRequis) c.c = 1;
    poster(JSON.stringify(c), 1);
  }
  function page() {
    if (dernier === L.pathname) return;
    if (inerte()) return;
    dernier = L.pathname;
    parti = 0;
    envoyer(1);
  }

  // Navigation sans rechargement (SPA) et retour par le cache du navigateur.
  var pousser = w.history.pushState;
  if (pousser) {
    w.history.pushState = function () { pousser.apply(this, arguments); page(); };
    w.addEventListener("popstate", page);
  }
  w.addEventListener("pageshow", function (e) { if (e.persisted) { dernier = 0; page(); } });

  // Signal de départ (option du site) : un envoi quand la page est quittée, pour mesurer sa durée.
  if (depart) d.addEventListener("visibilitychange", function () {
    if (d.visibilityState == "hidden" && !parti) { parti = 1; envoyer(3); }
  });

  var file = w.oia && w.oia.q || [];
  w.oia = function (commande, a, b) {
    if (commande == "evenement") envoyer(2, a, b);
    else if (commande == "consentement") {
      if (!consentementRequis) return;
      consenti = !!a;
      if (consenti) page();                 // la collecte commence ici ; rien d'antérieur n'est rattrapé
      else { clearTimeout(attente); dernier = 0; }
    } else if (commande == "refuser") { try { w.localStorage.setItem("oia_refus", "1"); } catch (e) {} clearTimeout(attente); }
    else if (commande == "accepter") { try { w.localStorage.removeItem("oia_refus"); } catch (e) {} }
  };
  file.forEach(function (x) { w.oia.apply(0, x); });

  // Page en pré-rendu : attendre qu'elle soit réellement affichée.
  if (d.visibilityState == "prerender") d.addEventListener("visibilitychange", function v() { if (d.visibilityState != "prerender") { d.removeEventListener("visibilitychange", v); page(); } });
  else page();
})(window, document);
