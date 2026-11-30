import { createFileRoute } from "@tanstack/react-router";
import { Fictif, Shell } from "@/components/oia/ui";
import { VueQualiteCollecte } from "@/components/oia/analytics-qualite";
import { moduleHead } from "@/components/oia/visibility";
import { useOiaAuth } from "@/lib/oia-auth";

export const Route = createFileRoute("/analytics_/qualite")({ head: () => moduleHead("Qualité de collecte, Analytics", "Savoir en un coup d'œil si la mesure fonctionne, ce qui est écarté et quoi corriger."), component: PageQualite });

function PageQualite() {
  const connecte = Boolean(useOiaAuth().user);
  return <Shell large fictif={!connecte}>{!connecte && <Fictif />}<h1 className="mt-2 text-3xl">Qualité de collecte</h1><p className="mt-4 max-w-2xl text-sm text-muted-foreground">La mesure fonctionne-t-elle, qu'est-ce qui est écarté, et que faut-il corriger.</p><VueQualiteCollecte /></Shell>;
}
