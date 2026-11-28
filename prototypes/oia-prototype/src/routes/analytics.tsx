import { createFileRoute } from "@tanstack/react-router";
import { Fictif, Shell } from "@/components/oia/ui";
import { VueAnalytics } from "@/components/oia/analytics";
import { moduleHead } from "@/components/oia/visibility";
import { useOiaAuth } from "@/lib/oia-auth";

export const Route = createFileRoute("/analytics")({ head: () => moduleHead("Analytics", "Analytics : trafic réel des sites, mesuré sans cookie par OIA."), component: PageAnalytics });

function PageAnalytics() {
  const connecte = Boolean(useOiaAuth().user);
  return <Shell large fictif={!connecte}>{!connecte && <Fictif />}<h1 className="mt-2 text-3xl">Analytics</h1><p className="mt-4 max-w-2xl text-sm text-muted-foreground">Le trafic réel des sites, mesuré sans cookie par le moteur d'OIA.</p><VueAnalytics /></Shell>;
}
