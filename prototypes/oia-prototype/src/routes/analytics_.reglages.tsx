import { createFileRoute } from "@tanstack/react-router";
import { Fictif, Shell } from "@/components/oia/ui";
import { VueReglagesAnalytics } from "@/components/oia/analytics-reglages";
import { moduleHead } from "@/components/oia/visibility";
import { useOiaAuth } from "@/lib/oia-auth";

export const Route = createFileRoute("/analytics_/reglages")({ head: () => moduleHead("Sites et installation, Analytics", "Ajouter un site, copier son script et vérifier que la mesure fonctionne."), component: PageReglages });

function PageReglages() {
  const connecte = Boolean(useOiaAuth().user);
  return <Shell large fictif={!connecte}>{!connecte && <Fictif />}<h1 className="mt-2 text-3xl">Sites et installation</h1><p className="mt-4 max-w-2xl text-sm text-muted-foreground">Ajouter un site, copier son script, vérifier que la mesure fonctionne.</p><VueReglagesAnalytics /></Shell>;
}
