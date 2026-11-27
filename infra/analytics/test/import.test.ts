import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apercu, ecrire, ImportRefuse, lireCsv, lireExport } from "../src/import/plausible";
import { banc, connexionCollecteur, humain, postgresDisponible, U, type Banc } from "./banc";

/**
 * Fixtures SYNTHÉTIQUES, bâties d'après les colonnes documentées par Plausible (non vérifiées sur
 * un export réel : aucun n'a été fourni). Site fictif.
 */
const visiteurs = (jours: [string, number, number, number, number, number][]) =>
  "date,visitors,pageviews,bounces,visits,visit_duration\n" + jours.map((j) => j.join(",")).join("\n") + "\n";
const SOURCES = `date,source,referrer,utm_source,utm_medium,utm_campaign,utm_content,utm_term,pageviews,visitors,visits,visit_duration,bounces
2026-10-01,ChatGPT,chatgpt.com/,,,,,,9,6,6,300,4
2026-10-01,ChatGPT,,chatgpt.com,,,,,7,5,5,200,3
2026-10-01,Google,google.com/search,,,,,,40,20,22,900,10
2026-10-01,"Lettre, octobre",,lettre,email,"promo, automne",,,6,3,3,120,1
2026-10-02,Google,www.google.com,,,,,,30,15,16,700,8
`;
const ENTREES = "date,entry_page,visitors,entrances,visit_duration,bounces,pageviews\n2026-10-01,/,30,32,1400,16,60\n2026-10-01,/tarifs,4,4,120,2,2\n2026-10-02,/,15,16,700,8,30\n";
const LIEUX = "date,country,region,city,visitors,visits,visit_duration,bounces,pageviews\n2026-10-01,FR,FR-IDF,2988507,20,21,900,10,40\n2026-10-01,FR,FR-ARA,2996944,10,11,400,6,18\n2026-10-01,BE,BE-BRU,2800866,4,4,220,2,4\n";
const base = () => [
  { nom: "imported_visitors_20261001_20261002.csv", contenu: visiteurs([["2026-10-01", 34, 62, 18, 36, 1520], ["2026-10-02", 15, 30, 8, 16, 700]]) },
  { nom: "imported_sources_20261001_20261002.csv", contenu: SOURCES },
  { nom: "imported_entry_pages_20261001_20261002.csv", contenu: ENTREES },
  { nom: "imported_locations_20261001_20261002.csv", contenu: LIEUX },
  { nom: "LISEZMOI.txt", contenu: "export" },
];

describe("import de l'export Plausible : lecture", () => {
  it("lit les champs entre guillemets, avec virgules", () => {
    expect(lireCsv('a,b\n"x, y","il a dit ""oui"""\n')).toEqual([["a", "b"], ["x, y", 'il a dit "oui"']]);
  });
  it("aperçu avant écriture : période, dimensions, totaux, fichiers ignorés", () => {
    const a = apercu(lireExport(base()));
    expect(a).toMatchObject({ du: "2026-10-01", au: "2026-10-02", jours: 2, visites: 52, pages_vues: 92, fichiersIgnores: ["LISEZMOI.txt"], lacunes: [] });
    expect(a.dimensions).toEqual(["page_entree", "pays", "referent", "source_plausible", "total", "utm_campaign", "utm_medium", "utm_source"]);
  });
  it("référent, campagne et libellé de Plausible restent trois dimensions distinctes", () => {
    const l = lireExport(base()).lignes.filter((x) => x.jour === "2026-10-01");
    const v = (d: string) => l.filter((x) => x.dimension === d).map((x) => `${x.cle}=${x.visites}`).sort().join(" ");
    expect(v("referent")).toBe("(aucun)=8 chatgpt.com=6 google.com=22");
    expect(v("utm_source")).toBe("chatgpt.com=5 lettre=3");
    expect(v("source_plausible")).toBe("ChatGPT=11 Google=22 Lettre, octobre=3");
    expect(v("utm_campaign")).toBe("promo, automne=3");
    expect(v("pays")).toBe("BE=4 FR=32");
  });
  it("fichier illisible : import refusé en entier, avec le numéro de ligne", () => {
    const casse = base(); casse[1] = { nom: casse[1]!.nom, contenu: SOURCES.replace("2026-10-02,Google", "02/10/2026,Google") };
    expect(() => lireExport(casse)).toThrow(/imported_sources.*ligne 6 : date illisible/);
    const court = base(); court[2] = { nom: court[2]!.nom, contenu: ENTREES.replace("2026-10-02,/,15,16,700,8,30", "2026-10-02,/,15") };
    expect(() => lireExport(court)).toThrow(/ligne 4 : 3 champs pour 7 colonnes/);
    const lettre = base(); lettre[0] = { nom: lettre[0]!.nom, contenu: visiteurs([["2026-10-01", 34, 62, 18, 36, 1520]]).replace("34", "beaucoup") };
    expect(() => lireExport(lettre)).toThrow(/ligne 2 : valeur illisible/);
    expect(() => lireExport([base()[1]!])).toThrow(ImportRefuse);
  });
  it("colonne absente : mesure nulle et lacune déclarée, jamais zéro", () => {
    const tronque = base();
    tronque[0] = { nom: tronque[0]!.nom, contenu: "date,visitors,pageviews,visits\n2026-10-01,34,62,36\n2026-10-02,15,30,16\n" };
    const lot = lireExport(tronque);
    const t = lot.lignes.find((l) => l.dimension === "total" && l.jour === "2026-10-01")!;
    expect([t.visites, t.rebonds, t.duree_s]).toEqual([36, null, null]);
    expect(lot.lacunes).toEqual(expect.arrayContaining([expect.stringMatching(/mesure « rebonds » absente/), expect.stringMatching(/mesure « duree_s » absente/)]));
  });
});

describe.skipIf(!postgresDisponible)("import de l'export Plausible : écriture", () => {
  let b: Banc; let c: pg.Client;
  const requete = (sql: string, params: unknown[]) => c.query(sql, params);
  const etat = () => b.sql("select count(*) || ' ' || md5(string_agg(d::text, '|' order by jour, dimension, cle)) from (select jour, dimension, cle, visiteurs, visites, pages_vues, rebonds, duree_s, occurrences, lot from analytics.daily where provenance = 'plausible_csv') d");
  beforeAll(async () => {
    b = banc();
    c = new pg.Client({ ...connexionCollecteur(b), user: "postgres" });
    await c.connect();
    await c.query("set role service_role");
  });
  afterAll(async () => { await c?.end(); b?.arreter(); });

  it("double import : aucune ligne en plus, aucune valeur changée", async () => {
    const lot = lireExport(base());
    await ecrire(requete, "site-a", "client-a", lot);
    const apres1 = etat();
    await ecrire(requete, "site-a", "client-a", lireExport(base()));
    expect(etat()).toBe(apres1);
    expect(Number(apres1.split(" ")[0])).toBe(lot.lignes.length);
  });
  it("export plus long qui recouvre le premier : les jours communs sont remplacés, pas doublés", async () => {
    const long = base();
    long[0] = { nom: "imported_visitors_20261001_20261003.csv", contenu: visiteurs([["2026-10-01", 34, 62, 18, 36, 1520], ["2026-10-02", 17, 33, 9, 18, 760], ["2026-10-03", 9, 12, 5, 9, 200]]) };
    await ecrire(requete, "site-a", "client-a", lireExport(long));
    expect(b.sql("select string_agg(jour || '=' || visites, ' ' order by jour) from analytics.daily where provenance = 'plausible_csv' and dimension = 'total'")).toBe("2026-10-01=36 2026-10-02=18 2026-10-03=9");
    expect(b.sql("select count(*) from (select jour, dimension, cle from analytics.daily where provenance = 'plausible_csv' group by 1, 2, 3 having count(*) > 1) x")).toBe("0");
  });
  it("l'historique importé se lit avec sa provenance ; une mesure absente reste vide", async () => {
    const tronque = [{ nom: "imported_visitors_20260901_20260901.csv", contenu: "date,visitors,pageviews,visits\n2026-09-01,34,62,36\n" }];
    await ecrire(requete, "site-a", "client-a", lireExport(tronque));
    expect(b.sql("select provenance || ' ' || visites || ' ' || coalesce(rebonds::text, 'vide') from public.ana_serie_v1('site-a', '2026-09-01', '2026-09-01')", humain(U.membreA))).toBe("plausible_csv 36 vide");
    expect(b.sql("select string_agg(moteur || ':' || preuve || '=' || visites, ' ' order by preuve) from public.ana_trafic_ia_v1('site-a', '2026-10-01', '2026-10-01')", humain(U.membreA))).toBe("chatgpt:referent_observe=5");
  });
  it("un import en échec ne laisse rien d'écrit", async () => {
    const avant = etat();
    const lot = lireExport(base());
    lot.lignes.push({ ...lot.lignes[0]!, dimension: "inconnue" as never, cle: "x" });
    await expect(ecrire(requete, "site-a", "client-a", lot)).rejects.toThrow();
    expect(etat()).toBe(avant);
  });
});
