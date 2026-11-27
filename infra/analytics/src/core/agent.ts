/**
 * Lecture de l'agent utilisateur par des règles maison : robots, puis trois familles. L'agent
 * lui-même n'est jamais conservé. Aucune bibliothèque tierce.
 */
const ROBOT = /bot\b|bot[/;) ]|crawl|spider|slurp|headless|phantomjs|puppeteer|playwright|selenium|webdriver|lighthouse|pagespeed|gtmetrix|pingdom|uptime|statuscake|datadog|newrelic|site24x7|monitor|curl\/|wget|python|httpclient|okhttp|go-http-client|java\/|libwww|scrapy|axios|node-fetch|undici|got \(|facebookexternalhit|whatsapp|embedly|preview|feedfetcher|inspectiontool|chatgpt-user|oai-searchbot|perplexity|bytespider|ahrefs|semrush|mj12|ia_archiver|archive\.org|yandex|baiduspider|duckduck|google-read-aloud|mediapartners|adsbot|apis-google|favicon/i;

export function estRobot(agent: string | null | undefined): boolean {
  if (!agent || agent.length < 20 || agent.length > 600) return true;
  if (ROBOT.test(agent)) return true;
  return !/^Mozilla\/5\.0 /.test(agent) && !/^Opera\//.test(agent);
}

export interface Familles { navigateur: string; systeme: string; appareil: string }

export function familles(agent: string): Familles {
  const a = agent;
  const systeme = /Windows/.test(a) ? "Windows"
    : /iPhone|iPad|iPod/.test(a) ? "iOS"
    : /Android/.test(a) ? "Android"
    : /CrOS/.test(a) ? "ChromeOS"
    : /Macintosh|Mac OS X/.test(a) ? "macOS"
    : /Linux|X11/.test(a) ? "Linux" : "Autre";
  const navigateur = /Edg(e|A|iOS)?\//.test(a) ? "Edge"
    : /OPR\/|Opera/.test(a) ? "Opera"
    : /SamsungBrowser\//.test(a) ? "Samsung Internet"
    : /Firefox\/|FxiOS\//.test(a) ? "Firefox"
    : /Chrome\/|CriOS\//.test(a) ? "Chrome"
    : /Safari\//.test(a) && /Version\//.test(a) ? "Safari" : "Autre";
  const appareil = /iPad|Tablet|PlayBook|Silk/.test(a) || (/Android/.test(a) && !/Mobile/.test(a)) ? "tablette"
    : /Mobi|iPhone|iPod|Android/.test(a) ? "mobile" : "ordinateur";
  return { navigateur, systeme, appareil };
}
