import { createFileRoute } from "@tanstack/react-router";
import { Fictif, Shell } from "@/components/oia/ui";
import { VueDisponibilite } from "@/components/oia/analytics-disponibilite";
import { moduleHead } from "@/components/oia/visibility";
import { useOiaAuth } from "@/lib/oia-auth";

export const Route = createFileRoute("/analytics_/disponibilite")({ head: () => moduleHead("Disponibilité, Analytics", "Savoir si le site répond, depuis quand il ne répond plus, et quand son certificat expire."), component: PageDisponibilite });

function PageDisponibilite() {
  const connecte = Boolean(useOiaAuth().user);
  return <Shell large fictif={!connecte}>{!connecte && <Fictif />}<h1 className="mt-2 text-3xl">Disponibilité</h1><p className="mt-4 max-w-2xl text-sm text-muted-foreground">Le site répond-il, depuis quand ne répond-il plus, et quand son certificat expire-t-il.</p><VueDisponibilite /></Shell>;
}
