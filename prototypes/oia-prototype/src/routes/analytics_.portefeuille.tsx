import { createFileRoute } from "@tanstack/react-router";
import { Fictif, Shell } from "@/components/oia/ui";
import { VuePortefeuille } from "@/components/oia/analytics-portefeuille";
import { moduleHead } from "@/components/oia/visibility";
import { useOiaAuth } from "@/lib/oia-auth";

export const Route = createFileRoute("/analytics_/portefeuille")({ head: () => moduleHead("Portefeuille, Analytics", "Tous vos sites sur un écran : audience, évolution, qualité de collecte, et ceux qui demandent une intervention."), component: PagePortefeuille });

function PagePortefeuille() {
  const connecte = Boolean(useOiaAuth().user);
  return <Shell large fictif={!connecte}>{!connecte && <Fictif />}<h1 className="mt-2 text-3xl">Portefeuille</h1><p className="mt-4 max-w-2xl text-sm text-muted-foreground">Tous vos sites sur un écran : lesquels progressent, lesquels demandent une intervention.</p><VuePortefeuille /></Shell>;
}
