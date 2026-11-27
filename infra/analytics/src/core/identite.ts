import { createHmac } from "node:crypto";

/**
 * Identifiant du visiteur : HMAC-SHA-256(sel du jour du site, site | adresse | agent), 16 octets.
 * L'adresse et l'agent ne servent qu'ici, en mémoire. Le sel change chaque jour civil du site
 * et est supprimé ensuite : aucun lien d'un jour à l'autre, ni d'un site à l'autre.
 */
export function visiteur(sel: Buffer, siteId: string, adresse: string, agent: string): string {
  return createHmac("sha256", sel).update(`${siteId}\n${adresse}\n${agent}`).digest("hex").slice(0, 32);
}

/** Troncature avant tout usage : dernier octet en IPv4, 80 derniers bits en IPv6. */
export function tronquerAdresse(adresse: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/i.exec(adresse);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0`;
  if (!adresse.includes(":")) return "";
  // IPv6 : on garde les 48 premiers bits (trois groupes), en développant « :: ».
  const [gauche = "", droite = ""] = adresse.split("%")[0]!.split("::");
  const g = gauche ? gauche.split(":") : [];
  const d = droite ? droite.split(":") : [];
  const groupes = adresse.includes("::") ? [...g, ...Array(Math.max(0, 8 - g.length - d.length)).fill("0"), ...d] : g;
  return `${groupes.slice(0, 3).map((x) => (x || "0").toLowerCase().replace(/^0+(?=.)/, "")).join(":")}::`;
}

/** Jour civil (AAAA-MM-JJ) d'un instant dans un fuseau IANA. */
export function jourDuSite(fuseau: string, instant: Date): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const v = (t: string) => p.find((x) => x.type === t)!.value;
  return `${v("year")}-${v("month")}-${v("day")}`;
}
